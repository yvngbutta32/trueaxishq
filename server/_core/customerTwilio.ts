import { eq } from "drizzle-orm";
import { communicationWallets } from "../../drizzle/schema";
import { encryptWebhookSecret, decryptWebhookSecret } from "../workflowWebhookDelivery";

export type CustomerTwilioCredentials = {
  accountSid: string;
  authToken: string;
  fromNumber: string;
};

export async function getCustomerTwilioCredentials(db: any, userId: number): Promise<CustomerTwilioCredentials | null> {
  const [wallet] = await db.select({
    fundingMode: communicationWallets.fundingMode,
    accountSid: communicationWallets.twilioAccountSid,
    token: communicationWallets.twilioAuthTokenCiphertext,
    fromNumber: communicationWallets.twilioFromNumber,
  }).from(communicationWallets).where(eq(communicationWallets.userId, userId)).limit(1);
  if (wallet?.fundingMode !== "byo_twilio" || !wallet.accountSid || !wallet.token || !wallet.fromNumber) return null;
  try {
    return { accountSid: wallet.accountSid, authToken: decryptWebhookSecret(wallet.token), fromNumber: wallet.fromNumber };
  } catch {
    return null;
  }
}

export async function saveCustomerTwilioCredentials(db: any, userId: number, credentials: CustomerTwilioCredentials) {
  const encrypted = encryptWebhookSecret(credentials.authToken);
  await db.insert(communicationWallets).values({
    userId,
    fundingMode: "byo_twilio",
    twilioAccountSid: credentials.accountSid,
    twilioAuthTokenCiphertext: encrypted,
    twilioFromNumber: credentials.fromNumber,
    twilioConnectedAt: new Date(),
  }).onDuplicateKeyUpdate({ set: {
    fundingMode: "byo_twilio",
    twilioAccountSid: credentials.accountSid,
    twilioAuthTokenCiphertext: encrypted,
    twilioFromNumber: credentials.fromNumber,
    twilioConnectedAt: new Date(),
    updatedAt: new Date(),
  }});
}

export async function disconnectCustomerTwilio(db: any, userId: number) {
  await db.update(communicationWallets).set({
    fundingMode: "included",
    twilioAccountSid: null,
    twilioAuthTokenCiphertext: null,
    twilioFromNumber: null,
    twilioConnectedAt: null,
    updatedAt: new Date(),
  }).where(eq(communicationWallets.userId, userId));
}

export async function customerTwilioStatus(db: any, userId: number) {
  const [wallet] = await db.select({
    fundingMode: communicationWallets.fundingMode,
    accountSid: communicationWallets.twilioAccountSid,
    fromNumber: communicationWallets.twilioFromNumber,
    connectedAt: communicationWallets.twilioConnectedAt,
    balanceCents: communicationWallets.balanceCents,
    monthlyCapCents: communicationWallets.monthlyCapCents,
    monthToDateCents: communicationWallets.monthToDateCents,
  }).from(communicationWallets).where(eq(communicationWallets.userId, userId)).limit(1);
  return {
    mode: wallet?.fundingMode ?? "included",
    connected: Boolean(wallet?.accountSid && wallet?.fromNumber),
    accountSid: wallet?.accountSid ? `${wallet.accountSid.slice(0, 6)}…${wallet.accountSid.slice(-4)}` : null,
    fromNumber: wallet?.fromNumber ?? null,
    connectedAt: wallet?.connectedAt ?? null,
    balanceCents: wallet?.balanceCents ?? 0,
    monthlyCapCents: wallet?.monthlyCapCents ?? 2500,
    monthToDateCents: wallet?.monthToDateCents ?? 0,
  };
}
