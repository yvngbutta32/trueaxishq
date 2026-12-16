/* SMS delivery safety gate.
 *
 * Platform-delivered SMS creates real provider spend. No SMS is included in a
 * TrueAxis plan; this module therefore defaults to a zero allowance and
 * refuses managed sends until customer-funded or BYO-Twilio routing is used.
 *
 * What is metered: every platform-sent SMS with a paying-account cost —
 * booking confirmations, reminders, check-ins, subcontractor invites,
 * owner test sends. What is NOT metered: SMS login codes (a security
 * mechanism that must never depend on a marketing allowance) and console
 * mode (no credentials → no delivery → no cost → nothing recorded).
 *
 * Privacy: the smsSends table stores no bodies and no recipient numbers —
 * only a per-row count with a coarse kind tag for the usage meter.
 */
import { and, eq, gte, sql } from "drizzle-orm";
import { getDb } from "../db";
import { communicationWallets, smsSends, users } from "../../drizzle/schema";
import { sendSms, getSmsDeliveryStatus, wasSmsAcceptedByConfiguredTwilio, type SmsPayload, type SmsResult } from "./sms";
import { smsIncludedFor } from "../../shared/plans";
import { getCustomerTwilioCredentials } from "./customerTwilio";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

const FREE_ALLOWANCE = 0;

export type SmsSendKind = "booking" | "reminder" | "checkin" | "invite" | "review" | "test" | "other";

export interface MeteredSmsResult extends SmsResult {
  allowanceExceeded: boolean;
  smsIncluded: number;
  smsUsed: number;
}

/** SMS delivered against the account's zero-by-default included allowance. */
export async function monthlySmsUsed(db: Db, userId: number): Promise<number> {
  const monthStart = new Date();
  monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(smsSends)
    .where(and(eq(smsSends.userId, userId), gte(smsSends.createdAt, monthStart)));
  return Number(row?.count ?? 0);
}

export async function getSmsAllowanceOverview(db: Db, userId: number, planId: string | null | undefined) {
  const smsIncluded = smsIncludedFor(planId);
  const smsUsed = await monthlySmsUsed(db, userId);
  return {
    smsIncluded,
    smsUsed,
    overFairUse: smsUsed >= smsIncluded,
  };
}

/** Pure safety decision; included usage is intentionally zero. */
export function decideSmsAllowance(used: number, included: number): { allowed: boolean } {
  return { allowed: used < included };
}

export function smsUpgradeMessage(included: number): string {
  const shown = included.toLocaleString("en-US");
  if (included <= FREE_ALLOWANCE) {
    return `SMS is not included in your TrueAxis plan. Connect your own Twilio account or add prepaid communications credit in Settings → Billing before sending.`;
  }
  return `SMS is not included in your TrueAxis plan. Connect your own Twilio account or add prepaid communications credit in Settings → Billing before sending.`;
}

/** Sends one SMS only when the configured funding path authorizes it.
 *  Never throws on refusal — callers treat success=false like any other
 *  delivery failure (honest smsDelivered flags), which is exactly how the
 *  rest of the app already degrades. */
export async function sendMeteredSms(
  db: Db,
  userId: number,
  payload: SmsPayload,
  kind: SmsSendKind = "other",
): Promise<MeteredSmsResult> {
  const [user] = await db.select({ planId: users.planId }).from(users).where(eq(users.id, userId)).limit(1);
  const overview = await getSmsAllowanceOverview(db, userId, user?.planId ?? null);

  const [wallet] = await db.select({ fundingMode: communicationWallets.fundingMode })
    .from(communicationWallets).where(eq(communicationWallets.userId, userId)).limit(1);

  if (wallet?.fundingMode === "byo_twilio") {
    const transport = await getCustomerTwilioCredentials(db, userId);
    if (!transport) {
      return { success: false, id: "", mode: "twilio", error: "Your Twilio connection is incomplete. Reconnect it in Settings → Integrations.", allowanceExceeded: false, ...overview };
    }
    const result = await sendSms({ ...payload, transport });
    if (!wasSmsAcceptedByConfiguredTwilio(result)) return { ...result, allowanceExceeded: false, ...overview };
    await db.insert(smsSends).values({ userId, kind, fundingMode: "byo_twilio", chargeCents: 0 });
    return { ...result, allowanceExceeded: false, smsIncluded: overview.smsIncluded, smsUsed: overview.smsUsed + 1 };
  }

  if (wallet?.fundingMode === "prepaid") {
    return {
      success: false,
      id: "",
      mode: "twilio",
      error: "Prepaid credit is recorded, but managed SMS is not activated until provider pricing and atomic usage reservations are configured. Connect your own Twilio account to send now.",
      allowanceExceeded: true,
      ...overview,
    };
  }

  const { configured } = getSmsDeliveryStatus();
  if (!configured) {
    // Console mode: no delivery, no cost, nothing metered.
    const result = await sendSms(payload);
    return { ...result, allowanceExceeded: false, ...overview };
  }

  if (!decideSmsAllowance(overview.smsUsed, overview.smsIncluded).allowed) {
    return {
      success: false,
      id: "",
      mode: "twilio",
      error: smsUpgradeMessage(overview.smsIncluded),
      allowanceExceeded: true,
      ...overview,
    };
  }

  const result = await sendSms(payload);
  if (!wasSmsAcceptedByConfiguredTwilio(result)) {
    // Twilio refused — the account was not charged, so nothing is metered.
    return { ...result, allowanceExceeded: false, ...overview };
  }
  await db.insert(smsSends).values({ userId, kind });
  return { ...result, allowanceExceeded: false, smsIncluded: overview.smsIncluded, smsUsed: overview.smsUsed + 1 };
}
