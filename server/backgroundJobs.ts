/**
 * Background Jobs — runs on server startup, fires every hour
 * 1. Recurring invoice auto-generation
 * 2. Overdue invoice auto-detection
 * 3. Follow-up reminder auto-scheduling
 * 4. Follow-up rules auto-send (new)
 * 5. Monthly business report email (new, runs on 1st of month)
 * All jobs are idempotent and safe to run repeatedly.
 */
import { eq, and, gte, lte, sql, notExists } from "drizzle-orm";
import { logger, captureException } from "./logger";
import { sendReviewRequest, validateReviewSiteUrl } from "./_core/reviewRequests";
import { getDb, resetDbConnection } from "./db";
import {
  invoices,
  recurringInvoices,
  recurringServicePlans,
  notifications,
  followUps,
  followUpRules,
  users,
  clients,
  bookings,
  jobRunGuards,
  jobs,
  reviewSettings,
  reviewRequests,
  workflowWebhooks,
} from "../drizzle/schema";
import { sendSms, normalizePhoneToE164 } from "./_core/sms";
import { sendMeteredSms } from "./_core/smsMeter";
import { runScheduledCampaigns } from "./campaignSender";
import { runDailyDigest } from "./digestHandler";
import { processDueStripeEvents } from "./stripeWebhook";
import { generateNextServiceVisit } from "./recurringServiceVisitGenerator";
import { deliverWorkflowWebhookEvent, processDueWorkflowWebhookDeliveries } from "./workflowWebhookDelivery";
import { sendEmail, invoiceReminderEmail, followUpEmail, monthlyReportEmail, bookingReminderEmail, postSessionCheckInEmail, wasAcceptedByConfiguredSmtp } from "./_core/email";
import { getRecurringInvoiceDeliveryOutcome } from "./recurringInvoiceDeliveryOutcome";
import { processDueAutomations } from "./automationEngine";
import { runAllGoogleCalendarSyncs } from "./googleCalendarSync";
import { randomBytes } from "node:crypto";

// ─── Invoice number generator ─────────────────────────────────────────────────
function generateInvoiceNumber(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const suffix = randomBytes(5).toString("hex").toUpperCase();
  return `INV-${year}${month}-${suffix}`;
}

// ─── Next due date calculator ─────────────────────────────────────────────────
function nextDueDate(
  from: Date,
  frequency: "weekly" | "biweekly" | "monthly" | "quarterly" | "yearly"
): Date {
  const d = new Date(from);
  const clampMonthAdd = (months: number) => {
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + months);
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, lastDay));
  };
  switch (frequency) {
    case "weekly":
      d.setDate(d.getDate() + 7);
      break;
    case "biweekly":
      d.setDate(d.getDate() + 14);
      break;
    case "monthly":
      clampMonthAdd(1);
      break;
    case "quarterly":
      clampMonthAdd(3);
      break;
    case "yearly": {
      const day = d.getDate();
      d.setDate(1);
      d.setFullYear(d.getFullYear() + 1);
      const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      d.setDate(Math.min(day, lastDay));
      break;
    }
  }
  return d;
}

// ─── Job: Generate recurring invoices ────────────────────────────────────────
async function runRecurringInvoices() {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const db = await getDb();
      if (!db) return;

      const now = new Date();
      const due = await db
        .select()
        .from(recurringInvoices)
        .where(
          and(
            eq(recurringInvoices.active, true),
            lte(recurringInvoices.nextDueAt, now)
          )
        );

      for (const rec of due) {
        try {
          const invoiceNumber = generateInvoiceNumber();
          const dueAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
          const dueDateStr = dueAt.toISOString().split("T")[0];
          const newNextDue = nextDueDate(rec.nextDueAt, rec.frequency);
          // Claim the schedule and create the invoice in one transaction. The
          // conditional update on the old due date stops two workers (or a
          // retry after a crash) from creating the same invoice twice.
          const created = await db.transaction(async (tx) => {
            const claim = await tx.update(recurringInvoices)
              .set({ nextDueAt: newNextDue })
              .where(and(
                eq(recurringInvoices.id, rec.id),
                eq(recurringInvoices.active, true),
                eq(recurringInvoices.nextDueAt, rec.nextDueAt),
              ));
            if (!claim[0]?.affectedRows) return null;
            const [result] = await tx.insert(invoices).values({
              userId: rec.userId,
              clientId: rec.clientId ?? null,
              invoiceNumber,
              clientName: rec.clientName,
              clientEmail: rec.clientEmail ?? null,
              service: rec.description ?? "Recurring Service",
              amount: rec.amount,
              status: "draft",
              dueDate: dueDateStr,
              notes: `Auto-generated recurring invoice (${rec.frequency})`,
            });
            const insertedId = Number((result as any).insertId);
            await tx.update(recurringInvoices)
              .set({ lastInvoiceId: insertedId })
              .where(eq(recurringInvoices.id, rec.id));
            return { invoiceId: insertedId };
          });
          if (!created) continue;
          const invoiceId = created.invoiceId;

          let emailResult = null;
          if (rec.clientEmail) {
            emailResult = await sendEmail({
              to: rec.clientEmail,
              subject: `Invoice ${invoiceNumber} from TrueAxis HQ`,
              html: invoiceReminderEmail({
                clientName: rec.clientName,
                invoiceNumber,
                amount: rec.amount,
                dueDate: dueAt.toLocaleDateString(),
              }),
            });
          }

          const deliveryOutcome = getRecurringInvoiceDeliveryOutcome({ hasClientEmail: Boolean(rec.clientEmail), emailResult });
          if (deliveryOutcome.invoiceStatus === "sent") {
            await db.update(invoices)
              .set({ status: "sent" })
              .where(and(eq(invoices.id, Number(invoiceId)), eq(invoices.userId, rec.userId)));
          }
          await db.insert(notifications).values({
            userId: rec.userId,
            title: "Recurring Invoice Generated",
            body: `Invoice ${invoiceNumber} for ${rec.clientName} ($${rec.amount}) ${deliveryOutcome.ownerNotice}`,
            type: emailResult?.success && emailResult.mode === "smtp" ? "success" : "info",
            link: "/dashboard",
          });

          // Recurring invoice generated successfully
        } catch (err) {
          logger.exception(err, "Failed to generate recurring invoice", { invoiceId: rec.id }); captureException(err, { job: "recurringInvoices" });
        }
      }
      return;
    } catch (err: any) {
      const isTransient = err?.code === "ECONNRESET" || err?.code === "ETIMEDOUT" || err?.code === "ECONNREFUSED";
      logger.exception(err, "runRecurringInvoices error", { attempt, code: err?.code, message: err?.message }); captureException(err, { job: "recurringInvoices" });
      if (isTransient && attempt < 2) {
        resetDbConnection();
        await new Promise((r) => setTimeout(r, 500));
      } else {
        return;
      }
    }
  }
}

// ─── Job: Auto-detect overdue invoices ───────────────────────────────────────
async function runOverdueDetection() {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const db = await getDb();
      if (!db) return;

      const todayStr = new Date().toISOString().split("T")[0];
      const [flipping] = await db.execute(
        sql`SELECT id, userId, invoiceNumber, amount, clientName, dueDate FROM invoices WHERE status = 'sent' AND dueDate IS NOT NULL AND dueDate != '' AND dueDate < ${todayStr}`
      );
      // Flip each invoice with a conditional update and fire the overdue webhook
      // only when this worker actually won the status change. Parallel workers
      // can select the same rows, but only one update affects each invoice.
      const dueRows = (Array.isArray(flipping) ? flipping : []) as Array<{ id: number; userId: number; invoiceNumber: string | null; amount: string | number | null; clientName: string | null; dueDate: string | null }>;
      let flippedCount = 0;
      for (const row of dueRows) {
        try {
          const flip = await db.update(invoices).set({ status: "overdue" }).where(and(
            eq(invoices.id, row.id),
            eq(invoices.status, "sent"),
            sql`${invoices.dueDate} IS NOT NULL AND ${invoices.dueDate} != '' AND ${invoices.dueDate} < ${todayStr}`,
          ));
          if (!flip[0]?.affectedRows) continue;
          flippedCount++;
          await deliverWorkflowWebhookEvent(db, row.userId, "app.invoice.overdue", { invoiceId: row.id, invoiceNumber: row.invoiceNumber, amount: row.amount === null ? null : Number(row.amount), clientName: row.clientName, dueDate: row.dueDate });
        } catch { /* webhook failures never block the overdue sweep */ }
      }

      logger.info(`[Jobs] Overdue detection complete for ${todayStr}${flippedCount ? ` (${flippedCount} newly overdue)` : ""}`);
      return;
    } catch (err: any) {
      const isTransient = err?.code === "ECONNRESET" || err?.code === "ETIMEDOUT" || err?.code === "ECONNREFUSED";
      logger.error(`[Jobs] runOverdueDetection error (attempt ${attempt}/2):`, { code: err?.code, message: err?.message });
      if (isTransient && attempt < 2) {
        resetDbConnection();
        await new Promise((r) => setTimeout(r, 500));
      } else {
        return;
      }
    }
  }
}

// ─── Job: Notify users of draft follow-ups older than 7 days ─────────────────
async function runFollowUpReminders() {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const db = await getDb();
      if (!db) return;

      const sevenDaysAgoStr = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
        .toISOString()
        .replace("T", " ")
        .split(".")[0];

      const stale = await db.execute(
        sql`SELECT id, userId, clientName FROM followUps WHERE status = 'draft' AND createdAt <= ${sevenDaysAgoStr} LIMIT 20`
      ) as any;

      const rows: Array<{ id: number; userId: number; clientName: string }> =
        Array.isArray(stale) ? stale[0] ?? [] : stale?.rows ?? [];

      for (const fu of rows) {
        try {
          const existing = await db.execute(
            sql`SELECT id FROM notifications WHERE userId = ${fu.userId} AND body LIKE ${`%${fu.clientName}%`} AND createdAt > DATE_SUB(NOW(), INTERVAL 1 DAY) LIMIT 1`
          ) as any;
          const existingRows = Array.isArray(existing) ? existing[0] ?? [] : existing?.rows ?? [];
          if (existingRows.length > 0) continue;

          await db.insert(notifications).values({
            userId: fu.userId,
            title: `Unsent Follow-up: ${fu.clientName}`,
            body: `You have a draft follow-up for ${fu.clientName} that hasn't been sent yet. Head to Follow-ups to review it.`,
            type: "info",
            link: "/dashboard",
          });

          logger.info('[Jobs] Reminded user about stale follow-up');
        } catch (err) {
          logger.exception(err, `[Jobs] Failed to notify stale follow-up ${fu.id}:`);
        }
      }
      return;
    } catch (err: any) {
      const isTransient = err?.code === "ECONNRESET" || err?.code === "ETIMEDOUT" || err?.code === "ECONNREFUSED";
      logger.error(`[Jobs] runFollowUpReminders error (attempt ${attempt}/2):`, { code: err?.code, message: err?.message });
      if (isTransient && attempt < 2) {
        resetDbConnection();
        await new Promise((r) => setTimeout(r, 500));
      } else {
        return;
      }
    }
  }
}

// ─── Job: Auto-send follow-up rules ──────────────────────────────────────────
// Checks all active follow-up rules and sends emails to clients who haven't
// booked in `triggerDays` days and haven't already received this rule's email.
async function runFollowUpRules() {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const db = await getDb();
      if (!db) return;

      // Get all active rules
      const rules = await db.select().from(followUpRules).where(eq(followUpRules.active, true));

      for (const rule of rules) {
        try {
          const triggerDays = Math.min(Math.max(Math.trunc(rule.triggerDays), 1), 3650);
          const cutoffDate = new Date(Date.now() - triggerDays * 24 * 60 * 60 * 1000);
          const cutoffStr = cutoffDate.toISOString().replace("T", " ").split(".")[0];

          // Find clients for this user who haven't booked since cutoff
          // and haven't received this rule's email in the last triggerDays days
          const eligibleClients = await db.execute(
            sql`
              SELECT c.id, c.name, c.email
              FROM clients c
              WHERE c.userId = ${rule.userId}
                AND c.email IS NOT NULL
                AND c.email != ''
                AND (
                  COALESCE(
                    (SELECT MAX(b.createdAt) FROM bookings b
                     WHERE b.clientId = c.id AND b.userId = c.userId),
                    '2000-01-01 00:00:00'
                  )
                ) < ${cutoffStr}
                AND NOT EXISTS (
                  SELECT 1 FROM followUps fu
                  WHERE fu.clientId = c.id
                    AND fu.userId = ${rule.userId}
                    AND fu.subject = ${rule.emailSubject}
                    AND fu.createdAt > DATE_SUB(NOW(), INTERVAL ${sql.raw(String(triggerDays))} DAY)
                )
              LIMIT 10
            `
          ) as any;

          const clientRows: Array<{ id: number; name: string; email: string }> =
            Array.isArray(eligibleClients) ? eligibleClients[0] ?? [] : eligibleClients?.rows ?? [];

          for (const client of clientRows) {
            try {
              // Get user info for email sender name
              const [user] = await db.select({ name: users.name, businessName: users.businessName })
                .from(users).where(eq(users.id, rule.userId)).limit(1);
              const senderName = user?.businessName || user?.name || "Your service provider";

              // Personalize email body
              const personalizedBody = rule.emailBody
                .replace(/\{clientName\}/g, client.name)
                .replace(/\{name\}/g, client.name)
                .replace(/\{senderName\}/g, senderName);

              // Save as draft first — only mark sent after email succeeds
              const fuInsertResult = await db.insert(followUps).values({
                userId: rule.userId,
                clientId: client.id,
                clientName: client.name,
                clientEmail: client.email,
                subject: rule.emailSubject,
                body: personalizedBody,
                status: "draft",
              });
              // MySQL returns ResultSetHeader; handle both array and direct forms
              const fuId = (fuInsertResult as any)?.insertId
                ?? (Array.isArray(fuInsertResult) ? (fuInsertResult[0] as any)?.insertId : null);

              const emailResult = await sendEmail({
                to: client.email,
                subject: rule.emailSubject,
                html: followUpEmail({
                  clientName: client.name,
                  subject: rule.emailSubject,
                  body: personalizedBody,
                }),
              });

              // A console fallback or SMTP failure leaves the owner-created draft unchanged.
              if (fuId && wasAcceptedByConfiguredSmtp(emailResult)) {
                await db.update(followUps).set({ status: "sent", sentAt: new Date() })
                  .where(eq(followUps.id, fuId));
              }

              logger.info(`[Jobs] Auto follow-up rule ${wasAcceptedByConfiguredSmtp(emailResult) ? "accepted by configured SMTP" : "retained as draft without SMTP acceptance"} for user ${rule.userId}`);
            } catch (err) {
              logger.exception(err, `[Jobs] Failed to send follow-up rule to client ${client.id}:`);
            }
          }

          // Update lastRunAt
          await db.update(followUpRules)
            .set({ lastRunAt: new Date() })
            .where(eq(followUpRules.id, rule.id));

        } catch (err) {
          logger.exception(err, `[Jobs] Failed to process follow-up rule ${rule.id}:`);
        }
      }
      return;
    } catch (err: any) {
      const isTransient = err?.code === "ECONNRESET" || err?.code === "ETIMEDOUT" || err?.code === "ECONNREFUSED";
      logger.error(`[Jobs] runFollowUpRules error (attempt ${attempt}/2):`, { code: err?.code, message: err?.message });
      if (isTransient && attempt < 2) {
        resetDbConnection();
        await new Promise((r) => setTimeout(r, 500));
      } else {
        return;
      }
    }
  }
}

// ─── Job: Monthly business report email (runs on 1st of month) ───────────────
async function runMonthlyReport() {
  const now = new Date();
  // Only run on the 1st of the month (check within the hourly window)
  if (now.getUTCDate() !== 1) return;

  // Prevent sending more than once per month — use DB so server restarts don't re-send
  const monthKey = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  try {
    const guardDb = await getDb();
    if (!guardDb) return;
    const jobKey = `monthly_report:${monthKey}`;
    const [sentCheck] = await guardDb.select({ jobKey: jobRunGuards.jobKey })
      .from(jobRunGuards)
      .where(eq(jobRunGuards.jobKey, jobKey))
      .limit(1);
    if (sentCheck) {
      logger.info(`[Jobs] Monthly report already sent for ${monthKey} — skipping`);
      return;
    }
    // Insert before sending. The primary key protects against concurrent workers.
    try {
      await guardDb.insert(jobRunGuards).values({ jobKey });
    } catch {
      logger.info(`[Jobs] Monthly report guard already claimed for ${monthKey} — skipping`);
      return;
    }
  } catch (error) {
    logger.exception(error, "[Jobs] Could not establish the monthly report guard; skipping to prevent duplicate sends:");
    return;
  }

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const db = await getDb();
      if (!db) return;

      // Get all users who have monthly reports enabled
      const allUsers = await db.execute(
        sql`SELECT id, name, email, businessName FROM users WHERE monthlyReportEnabled = 1 AND email IS NOT NULL AND email != ''`
      ) as any;

      const userRows: Array<{ id: number; name: string; email: string; businessName: string | null }> =
        Array.isArray(allUsers) ? allUsers[0] ?? [] : allUsers?.rows ?? [];

      const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
      const monthLabel = lastMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
      const lastMonthStartStr = lastMonth.toISOString().replace("T", " ").split(".")[0];
      const lastMonthEndStr = lastMonthEnd.toISOString().replace("T", " ").split(".")[0];

      for (const user of userRows) {
        try {
          // Revenue from paid invoices last month
          const revenueResult = await db.execute(
            sql`SELECT COALESCE(SUM(amountCents), 0) as total FROM invoicePayments WHERE userId = ${user.id} AND receivedAt BETWEEN ${lastMonthStartStr} AND ${lastMonthEndStr}`
          ) as any;
          const revenueRows = Array.isArray(revenueResult) ? revenueResult[0] ?? [] : revenueResult?.rows ?? [];
          // Ledger cents -> dollars; refunds are negative rows and subtract.
          const totalRevenue = (Number(revenueRows[0]?.total ?? 0) / 100).toFixed(2);

          // New clients last month
          const newClientsResult = await db.execute(
            sql`SELECT COUNT(*) as count FROM clients WHERE userId = ${user.id} AND createdAt BETWEEN ${lastMonthStartStr} AND ${lastMonthEndStr}`
          ) as any;
          const newClientsRows = Array.isArray(newClientsResult) ? newClientsResult[0] ?? [] : newClientsResult?.rows ?? [];
          const newClients = Number(newClientsRows[0]?.count ?? 0);

          // Invoices paid last month
          const paidResult = await db.execute(
            sql`SELECT COUNT(*) as count FROM invoices WHERE userId = ${user.id} AND status = 'paid' AND paidAt BETWEEN ${lastMonthStartStr} AND ${lastMonthEndStr}`
          ) as any;
          const paidRows = Array.isArray(paidResult) ? paidResult[0] ?? [] : paidResult?.rows ?? [];
          const invoicesPaid = Number(paidRows[0]?.count ?? 0);

          // Outstanding invoices
          const outstandingResult = await db.execute(
            sql`SELECT COUNT(*) as count FROM invoices WHERE userId = ${user.id} AND status IN ('sent', 'overdue')`
          ) as any;
          const outstandingRows = Array.isArray(outstandingResult) ? outstandingResult[0] ?? [] : outstandingResult?.rows ?? [];
          const invoicesOutstanding = Number(outstandingRows[0]?.count ?? 0);

          // Total bookings last month
          const bookingsResult = await db.execute(
            sql`SELECT COUNT(*) as count FROM bookings WHERE userId = ${user.id} AND createdAt BETWEEN ${lastMonthStartStr} AND ${lastMonthEndStr}`
          ) as any;
          const bookingsRows = Array.isArray(bookingsResult) ? bookingsResult[0] ?? [] : bookingsResult?.rows ?? [];
          const totalBookings = Number(bookingsRows[0]?.count ?? 0);

          const displayName = user.businessName || user.name || "there";

          const emailResult = await sendEmail({
            to: user.email,
            subject: `Your ${monthLabel} Business Report — TrueAxis HQ`,
            html: monthlyReportEmail({
              name: displayName,
              month: monthLabel,
              totalRevenue: `$${totalRevenue}`,
              newClients,
              invoicesPaid,
              invoicesOutstanding,
              aiInsight: `You completed ${totalBookings} booking${totalBookings !== 1 ? "s" : ""} this month.`,
              dashboardUrl: process.env.SITE_ORIGIN || process.env.VITE_SITE_URL || "https://trueaxishq.com",
            }),
          });

          logger.info(`[Jobs] Monthly report ${wasAcceptedByConfiguredSmtp(emailResult) ? "accepted by configured SMTP" : "not marked sent without SMTP acceptance"} for ${monthLabel}`);
        } catch (err) {
          logger.exception(err, `[Jobs] Failed to send monthly report to user ${user.id}:`);
        }
      }
      return;
    } catch (err: any) {
      const isTransient = err?.code === "ECONNRESET" || err?.code === "ETIMEDOUT" || err?.code === "ECONNREFUSED";
      logger.error(`[Jobs] runMonthlyReport error (attempt ${attempt}/2):`, { code: err?.code, message: err?.message });
      if (isTransient && attempt < 2) {
        resetDbConnection();
        await new Promise((r) => setTimeout(r, 500));
      } else {
        return;
      }
    }
  }
}

// ─── Main scheduler ───────────────────────────────────────────────────────────
// ─── Job: 24-hour booking reminders ─────────────────────────────────────────
async function runBookingReminders() {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const db = await getDb();
      if (!db) return;

      // Find bookings scheduled for tomorrow (within a 25-hour window to be safe)
      const now = new Date();
      const tomorrowStart = new Date(now.getTime() + 23 * 60 * 60 * 1000);
      const tomorrowEnd = new Date(now.getTime() + 25 * 60 * 60 * 1000);
      const startStr = tomorrowStart.toISOString().split("T")[0];
      const endStr = tomorrowEnd.toISOString().split("T")[0];

      const upcoming = await db.execute(
        sql`SELECT b.id, b.clientName, b.clientEmail, b.service, b.date, b.time, b.userId,
                   b.clientPhone, c.phone AS clientRecordPhone, c.smsOptIn,
                   u.name as ownerName, u.businessName, u.bookingUsername
            FROM bookings b
            JOIN users u ON u.id = b.userId
            LEFT JOIN clients c ON c.id = b.clientId
            WHERE b.status = 'scheduled'
              AND b.reminderSentAt IS NULL
              AND b.date >= ${startStr} AND b.date <= ${endStr}
              AND (
                (b.clientEmail IS NOT NULL AND b.clientEmail != '')
                OR (c.smsOptIn = 1 AND COALESCE(c.phone, b.clientPhone) IS NOT NULL AND COALESCE(c.phone, b.clientPhone) != '')
              )
            LIMIT 50`
      ) as any;

      const rows: any[] = Array.isArray(upcoming) ? upcoming[0] ?? [] : upcoming?.rows ?? [];

      for (const booking of rows) {
        try {
          const freelancerName = booking.businessName || booking.ownerName || "Your service provider";
          const siteOrigin = process.env.SITE_ORIGIN || process.env.VITE_SITE_URL || "https://trueaxishq.com";
          const bookingUrl = booking.bookingUsername ? `${siteOrigin}/book/${booking.bookingUsername}` : siteOrigin;

          let emailAccepted = false;
          if (booking.clientEmail) {
            const emailResult = await sendEmail({
              to: booking.clientEmail,
              subject: `Reminder: Your session is tomorrow — ${booking.service || "Appointment"}`,
              html: bookingReminderEmail({
                clientName: booking.clientName,
                serviceName: booking.service || "Your session",
                date: booking.date,
                time: booking.time,
                freelancerName,
              }),
            });
            emailAccepted = wasAcceptedByConfiguredSmtp(emailResult);
            if (wasAcceptedByConfiguredSmtp(emailResult)) {
              await db.update(bookings)
                .set({ reminderSentAt: new Date() })
                .where(eq(bookings.id, booking.id));
            }
            logger.info(`[Jobs] Booking reminder ${emailAccepted ? "accepted by configured SMTP" : "not marked sent without SMTP acceptance"} for booking ${booking.id}`);
          } else {
            logger.info(`[Jobs] Booking reminder email skipped (no email address) for booking ${booking.id}`);
          }

          // SMS reminder — only for clients with an explicit opt-in on record (TCPA).
          const smsTarget = normalizePhoneToE164(booking.clientRecordPhone || booking.clientPhone);
          if (booking.smsOptIn === 1 && smsTarget) {
            const smsResult = await sendMeteredSms(db, booking.userId, {
              to: smsTarget,
              body: `${freelancerName}: Reminder — ${booking.service || "your session"} is tomorrow, ${booking.date} at ${booking.time}. Reply STOP to opt out.`,
            }, "reminder");
            logger.info(`[Jobs] Booking reminder SMS ${smsResult.success ? "sent" : `failed (${smsResult.error})`} for booking ${booking.id}`);
            // Stamp delivery after a successful SMS so the hourly sweep does not
            // send the same reminder again when email is not configured.
            if (smsResult.success && !emailAccepted) {
              await db.update(bookings)
                .set({ reminderSentAt: new Date() })
                .where(eq(bookings.id, booking.id));
            }
          }
        } catch (err) {
          logger.exception(err, `[Jobs] Failed to send reminder for booking ${booking.id}:`);
        }
      }
      return;
    } catch (err: any) {
      const isTransient = err?.code === "ECONNRESET" || err?.code === "ETIMEDOUT" || err?.code === "ECONNREFUSED";
      logger.error(`[Jobs] runBookingReminders error (attempt ${attempt}/2):`, { code: err?.code, message: err?.message });
      if (isTransient && attempt < 2) {
        resetDbConnection();
        await new Promise((r) => setTimeout(r, 500));
      } else {
        return;
      }
    }
  }
}

// ─── Job: 48-hour post-session check-in ──────────────────────────────────────
async function runPostSessionCheckIns() {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const db = await getDb();
      if (!db) return;

      // Find bookings that were 2 days ago (48 ± 1 hour window)
      const now = new Date();
      const twoDaysAgoStart = new Date(now.getTime() - 49 * 60 * 60 * 1000);
      const twoDaysAgoEnd = new Date(now.getTime() - 47 * 60 * 60 * 1000);
      const startStr = twoDaysAgoStart.toISOString().split("T")[0];
      const endStr = twoDaysAgoEnd.toISOString().split("T")[0];

      const completed = await db.execute(
        sql`SELECT b.id, b.clientName, b.clientEmail, b.service, b.userId,
                   b.clientPhone, c.phone AS clientRecordPhone, c.smsOptIn,
                   u.name as ownerName, u.businessName, u.bookingUsername
            FROM bookings b
            JOIN users u ON u.id = b.userId
            LEFT JOIN clients c ON c.id = b.clientId
            WHERE b.status IN ('completed', 'scheduled')
              AND b.checkInSentAt IS NULL
              AND b.date >= ${startStr} AND b.date <= ${endStr}
              AND (
                (b.clientEmail IS NOT NULL AND b.clientEmail != '')
                OR (c.smsOptIn = 1 AND COALESCE(c.phone, b.clientPhone) IS NOT NULL AND COALESCE(c.phone, b.clientPhone) != '')
              )
            LIMIT 50`
      ) as any;

      const rows: any[] = Array.isArray(completed) ? completed[0] ?? [] : completed?.rows ?? [];

      for (const booking of rows) {
        try {
          const freelancerName = booking.businessName || booking.ownerName || "Your service provider";
          const siteOrigin = process.env.SITE_ORIGIN || process.env.VITE_SITE_URL || "https://trueaxishq.com";
          const bookingUrl = booking.bookingUsername
            ? `${siteOrigin}/book/${booking.bookingUsername}`
            : siteOrigin;

          let emailAccepted = false;
          if (booking.clientEmail) {
            const emailResult = await sendEmail({
              to: booking.clientEmail,
              subject: `How did your session go? — ${booking.service || "Your recent session"}`,
              html: postSessionCheckInEmail({
                clientName: booking.clientName,
                serviceName: booking.service || "Your session",
                freelancerName,
                bookingUrl,
              }),
            });
            emailAccepted = wasAcceptedByConfiguredSmtp(emailResult);
            if (wasAcceptedByConfiguredSmtp(emailResult)) {
              await db.update(bookings)
                .set({ checkInSentAt: new Date() })
                .where(eq(bookings.id, booking.id));
            }
            logger.info(`[Jobs] Post-session check-in ${emailAccepted ? "accepted by configured SMTP" : "not marked sent without SMTP acceptance"} for booking ${booking.id}`);
          } else {
            logger.info(`[Jobs] Post-session check-in email skipped (no email address) for booking ${booking.id}`);
          }

          // SMS check-in — only for clients with an explicit opt-in on record (TCPA).
          const smsTarget = normalizePhoneToE164(booking.clientRecordPhone || booking.clientPhone);
          if (booking.smsOptIn === 1 && smsTarget) {
            const smsResult = await sendMeteredSms(db, booking.userId, {
              to: smsTarget,
              body: `${freelancerName}: How did your ${booking.service || "recent session"} go? Reply with any feedback${booking.bookingUsername ? ` or book again: ${bookingUrl}` : ""}. Reply STOP to opt out.`,
            }, "checkin");
            logger.info(`[Jobs] Check-in SMS ${smsResult.success ? "sent" : `failed (${smsResult.error})`} for booking ${booking.id}`);
            // Stamp delivery after a successful SMS so the hourly sweep does not
            // send the same check-in again when email is not configured.
            if (smsResult.success && !emailAccepted) {
              await db.update(bookings)
                .set({ checkInSentAt: new Date() })
                .where(eq(bookings.id, booking.id));
            }
          }
        } catch (err) {
          logger.exception(err, `[Jobs] Failed to send check-in for booking ${booking.id}:`);
        }
      }
      return;
    } catch (err: any) {
      const isTransient = err?.code === "ECONNRESET" || err?.code === "ETIMEDOUT" || err?.code === "ECONNREFUSED";
      logger.error(`[Jobs] runPostSessionCheckIns error (attempt ${attempt}/2):`, { code: err?.code, message: err?.message });
      if (isTransient && attempt < 2) {
        resetDbConnection();
        await new Promise((r) => setTimeout(r, 500));
      } else {
        return;
      }
    }
  }
}

/** Native Google Calendar sync: hourly, idempotent, and failure-isolated per connection. */
async function runGoogleCalendarSyncJob() {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const db = await getDb();
      if (!db) return;
      await runAllGoogleCalendarSyncs({ db });
      return;
    } catch (err: any) {
      const isTransient = err?.code === "ECONNRESET" || err?.code === "ETIMEDOUT" || err?.code === "ECONNREFUSED";
      logger.error(`[Jobs] runGoogleCalendarSyncJob error (attempt ${attempt}/2):`, { code: err?.code, message: err?.message });
      if (isTransient && attempt < 2) {
        resetDbConnection();
        await new Promise((r) => setTimeout(r, 500));
      } else {
        return;
      }
    }
  }
}

// ─── Job: automatic review requests after completed jobs ──────────────────────
// Owners who turned on "ask automatically" get one public-review ask per
// client, sent ~24h after a job completes (window 24–48h so the hourly sweep
// never double-sends). Skips honestly: no review link, no opt-in/email,
// cooldown, allowance. Every outcome lands in reviewRequests.
async function runReviewRequestSweep() {
  const db = await getDb();
  if (!db) return;
  const owners = await db.select().from(reviewSettings).where(eq(reviewSettings.autoAfterCompletion, true));
  const since = new Date(Date.now() - 48 * 60 * 60 * 1000);
  const before = new Date(Date.now() - 24 * 60 * 60 * 1000);
  for (const owner of owners) {
    const check = validateReviewSiteUrl(owner.reviewSiteUrl);
    if (!check.ok || !check.url) continue;
    const rows = await db
      .select({
        jobId: jobs.id,
        jobTitle: jobs.title,
        clientId: clients.id,
        clientName: clients.name,
        clientEmail: clients.email,
        clientPhone: clients.phone,
        smsOptIn: clients.smsOptIn,
      })
      .from(jobs)
      .innerJoin(clients, and(eq(clients.id, jobs.clientId), eq(clients.userId, jobs.userId)))
      .where(and(
        eq(jobs.userId, owner.userId),
        eq(jobs.status, "completed"),
        gte(jobs.completedAt, since),
        lte(jobs.completedAt, before),
        notExists(db.select({ one: sql`1` }).from(reviewRequests)
          .where(eq(reviewRequests.jobId, jobs.id))),
      ))
      .limit(50);
    for (const row of rows) {
      try {
        const result = await sendReviewRequest({
          db, userId: owner.userId,
          clientId: row.clientId, jobId: row.jobId,
          reviewSiteUrl: check.url,
          clientName: row.clientName, clientEmail: row.clientEmail, clientPhone: row.clientPhone,
          smsOptIn: row.smsOptIn, serviceName: row.jobTitle,
        });
        logger.info(`[Jobs] Review request job ${row.jobId}: ${result.status} (${result.channel}) — ${result.detail}`);
      } catch (err) {
        logger.exception(err, `[Jobs] Review request failed for job ${row.jobId}:`);
      }
    }
  }
  return;
}

async function runRecurringServiceVisitGeneration() {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const db = await getDb();
      if (!db) return;
      const now = new Date();
      const due = await db.select({ id: recurringServicePlans.id, userId: recurringServicePlans.userId })
        .from(recurringServicePlans)
        .where(and(eq(recurringServicePlans.active, true), lte(recurringServicePlans.nextVisitAt, now)));
      for (const plan of due) {
        try {
          await generateNextServiceVisit(db, plan.id, plan.userId);
        } catch (err) {
          logger.exception(err, "[Jobs] Failed to generate recurring service visit", { planId: plan.id });
        }
      }
      return;
    } catch (err: any) {
      const isTransient = err?.code === "ECONNRESET" || err?.code === "ETIMEDOUT" || err?.code === "ECONNREFUSED";
      logger.error(`[Jobs] runRecurringServiceVisitGeneration error (attempt ${attempt}/2):`, { code: err?.code, message: err?.message });
      if (isTransient && attempt < 2) {
        resetDbConnection();
        await new Promise((r) => setTimeout(r, 500));
      } else {
        return;
      }
    }
  }
}

async function runWorkflowWebhookDeliveryRetry() {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const db = await getDb();
      if (!db) return;
      const owners = await db.selectDistinct({ userId: workflowWebhooks.userId }).from(workflowWebhooks).where(eq(workflowWebhooks.active, true));
      for (const owner of owners) {
        try {
          await processDueWorkflowWebhookDeliveries(db, owner.userId, 25);
        } catch (err) {
          logger.exception(err, "[Jobs] Failed to process webhook deliveries", { userId: owner.userId });
        }
      }
      return;
    } catch (err: any) {
      const isTransient = err?.code === "ECONNRESET" || err?.code === "ETIMEDOUT" || err?.code === "ECONNREFUSED";
      logger.error(`[Jobs] runWorkflowWebhookDeliveryRetry error (attempt ${attempt}/2):`, { code: err?.code, message: err?.message });
      if (isTransient && attempt < 2) {
        resetDbConnection();
        await new Promise((r) => setTimeout(r, 500));
      } else {
        return;
      }
    }
  }
}

async function runStripeEventRecovery() {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await processDueStripeEvents(25);
      return;
    } catch (err: any) {
      const isTransient = err?.code === "ECONNRESET" || err?.code === "ETIMEDOUT" || err?.code === "ECONNREFUSED";
      logger.error(`[Jobs] runStripeEventRecovery error (attempt ${attempt}/2):`, { code: err?.code, message: err?.message });
      if (isTransient && attempt < 2) {
        resetDbConnection();
        await new Promise((r) => setTimeout(r, 500));
      } else {
        return;
      }
    }
  }
}

let lastDigestDate: string | null = null;

async function runDailyDigestJob() {
  const now = new Date();
  if (now.getUTCHours() !== 8) return;
  const dateKey = now.toISOString().slice(0, 10);
  if (lastDigestDate === dateKey) return;
  try {
    const summary = await runDailyDigest();
    if (summary) lastDigestDate = dateKey;
  } catch (err) {
    logger.exception(err, "[Jobs] runDailyDigestJob error");
  }
}

let startTimer: ReturnType<typeof setTimeout> | null = null;
let interval: ReturnType<typeof setInterval> | null = null;

export function startBackgroundJobs() {
  logger.info("[Jobs] Background job scheduler starting...");
  const runAll = async () => {
    const jobs: Array<[string, () => Promise<void>]> = [
      ["overdue detection", runOverdueDetection],
      ["recurring invoices", runRecurringInvoices],
      ["follow-up reminders", runFollowUpReminders],
      ["follow-up rules", runFollowUpRules],
      ["monthly report", runMonthlyReport],
      ["booking reminders", runBookingReminders],
      ["post-session check-ins", runPostSessionCheckIns],
      ["workflow automations", processDueAutomations],
      ["google calendar sync", runGoogleCalendarSyncJob],
      ["review requests", runReviewRequestSweep],
      ["scheduled campaigns", runScheduledCampaigns],
      ["recurring service visits", runRecurringServiceVisitGeneration],
      ["webhook delivery retry", runWorkflowWebhookDeliveryRetry],
      ["stripe event recovery", runStripeEventRecovery],
      ["daily digest", runDailyDigestJob],
    ];
    for (const [name, job] of jobs) {
      try {
        await job();
      } catch (error) {
        logger.exception(error, `[Jobs] ${name} failed without stopping the remaining schedule:`);
      }
    }
  };
  // Initial run after 10 seconds (let server fully start)
  startTimer = setTimeout(runAll, 10_000);
  // Then every hour
  interval = setInterval(runAll, 60 * 60 * 1000);
  logger.info("[Jobs] Background jobs scheduled (every 1 hour, 15 jobs)");
}

/** Stop the scheduler cleanly (called during graceful shutdown). */
export function stopBackgroundJobs() {
  if (startTimer) { clearTimeout(startTimer); startTimer = null; }
  if (interval) { clearInterval(interval); interval = null; }
  logger.info("[Jobs] Background job scheduler stopped.");
}
