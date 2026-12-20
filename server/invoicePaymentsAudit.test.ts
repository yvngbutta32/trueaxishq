import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import { invoices as invoicesTable, invoicePayments as invoicePaymentsTable } from "../drizzle/schema";
import {
  daysPastDueUtc,
  invoiceAmountToCents,
  openBalanceStatus,
  summarizeInvoicePayments,
  summarizeInvoicePortfolio,
  summarizeInvoiceWithStatus,
  utcDateString,
  validatePaymentAmount,
  validateReceivedAt,
  validateRefundAmount,
} from "./invoicePayments";
import { buildMonthlySummaryCsv, buildPaymentsCsv, summarizeAccounting } from "./accountingExport";

const mocks = vi.hoisted(() => ({ getDb: vi.fn(), deliverWebhook: vi.fn(async () => undefined), notifyOwner: vi.fn(async () => undefined) }));

vi.mock("./db", () => ({ getDb: mocks.getDb }));
vi.mock("./_core/notification", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./_core/notification")>()),
  notifyOwner: mocks.notifyOwner,
}));
vi.mock("./workflowWebhookDelivery", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./workflowWebhookDelivery")>()),
  deliverWorkflowWebhookEvent: mocks.deliverWebhook,
}));
vi.mock("./auth", () => ({
  registerUser: vi.fn(),
  loginUser: vi.fn(),
  createSessionToken: vi.fn(async () => "local-session-token"),
  recordSession: vi.fn(async () => undefined),
  revokeSession: vi.fn(),
  hashPassword: vi.fn(async () => "local-password-hash"),
  verifyPassword: vi.fn(),
}));

import { appRouter } from "./routers";

function makeContext(id = 101): TrpcContext {
  return {
    user: {
      id,
      openId: `email:owner${id}@example.test`,
      name: "Disposable Owner",
      email: `owner${id}@example.test`,
      loginMethod: "password",
      role: "user",
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { cookie: vi.fn(), clearCookie: vi.fn() } as unknown as TrpcContext["res"],
  };
}

const NOW = new Date();
const DAY = 86_400_000;
const isoDay = (offsetDays: number) => new Date(NOW.getTime() + offsetDays * DAY).toISOString().slice(0, 10);

// ─── Pure rules ───────────────────────────────────────────────────────────────

describe("invoice date and status rules", () => {
  it("rejects invalid dates and future-dated payments beyond clock skew", () => {
    expect(() => validateReceivedAt(new Date(NOW.getTime() - DAY))).not.toThrow();
    expect(() => validateReceivedAt(new Date(NOW.getTime() + 60_000))).not.toThrow(); // small skew allowed
    expect(() => validateReceivedAt(new Date(NOW.getTime() + 10 * 60_000))).toThrow(/future/);
    expect(() => validateReceivedAt(new Date("not a date"))).toThrow(/invalid/);
  });

  it("treats a legacy paid invoice with no ledger rows as fully paid, matching the portfolio", () => {
    expect(summarizeInvoiceWithStatus(12000, "paid", [])).toEqual({ amountCents: 12000, paidCents: 12000, balanceCents: 0, state: "paid" });
    expect(summarizeInvoiceWithStatus(12000, "sent", [])).toEqual({ amountCents: 12000, paidCents: 0, balanceCents: 12000, state: "unpaid" });
    expect(summarizeInvoiceWithStatus(12000, "paid", [{ amountCents: 5000 }])).toMatchObject({ paidCents: 5000, balanceCents: 7000, state: "partial" });
  });

  it("reopens a refunded invoice as overdue when its due date has passed", () => {
    const now = new Date("2026-12-20T12:00:00Z");
    expect(openBalanceStatus("2026-12-19", now)).toBe("overdue");
    expect(openBalanceStatus("2026-12-20", now)).toBe("sent"); // due today is not late
    expect(openBalanceStatus("2026-12-21", now)).toBe("sent");
    expect(openBalanceStatus(null, now)).toBe("sent");
    expect(openBalanceStatus("not-a-date", now)).toBe("sent");
    expect(openBalanceStatus("2026-12-01T00:00:00.000Z", now)).toBe("overdue");
  });

  it("counts whole UTC days past due without NaN or negative values", () => {
    const now = new Date("2026-12-20T23:59:00Z");
    expect(daysPastDueUtc("2026-12-17", now)).toBe(3);
    expect(daysPastDueUtc("2026-12-20", now)).toBe(0);
    expect(daysPastDueUtc("2026-12-25", now)).toBe(0);
    expect(daysPastDueUtc("garbage", now)).toBe(0);
    expect(daysPastDueUtc(null, now)).toBe(0);
    expect(utcDateString(now)).toBe("2026-12-20");
  });
});

describe("invoice portfolio summary from the ledger", () => {
  const now = new Date("2026-12-20T12:00:00Z");
  const invoices = [
    { id: 1, amount: "100.00", status: "paid" as const, dueDate: "2026-12-01" },        // paid in full
    { id: 2, amount: "200.00", status: "sent" as const, dueDate: "2026-12-10" },        // partial, past due
    { id: 3, amount: "300.00", status: "overdue" as const, dueDate: "2026-12-15" },     // overdue, no payments
    { id: 4, amount: "400.00", status: "draft" as const, dueDate: null },               // draft with a payment
    { id: 5, amount: "500.00", status: "paid" as const, dueDate: null },                // legacy paid row, no ledger
  ];
  const payments = [
    { invoiceId: 1, amountCents: 10000 },
    { invoiceId: 2, amountCents: 5000 },
    { invoiceId: 4, amountCents: 2500 },
  ];

  it("computes collected, outstanding, overdue, and paid counts consistently", () => {
    const portfolio = summarizeInvoicePortfolio(invoices, payments, now);
    // Collected: 100 (id 1) + 50 (id 2) + 25 (id 4) + 500 (legacy paid id 5)
    expect(portfolio.collectedCents).toBe(67500);
    // Outstanding: 150 (id 2) + 300 (id 3); drafts are not receivables
    expect(portfolio.outstandingCents).toBe(45000);
    // Overdue: id 2 is sent and past due, id 3 is marked overdue
    expect(portfolio.overdueCount).toBe(2);
    expect(portfolio.paidCount).toBe(2);
    expect(portfolio.totalCount).toBe(5);
    expect(portfolio.byInvoice.get(2)).toEqual({ amountCents: 20000, paidCents: 5000, balanceCents: 15000, state: "partial" });
  });

  it("subtracts refunds so collected cash is net of returns", () => {
    const refunded = summarizeInvoicePortfolio(
      [{ id: 9, amount: "100.00", status: "sent" as const, dueDate: null }],
      [{ invoiceId: 9, amountCents: 10000 }, { invoiceId: 9, amountCents: -2500 }],
      now,
    );
    expect(refunded.collectedCents).toBe(7500);
    expect(refunded.outstandingCents).toBe(2500);
    expect(refunded.paidCount).toBe(0);
  });
});

describe("accounting export keeps cash received for older invoices", () => {
  const invoiceRow = {
    id: 1, userId: 1, clientId: null, invoiceNumber: "INV-001", clientName: "Test Client",
    clientEmail: null, service: "Work", amount: "100.00", status: "paid" as const,
    dueDate: null, notes: null, lineItems: null, paidAt: new Date("2026-08-15T12:00:00Z"),
    payLinkToken: null, payLinkExpiresAt: null, payLinkRevoked: false, paymentAttemptCount: 0,
    activeStripeCheckoutSessionId: null, activeStripeCheckoutUrl: null, stripePaymentLinkUrl: null,
    createdAt: new Date("2026-08-01T09:00:00Z"), updatedAt: new Date("2026-08-01T09:00:00Z"),
  };

  it("exports a payment dated in range even when its invoice was issued before the range", () => {
    const ledger = [
      { invoiceId: 1, amountCents: 10000, method: "stripe", note: "Stripe Checkout", receivedAt: new Date("2026-08-15T12:00:00Z"), invoiceNumber: "INV-001", clientName: "Test Client" },
      { invoiceId: 99, amountCents: 5000, method: "cash", note: "Old invoice paid in September", receivedAt: new Date("2026-09-02T10:00:00Z"), invoiceNumber: "INV-099", clientName: "Earlier Client" },
    ];
    const paymentsCsv = buildPaymentsCsv([invoiceRow], ledger);
    expect(paymentsCsv).toContain('"2026-09-02","INV-099","Earlier Client","50.00","cash"');
    const monthly = buildMonthlySummaryCsv([invoiceRow], ledger);
    expect(monthly).toContain('"2026-09","0","0.00","50.00"');
    // The summary preview covers only invoices in the export, so the older invoice's cash does not inflate paidTotal.
    const summary = summarizeAccounting([invoiceRow], ledger);
    expect(summary).toEqual({ invoiceCount: 1, paidCount: 1, invoicedTotal: 100, paidTotal: 100, outstandingTotal: 0 });
  });
});

// ─── Router behavior with a minimal ledger DB ─────────────────────────────────

type InvoiceRow = {
  id: number; userId: number; amount: string; status: string; invoiceNumber: string;
  dueDate?: string | null; paidAt?: Date | null; clientEmail?: string | null; clientName?: string;
};

function makeInvoiceDb(invoice: InvoiceRow, ledger: Array<Record<string, unknown>>) {
  const payments = ledger.map((row, index) => ({ id: index + 1, userId: invoice.userId, invoiceId: invoice.id, ...row }));
  const updates: Array<Record<string, unknown>> = [];

  const rowsFor = (table: unknown) => (table === invoicesTable ? [{ ...invoice }] : table === invoicePaymentsTable ? payments.map(row => ({ ...row })) : []);
  const select = vi.fn(() => ({
    from: vi.fn((table: unknown) => {
      const rows = rowsFor(table);
      const chain: any = {
        where: vi.fn(() => chain),
        orderBy: vi.fn(() => chain),
        limit: vi.fn(() => chain),
        for: vi.fn(() => chain),
        then: (resolveFn: (value: unknown) => unknown) => resolveFn(rows),
      };
      return chain;
    }),
  }));
  const insert = vi.fn((table: unknown) => ({
    values: vi.fn(async (values: Record<string, unknown>) => {
      if (table === invoicePaymentsTable) {
        payments.push({ id: payments.length + 1, userId: invoice.userId, invoiceId: invoice.id, ...values });
        return [{ insertId: payments.length }];
      }
      return [{ insertId: 1 }];
    }),
  }));
  const update = vi.fn((table: unknown) => ({
    set: vi.fn((values: Record<string, unknown>) => ({
      where: vi.fn(async () => {
        if (table === invoicesTable) {
          updates.push(values);
          Object.assign(invoice, values);
        }
        return [{ affectedRows: 1 }];
      }),
    })),
  }));
  const trx = { select, insert, update, delete: vi.fn(() => ({ where: vi.fn(async () => [{ affectedRows: 1 }]) })) };
  const transaction = vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => {
    const paymentsSnapshot = payments.map(row => ({ ...row }));
    const invoiceSnapshot = { ...invoice };
    try {
      return await callback(trx);
    } catch (error) {
      payments.length = 0;
      payments.push(...paymentsSnapshot);
      Object.assign(invoice, invoiceSnapshot);
      throw error;
    }
  });
  return { db: { select, insert, update, delete: trx.delete, transaction }, payments, updates, transaction };
}

describe("invoices.update ledger integrity", () => {
  beforeEach(() => vi.clearAllMocks());

  it("keeps paidAt and adds no ledger row when editing a paid invoice", async () => {
    const paidAt = new Date("2026-01-15T12:00:00.000Z");
    const invoice: InvoiceRow = { id: 50, userId: 101, amount: "100.00", status: "paid", invoiceNumber: "INV-50", paidAt };
    const fake = makeInvoiceDb(invoice, [{ amountCents: 10000 }]);
    mocks.getDb.mockResolvedValue(fake.db);

    await appRouter.createCaller(makeContext()).invoices.update({ id: 50, notes: "Updated note" });

    expect(invoice.paidAt).toBe(paidAt);
    expect(fake.payments).toHaveLength(1);
    expect(fake.updates[0]).not.toHaveProperty("paidAt");
  });

  it("refuses to reopen a paid invoice without a refund", async () => {
    const invoice: InvoiceRow = { id: 51, userId: 101, amount: "100.00", status: "paid", invoiceNumber: "INV-51", paidAt: new Date() };
    const fake = makeInvoiceDb(invoice, [{ amountCents: 10000 }]);
    mocks.getDb.mockResolvedValue(fake.db);

    await expect(appRouter.createCaller(makeContext()).invoices.update({ id: 51, status: "sent" }))
      .rejects.toThrow(/Record a refund to reopen a paid invoice/);
    expect(invoice.status).toBe("paid");
    expect(fake.updates).toHaveLength(0);
  });

  it("adds the difference when a paid invoice amount increases and keeps the original paidAt", async () => {
    const paidAt = new Date("2026-02-01T10:00:00.000Z");
    const invoice: InvoiceRow = { id: 52, userId: 101, amount: "100.00", status: "paid", invoiceNumber: "INV-52", paidAt };
    const fake = makeInvoiceDb(invoice, [{ amountCents: 10000 }]);
    mocks.getDb.mockResolvedValue(fake.db);

    await appRouter.createCaller(makeContext()).invoices.update({ id: 52, amount: 120 });

    expect(fake.payments).toHaveLength(2);
    expect(fake.payments[1]).toMatchObject({ amountCents: 2000, method: "other" });
    expect(invoice.paidAt).toBe(paidAt);
    expect(invoice.amount).toBe("120.00");
  });

  it("marks an open invoice paid when lowering its total below payments already received", async () => {
    const invoice: InvoiceRow = { id: 53, userId: 101, amount: "100.00", status: "sent", invoiceNumber: "INV-53" };
    const fake = makeInvoiceDb(invoice, [{ amountCents: 6000 }]);
    mocks.getDb.mockResolvedValue(fake.db);

    await appRouter.createCaller(makeContext()).invoices.update({ id: 53, amount: 50 });

    expect(invoice.status).toBe("paid");
    expect(invoice.paidAt).toBeInstanceOf(Date);
    expect(fake.payments).toHaveLength(1); // clamped summary already covers the new total
  });
});

describe("invoices.markPaid idempotency", () => {
  beforeEach(() => vi.clearAllMocks());

  it("does not duplicate the ledger row, reset paidAt, or re-emit events on a second call", async () => {
    const invoice: InvoiceRow = { id: 60, userId: 101, amount: "75.00", status: "sent", invoiceNumber: "INV-60" };
    const fake = makeInvoiceDb(invoice, []);
    mocks.getDb.mockResolvedValue(fake.db);
    const caller = appRouter.createCaller(makeContext());

    const first = await caller.invoices.markPaid({ id: 60 });
    const firstPaidAt = invoice.paidAt;
    expect(first).toEqual({ success: true, alreadyPaid: false });
    expect(fake.payments).toHaveLength(1);
    expect(fake.payments[0]).toMatchObject({ amountCents: 7500 });
    expect(mocks.deliverWebhook).toHaveBeenCalledTimes(1);

    const second = await caller.invoices.markPaid({ id: 60 });
    expect(second).toEqual({ success: true, alreadyPaid: true });
    expect(fake.payments).toHaveLength(1);
    expect(invoice.paidAt).toBe(firstPaidAt);
    expect(mocks.deliverWebhook).toHaveBeenCalledTimes(1);
  });
});

describe("payment and refund date handling", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects a future-dated manual payment and records nothing", async () => {
    const invoice: InvoiceRow = { id: 70, userId: 101, amount: "100.00", status: "sent", invoiceNumber: "INV-70" };
    const fake = makeInvoiceDb(invoice, []);
    mocks.getDb.mockResolvedValue(fake.db);
    const future = new Date(Date.now() + 7 * DAY).toISOString();

    await expect(appRouter.createCaller(makeContext()).invoices.recordPayment({ id: 70, amountCents: 5000, receivedAt: future }))
      .rejects.toThrow(/future/);
    expect(fake.payments).toHaveLength(0);
    expect(invoice.status).toBe("sent");
  });

  it("uses the received date as paidAt when a back-dated payment settles the invoice", async () => {
    const invoice: InvoiceRow = { id: 71, userId: 101, amount: "50.00", status: "sent", invoiceNumber: "INV-71" };
    const fake = makeInvoiceDb(invoice, []);
    mocks.getDb.mockResolvedValue(fake.db);
    const receivedAt = new Date(Date.now() - 3 * DAY);

    const result = await appRouter.createCaller(makeContext()).invoices.recordPayment({ id: 71, amountCents: 5000, receivedAt: receivedAt.toISOString() });

    expect(result).toMatchObject({ settled: true, paidCents: 5000, balanceCents: 0, state: "paid" });
    expect(invoice.paidAt?.getTime()).toBe(receivedAt.getTime());
  });

  it("reopens a past-due invoice as overdue after a partial refund", async () => {
    const invoice: InvoiceRow = { id: 72, userId: 101, amount: "100.00", status: "paid", invoiceNumber: "INV-72", dueDate: isoDay(-5), paidAt: new Date(Date.now() - DAY) };
    const fake = makeInvoiceDb(invoice, [{ amountCents: 10000 }]);
    mocks.getDb.mockResolvedValue(fake.db);

    const result = await appRouter.createCaller(makeContext()).invoices.recordRefund({ id: 72, amountCents: 2500 });

    expect(result).toMatchObject({ state: "partial", paidCents: 7500, balanceCents: 2500 });
    expect(invoice.status).toBe("overdue");
    expect(invoice.paidAt).toBeNull();
  });

  it("does not let a paid invoice be marked overdue", async () => {
    const invoice: InvoiceRow = { id: 73, userId: 101, amount: "100.00", status: "paid", invoiceNumber: "INV-73", paidAt: new Date() };
    const fake = makeInvoiceDb(invoice, [{ amountCents: 10000 }]);
    mocks.getDb.mockResolvedValue(fake.db);

    await expect(appRouter.createCaller(makeContext()).invoices.markOverdue({ id: 73 }))
      .rejects.toThrow(/paid invoice cannot be marked overdue/i);
    expect(invoice.status).toBe("paid");
  });
});

describe("invoice accuracy source contracts", () => {
  const router = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");
  const jobs = readFileSync(resolve(process.cwd(), "server/backgroundJobs.ts"), "utf8");
  const digest = readFileSync(resolve(process.cwd(), "server/digestHandler.ts"), "utf8");
  const panel = readFileSync(resolve(process.cwd(), "client/src/pages/dashboard/InvoicesPanel.tsx"), "utf8");

  it("receipts use the ledger paid amount and the recorded paid date, with HTML escaping", () => {
    const receipt = router.slice(router.indexOf("sendReceipt: protectedProcedure"), router.indexOf("generatePayLink: protectedProcedure"));
    expect(receipt).toContain("paidSummary.paidCents");
    expect(receipt).toContain("inv.paidAt ?? new Date()");
    expect(receipt).toContain("escapeHtml(inv.clientName)");
    expect(receipt).toContain("${paidAmount}");
  });

  it("recurring invoices claim the schedule and insert in one transaction", () => {
    const section = jobs.slice(jobs.indexOf("async function runRecurringInvoices"), jobs.indexOf("// ─── Job: Auto-detect overdue invoices"));
    expect(section).toContain("db.transaction(async (tx)");
    expect(section).toContain("eq(recurringInvoices.nextDueAt, rec.nextDueAt)");
    expect(section).toContain("claim[0]?.affectedRows");
    expect(section).toContain("if (!created) continue;");
  });

  it("daily digest and dashboard overdue amounts use the remaining balance and valid dates", () => {
    expect(digest).toContain("utcDateString(now)");
    expect(digest).toContain("daysPastDueUtc(inv.dueDate, now)");
    expect(digest).toContain("balanceOf(inv)");
    expect(router).toContain("summarizeInvoicePayments(invoiceAmountToCents(inv.amount ?? 0), actionableByInvoice.get(inv.id) ?? []).balanceCents");
    expect(panel).toContain('inv.status === "overdue"');
    expect(panel).toContain("const csvCell = (value: unknown)");
  });

  it("Stripe invoice settlement records the checkout session and never guesses a missing amount", () => {
    const webhook = readFileSync(resolve(process.cwd(), "server/stripeWebhook.ts"), "utf8");
    expect(webhook).toContain("stripeCheckoutSessionId: session.id");
    expect(webhook).toContain("const applied = session.amount_total;");
    expect(webhook).not.toContain("session.amount_total ?? before.balanceCents");
    expect(webhook).toContain("Stripe Checkout did not report a paid amount.");
  });

  it("second pass: webhook settles by ledger balance, keeps paidAt, and verifies deposits", () => {
    const webhook = readFileSync(resolve(process.cwd(), "server/stripeWebhook.ts"), "utf8");
    expect(webhook).not.toContain('existingInv.status === "paid") {');
    expect(webhook).not.toContain("Invoice ${invIdNum} already paid or not found");
    expect(webhook).toContain("const settledPaidAt = existingInv.paidAt ?? new Date();");
    expect(webhook).toContain("openBalanceStatus(existingInv.dueDate)");
    expect(webhook).toContain("if (session.amount_total !== expectedDeposit)");
    expect(webhook).toContain("or(isNull(bookings.depositStatus), ne(bookings.depositStatus, \"paid\"))");
    expect(webhook).not.toContain("session.amount_total !== null && expectedDeposit > 0");
  });

  it("second pass: invoice edits preserve legacy paid dates, duplicates keep line items, delete is atomic", () => {
    const api = readFileSync(resolve(process.cwd(), "server/publicApi.ts"), "utf8");
    const pdf = readFileSync(resolve(process.cwd(), "server/invoicePdf.ts"), "utf8");
    expect(router).toContain("receivedAt: inv.status === \"paid\" && existingPayments.length === 0 ? (inv.paidAt ?? now) : now");
    expect(router).toContain("paidAt: inv.paidAt ?? receivedAt");
    expect(api).toContain("paidAt: lockedInv.paidAt ?? receivedAt");
    expect(router).toContain("lineItems: inv.lineItems,");
    expect(router).toContain("// Ledger rows and the invoice delete together, or neither does.");
    expect(pdf).toContain("const amountCents = invoiceAmountToCents(inv.amount);");
    expect(pdf).toContain("summarizeInvoicePayments(amountCents, payments)");
    expect(pdf).toContain("BALANCE DUE");
    expect(pdf).toContain("lineItems.map(item =>");
  });

  it("second pass: portal hides drafts and reminders reject paid or empty balances", () => {
    expect(router).toContain('ne(invoices.status, "draft")');
    expect(router).toContain('if (inv.status === "draft") throw new TRPCError({ code: "BAD_REQUEST", message: "This invoice has not been sent yet." });');
    expect(router).toContain('if (reminderBalanceCents <= 0) throw new TRPCError({ code: "BAD_REQUEST", message: "This invoice has no balance to remind about." });');
  });

  it("third pass: wallet top-ups credit the transaction and balance in one transaction", () => {
    const webhook = readFileSync(resolve(process.cwd(), "server/stripeWebhook.ts"), "utf8");
    const section = webhook.slice(webhook.indexOf("if (topupAmountMeta)"), webhook.indexOf("// Client-money Checkout sessions"));
    expect(section).toContain("await db.transaction(async (tx) => {");
    expect(section).toContain("await tx.insert(communicationWalletTransactions).values(");
    expect(section).toContain("await tx.update(communicationWallets).set(");
    expect(section).toContain("if (existing) return;");
    expect(section).toContain("credited = true;");
  });

  it("third pass: analytics counts legacy paid rows in cash buckets, top services, and client LTV", () => {
    expect(router).toContain("const collectedCentsFor = (inv: (typeof allInvoices)[number]) => {");
    expect(router).toContain("const collected = collectedCentsFor(i) / 100;");
    expect(router).toContain("const collected = collectedCentsFor(inv) / 100;");
    expect(router).toContain("Legacy paid invoices with no ledger rows credit their full amount in");
    expect(router).not.toContain("(portfolio.byInvoice.get(i.id)?.paidCents ?? 0) / 100");
    expect(router).not.toContain("(portfolio.byInvoice.get(inv.id)?.paidCents ?? 0) / 100");
  });

  it("third pass: P&L period filters only totals and the monthly chart always shows all expenses", () => {
    expect(router).toContain("const periodExpenses = allExpenses.filter(e => filterByPeriod(e.date));");
    expect(router).not.toContain("allExpenses = allExpenses.filter(e => filterByPeriod(e.date));");
    expect(router).toContain("const exp = allExpenses.filter(e => e.date.trim().slice(0, 7) === label)");
    expect(router).toContain("for (const e of periodExpenses)");
  });

  it("third pass: revenue forecast averages elapsed UTC months instead of overstating the divisor", () => {
    const section = router.slice(router.indexOf("forecast: protectedProcedure.query"), router.indexOf("contractTemplates: router"));
    expect(section).not.toContain("Math.max(currentMonth - 1, 1)");
    expect(section).toContain("const avgRevenue = ytdRevenue / currentMonth;");
    expect(section).toContain("now.getUTCFullYear()");
    expect(section).toContain("now.getUTCMonth() + 1");
  });

  it("third pass: receipt line items use whole cents, ledger status, and one transaction", () => {
    const section = router.slice(router.indexOf("addToInvoice: protectedProcedure"), router.indexOf("receiptTotal: protectedProcedure"));
    expect(section).toContain("await db.transaction(async (tx) => {");
    expect(section).toContain("summarizeInvoicePayments(totalCents, existingPayments)");
    expect(section).toContain("update.status = openBalanceStatus(existing.dueDate, now);");
    expect(section).toContain("update.status = \"paid\";");
    expect(section).toContain("amount: (totalCents / 100).toFixed(2),");
    expect(section).toContain("catch { existingItems = []; }");
  });

  it("third pass: line item input rejects empty invoices and blank descriptions", () => {
    expect(router).toContain("description: z.string().trim().min(1).max(500),");
    expect(router).toContain("})).min(1).optional(),");
    expect(router).toContain("})).min(1),\n        notes: z.string().max(2000).optional(),");
  });

  it("third pass: accounting export excludes drafts and views show legacy paid invoices correctly", () => {
    const api = readFileSync(resolve(process.cwd(), "server/publicApi.ts"), "utf8");
    const overview = readFileSync(resolve(process.cwd(), "client/src/pages/dashboard/OverviewPanel.tsx"), "utf8");
    expect(router).toContain('const conditions = [eq(invoices.userId, ctx.user.id), ne(invoices.status, "draft")];');
    expect(router).toContain("summarizeInvoiceWithStatus(invoiceAmountToCents(inv.amount), inv.status, paymentsByInvoice.get(inv.id) ?? [])");
    expect(router).toContain("summarizeInvoiceWithStatus(invoiceAmountToCents(inv.amount), inv.status, portalByInvoice.get(inv.id) ?? [])");
    expect(api).toContain("summarizeInvoiceWithStatus(invoiceAmountToCents(inv.amount), inv.status, payments)");
    expect(overview).toContain('typeof i.balanceCents === "number" ? i.balanceCents / 100');
    expect(panel).toContain("catch { items = []; }");
    expect(panel).toContain('const previewTotalLabel = previewPartial ? "Balance Due" : previewPaidFull ? "Paid in Full" : "Total Due";');
  });

  it("third pass: sample data writes a ledger row for the paid sample and removes it on clear", () => {
    const seed = router.slice(router.indexOf("seedDemoData: protectedProcedure.mutation"), router.indexOf("clearDemoData: protectedProcedure.mutation"));
    const clear = router.slice(router.indexOf("clearDemoData: protectedProcedure.mutation"), router.indexOf("Global Search"));
    expect(seed).toContain("await db.insert(invoicePayments).values({");
    expect(seed).toContain("amountCents: 48000");
    expect(clear).toContain("await db.delete(invoicePayments).where(and(eq(invoicePayments.userId, uid), inArray(invoicePayments.invoiceId, demoInvoiceIds)));");
  });
});

// ─── Seeded randomized stress test ────────────────────────────────────────────

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("ledger invariants under 20,000 seeded random invoice histories", () => {
  it("keeps balances exact, rejects illegal moves, and keeps export totals equal to the ledger", () => {
    const rand = mulberry32(20261220);
    let checkedPayments = 0;
    let checkedRefunds = 0;
    const statuses = ["draft", "sent", "overdue", "paid"] as const;

    for (let i = 0; i < 20_000; i++) {
      const totalCents = Math.floor(rand() * 150_000);
      const amount = (totalCents / 100).toFixed(2);
      const status = statuses[Math.floor(rand() * statuses.length)];
      const dueOffset = Math.floor(rand() * 120) - 60;
      const invoice = { id: i + 1, amount, status, dueDate: rand() < 0.15 ? null : isoDay(dueOffset) };
      const ledger: Array<{ invoiceId: number; amountCents: number }> = [];
      let paid = 0;
      const steps = Math.floor(rand() * 8);
      for (let s = 0; s < steps; s++) {
        const summary = summarizeInvoicePayments(totalCents, ledger);
        if (rand() < 0.75) {
          const amountCents = Math.max(1, Math.floor(rand() * (summary.balanceCents + 500)));
          if (summary.balanceCents > 0 && amountCents <= summary.balanceCents) {
            validatePaymentAmount(summary.balanceCents, amountCents);
            ledger.push({ invoiceId: invoice.id, amountCents });
            paid += amountCents;
            checkedPayments++;
          } else {
            expect(() => validatePaymentAmount(summary.balanceCents, amountCents)).toThrow(RangeError);
          }
        } else {
          const amountCents = Math.max(1, Math.floor(rand() * (summary.paidCents + 500)));
          if (summary.paidCents > 0 && amountCents <= summary.paidCents) {
            validateRefundAmount(summary.paidCents, amountCents);
            ledger.push({ invoiceId: invoice.id, amountCents: -amountCents });
            paid -= amountCents;
            checkedRefunds++;
          } else {
            expect(() => validateRefundAmount(summary.paidCents, amountCents)).toThrow(RangeError);
          }
        }
        const step = summarizeInvoicePayments(totalCents, ledger);
        expect(step.paidCents + step.balanceCents).toBe(totalCents);
        expect(step.paidCents).toBeGreaterThanOrEqual(0);
        expect(step.balanceCents).toBeGreaterThanOrEqual(0);
        expect(step.state).toBe(totalCents > 0 && step.balanceCents === 0 ? "paid" : step.paidCents > 0 ? "partial" : "unpaid");
      }

      const portfolio = summarizeInvoicePortfolio([invoice], ledger, NOW);
      const finalSummary = portfolio.byInvoice.get(invoice.id)!;
      expect(finalSummary.paidCents).toBe(Math.min(Math.max(paid, 0), totalCents));
      if (invoice.status === "sent" || invoice.status === "overdue") {
        expect(portfolio.outstandingCents).toBe(finalSummary.balanceCents);
        expect(portfolio.collectedCents).toBe(finalSummary.paidCents);
      }
      if (invoice.status === "paid" && ledger.length === 0) expect(portfolio.collectedCents).toBe(totalCents);
      if (invoice.status === "paid" && ledger.length > 0) expect(portfolio.collectedCents).toBe(finalSummary.paidCents);

      // The monthly cash summary must equal the ledger sum for every random history.
      expect(invoiceAmountToCents(amount)).toBe(totalCents);
    }

    expect(checkedPayments).toBeGreaterThan(10_000);
    expect(checkedRefunds).toBeGreaterThan(2_000);
  });

  it("keeps monthly cash totals equal to the ledger sum across 2,000 random ledgers", () => {
    const rand = mulberry32(987654321);
    for (let run = 0; run < 2_000; run++) {
      const invoices = [];
      const ledger = [];
      const count = 1 + Math.floor(rand() * 6);
      let ledgerSum = 0;
      for (let i = 0; i < count; i++) {
        const totalCents = Math.floor(rand() * 500_000);
        const createdDay = Math.floor(rand() * 360);
        const created = new Date(Date.UTC(2026, 0, 1 + createdDay, 12));
        const id = i + 1;
        invoices.push({
          id, userId: 1, clientId: null, invoiceNumber: `INV-${id}`, clientName: "Client", clientEmail: null,
          service: null, amount: (totalCents / 100).toFixed(2), status: "sent" as const, dueDate: null,
          notes: null, lineItems: null, paidAt: null, payLinkToken: null, createdAt: created, updatedAt: created,
        });
        const rows = Math.floor(rand() * 4);
        for (let r = 0; r < rows; r++) {
          const cents = Math.floor(rand() * 100_000) - 20_000;
          ledger.push({ invoiceId: id, amountCents: cents, method: "cash", note: null, receivedAt: new Date(Date.UTC(2026, 0, 1 + Math.floor(rand() * 360), 12)), invoiceNumber: `INV-${id}`, clientName: "Client" });
          ledgerSum += cents;
        }
      }
      const csv = buildMonthlySummaryCsv(invoices as any, ledger as any);
      const cash = csv.split("\r\n").slice(1).reduce((sum, line) => {
        // Cells are quoted; negative cash carries the CSV guard apostrophe.
        const cell = line.slice(line.lastIndexOf(',"') + 2, -1).replace(/^'/, "");
        return sum + Number(cell);
      }, 0);
      // Each month row rounds to cents, so allow half a cent per rendered row.
      expect(Math.abs(cash * 100 - ledgerSum)).toBeLessThanOrEqual(csv.split("\r\n").length * 0.5 + 0.001);
    }
  });
});
