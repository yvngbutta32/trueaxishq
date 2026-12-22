/**
 * Daily Digest — fires at 8 AM UTC every day
 * Sends the owner a morning briefing: today's bookings, overdue invoices, follow-ups pending
 *
 * The core logic lives in `runDailyDigest()` so it can be invoked both by the
 * external cron endpoint (`/api/scheduled/dailyDigest`) and by the internal
 * hourly background scheduler. The HTTP handler keeps the cron-secret gate.
 */
import type { Request, Response } from "express";
import { timingSafeEqual } from "crypto";
import { getDb } from "./db";
import { logger } from "./logger";
import { bookings, invoices, invoicePayments, followUps, users } from "../drizzle/schema";
import { eq, and, sql } from "drizzle-orm";
import { notifyOwner } from "./_core/notification";
import { daysPastDueUtc, groupPaymentsByInvoice, invoiceAmountToCents, summarizeInvoicePayments, utcDateString } from "./invoicePayments";

export type DailyDigestSummary = {
  bookings: number;
  overdue: number;
  followUps: number;
};

function isAuthorizedDigestRequest(req: Request): boolean {
  const expected = process.env.DIGEST_CRON_SECRET;
  const provided = req.get("x-digest-cron-secret");
  if (!expected || !provided) return false;
  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(provided);
  return expectedBuffer.length === providedBuffer.length && timingSafeEqual(expectedBuffer, providedBuffer);
}

/**
 * Runs the daily digest and notifies the owner. Returns a summary.
 * Safe to call from the background scheduler; never throws (errors are logged).
 */
export async function runDailyDigest(): Promise<DailyDigestSummary | null> {
  const db = await getDb();
  if (!db) {
    logger.warn("[dailyDigest] DB unavailable — skipping");
    return null;
  }

  // Resolve the owner's userId so we only show their data.
  let ownerUserId: number | null = null;
  const [adminRow] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.role, "admin"))
    .limit(1);
  ownerUserId = adminRow?.id ?? null;
  if (!ownerUserId) {
    logger.warn("[dailyDigest] Could not resolve owner userId — digest will be empty");
  }

  const now = new Date();
  const dateStr = now.toLocaleDateString("en-US", {
    weekday: "long", month: "long", day: "numeric", timeZone: "UTC"
  });

  const todayStr = now.toISOString().slice(0, 10);

  const todayBookings = ownerUserId
    ? await db
        .select()
        .from(bookings)
        .where(
          and(
            eq(bookings.userId, ownerUserId),
            eq(bookings.date, todayStr),
            eq(bookings.status, "scheduled")
          )
        )
    : [];

  const overdueInvoices = ownerUserId
    ? await db
        .select()
        .from(invoices)
        .where(
          and(
            eq(invoices.userId, ownerUserId),
            eq(invoices.status, "overdue")
          )
        )
    : [];

  const sentPastDue = ownerUserId
    ? await db
        .select()
        .from(invoices)
        .where(
          and(
            eq(invoices.userId, ownerUserId),
            eq(invoices.status, "sent"),
            sql`${invoices.dueDate} != '' AND ${invoices.dueDate} < ${utcDateString(now)}`
          )
        )
    : [];

  const allOverdue = [...overdueInvoices, ...sentPastDue];
  const ownerPayments = ownerUserId
    ? await db.select({ invoiceId: invoicePayments.invoiceId, amountCents: invoicePayments.amountCents })
        .from(invoicePayments).where(eq(invoicePayments.userId, ownerUserId))
    : [];
  const overduePayments = groupPaymentsByInvoice(ownerPayments);

  const pendingFollowUps = ownerUserId
    ? await db
        .select()
        .from(followUps)
        .where(
          and(
            eq(followUps.userId, ownerUserId),
            eq(followUps.status, "draft")
          )
        )
    : [];

  const lines: string[] = [`📅 Good morning! Here's your TrueAxis HQ digest for ${dateStr}.`, ""];

  if (todayBookings.length === 0) {
    lines.push("📆 **Today's Sessions:** No sessions scheduled today.");
  } else {
    lines.push(`📆 **Today's Sessions (${todayBookings.length}):**`);
    for (const b of todayBookings) {
      lines.push(`  • ${b.time} — ${b.clientName} (${b.service || "Session"})`);
    }
  }

  lines.push("");

  if (allOverdue.length === 0) {
    lines.push("✅ **Overdue Invoices:** None — you're all caught up!");
  } else {
    const balanceOf = (inv: typeof allOverdue[number]) =>
      summarizeInvoicePayments(invoiceAmountToCents(inv.amount), overduePayments.get(inv.id) ?? []).balanceCents / 100;
    const totalOwed = allOverdue.reduce((sum, inv) => sum + balanceOf(inv), 0);
    lines.push(`🔴 **Overdue Invoices (${allOverdue.length}) — $${totalOwed.toFixed(2)} owed:**`);
    for (const inv of allOverdue.slice(0, 5)) {
      const daysOverdue = daysPastDueUtc(inv.dueDate, now);
      lines.push(`  • Invoice #${inv.invoiceNumber || inv.id} — $${balanceOf(inv).toFixed(2)} (${daysOverdue}d overdue)`);
    }
    if (allOverdue.length > 5) lines.push(`  • ...and ${allOverdue.length - 5} more`);
  }

  lines.push("");

  if (pendingFollowUps.length === 0) {
    lines.push("📋 **Pending Follow-Ups:** None.");
  } else {
    lines.push(`📋 **Pending Follow-Ups (${pendingFollowUps.length}):**`);
    for (const fu of pendingFollowUps.slice(0, 5)) {
      lines.push(`  • ${fu.subject || "Follow-up"} — ${fu.clientName}`);
    }
    if (pendingFollowUps.length > 5) lines.push(`  • ...and ${pendingFollowUps.length - 5} more`);
  }

  lines.push("");
  lines.push("Have a productive day! 🚀");

  const content = lines.join("\n");
  await notifyOwner({ title: `📅 Daily Digest — ${dateStr}`, content });

  return {
    bookings: todayBookings.length,
    overdue: allOverdue.length,
    followUps: pendingFollowUps.length,
  };
}

export async function dailyDigestHandler(req: Request, res: Response) {
  try {
    if (!isAuthorizedDigestRequest(req)) {
      return res.status(403).json({ error: "cron-only endpoint" });
    }
    const summary = await runDailyDigest();
    if (!summary) return res.status(503).json({ error: "DB unavailable" });
    return res.json({ ok: true, ...summary });
  } catch (err) {
    logger.exception(err, "[dailyDigest] error");
    return res.status(500).json({
      error: "Internal server error",
      timestamp: new Date().toISOString(),
    });
  }
}
