/**
 * TrueAxis HQ — Accountant-ready financial export.
 *
 * Builds CSVs in the formats bookkeepers actually use:
 *  - QuickBooks Online's documented invoice import columns,
 *  - a payments-received ledger (one row per ledger entry, refunds negative),
 *  - a monthly accrual vs. cash summary for tax prep.
 *
 * The invoice payment ledger is the single source of truth for cash. Migration
 * 0095 backfills a ledger row for every invoice marked paid before the ledger
 * existed, so partial payments, deposits, and refunds are all exported the same
 * way. Invoices still in an older range keep their accrual rows from `rows`.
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
  /** Display fields joined from the invoice, so payments in range are kept even when the invoice date is outside the range. */
  invoiceNumber?: string | null;
  clientName?: string | null;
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

type PaymentRow = {
  invoiceId: number;
  date: Date;
  invoiceNumber: string;
  clientName: string;
  amountCents: number;
  method: string;
  note: string;
};

/**
 * Attach display fields to ledger rows. Rows whose invoice is in `rows` use
 * the invoice record. Rows for invoices outside `rows` are kept only when
 * the caller joined the invoice number and client name onto the entry; this
 * keeps cash received in the period even when the invoice was issued earlier.
 */
function paymentRows(rows: Invoice[], ledger: AccountingLedgerEntry[]): PaymentRow[] {
  const rowsById = new Map(rows.map(inv => [inv.id, inv]));
  const out: PaymentRow[] = [];
  for (const entry of ledger) {
    const inv = rowsById.get(entry.invoiceId);
    if (!inv && !entry.invoiceNumber) continue;
    out.push({
      invoiceId: entry.invoiceId,
      date: entry.receivedAt,
      invoiceNumber: inv?.invoiceNumber ?? entry.invoiceNumber ?? "",
      clientName: inv?.clientName ?? entry.clientName ?? "",
      amountCents: entry.amountCents,
      method: entry.method ?? "other",
      note: entry.note ?? "",
    });
  }
  return out;
}

/** Keep only ledger rows whose invoice is in this export's invoice list. */
function rowsForExportedInvoices(rows: Invoice[], ledger: AccountingLedgerEntry[]): PaymentRow[] {
  const ids = new Set(rows.map(inv => inv.id));
  return paymentRows(rows, ledger).filter(entry => ids.has(entry.invoiceId));
}

/** Payments-received ledger: one row per payment or refund, ordered by receipt date. */
export function buildPaymentsCsv(rows: Invoice[], ledger: AccountingLedgerEntry[] = []): string {
  const headers = csvRow(["Date Received", "Invoice No", "Customer", "Amount Received", "Method", "Note"]);
  const body = paymentRows(rows, ledger)
    .sort((a, b) => a.date.getTime() - b.date.getTime())
    .map(entry => csvRow([
      toCsvDate(entry.date),
      entry.invoiceNumber,
      entry.clientName,
      (entry.amountCents / 100).toFixed(2),
      entry.method,
      entry.note,
    ]));
  return [headers, ...body].join("\r\n");
}

/**
 * Monthly summary: accrual (invoices issued by creation month) vs. cash
 * (ledger entries by receipt month; refunds subtract). Buckets are UTC so
 * exports are reproducible regardless of server timezone.
 */
export function buildMonthlySummaryCsv(rows: Invoice[], ledger: AccountingLedgerEntry[] = []): string {
  const headers = csvRow(["Month", "Invoices issued", "Invoiced (accrual)", "Payments received (cash)"]);
  const months = new Map<string, { issuedCount: number; accrual: number; cash: number }>();

  const keyOf = (date: Date) => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
  const bucketOf = (key: string) => {
    const bucket = months.get(key) ?? { issuedCount: 0, accrual: 0, cash: 0 };
    months.set(key, bucket);
    return bucket;
  };
  for (const inv of rows) {
    const bucket = bucketOf(keyOf(inv.createdAt));
    bucket.issuedCount += 1;
    bucket.accrual += parseFloat(String(inv.amount));
  }
  for (const entry of paymentRows(rows, ledger)) {
    bucketOf(keyOf(entry.date)).cash += entry.amountCents / 100;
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

/** Summary figures for the export dialog preview. Mirrors the payments CSV. */
export function summarizeAccounting(
  rows: Invoice[],
  ledger: AccountingLedgerEntry[] = [],
): { invoiceCount: number; paidCount: number; invoicedTotal: number; paidTotal: number; outstandingTotal: number } {
  const byInvoice = new Map<number, Array<{ amountCents: number }>>();
  for (const entry of rowsForExportedInvoices(rows, ledger)) {
    const group = byInvoice.get(entry.invoiceId) ?? [];
    group.push({ amountCents: entry.amountCents });
    byInvoice.set(entry.invoiceId, group);
  }
  let invoicedCents = 0;
  let paidCents = 0;
  let paidCount = 0;
  for (const inv of rows) {
    const amountCents = invoiceAmountToCents(inv.amount);
    invoicedCents += amountCents;
    const summary = summarizeInvoicePayments(amountCents, byInvoice.get(inv.id) ?? []);
    paidCents += summary.paidCents;
    if (summary.state === "paid") paidCount += 1;
  }
  return {
    invoiceCount: rows.length,
    paidCount,
    invoicedTotal: invoicedCents / 100,
    paidTotal: paidCents / 100,
    outstandingTotal: (invoicedCents - paidCents) / 100,
  };
}
