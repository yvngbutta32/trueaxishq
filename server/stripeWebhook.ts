import type { Request, Response } from "express";
import Stripe from "stripe";
import { and, eq, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { getDb } from "./db";
import { users, invoices, invoicePayments, stripeWebhookEvents, stripeAccounts, communicationWallets, communicationWalletTransactions } from "../drizzle/schema";
import { invoiceAmountToCents, openBalanceStatus, summarizeInvoicePayments } from "./invoicePayments";
import { createInAppNotification, notifyOwner } from "./_core/notification";
import { decryptWebhookSecret, encryptWebhookSecret } from "./workflowWebhookDelivery";
import { logger } from "./logger";

// ─── DB-backed receipt, idempotency, and recovery ─────────────────────────────
// Every accepted Stripe event is written before returning 2xx. The encrypted
// envelope permits bounded recovery after a process restart; it does not prove
// that Stripe or any receiving business workflow completed a separate action.
const MAX_EVENT_BYTES = 120_000;
const MAX_PROCESSING_ATTEMPTS = 5;
const RETRY_DELAYS_MS = [60_000, 300_000, 1_800_000, 7_200_000];
const PROCESSING_LEASE_MS = 10 * 60_000;

function truncateError(error: unknown): string {
  const message = error instanceof Error ? error.message : "Stripe event processing failed.";
  return message.replace(/[\r\n]+/g, " ").slice(0, 1_000);
}

function nextRetryTime(attemptCount: number): Date | null {
  const delay = RETRY_DELAYS_MS[Math.max(0, attemptCount - 1)];
  return delay === undefined ? null : new Date(Date.now() + delay);
}

function serializeRecoveryEnvelope(event: Stripe.Event): string {
  const serialized = JSON.stringify({ id: event.id, type: event.type, account: event.account ?? null, data: { object: event.data.object } });
  if (Buffer.byteLength(serialized, "utf8") > MAX_EVENT_BYTES) {
    throw new Error("Stripe event exceeds the bounded recovery envelope limit.");
  }
  return serialized;
}

function parseRecoveryEnvelope(ciphertext: string): { eventType: string; accountId: string | null; data: Stripe.Event["data"]["object"] } {
  const decrypted = decryptWebhookSecret(ciphertext);
  const parsed = JSON.parse(decrypted) as { type?: unknown; account?: unknown; data?: { object?: unknown } };
  if (!parsed || typeof parsed.type !== "string" || !parsed.data || typeof parsed.data.object !== "object" || parsed.data.object === null) {
    throw new Error("Stored Stripe event recovery envelope is invalid.");
  }
  return { eventType: parsed.type, accountId: typeof parsed.account === "string" ? parsed.account : null, data: parsed.data.object as Stripe.Event["data"]["object"] };
}

async function processStoredStripeEvent(eventId: string): Promise<"processed" | "skipped" | "retryable" | "terminal"> {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable.");
  const [event] = await db.select().from(stripeWebhookEvents).where(eq(stripeWebhookEvents.eventId, eventId)).limit(1);
  const staleBefore = new Date(Date.now() - PROCESSING_LEASE_MS);
  const canReclaimProcessingLease = event?.status === "processing" && Boolean(event.processingStartedAt && event.processingStartedAt < staleBefore);
  if (!event || event.status === "processed" || event.status === "terminal" || (event.status === "processing" && !canReclaimProcessingLease) || !event.payloadCiphertext) return "skipped";

  const claim = await db.update(stripeWebhookEvents).set({ status: "processing", processingStartedAt: new Date() })
    .where(and(eq(stripeWebhookEvents.eventId, eventId), or(
      inArray(stripeWebhookEvents.status, ["received", "retryable"]),
      and(eq(stripeWebhookEvents.status, "processing"), lt(stripeWebhookEvents.processingStartedAt, staleBefore)),
    )));
  if (!claim[0].affectedRows) return "skipped";

  try {
    const envelope = parseRecoveryEnvelope(event.payloadCiphertext);
    await processEvent(envelope.eventType, envelope.data, envelope.accountId);
    await db.update(stripeWebhookEvents).set({
      status: "processed",
      attemptCount: event.attemptCount + 1,
      completedAt: new Date(),
      processedAt: new Date(),
      processingStartedAt: null,
      nextAttemptAt: null,
      lastError: null,
    }).where(and(eq(stripeWebhookEvents.eventId, eventId), eq(stripeWebhookEvents.status, "processing")));
    logger.info(`[Stripe recovery] Processed ${event.eventType} (${event.eventId}).`);
    return "processed";
  } catch (error) {
    const attemptCount = event.attemptCount + 1;
    const terminal = attemptCount >= MAX_PROCESSING_ATTEMPTS;
    const message = truncateError(error);
    await db.update(stripeWebhookEvents).set({
      status: terminal ? "terminal" : "retryable",
      attemptCount,
      processingStartedAt: null,
      nextAttemptAt: terminal ? null : nextRetryTime(attemptCount),
      lastError: message,
    }).where(and(eq(stripeWebhookEvents.eventId, eventId), eq(stripeWebhookEvents.status, "processing")));
    if (terminal) {
      await notifyOwner({ title: "Stripe event needs review", content: `Event ${event.eventId} (${event.eventType}) reached the bounded processing limit. Review the payment provider event and application logs before taking action.` }).catch(() => undefined);
      logger.error(`[Stripe recovery] Terminal processing failure for ${event.eventType} (${event.eventId}).`);
      return "terminal";
    }
    logger.warn(`[Stripe recovery] Retryable processing failure for ${event.eventType} (${event.eventId}).`);
    return "retryable";
  }
}

export async function processDueStripeEvents(limit = 10): Promise<{ processed: number; skipped: number; retryable: number; terminal: number }> {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable.");
  const staleBefore = new Date(Date.now() - PROCESSING_LEASE_MS);
  const due = await db.select({ eventId: stripeWebhookEvents.eventId }).from(stripeWebhookEvents)
    .where(or(
      eq(stripeWebhookEvents.status, "received"),
      and(eq(stripeWebhookEvents.status, "retryable"), lte(stripeWebhookEvents.nextAttemptAt, new Date())),
      and(eq(stripeWebhookEvents.status, "processing"), lt(stripeWebhookEvents.processingStartedAt, staleBefore)),
    ))
    .orderBy(stripeWebhookEvents.nextAttemptAt)
    .limit(Math.min(Math.max(limit, 1), 25));
  const summary = { processed: 0, skipped: 0, retryable: 0, terminal: 0 };
  for (const event of due) summary[await processStoredStripeEvent(event.eventId)]++;
  return summary;
}

export function canAcceptUnsignedStripeEvent(environment = process.env.NODE_ENV): boolean {
  return environment === "development";
}

// ─── Core event processor ─────────────────────────────────────────────────────
export async function processEvent(eventType: string, data: Stripe.Event["data"]["object"], accountId: string | null = null) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable — will retry");

  switch (eventType) {
    case "account.updated": {
      const account = data as Stripe.Account;
      await db.update(stripeAccounts).set({
        chargesEnabled: Boolean(account.charges_enabled),
        payoutsEnabled: Boolean(account.payouts_enabled),
        detailsSubmitted: Boolean(account.details_submitted),
      }).where(eq(stripeAccounts.stripeAccountId, account.id));
      break;
    }
    case "checkout.session.completed": {
      const session = data as Stripe.Checkout.Session;
      const userId = session.metadata?.user_id;
      const planId = (session.metadata?.plan_id ?? "starter") as string;
      const customerId = session.customer as string;
      const subscriptionId = session.subscription as string;
      const invoiceIdMeta = session.metadata?.invoice_id;
      const bookingIdMeta = session.metadata?.booking_id;
      const topupAmountMeta = session.metadata?.communication_wallet_topup_cents;

      // TrueAxis-managed communication credit is platform money. Only a paid
      // fixed-amount session may increase a wallet; connected-account money is
      // deliberately excluded by this branch.
      if (topupAmountMeta) {
        // Platform credit is real platform money. Events from an owner's own
        // connected Stripe account must never credit a TrueAxis wallet.
        if (accountId) {
          logger.warn(`[Webhook] Ignoring connected-account top-up session ${session.id}.`);
          break;
        }
        if (session.mode !== "payment") {
          logger.warn(`[Webhook] Top-up session ${session.id} has unexpected mode ${session.mode}; credit withheld.`);
          break;
        }
        if (session.payment_status !== "paid") {
          logger.warn(`[Webhook] Communication top-up ${session.id} is not paid; credit withheld.`);
          break;
        }
        const amountCents = Number(topupAmountMeta);
        if (![1000, 2500, 5000].includes(amountCents) || session.amount_total !== amountCents) {
          throw new Error("Communication top-up amount is invalid or does not match Stripe.");
        }
        const userIdNum = Number(userId ?? session.client_reference_id);
        if (!Number.isInteger(userIdNum) || userIdNum <= 0) throw new Error("Communication top-up user is missing.");
        const [wallet] = await db.select({ userId: communicationWallets.userId }).from(communicationWallets)
          .where(eq(communicationWallets.userId, userIdNum)).limit(1);
        if (!wallet) throw new Error("Communication wallet does not exist.");
        // The transaction row and the wallet balance commit together, so a
        // failed update can never leave a top-up logged without its credit.
        let credited = false;
        try {
          await db.transaction(async (tx) => {
            const [existing] = await tx.select({ id: communicationWalletTransactions.id })
              .from(communicationWalletTransactions).where(eq(communicationWalletTransactions.stripeSessionId, session.id)).limit(1);
            if (existing) return;
            await tx.insert(communicationWalletTransactions).values({ userId: userIdNum, stripeSessionId: session.id, amountCents, status: "credited" });
            await tx.update(communicationWallets).set({ balanceCents: sql`${communicationWallets.balanceCents} + ${amountCents}`, updatedAt: new Date() })
              .where(eq(communicationWallets.userId, userIdNum));
            credited = true;
          });
        } catch (error) {
          // A concurrent webhook delivery may win the unique session insert;
          // never apply the balance increment twice.
          const [confirmed] = await db.select({ id: communicationWalletTransactions.id })
            .from(communicationWalletTransactions).where(eq(communicationWalletTransactions.stripeSessionId, session.id)).limit(1);
          if (!confirmed) throw error;
        }
        if (credited) logger.info(`[Webhook] Credited ${amountCents} cents to communication wallet for user ${userIdNum}.`);
        break;
      }

      // Client-money Checkout sessions must represent a successfully paid
      // session. A completed session can still be unpaid for asynchronous
      // payment methods and must never settle an invoice or deposit early.
      if ((invoiceIdMeta || bookingIdMeta) && session.payment_status !== "paid") {
        logger.warn(`[Webhook] Checkout ${session.id} is completed but payment_status=${session.payment_status}; settlement deferred.`);
        break;
      }

      // ── Booking deposit: mark the deposit paid on this booking only ──────
      if (bookingIdMeta && !subscriptionId) {
        const bookingIdNum = parseInt(bookingIdMeta, 10);
        if (!isNaN(bookingIdNum)) {
          const { bookings } = await import("../drizzle/schema");
          const [existingBooking] = await db.select({ id: bookings.id, userId: bookings.userId, depositStatus: bookings.depositStatus, depositAmountCents: bookings.depositAmountCents })
            .from(bookings).where(eq(bookings.id, bookingIdNum)).limit(1);
          if (!existingBooking || existingBooking.depositStatus === "paid") {
            logger.info(`[Webhook] Booking ${bookingIdNum} deposit already paid or not found — skipping`);
            break;
          }
          if (!accountId) throw new Error("Connected account is required for booking deposit settlement.");
          const [account] = await db.select({ id: stripeAccounts.id }).from(stripeAccounts)
            .where(and(eq(stripeAccounts.userId, existingBooking.userId), eq(stripeAccounts.stripeAccountId, accountId))).limit(1);
          if (!account) throw new Error("Stripe connected account does not own this booking.");
          const expectedDeposit = Number(session.metadata?.deposit_amount_cents ?? existingBooking.depositAmountCents ?? 0);
          // Never guess the deposit amount. A missing total, unknown deposit,
          // or mismatched charge must fail and retry.
          if (!Number.isInteger(expectedDeposit) || expectedDeposit <= 0) {
            throw new Error("Stripe deposit amount is missing for this booking.");
          }
          if (session.amount_total !== expectedDeposit) {
            throw new Error("Stripe deposit amount does not match the booking.");
          }
          // Conditional update: two different Checkout sessions for the same
          // booking must never both record the deposit and notify twice.
          const [depositClaim] = await db.update(bookings).set({
            depositStatus: "paid",
            depositPaidAt: new Date(),
            updatedAt: new Date(),
          }).where(and(
            eq(bookings.id, bookingIdNum),
            or(isNull(bookings.depositStatus), ne(bookings.depositStatus, "paid")),
          ));
          if (!depositClaim?.affectedRows) {
            logger.info(`[Webhook] Booking ${bookingIdNum} deposit was already recorded — skipping`);
            break;
          }
          await createInAppNotification({
            userId: existingBooking.userId,
            title: `Booking Deposit Paid — ${session.metadata?.client_name ?? "Client"}`,
            body: `The $${(expectedDeposit / 100).toFixed(2)} booking deposit was paid via Stripe Checkout.`,
            type: "success",
            link: "/dashboard?panel=scheduling",
          }).catch(() => {});
          notifyOwner({
            title: `💰 Booking Deposit Paid — ${session.metadata?.client_name ?? "Client"}`,
            content: `The $${(expectedDeposit / 100).toFixed(2)} booking deposit was paid via Stripe Checkout.`,
          }).catch(() => {});
          logger.info(`[Webhook] Booking ${bookingIdMeta} deposit marked paid.`);
          break;
        }
      }

      // ── Invoice Pay Now: auto-mark the invoice as paid ────────────────────
      if (invoiceIdMeta && !subscriptionId) {
        const invIdNum = parseInt(invoiceIdMeta, 10);
        if (!isNaN(invIdNum)) {
          // Verify invoice exists and is not already paid before marking paid
          const [existingInv] = await db.select({ id: invoices.id, userId: invoices.userId, amount: invoices.amount, status: invoices.status, paidAt: invoices.paidAt, dueDate: invoices.dueDate })
            .from(invoices).where(eq(invoices.id, invIdNum)).limit(1);
          // Never skip only because the status says paid: the ledger decides
          // whether money is still missing (for example a legacy paid row
          // with no ledger history). The transaction below checks it safely.
          if (!existingInv) {
            logger.info(`[Webhook] Invoice ${invIdNum} not found — skipping`);
            break;
          }
          if (!accountId) throw new Error("Connected account is required for invoice settlement.");
          const [account] = await db.select({ id: stripeAccounts.id }).from(stripeAccounts)
            .where(and(eq(stripeAccounts.userId, existingInv.userId), eq(stripeAccounts.stripeAccountId, accountId))).limit(1);
          if (!account) throw new Error("Stripe connected account does not own this invoice.");
          const expectedAmount = invoiceAmountToCents(existingInv.amount);
          const settledPaidAt = existingInv.paidAt ?? new Date();
          // The ledger row and the invoice update commit together, or neither does.
          // A partial Checkout payment records the exact amount charged and leaves
          // the invoice open with the remaining balance.
          let settled = false;
          let appliedCents = 0;
          await db.transaction(async (tx) => {
            // Lock the invoice row first so two different Checkout sessions for
            // the same invoice cannot both pass the balance check at once.
            const [lockedInvoice] = await tx.select({ id: invoices.id }).from(invoices)
              .where(eq(invoices.id, invIdNum)).limit(1).for("update");
            if (!lockedInvoice) return;
            // A session may only settle an invoice once. The unique session id
            // covers replays and crash recovery between commit and receipt update.
            const [alreadyApplied] = await tx.select({ id: invoicePayments.id })
              .from(invoicePayments)
              .where(and(eq(invoicePayments.invoiceId, invIdNum), eq(invoicePayments.stripeCheckoutSessionId, session.id)))
              .limit(1);
            if (alreadyApplied) {
              logger.info(`[Webhook] Checkout session ${session.id} already recorded for invoice ${invIdNum} — skipping`);
              return;
            }
            const existingPayments = await tx.select({ amountCents: invoicePayments.amountCents })
              .from(invoicePayments).where(eq(invoicePayments.invoiceId, invIdNum));
            const before = summarizeInvoicePayments(expectedAmount, existingPayments);
            if (before.balanceCents <= 0) {
              logger.info(`[Webhook] Invoice ${invIdNum} has no remaining balance — skipping`);
              return;
            }
            // Never guess the paid amount. A missing total must fail and retry.
            const applied = session.amount_total;
            if (typeof applied !== "number" || !Number.isInteger(applied) || applied <= 0) {
              throw new Error("Stripe Checkout did not report a paid amount.");
            }
            if (applied > before.balanceCents) {
              throw new Error("Stripe invoice amount does not match the remaining invoice balance.");
            }
            try {
              await tx.insert(invoicePayments).values({
                userId: existingInv.userId,
                invoiceId: invIdNum,
                amountCents: applied,
                method: "stripe",
                note: applied === before.balanceCents ? "Stripe Checkout" : "Stripe Checkout (partial payment)",
                stripeCheckoutSessionId: session.id,
                receivedAt: new Date(),
              });
            } catch (error) {
              const code = String((error as { code?: unknown })?.code ?? "");
              const message = error instanceof Error ? error.message : "";
              if (code === "ER_DUP_ENTRY" || message.includes("Duplicate entry")) {
                logger.info(`[Webhook] Checkout session ${session.id} was recorded by a parallel delivery — skipping`);
                return;
              }
              throw error;
            }
            const after = summarizeInvoicePayments(expectedAmount, [...existingPayments, { amountCents: applied }]);
            appliedCents = applied;
            if (after.balanceCents === 0) {
              await tx.update(invoices).set({
                status: "paid",
                paidAt: settledPaidAt,
                activeStripeCheckoutSessionId: null,
                activeStripeCheckoutUrl: null,
                updatedAt: new Date(),
              }).where(eq(invoices.id, invIdNum));
              settled = true;
            } else {
              // Release the lock so the client can pay the remaining balance.
              // A paid status with an unsettled ledger is reopened to match
              // the remaining balance and due date.
              await tx.update(invoices).set({
                ...(existingInv.status === "paid" ? { status: openBalanceStatus(existingInv.dueDate), paidAt: null } : {}),
                activeStripeCheckoutSessionId: null,
                activeStripeCheckoutUrl: null,
                updatedAt: new Date(),
              }).where(eq(invoices.id, invIdNum));
            }
          });
          if (appliedCents <= 0) break;
          if (settled) {
            await createInAppNotification({
              userId: existingInv.userId,
              title: `Invoice Paid — ${session.metadata?.client_name ?? "Client"}`,
              body: `Invoice #${session.metadata?.invoice_number || invoiceIdMeta} has been paid via Stripe Checkout.`,
              type: "success",
              link: "/dashboard?panel=billing",
            }).catch(() => {});
            notifyOwner({
              title: `💰 Invoice Paid — ${session.metadata?.client_name ?? "Client"}`,
              content: `Invoice #${session.metadata?.invoice_number || invoiceIdMeta} has been paid via Stripe Checkout.`,
            }).catch(() => {});
            logger.info(`[Webhook] Invoice ${invoiceIdMeta} auto-marked as paid via Stripe Checkout.`);
          } else {
            await createInAppNotification({
              userId: existingInv.userId,
              title: `Partial Payment — ${session.metadata?.client_name ?? "Client"}`,
              body: `Invoice #${session.metadata?.invoice_number || invoiceIdMeta} received $${(appliedCents / 100).toFixed(2)} via Stripe Checkout. A balance remains.`,
              type: "info",
              link: "/dashboard?panel=billing",
            }).catch(() => {});
            notifyOwner({
              title: `💰 Partial Payment — ${session.metadata?.client_name ?? "Client"}`,
              content: `Invoice #${session.metadata?.invoice_number || invoiceIdMeta} received $${(appliedCents / 100).toFixed(2)} via Stripe Checkout. A balance remains.`,
            }).catch(() => {});
            logger.info(`[Webhook] Invoice ${invoiceIdMeta} recorded a partial Stripe payment of ${appliedCents} cents.`);
          }
          break;
        }
      }

      // ── Subscription checkout ─────────────────────────────────────────────
      // Platform SaaS subscriptions only. A connected-account Checkout session
      // (owner's own Stripe account) must never activate a platform plan, and a
      // one-time payment session must never be treated as a subscription.
      if (accountId || session.mode !== "subscription") {
        logger.warn(`[Webhook] Ignoring non-platform or non-subscription checkout session ${session.id} for plan activation.`);
        break;
      }
      if (userId) {
        const parsedUserId = Number(userId);
        if (!Number.isInteger(parsedUserId) || parsedUserId <= 0) {
          throw new Error("Subscription checkout user id is invalid.");
        }
        await db.update(users).set({
          stripeCustomerId: customerId,
          stripeSubscriptionId: subscriptionId,
          subscriptionStatus: "active",
          planId,
          updatedAt: new Date(),
        }).where(eq(users.id, parsedUserId));
      } else if (customerId) {
        // Fallback: match by customer ID if user_id metadata is missing
        await db.update(users).set({
          stripeSubscriptionId: subscriptionId,
          subscriptionStatus: "active",
          planId,
          updatedAt: new Date(),
        }).where(eq(users.stripeCustomerId, customerId));
      }

      notifyOwner({
        title: `💳 New Subscription — ${session.metadata?.customer_name ?? "Unknown"}`,
        content: `**Plan:** ${planId}\n**Email:** ${session.metadata?.customer_email ?? "Unknown"}\n**Customer ID:** ${customerId}\n**Subscription ID:** ${subscriptionId}`,
      }).catch(() => {});
      break;
    }

    case "customer.subscription.updated": {
      // Platform subscriptions only; ignore connected-account events.
      if (accountId) break;
      const sub = data as Stripe.Subscription;
      const customerId = typeof sub.customer === "string" ? sub.customer : (sub.customer as any)?.id;
      if (!customerId) break;
      // Normalize Stripe status to our enum
      const status = (["active", "past_due", "cancelled", "inactive"].includes(sub.status)
        ? sub.status
        : sub.status === "canceled" ? "cancelled"
        : sub.status === "trialing" ? "active"
        : "inactive") as "active" | "past_due" | "cancelled" | "inactive";
      await db.update(users).set({
        subscriptionStatus: status,
        stripeSubscriptionId: sub.id,
        updatedAt: new Date(),
      }).where(eq(users.stripeCustomerId, customerId));
      break;
    }

    case "customer.subscription.deleted": {
      if (accountId) break;
      const sub = data as Stripe.Subscription;
      const customerId = typeof sub.customer === "string" ? sub.customer : (sub.customer as any)?.id;
      if (!customerId) break;
      await db.update(users).set({
        subscriptionStatus: "cancelled",
        planId: "free",
        stripeSubscriptionId: null,
        updatedAt: new Date(),
      }).where(eq(users.stripeCustomerId, customerId));
      notifyOwner({
        title: "❌ Subscription Cancelled",
        content: `Customer ${customerId} cancelled their subscription (${sub.id}).`,
      }).catch(() => {});
      break;
    }

    case "invoice.paid": {
      if (accountId) break;
      const inv = data as Stripe.Invoice;
      const customerId = typeof inv.customer === "string" ? inv.customer : (inv.customer as any)?.id;
      if (!customerId) break;
      await db.update(users).set({
        subscriptionStatus: "active",
        updatedAt: new Date(),
      }).where(eq(users.stripeCustomerId, customerId));
      break;
    }

    case "invoice.payment_failed": {
      if (accountId) break;
      const inv = data as Stripe.Invoice;
      const customerId = typeof inv.customer === "string" ? inv.customer : (inv.customer as any)?.id;
      if (!customerId) break;
      await db.update(users).set({
        subscriptionStatus: "past_due",
        updatedAt: new Date(),
      }).where(eq(users.stripeCustomerId, customerId));
      notifyOwner({
        title: "⚠️ Payment Failed",
        content: `Customer ${customerId} failed to pay invoice ${(inv as any).id}.`,
      }).catch(() => {});
      break;
    }

    default:
      logger.info(`[Webhook] Unhandled event type: ${eventType}`);
  }
}

// ─── Main webhook handler ─────────────────────────────────────────────────────
export async function handleStripeWebhook(req: Request, res: Response) {
  const sig = req.headers["stripe-signature"];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  const stripeKey = process.env.STRIPE_SECRET_KEY;

  if (!stripeKey) {
    logger.error("[Webhook] STRIPE_SECRET_KEY not configured");
    return res.status(500).json({ error: "Payment system not configured" });
  }

  const stripe = new Stripe(stripeKey, { apiVersion: "2026-02-25.clover" });
  let event: Stripe.Event;

  try {
    if (!webhookSecret || !sig) {
      if (!canAcceptUnsignedStripeEvent()) {
        logger.error("[Webhook] STRIPE_WEBHOOK_SECRET or Stripe signature missing outside development");
        return res.status(503).json({ error: "Webhook signature verification is not configured" });
      }
      // Development-only local event inspection. Production always requires a signed event.
      event = JSON.parse(req.body.toString()) as Stripe.Event;
    } else {
      event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    logger.error("[Webhook] Signature verification failed:", { message });
    return res.status(400).json({ error: `Webhook signature verification failed: ${message}` });
  }

  // Test event passthrough
  if (event.id.startsWith("evt_test_")) {
    logger.info("[Webhook] Test event detected, returning verification response");
    return res.json({ verified: true });
  }

  // Receipt and idempotency guard. Existing historical rows use the additive
  // default `processed` status, so duplicate events remain safely ignored.
  const db = await getDb();
  if (!db) return res.status(503).json({ error: "Payment event storage is temporarily unavailable" });
  const [existing] = await db.select({ id: stripeWebhookEvents.id }).from(stripeWebhookEvents).where(eq(stripeWebhookEvents.eventId, event.id)).limit(1);
  if (existing) {
    logger.info(`[Webhook] Duplicate event ${event.id} ignored`);
    return res.json({ received: true, duplicate: true });
  }

  try {
    await db.insert(stripeWebhookEvents).values({
      eventId: event.id,
      eventType: event.type,
      status: "received",
      payloadCiphertext: encryptWebhookSecret(serializeRecoveryEnvelope(event)),
      attemptCount: 0,
      processedAt: new Date(),
    });
  } catch (error) {
    logger.error("[Webhook] Durable event receipt failed:", { error: truncateError(error) });
    return res.status(503).json({ error: "Payment event storage is temporarily unavailable" });
  }

  // Acknowledge only after the durable event receipt succeeds. Processing runs
  // separately so a restart leaves an explicit recoverable record.
  res.json({ received: true });
  void processStoredStripeEvent(event.id).catch(error => logger.error("[Webhook] Durable processing start failed:", { error: truncateError(error) }));
  void processDueStripeEvents(5).catch(error => logger.error("[Webhook] Due recovery check failed:", { error: truncateError(error) }));
}
