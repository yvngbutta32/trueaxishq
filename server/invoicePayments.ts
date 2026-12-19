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

/** True when a ledger row is a refund (negative amount). */
export function isRefundEntry(entry: { amountCents: number }): boolean {
  return entry.amountCents < 0;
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
