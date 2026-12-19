/**
 * TrueAxis HQ — Accountant-ready financial export.
 *
 * Builds CSVs in the formats bookkeepers actually use:
 *  - QuickBooks Online's documented invoice import columns,
 *  - a payments-received ledger (one row per ledger entry, refunds negative),
 *  - a monthly accrual vs. cash summary for tax prep.
 *
 * When ledger rows are supplied, partial payments, deposits, and refunds are
 * exported exactly as recorded. Invoices marked paid before the ledger existed
 * are still included through a synthesized row, so no payment is ever lost.
 *
 * All cell output goes through the shared CSV cell escaper, which blocks
 * spreadsheet formula injection (=, +, -, @, tab/CR/LF prefixes).
 */
import { csvCell } from "./clientCsvExport";
import { invoiceAmountToCents, summarizeInvoicePayments } from "./invoicePayments";
import type { Invoice } from "../drizzle/schema";

/** UTC YYYY-MM-DD; empty string when unset. Keeps exports timezone-stable regardless of server locale. */
export function toCsvDate(value: Date | null | undefined): string {
  if (!value) return "";
  return value.toISOString().slice(0, 10);
}

function csvRow(cells: unknown[]): string {
  return cells.map(csvCell).join(",");
}

/** Minimal ledger entry shape needed by the accounting exports. */
export type AccountingLedgerEntry = {
  invoiceId: number;
  amountCents: number;
  method?: string | null;
  note?: string | null;
  receivedAt: Date;
};

/**
 * QuickBooks Online invoice import CSV (documented columns):
 * Invoice No, Customer, Invoice Date, Due Date, Terms, Description, Amount.
 */
export function buildQuickBooksInvoiceCsv(rows: Invoice[]): string {
  const headers = csvRow(["Invoice No", "Customer", "Invoice Date", "Due Date", "Terms", "Description", "Amount"]);
  const body = rows.map(inv => csvRow([
    inv.invoiceNumber,
    inv.clientName,
    toCsvDate(inv.createdAt),
    inv.dueDate || "",
    "",
    inv.service || "",
    parseFloat(String(inv.amount)).toFixed(2),
  ]));
  return [headers, ...body].join("\r\n");
}

type LedgerRow = {
  date: Date;
  invoiceNumber: string;
  clientName: string;
  amountCents: number;
  method: string;
  note: string;
};

/**
 * Build the payments-received rows for a set of invoices.
 * - With ledger rows: one row per payment or refund (refunds keep a minus sign),
 *   plus one synthesized row for any legacy paid invoice with no ledger rows.
 * - Without ledger rows (legacy callers): only paid invoices from `paidAt`.
 */
function collectPaymentRows(rows: Invoice[], ledger?: AccountingLedgerEntry[]): LedgerRow[] {
  if (!ledger) {
    return rows
      .filter(inv => inv.status === "paid" && inv.paidAt)
      .map(inv => ({
        date: inv.paidAt as Date,
        invoiceNumber: inv.invoiceNumber,
        clientName: inv.clientName,
        amountCents: invoiceAmountToCents(inv.amount),
        method: "other",
        note: "",
      }));
  }

  const rowsById = new Map(rows.map(inv => [inv.id, inv]));
  const ledgerRows: LedgerRow[] = [];
  const hasLedger = new Set<number>();
  for (const entry of ledger) {
    const inv = rowsById.get(entry.invoiceId);
    if (!inv) continue; // ledger row belongs to an invoice outside this export range
    hasLedger.add(inv.id);
    ledgerRows.push({
      date: entry.receivedAt,
      invoiceNumber: inv.invoiceNumber,
      clientName: inv.clientName,
      amountCents: entry.amountCents,
      method: entry.method ?? "other",
      note: entry.note ?? "",
    });
  }
  for (const inv of rows) {
    if (hasLedger.has(inv.id)) continue;
    if (inv.status === "paid" && inv.paidAt) {
      ledgerRows.push({
        date: inv.paidAt,
        invoiceNumber: inv.invoiceNumber,
        clientName: inv.clientName,
        amountCents: invoiceAmountToCents(inv.amount),
        method: "other",
        note: "Recorded before the payment ledger",
      });
    }
  }
  return ledgerRows;
}

/** Payments-received ledger: one row per payment or refund, ordered by receipt date. */
export function buildPaymentsCsv(rows: Invoice[], ledger?: AccountingLedgerEntry[]): string {
  const entries = collectPaymentRows(rows, ledger).sort((a, b) => (a.date.getTime() || 0) - (b.date.getTime() || 0));
  const withDetail = ledger !== undefined;
  const headers = withDetail
    ? csvRow(["Date Received", "Invoice No", "Customer", "Amount Received", "Method", "Note"])
    : csvRow(["Date Received", "Invoice No", "Customer", "Amount Received"]);
  const body = entries.map(entry => {
    const base = [
      toCsvDate(entry.date),
      entry.invoiceNumber,
      entry.clientName,
      (entry.amountCents / 100).toFixed(2),
    ];
    return csvRow(withDetail ? [...base, entry.method, entry.note] : base);
  });
  return [headers, ...body].join("\r\n");
}

/**
 * Monthly summary: accrual (invoices issued by creation month) vs. cash
 * (payments received by payment month; refunds subtract). Buckets are UTC so
 * exports are reproducible regardless of server timezone.
 */
export function buildMonthlySummaryCsv(rows: Invoice[], ledger?: AccountingLedgerEntry[]): string {
  const headers = csvRow(["Month", "Invoices issued", "Invoiced (accrual)", "Payments received (cash)"]);
  const months = new Map<string, { issuedCount: number; accrual: number; cash: number }>();

  const keyOf = (date: Date) => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
  for (const inv of rows) {
    const key = keyOf(inv.createdAt);
    const bucket = months.get(key) ?? { issuedCount: 0, accrual: 0, cash: 0 };
    bucket.issuedCount += 1;
    bucket.accrual += parseFloat(String(inv.amount));
    months.set(key, bucket);
  }
  for (const entry of collectPaymentRows(rows, ledger)) {
    const cashKey = keyOf(entry.date);
    const cashBucket = months.get(cashKey) ?? { issuedCount: 0, accrual: 0, cash: 0 };
    cashBucket.cash += entry.amountCents / 100;
    months.set(cashKey, cashBucket);
  }

  const body = Array.from(months.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, data]) => csvRow([
      month,
      data.issuedCount,
      data.accrual.toFixed(2),
      data.cash.toFixed(2),
    ]));
  return [headers, ...body].join("\r\n");
}

/** Summary figures for the export dialog preview. */
export function summarizeAccounting(
  rows: Invoice[],
  ledger?: AccountingLedgerEntry[],
): { invoiceCount: number; paidCount: number; invoicedTotal: number; paidTotal: number; outstandingTotal: number } {
  if (!ledger) {
    const invoicedTotal = rows.reduce((sum, inv) => sum + parseFloat(String(inv.amount)), 0);
    const paidRows = rows.filter(inv => inv.status === "paid");
    const paidTotal = paidRows.reduce((sum, inv) => sum + parseFloat(String(inv.amount)), 0);
    return {
      invoiceCount: rows.length,
      paidCount: paidRows.length,
      invoicedTotal,
      paidTotal,
      outstandingTotal: invoicedTotal - paidTotal,
    };
  }

  const ledgerByInvoice = new Map<number, Array<{ amountCents: number }>>();
  for (const entry of ledger) {
    const group = ledgerByInvoice.get(entry.invoiceId) ?? [];
    group.push({ amountCents: entry.amountCents });
    ledgerByInvoice.set(entry.invoiceId, group);
  }
  let invoicedTotal = 0;
  let paidTotalCents = 0;
  let paidCount = 0;
  for (const inv of rows) {
    const amountCents = invoiceAmountToCents(inv.amount);
    invoicedTotal += amountCents / 100;
    const summary = summarizeInvoicePayments(amountCents, ledgerByInvoice.get(inv.id) ?? []);
    paidTotalCents += summary.paidCents;
    if (summary.state === "paid") paidCount += 1;
  }
  return {
    invoiceCount: rows.length,
    paidCount,
    invoicedTotal,
    paidTotal: paidTotalCents / 100,
    outstandingTotal: (invoicedTotal * 100 - paidTotalCents) / 100,
  };
}
