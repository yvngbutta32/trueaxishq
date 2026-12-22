/* SMS delivery safety gate.
 *
 * Platform-delivered SMS creates real provider spend. No SMS is included in a
 * TrueAxis plan; this module therefore defaults to a zero allowance and only
 * sends through a customer-funded path:
 *  - byo_twilio: the customer's own Twilio account (Twilio bills them directly),
 *  - prepaid: the customer's prepaid TrueAxis wallet, debited per message inside
 *    a row-locked transaction before any provider call. A refused send never
 *    reaches Twilio, and a Twilio rejection returns the reserved credit.
 *
 * What is metered: every platform-sent SMS with a paying-account cost —
 * booking confirmations, reminders, check-ins, subcontractor invites,
 * owner test sends. What is NOT metered: SMS login codes (a security
 * mechanism that must never depend on a marketing allowance) and console
 * mode (no credentials → no delivery → no cost → nothing recorded or charged).
 *
 * Privacy: the smsSends table stores no bodies and no recipient numbers —
 * only a per-row count with a coarse kind tag for the usage meter.
 */
import { and, eq, gte, sql } from "drizzle-orm";
import { getDb } from "../db";
import { logger } from "../logger";
import { communicationWallets, smsSends, users } from "../../drizzle/schema";
import { sendSms, getSmsDeliveryStatus, wasSmsAcceptedByConfiguredTwilio, type SmsPayload, type SmsResult } from "./sms";
import { smsIncludedFor } from "../../shared/plans";
import { getCustomerTwilioCredentials } from "./customerTwilio";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

const DEFAULT_PREPAID_PRICE_CENTS = 3;

export type SmsSendKind = "booking" | "reminder" | "checkin" | "invite" | "review" | "test" | "other";

export interface MeteredSmsResult extends SmsResult {
  allowanceExceeded: boolean;
  smsIncluded: number;
  smsUsed: number;
}

/** Price of one managed SMS in cents. Reads SMS_PREPAID_PRICE_CENTS (default 3¢). */
export function prepaidSmsPriceCents(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.SMS_PREPAID_PRICE_CENTS ?? DEFAULT_PREPAID_PRICE_CENTS);
  return Number.isFinite(raw) && raw >= 1 ? Math.round(raw) : DEFAULT_PREPAID_PRICE_CENTS;
}

/** Pure decision for one prepaid SMS charge. The wallet must cover the price and stay inside the monthly cap. */
export function decidePrepaidSmsCharge(input: {
  balanceCents: number;
  priceCents: number;
  monthToDateCents: number;
  monthlyCapCents: number;
}): { allowed: true } | { allowed: false; reason: "insufficient_balance" | "monthly_cap" } {
  const { balanceCents, priceCents, monthToDateCents, monthlyCapCents } = input;
  if (!Number.isFinite(priceCents) || priceCents <= 0) return { allowed: false, reason: "insufficient_balance" };
  if (monthlyCapCents > 0 && monthToDateCents + priceCents > monthlyCapCents) return { allowed: false, reason: "monthly_cap" };
  if (!Number.isFinite(balanceCents) || balanceCents < priceCents) return { allowed: false, reason: "insufficient_balance" };
  return { allowed: true };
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

export function smsUpgradeMessage(_included: number): string {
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

  const [wallet] = await db.select({
    fundingMode: communicationWallets.fundingMode,
    monthlyCapCents: communicationWallets.monthlyCapCents,
  }).from(communicationWallets).where(eq(communicationWallets.userId, userId)).limit(1);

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

  const { configured } = getSmsDeliveryStatus();
  if (!configured) {
    // Console mode: no delivery, no cost, nothing metered or charged.
    const result = await sendSms(payload);
    return { ...result, allowanceExceeded: false, ...overview };
  }

  if (wallet?.fundingMode === "prepaid") {
    const priceCents = prepaidSmsPriceCents();
    const monthStart = new Date();
    monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
    const monthKey = monthStart.toISOString().slice(0, 7);

    // Reserve the credit first, under a row lock, so two concurrent sends can
    // never spend the same cents. The reserved month counter lives on the
    // locked wallet row, so the monthly cap is enforced serially and resets on
    // the UTC month boundary.
    let refusal: "insufficient_balance" | "monthly_cap" | "wallet_missing" | "disabled" | null = null;
    let reserved = false;
    await db.transaction(async (tx) => {
      const [locked] = await tx.select({
        balanceCents: communicationWallets.balanceCents,
        monthlyCapCents: communicationWallets.monthlyCapCents,
        monthToDateCents: communicationWallets.monthToDateCents,
        smsMonthKey: communicationWallets.smsMonthKey,
        paidUsageEnabled: communicationWallets.paidUsageEnabled,
      }).from(communicationWallets).where(eq(communicationWallets.userId, userId)).limit(1).for("update");
      if (!locked) { refusal = "wallet_missing"; return; }
      if (!locked.paidUsageEnabled) { refusal = "disabled"; return; }
      let priorMonthCents: number;
      if (locked.smsMonthKey === monthKey) {
        priorMonthCents = Number(locked.monthToDateCents ?? 0);
      } else {
        // First reservation of the month: seed from already-delivered sends.
        const [spend] = await tx.select({ total: sql<number>`COALESCE(SUM(${smsSends.chargeCents}), 0)` })
          .from(smsSends)
          .where(and(
            eq(smsSends.userId, userId),
            eq(smsSends.fundingMode, "prepaid"),
            gte(smsSends.createdAt, monthStart),
          ));
        priorMonthCents = Number(spend?.total ?? 0);
      }
      const decision = decidePrepaidSmsCharge({
        balanceCents: locked.balanceCents,
        priceCents,
        monthToDateCents: priorMonthCents,
        monthlyCapCents: locked.monthlyCapCents,
      });
      if (!decision.allowed) { refusal = decision.reason; return; }
      await tx.update(communicationWallets).set({
        balanceCents: sql`${communicationWallets.balanceCents} - ${priceCents}`,
        monthToDateCents: priorMonthCents + priceCents,
        smsMonthKey: monthKey,
        updatedAt: new Date(),
      }).where(eq(communicationWallets.userId, userId));
      reserved = true;
    });

    if (!reserved) {
      const cap = Number(wallet.monthlyCapCents ?? 0);
      const error = refusal === "monthly_cap"
        ? `Monthly prepaid communications cap reached ($${(cap / 100).toFixed(2)}). Wait for next month or raise the cap in Settings.`
        : refusal === "disabled"
          ? "Prepaid communications are turned off on this account. Add prepaid credit in Settings → Integrations → Twilio."
          : refusal === "wallet_missing"
            ? "Prepaid wallet not found. Open Settings → Integrations → Twilio and add credit first."
            : `Prepaid credit is too low for this message (${priceCents}¢ per SMS). Add credit in Settings → Integrations → Twilio.`;
      return { success: false, id: "", mode: "twilio", error, allowanceExceeded: true, ...overview };
    }

    const result = await sendSms(payload);
    if (!wasSmsAcceptedByConfiguredTwilio(result)) {
      // Twilio refused — return the reserved credit to the wallet.
      try {
        await db.update(communicationWallets).set({
          balanceCents: sql`${communicationWallets.balanceCents} + ${priceCents}`,
          monthToDateCents: sql`GREATEST(${communicationWallets.monthToDateCents} - ${priceCents}, 0)`,
          updatedAt: new Date(),
        }).where(eq(communicationWallets.userId, userId));
      } catch (refundError) {
        logger.exception(refundError, "[sms] Could not return reserved prepaid credit after a refused send");
      }
      return { ...result, allowanceExceeded: false, ...overview };
    }
    await db.insert(smsSends).values({ userId, kind, fundingMode: "prepaid", chargeCents: priceCents });
    return { ...result, allowanceExceeded: false, smsIncluded: overview.smsIncluded, smsUsed: overview.smsUsed + 1 };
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
