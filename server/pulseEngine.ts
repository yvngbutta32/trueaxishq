/**
 * Client Pulse Engine — AI Relationship Intelligence
 *
 * Computes a 0-100 health score for each client from real activity:
 *   - Days since last contact / booking / invoice (clamped at 0, never negative)
 *   - Invoice payment history and frequency
 *   - Revenue trajectory (last 30 days vs the prior 60 days)
 *   - Follow-up send rate
 *
 * Score bands:
 *   - HEALTHY       (75-100)
 *   - MAINTAIN      (50-74)
 *   - GOING_SILENT  (25-49)
 *   - CHURN_RISK    (0-24)
 *
 * Risk flags are derived from the bands plus stale-engagement rules:
 *   - churnRisk:   score < 25, or no contact for more than 60 days with a
 *                  payment history.
 *   - goingSilent: not churnRisk, and (score < 50, or no contact AND no
 *                  booking for more than 30 days each).
 *   - upsellReady: not churnRisk and not goingSilent, score >= 75, at least 3
 *                  paid invoices, contact within 30 days, and revenue in the
 *                  last 90 days.
 *   The flags are mutually exclusive.
 *
 * A client that never booked is capped at "going silent" by the score alone
 * (the no-booking penalty is -20 and the no-invoice penalty is -15), because a
 * lead that never converted is not a churned customer.
 *
 * Keep PULSE_BANDS in sync with the UI thresholds in
 * client/src/pages/ClientPulse.tsx, ClientsPanel.tsx, and OverviewPanel.tsx.
 */

import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { invokeLLM } from "./_core/llm";
import { getDb } from "./db";
import { logger } from "./logger";
import { bookings, clientPulse, clients, followUps, invoicePayments, invoices } from "../drizzle/schema";
import { withTimeout } from "./utils";

// ─── Types & constants ────────────────────────────────────────────────────────

export const PULSE_BANDS = {
  healthyMin: 75,
  maintainMin: 50,
  goingSilentMin: 25,
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;

export type PulseActionType = "re_engage" | "upsell" | "check_in" | "maintain";

export interface PulseSignals {
  daysSinceLastContact: number;
  daysSinceLastBooking: number;
  daysSinceLastInvoice: number;
  totalInvoicesPaid: number;
  totalBookings: number;
  revenueLastThirtyDays: number;
  revenueLastNinetyDays: number;
  /**
   * Share of this client's follow-ups that have been sent, 0-100. The app only
   * tracks follow-ups as "draft" or "sent", so this is a send rate, not a
   * client reply rate. Stored in the followUpResponseRate column.
   */
  followUpResponseRate: number;
  clientCreatedDaysAgo: number;
}

export interface PulseResult {
  healthScore: number;
  churnRisk: boolean;
  upsellReady: boolean;
  goingSilent: boolean;
  signals: PulseSignals;
  aiInsight: string;
  aiAction: string;
  aiActionType: PulseActionType;
}

export interface PulseRisks {
  churnRisk: boolean;
  upsellReady: boolean;
  goingSilent: boolean;
}

// ─── Pure helpers ─────────────────────────────────────────────────────────────

/** Non-negative finite number; anything else becomes 0. */
function nonNegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

/**
 * Whole 24-hour periods elapsed since `date`, clamped at 0.
 * A future date, a missing date, or an invalid date returns 0.
 */
export function daysSince(now: Date, date: Date | string | null | undefined): number {
  if (!date) return 0;
  const then = date instanceof Date ? date : new Date(date);
  const elapsed = now.getTime() - then.getTime();
  if (!Number.isFinite(elapsed)) return 0;
  return Math.max(0, Math.floor(elapsed / DAY_MS));
}

/**
 * Revenue momentum adjustment, -10 to +15.
 *
 * The last 30 days sit inside the last 90 days, so the last 30 days are
 * compared with one month of the earlier 60 days only. Including the last 30
 * days in the baseline would hide real growth and decline.
 *
 *   - no revenue at all                    → 0
 *   - revenue in the 90 days, none in 30   → -10 (declining)
 *   - revenue only in the last 30 days     → +8 (new revenue, not yet a trend)
 *   - last 30 days > 1.2× prior month avg  → +15 (growing)
 *   - last 30 days between 0.8× and 1.2×   → +8 (stable)
 *   - last 30 days < 0.8× prior month avg  → -10 (declining)
 */
export function computeMomentumAdjustment(revenueLastThirtyDays: number, revenueLastNinetyDays: number): number {
  const rev30 = nonNegative(revenueLastThirtyDays);
  const rev90 = nonNegative(revenueLastNinetyDays);
  if (rev30 <= 0) return rev90 > 0 ? -10 : 0;

  const priorSixtyDays = Math.max(0, rev90 - rev30);
  const priorMonthlyAvg = priorSixtyDays / 2;
  if (priorMonthlyAvg <= 0) return 8;
  if (rev30 > priorMonthlyAvg * 1.2) return 15;
  if (rev30 >= priorMonthlyAvg * 0.8) return 8;
  return -10;
}

export function actionTypeFor(risks: PulseRisks): PulseActionType {
  if (risks.churnRisk) return "re_engage";
  if (risks.upsellReady) return "upsell";
  if (risks.goingSilent) return "check_in";
  return "maintain";
}

// ─── Signal Collection ────────────────────────────────────────────────────────

/**
 * Collects the raw signals for one client owned by `userId`.
 * Returns null when the database is unavailable or the client does not exist
 * for this user (a missing client must never produce a fabricated pulse row).
 */
export async function collectSignals(
  userId: number,
  clientId: number,
  now: Date = new Date()
): Promise<PulseSignals | null> {
  const db = await getDb();
  if (!db) return null;

  const thirtyDaysAgo = new Date(now.getTime() - 30 * DAY_MS);
  const ninetyDaysAgo = new Date(now.getTime() - 90 * DAY_MS);

  // Get client record for createdAt and lastContactedAt
  const [client] = await db
    .select()
    .from(clients)
    .where(and(eq(clients.id, clientId), eq(clients.userId, userId)))
    .limit(1);

  if (!client) return null;

  const clientCreatedDaysAgo = daysSince(now, client.createdAt);

  // Days since last contact — falls back to client age when never contacted
  const daysSinceLastContact = client.lastContactedAt
    ? daysSince(now, client.lastContactedAt)
    : clientCreatedDaysAgo;

  // Most recent booking
  const [lastBooking] = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.userId, userId), eq(bookings.clientId, clientId)))
    .orderBy(desc(bookings.createdAt))
    .limit(1);

  const daysSinceLastBooking = lastBooking
    ? daysSince(now, lastBooking.createdAt)
    : clientCreatedDaysAgo;

  // Total bookings
  const [bookingCount] = await db
    .select({ count: sql<number>`count(*)` })
    .from(bookings)
    .where(and(eq(bookings.userId, userId), eq(bookings.clientId, clientId)));
  const totalBookings = Number(bookingCount?.count ?? 0);

  // Most recent invoice
  const [lastInvoice] = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.userId, userId), eq(invoices.clientId, clientId)))
    .orderBy(desc(invoices.createdAt))
    .limit(1);

  const daysSinceLastInvoice = lastInvoice
    ? daysSince(now, lastInvoice.createdAt)
    : clientCreatedDaysAgo;

  // Total paid invoices
  const [paidCount] = await db
    .select({ count: sql<number>`count(*)` })
    .from(invoices)
    .where(
      and(
        eq(invoices.userId, userId),
        eq(invoices.clientId, clientId),
        eq(invoices.status, "paid")
      )
    );
  const totalInvoicesPaid = Number(paidCount?.count ?? 0);

  // Revenue last 30 days comes from the payment ledger (partial payments,
  // refunds, and Stripe receipts), never from gross paid-invoice totals.
  const [rev30] = await db
    .select({ total: sql<string>`COALESCE(SUM(${invoicePayments.amountCents}), 0)` })
    .from(invoicePayments)
    .innerJoin(invoices, and(eq(invoicePayments.invoiceId, invoices.id), eq(invoices.userId, userId)))
    .where(
      and(
        eq(invoicePayments.userId, userId),
        eq(invoices.clientId, clientId),
        gte(invoicePayments.receivedAt, thirtyDaysAgo),
        lte(invoicePayments.receivedAt, now)
      )
    );
  const revenueLastThirtyDays = (Number(rev30?.total ?? 0) || 0) / 100;

  // Revenue last 90 days (same ledger and window rules as the 30-day sum)
  const [rev90] = await db
    .select({ total: sql<string>`COALESCE(SUM(${invoicePayments.amountCents}), 0)` })
    .from(invoicePayments)
    .innerJoin(invoices, and(eq(invoicePayments.invoiceId, invoices.id), eq(invoices.userId, userId)))
    .where(
      and(
        eq(invoicePayments.userId, userId),
        eq(invoices.clientId, clientId),
        gte(invoicePayments.receivedAt, ninetyDaysAgo),
        lte(invoicePayments.receivedAt, now)
      )
    );
  const revenueLastNinetyDays = (Number(rev90?.total ?? 0) || 0) / 100;

  // Follow-up send rate: sent vs total for this client (0-100)
  const [fuTotal] = await db
    .select({ count: sql<number>`count(*)` })
    .from(followUps)
    .where(and(eq(followUps.userId, userId), eq(followUps.clientId, clientId)));
  const [fuSent] = await db
    .select({ count: sql<number>`count(*)` })
    .from(followUps)
    .where(
      and(
        eq(followUps.userId, userId),
        eq(followUps.clientId, clientId),
        eq(followUps.status, "sent")
      )
    );
  const totalFu = Number(fuTotal?.count ?? 0);
  const sentFu = Number(fuSent?.count ?? 0);
  const followUpResponseRate = totalFu > 0 ? (sentFu / totalFu) * 100 : 0;

  return {
    daysSinceLastContact,
    daysSinceLastBooking,
    daysSinceLastInvoice,
    totalInvoicesPaid,
    totalBookings,
    revenueLastThirtyDays,
    revenueLastNinetyDays,
    followUpResponseRate,
    clientCreatedDaysAgo,
  };
}

// ─── Scoring Algorithm ────────────────────────────────────────────────────────

export function computeHealthScore(signals: PulseSignals): number {
  let score = 100;

  const sinceContact = Math.floor(nonNegative(signals.daysSinceLastContact));
  const sinceBooking = Math.floor(nonNegative(signals.daysSinceLastBooking));
  const sinceInvoice = Math.floor(nonNegative(signals.daysSinceLastInvoice));
  const totalPaid = Math.floor(nonNegative(signals.totalInvoicesPaid));
  const totalBookings = Math.floor(nonNegative(signals.totalBookings));
  const clientAge = Math.floor(nonNegative(signals.clientCreatedDaysAgo));

  // Days since last contact (max -40 points)
  if (sinceContact > 90) score -= 40;
  else if (sinceContact > 60) score -= 30;
  else if (sinceContact > 30) score -= 20;
  else if (sinceContact > 14) score -= 10;
  else if (sinceContact > 7) score -= 5;

  // Bookings (max -25 points)
  if (totalBookings === 0 && clientAge > 14) score -= 20;
  else if (sinceBooking > 90) score -= 25;
  else if (sinceBooking > 60) score -= 18;
  else if (sinceBooking > 30) score -= 10;
  else if (sinceBooking > 14) score -= 5;

  // Invoices (max -20 points)
  if (totalPaid === 0 && clientAge > 30) score -= 15;
  else if (sinceInvoice > 90) score -= 20;
  else if (sinceInvoice > 60) score -= 12;
  else if (sinceInvoice > 30) score -= 6;

  // Revenue momentum (-10 to +15 points)
  score += computeMomentumAdjustment(
    signals.revenueLastThirtyDays,
    signals.revenueLastNinetyDays
  );

  // Paid invoices (max +10 points)
  if (totalPaid >= 5) score += 10;
  else if (totalPaid >= 3) score += 6;
  else if (totalPaid >= 1) score += 3;

  return Math.max(0, Math.min(100, Math.round(score)));
}

// ─── Risk Classification ──────────────────────────────────────────────────────

export function classifyRisks(score: number, signals: PulseSignals): PulseRisks {
  const safeScore = Math.max(0, Math.min(100, Number.isFinite(score) ? score : 0));
  const sinceContact = nonNegative(signals.daysSinceLastContact);
  const sinceBooking = nonNegative(signals.daysSinceLastBooking);
  const totalPaid = nonNegative(signals.totalInvoicesPaid);
  const recentRevenue = nonNegative(signals.revenueLastNinetyDays);

  const churnRisk =
    safeScore < PULSE_BANDS.goingSilentMin ||
    (sinceContact > 60 && totalPaid > 0);

  const goingSilent =
    !churnRisk &&
    (safeScore < PULSE_BANDS.maintainMin ||
      (sinceContact > 30 && sinceBooking > 30));

  const upsellReady =
    !churnRisk &&
    !goingSilent &&
    safeScore >= PULSE_BANDS.healthyMin &&
    totalPaid >= 3 &&
    sinceContact <= 30 &&
    recentRevenue > 0;

  return { churnRisk, upsellReady, goingSilent };
}

// ─── AI Insight Generation ────────────────────────────────────────────────────

export function buildFallbackInsight(
  clientName: string,
  score: number,
  signals: PulseSignals,
  actionType: PulseActionType
): { insight: string; action: string } {
  const days = Math.max(0, Math.floor(nonNegative(signals.daysSinceLastContact)));
  const bookingDays = Math.max(0, Math.floor(nonNegative(signals.daysSinceLastBooking)));
  const paid = Math.max(0, Math.floor(nonNegative(signals.totalInvoicesPaid)));
  const revenueStopped =
    nonNegative(signals.revenueLastThirtyDays) === 0 &&
    nonNegative(signals.revenueLastNinetyDays) > 0;

  switch (actionType) {
    case "re_engage":
      return {
        insight:
          `${clientName}'s relationship health score is ${score}/100. There has been no contact for ${days} days` +
          `${revenueStopped ? " and no revenue in the last 30 days" : ""}.`,
        action: `Hi ${clientName}, I wanted to reach out personally — it's been a while since we last connected. I'd love to catch up and see how things are going. Would you be open to a quick 15-minute call this week?`,
      };
    case "upsell":
      return {
        insight: `${clientName} is one of your strongest clients right now, with a health score of ${score}/100 and ${paid} paid invoices.`,
        action: `Hi ${clientName}, I've really enjoyed working with you and I wanted to share something exciting — I'm now offering a monthly retainer package that gives you priority access and a dedicated block of my time each month. Based on our work together, I think it could be a great fit. Want to hear more?`,
      };
    case "check_in":
      return {
        insight:
          `${clientName}'s engagement is slowing down. The last contact was ${days} days ago and the last booking was ${bookingDays} days ago. ` +
          `A proactive check-in now could prevent them from going cold.`,
        action: `Hi ${clientName}, just checking in to see how everything is going on your end. I've been thinking about our last project and had a few ideas that might be helpful for you. Would love to reconnect when you have a moment!`,
      };
    default:
      return {
        insight: `${clientName} has a health score of ${score}/100. Keep up the regular touchpoints to maintain this momentum.`,
        action: `Hi ${clientName}, hope you're doing well! I wanted to share a quick update on some new services I've been offering that might be relevant to your goals. Let me know if you'd like to chat!`,
      };
  }
}

export async function generatePulseInsight(
  clientName: string,
  score: number,
  signals: PulseSignals,
  risks: PulseRisks
): Promise<{ insight: string; action: string; actionType: PulseActionType }> {
  const actionType = actionTypeFor(risks);
  const fallback = buildFallbackInsight(clientName, score, signals, actionType);

  try {
    const statusText =
      actionType === "re_engage"
        ? "CHURN RISK - needs urgent re-engagement"
        : actionType === "upsell"
        ? "UPSELL READY - strong relationship, good time to pitch retainer"
        : actionType === "check_in"
        ? "GOING SILENT - engagement dropping, proactive check-in needed"
        : "MAINTAIN - relationship is stable, keep regular touchpoints";

    const prompt = `You are a relationship intelligence assistant for a freelancer. Analyze this client relationship and provide:
1. A 1-2 sentence insight about the relationship status
2. A personalized, warm outreach message the freelancer can send

Client: ${clientName}
Health Score: ${score}/100
Days since last contact: ${signals.daysSinceLastContact}
Days since last booking: ${signals.daysSinceLastBooking}
Total paid invoices: ${signals.totalInvoicesPaid}
Total bookings: ${signals.totalBookings}
Revenue last 30 days: $${nonNegative(signals.revenueLastThirtyDays).toFixed(2)}
Revenue last 90 days: $${nonNegative(signals.revenueLastNinetyDays).toFixed(2)}
Status: ${statusText}

Respond in JSON format:
{
  "insight": "1-2 sentence relationship insight",
  "action": "personalized outreach message (2-3 sentences, warm and professional)"
}`;

    const response = await withTimeout(
      invokeLLM({
        messages: [
          { role: "system", content: "You are a freelancer relationship intelligence assistant. Always respond with valid JSON." },
          { role: "user", content: prompt },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "pulse_insight",
            strict: true,
            schema: {
              type: "object",
              properties: {
                insight: { type: "string" },
                action: { type: "string" },
              },
              required: ["insight", "action"],
              additionalProperties: false,
            },
          },
        },
      }),
      25000
    );

    const rawContent = response.choices?.[0]?.message?.content;
    const content = typeof rawContent === "string" ? rawContent : null;
    if (content) {
      const parsed = JSON.parse(content) as { insight?: unknown; action?: unknown };
      const insight = typeof parsed.insight === "string" && parsed.insight.trim() ? parsed.insight : fallback.insight;
      const action = typeof parsed.action === "string" && parsed.action.trim() ? parsed.action : fallback.action;
      return { insight, action, actionType };
    }
  } catch {
    // Fall through to the deterministic fallback
  }

  return { insight: fallback.insight, action: fallback.action, actionType };
}

// ─── Main Compute Function ────────────────────────────────────────────────────

// Coalesces concurrent computes for the same client so a double click (or
// computeAll racing computeOne) makes one LLM call and one database write.
const inFlightPulses = new Map<string, Promise<PulseResult | null>>();

export function computeClientPulse(
  userId: number,
  clientId: number,
  clientName: string
): Promise<PulseResult | null> {
  const key = `${userId}:${clientId}`;
  const running = inFlightPulses.get(key);
  if (running) return running;

  const task = runComputeClientPulse(userId, clientId, clientName).finally(() => {
    if (inFlightPulses.get(key) === task) inFlightPulses.delete(key);
  });
  inFlightPulses.set(key, task);
  return task;
}

async function runComputeClientPulse(
  userId: number,
  clientId: number,
  clientName: string
): Promise<PulseResult | null> {
  try {
    const db = await getDb();
    if (!db) return null;

    const signals = await collectSignals(userId, clientId);
    if (!signals) return null;

    const healthScore = computeHealthScore(signals);
    const risks = classifyRisks(healthScore, signals);
    const { insight, action, actionType } = await generatePulseInsight(
      clientName,
      healthScore,
      signals,
      risks
    );

    const pulseData = {
      userId,
      clientId,
      healthScore,
      churnRisk: risks.churnRisk,
      upsellReady: risks.upsellReady,
      goingSilent: risks.goingSilent,
      daysSinceLastContact: signals.daysSinceLastContact,
      daysSinceLastBooking: signals.daysSinceLastBooking,
      daysSinceLastInvoice: signals.daysSinceLastInvoice,
      totalInvoicesPaid: signals.totalInvoicesPaid,
      totalBookings: signals.totalBookings,
      followUpResponseRate: signals.followUpResponseRate.toFixed(2),
      revenueLastThirtyDays: signals.revenueLastThirtyDays.toFixed(2),
      revenueLastNinetyDays: signals.revenueLastNinetyDays.toFixed(2),
      aiInsight: insight,
      aiAction: action,
      aiActionType: actionType,
      lastComputedAt: new Date(),
    };

    // One row per (userId, clientId): the unique index makes this upsert
    // atomic, so concurrent runs cannot insert duplicate pulse rows.
    await db
      .insert(clientPulse)
      .values(pulseData)
      .onDuplicateKeyUpdate({ set: pulseData });

    return {
      healthScore,
      churnRisk: risks.churnRisk,
      upsellReady: risks.upsellReady,
      goingSilent: risks.goingSilent,
      signals,
      aiInsight: insight,
      aiAction: action,
      aiActionType: actionType,
    };
  } catch (err) {
    logger.exception(err, "[PulseEngine] Error computing pulse for client", { clientId });
    return null;
  }
}

// ─── Batch Compute (all clients for a user) ───────────────────────────────────

const inFlightBatches = new Map<number, Promise<void>>();

/** Recomputes every active client for one user. A second call while a batch is
 *  still running returns the same promise instead of starting a parallel run. */
export function computeAllClientPulses(userId: number): Promise<void> {
  const running = inFlightBatches.get(userId);
  if (running) return running;

  const task = runComputeAllClientPulses(userId).finally(() => {
    if (inFlightBatches.get(userId) === task) inFlightBatches.delete(userId);
  });
  inFlightBatches.set(userId, task);
  return task;
}

async function runComputeAllClientPulses(userId: number): Promise<void> {
  try {
    const db = await getDb();
    if (!db) return;

    const userClients = await db
      .select({ id: clients.id, name: clients.name })
      .from(clients)
      .where(and(eq(clients.userId, userId), eq(clients.status, "active")));

    // Sequential: one LLM request at a time per user. Each client is isolated
    // by computeClientPulse's try/catch, so one failure does not stop the batch.
    for (const client of userClients) {
      await computeClientPulse(userId, client.id, client.name ?? "Client");
    }
  } catch (err) {
    logger.exception(err, "[PulseEngine] Batch compute error for user", { userId });
  }
}
