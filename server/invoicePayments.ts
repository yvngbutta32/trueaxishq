/**
 * Invoice payment ledger rules (partial payments, deposits, refunds, balances).
 *
 * Every movement against an invoice is a row in `invoicePayments`:
 *  - a payment (partial, deposit, or full) is a positive `amountCents`,
 *  - a refund is a negative `amountCents`.
 * The invoice row keeps its existing status column for list filtering, while
 * the ledger is the source of truth for how much has actually been paid.
 * All amounts are integer cents so sums are exact.
 */

export const INVOICE_PAYMENT_METHODS = ["cash", "check", "bank_transfer", "card", "stripe", "other"] as const;

/** Small allowance for client/server clock drift when validating payment dates. */
export const PAYMENT_DATE_FUTURE_SKEW_MS = 5 * 60 * 1000;
export type InvoicePaymentMethod = (typeof INVOICE_PAYMENT_METHODS)[number];

export type InvoicePaymentSummary = {
  amountCents: number;
  paidCents: number;
  balanceCents: number;
  state: "unpaid" | "partial" | "paid";
};

/** Convert a decimal invoice amount (string or number of currency units) to integer cents. */
export function invoiceAmountToCents(amount: string | number): number {
  const value = typeof amount === "number" ? amount : Number.parseFloat(amount);
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round(value * 100);
}

/**
 * Summarize an invoice from its total and its ledger rows.
 * Payments are positive and refunds are negative; the net is clamped to
 * [0, total] so the balance is never negative and never below zero paid.
 */
export function summarizeInvoicePayments(
  amountCents: number,
  payments: ReadonlyArray<{ amountCents: number }>,
): InvoicePaymentSummary {
  const total = Number.isFinite(amountCents) ? Math.max(0, Math.round(amountCents)) : 0;
  const net = payments.reduce((sum, payment) => sum + (Number.isFinite(payment.amountCents) ? Math.round(payment.amountCents) : 0), 0);
  const cappedPaid = Math.min(Math.max(net, 0), total);
  const balance = total - cappedPaid;
  const state: InvoicePaymentSummary["state"] = balance === 0 && total > 0 ? "paid" : cappedPaid > 0 ? "partial" : "unpaid";
  return { amountCents: total, paidCents: cappedPaid, balanceCents: balance, state };
}

/**
 * Summarize one invoice with its status. A legacy paid invoice with no ledger
 * rows counts as fully paid, matching the portfolio totals.
 */
export function summarizeInvoiceWithStatus(
  amountCents: number,
  status: string,
  payments: ReadonlyArray<{ amountCents: number }>,
): InvoicePaymentSummary {
  const summary = summarizeInvoicePayments(amountCents, payments);
  if (status === "paid" && payments.length === 0) {
    return { amountCents: summary.amountCents, paidCents: summary.amountCents, balanceCents: 0, state: "paid" };
  }
  return summary;
}

/**
 * Validate a payment against the current balance.
 * Throws RangeError with an owner-readable message when the amount is not allowed.
 */
export function validatePaymentAmount(balanceCents: number, amountCents: number): void {
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    throw new RangeError("Payment amount must be greater than zero.");
  }
  if (balanceCents <= 0) {
    throw new RangeError("This invoice has no remaining balance.");
  }
  if (amountCents > balanceCents) {
    throw new RangeError("Payment amount cannot exceed the remaining balance.");
  }
}

/**
 * Validate a refund against the amount actually paid so far.
 * A refund can never return more money than the ledger shows was received.
 */
export function validateRefundAmount(paidCents: number, amountCents: number): void {
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    throw new RangeError("Refund amount must be greater than zero.");
  }
  if (paidCents <= 0) {
    throw new RangeError("This invoice has no recorded payments to refund.");
  }
  if (amountCents > paidCents) {
    throw new RangeError("Refund amount cannot exceed the amount paid.");
  }
}

/**
 * Reject an invalid date or a payment dated in the future (past small clock
 * skew). Future-dated payments would distort revenue windows and reports.
 */
export function validateReceivedAt(receivedAt: Date, now: Date = new Date()): void {
  if (!(receivedAt instanceof Date) || !Number.isFinite(receivedAt.getTime())) {
    throw new RangeError("Payment date is invalid.");
  }
  if (receivedAt.getTime() - now.getTime() > PAYMENT_DATE_FUTURE_SKEW_MS) {
    throw new RangeError("Payment date cannot be in the future.");
  }
}

/** True only for a real calendar date in YYYY-MM-DD form (rejects 2026-02-31 and similar). */
export function isValidDateOnly(value: string | null | undefined): boolean {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** UTC calendar date as YYYY-MM-DD. */
export function utcDateString(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/** Formats an instant or YYYY-MM-DD date in UTC so date-only values never shift by server time zone. */
export function formatUtcDisplayDate(value: Date | string | null | undefined): string {
  if (value === null || value === undefined) return "";
  let date: Date;
  if (value instanceof Date) {
    date = value;
  } else {
    const trimmed = value.trim();
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
    if (!match) return trimmed;
    const dateOnly = match[1];
    const parsed = new Date(`${dateOnly}T00:00:00.000Z`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== dateOnly) return trimmed;
    date = parsed;
  }
  if (!Number.isFinite(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
}

function normalizedDueDate(dueDate: string | null | undefined): string {
  const due = typeof dueDate === "string" ? dueDate.trim().slice(0, 10) : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : "";
}

/**
 * Status for an invoice that still has a balance (after a refund or partial
 * payment): "overdue" when the due date is before today (UTC), else "sent".
 */
export function openBalanceStatus(dueDate: string | null | undefined, now: Date = new Date()): "sent" | "overdue" {
  const due = normalizedDueDate(dueDate);
  return due && due < utcDateString(now) ? "overdue" : "sent";
}

/** Whole UTC days past a YYYY-MM-DD due date; 0 when not due yet or invalid. */
export function daysPastDueUtc(dueDate: string | null | undefined, now: Date = new Date()): number {
  const due = normalizedDueDate(dueDate);
  if (!due) return 0;
  const dueMs = Date.parse(`${due}T00:00:00.000Z`);
  const todayMs = Date.parse(`${utcDateString(now)}T00:00:00.000Z`);
  if (!Number.isFinite(dueMs) || !Number.isFinite(todayMs)) return 0;
  return Math.max(0, Math.floor((todayMs - dueMs) / (24 * 60 * 60 * 1000)));
}

export type InvoicePortfolioInput = {
  id: number;
  amount: string | number;
  status: string;
  dueDate?: string | null;
};

export type InvoicePortfolioSummary = {
  /** Net cash kept per invoice, clamped to [0, invoice total]. */
  collectedCents: number;
  /** Remaining balance on sent and overdue invoices. */
  outstandingCents: number;
  /** Invoices marked overdue plus sent invoices past their due date. */
  overdueCount: number;
  /** Invoices fully covered by the ledger (or legacy paid rows with no ledger yet). */
  paidCount: number;
  totalCount: number;
  byInvoice: Map<number, InvoicePaymentSummary>;
};

/** Group ledger rows by invoice id. */
export function groupPaymentsByInvoice(
  payments: ReadonlyArray<{ invoiceId: number; amountCents: number }>,
): Map<number, Array<{ amountCents: number }>> {
  const map = new Map<number, Array<{ amountCents: number }>>();
  for (const payment of payments) {
    const group = map.get(payment.invoiceId) ?? [];
    group.push({ amountCents: payment.amountCents });
    map.set(payment.invoiceId, group);
  }
  return map;
}

/**
 * Portfolio totals derived from the payment ledger. Every money figure in the
 * app (stats, dashboard, P&L, analytics) should use this so refunds, partial
 * payments, and overdue balances agree everywhere.
 */
export function summarizeInvoicePortfolio(
  invoices: ReadonlyArray<InvoicePortfolioInput>,
  payments: ReadonlyArray<{ invoiceId: number; amountCents: number }>,
  now: Date = new Date(),
): InvoicePortfolioSummary {
  const groups = groupPaymentsByInvoice(payments);
  const byInvoice = new Map<number, InvoicePaymentSummary>();
  const today = utcDateString(now);
  let collectedCents = 0;
  let outstandingCents = 0;
  let overdueCount = 0;
  let paidCount = 0;
  for (const inv of invoices) {
    const rows = groups.get(inv.id) ?? [];
    const summary = summarizeInvoicePayments(invoiceAmountToCents(inv.amount), rows);
    byInvoice.set(inv.id, summary);
    const legacyPaid = inv.status === "paid" && rows.length === 0;
    if (summary.state === "paid" || legacyPaid) {
      paidCount += 1;
      // A legacy paid row without ledger history still counts its full amount.
      collectedCents += legacyPaid ? summary.amountCents : summary.paidCents;
    } else if (inv.status === "sent" || inv.status === "overdue") {
      collectedCents += summary.paidCents;
      outstandingCents += summary.balanceCents;
      const due = normalizedDueDate(inv.dueDate);
      if (inv.status === "overdue" || (due && due < today)) overdueCount += 1;
    } else {
      // Draft, or a paid flag whose ledger is not settled: cash collected is the
      // ledger net, never more than the recorded payments.
      collectedCents += summary.paidCents;
    }
  }
  return { collectedCents, outstandingCents, overdueCount, paidCount, totalCount: invoices.length, byInvoice };
}
