import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import { invoices as invoicesTable, invoicePayments as invoicePaymentsTable, stripeAccounts as stripeAccountsTable } from "../drizzle/schema";
import { invoiceAmountToCents, summarizeInvoicePayments, validatePaymentAmount } from "./invoicePayments";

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
import { processEvent as processStripeEvent } from "./stripeWebhook";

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

describe("invoice payment ledger rules", () => {
  it("converts decimal amounts to exact integer cents", () => {
    expect(invoiceAmountToCents("100.00")).toBe(10000);
    expect(invoiceAmountToCents("19.99")).toBe(1999);
    expect(invoiceAmountToCents(0.1 + 0.2)).toBe(30);
    expect(invoiceAmountToCents("not-a-number")).toBe(0);
  });

  it("splits an invoice into paid, partial, and paid states with an exact balance", () => {
    expect(summarizeInvoicePayments(10000, [])).toEqual({ amountCents: 10000, paidCents: 0, balanceCents: 10000, state: "unpaid" });
    expect(summarizeInvoicePayments(10000, [{ amountCents: 2500 }])).toEqual({ amountCents: 10000, paidCents: 2500, balanceCents: 7500, state: "partial" });
    expect(summarizeInvoicePayments(10000, [{ amountCents: 2500 }, { amountCents: 7500 }])).toEqual({ amountCents: 10000, paidCents: 10000, balanceCents: 0, state: "paid" });
    // Overpayment never creates a negative balance.
    expect(summarizeInvoicePayments(10000, [{ amountCents: 12000 }])).toEqual({ amountCents: 10000, paidCents: 10000, balanceCents: 0, state: "paid" });
  });

  it("rejects zero, negative, fractional, and over-balance payments", () => {
    expect(() => validatePaymentAmount(5000, 0)).toThrow(RangeError);
    expect(() => validatePaymentAmount(5000, -100)).toThrow(RangeError);
    expect(() => validatePaymentAmount(5000, 12.5)).toThrow(RangeError);
    expect(() => validatePaymentAmount(5000, 5001)).toThrow(/cannot exceed/);
    expect(() => validatePaymentAmount(0, 100)).toThrow(/no remaining balance/);
    expect(() => validatePaymentAmount(5000, 5000)).not.toThrow();
  });

  it("ships a forward migration and matching schema for the payment ledger", () => {
    const sql = readFileSync(resolve(process.cwd(), "drizzle/0094_invoice_payments.sql"), "utf8");
    const schema = readFileSync(resolve(process.cwd(), "drizzle/schema.ts"), "utf8");
    const webhook = readFileSync(resolve(process.cwd(), "server/stripeWebhook.ts"), "utf8");
    expect(sql).toContain("CREATE TABLE `invoicePayments`");
    expect(sql).toContain("amountCents");
    expect(sql).toContain("invoicePayments_invoiceId_idx");
    const backfill = readFileSync(resolve(process.cwd(), "drizzle/0095_backfill_invoice_payments.sql"), "utf8");
    expect(backfill).toContain("INSERT INTO `invoicePayments`");
    expect(backfill).toContain("LEFT JOIN `invoicePayments`");
    expect(backfill).toContain("`p`.`id` IS NULL");
    expect(schema).toContain('mysqlTable("invoicePayments"');
    expect(webhook).toContain("before.balanceCents");
    expect(webhook).toContain('method: "stripe"');
  });
});

type PaymentRow = { amountCents: number };

/** Minimal in-memory DB for the invoices.recordPayment / list / delete procedures. */
function makeLedgerDb(
  invoice: { id: number; userId: number; amount: string; status: string; invoiceNumber: string },
  ledger: PaymentRow[],
  options: { viewerId?: number | null; failInvoiceUpdate?: boolean } = {},
) {
  const viewerId = options.viewerId ?? null;
  const payments: Array<Record<string, unknown>> = ledger.map((row, index) => ({ id: index + 1, ...row }));
  const updates: Array<Record<string, unknown>> = [];
  const webhookInserts: unknown[] = [];

  const whereResult = (table: unknown) => {
    const invoiceVisible = viewerId === null || viewerId === invoice.userId;
    // Return snapshots so a later insert cannot mutate an earlier select result.
    const rows = table === invoicesTable ? (invoiceVisible ? [{ ...invoice }] : [])
      : table === invoicePaymentsTable ? payments.map(row => ({ ...row }))
      : table === stripeAccountsTable ? [{ id: 1 }]
      : [];
    const chain: any = {
      limit: vi.fn(() => chain),
      orderBy: vi.fn(() => chain),
      for: vi.fn(() => chain),
      then: (resolveFn: (value: unknown) => unknown) => resolveFn(rows),
    };
    return chain;
  };

  const select = vi.fn(() => ({
    from: vi.fn((table: unknown) => ({
      where: vi.fn(() => whereResult(table)),
      orderBy: vi.fn(() => whereResult(table)),
    })),
  }));

  const insert = vi.fn((table: unknown) => ({
    values: vi.fn(async (values: Record<string, unknown>) => {
      if (table === invoicePaymentsTable) {
        payments.push({ id: payments.length + 1, ...values });
        return [{ insertId: payments.length }];
      }
      webhookInserts.push(values);
      return [{ insertId: 1 }];
    }),
  }));

  const update = vi.fn((table: unknown) => ({
    set: vi.fn((values: Record<string, unknown>) => ({
      where: vi.fn(async () => {
        if (table === invoicesTable) {
          if (options.failInvoiceUpdate) throw new Error("ER_LOCK_DEADLOCK: simulated invoice update failure");
          updates.push(values);
          Object.assign(invoice, values);
        }
        return [{ affectedRows: 1 }];
      }),
    })),
  }));

  const del = vi.fn(() => ({ where: vi.fn(async () => [{ affectedRows: 1 }]) }));
  const trx = { select, insert, update, delete: del };

  // Fake transaction: committed changes stay; a throw restores the snapshot.
  const transaction = vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => {
    const paymentsSnapshot = payments.map(row => ({ ...row }));
    const invoiceSnapshot = { ...invoice };
    const updatesBefore = updates.length;
    try {
      return await callback(trx);
    } catch (error) {
      payments.length = 0;
      payments.push(...paymentsSnapshot);
      Object.assign(invoice, invoiceSnapshot);
      updates.length = updatesBefore;
      throw error;
    }
  });

  const db = { select, insert, update, delete: del, transaction };
  return { db, payments, updates, webhookInserts, transaction };
}

describe("invoices.recordPayment", () => {
  beforeEach(() => vi.clearAllMocks());

  it("records a partial payment and leaves the invoice open", async () => {
    const invoice = { id: 7, userId: 101, amount: "1000.00", status: "sent", invoiceNumber: "INV-7" };
    const fake = makeLedgerDb(invoice, []);
    mocks.getDb.mockResolvedValue(fake.db);
    const caller = appRouter.createCaller(makeContext(101));

    const result = await caller.invoices.recordPayment({ id: 7, amountCents: 25000, method: "cash", note: "Deposit" });

    expect(result).toEqual({ success: true, paidCents: 25000, balanceCents: 75000, state: "partial", settled: false });
    expect(fake.payments).toHaveLength(1);
    expect(fake.payments[0].method).toBe("cash");
    expect(fake.updates).toHaveLength(0);
    expect(mocks.deliverWebhook).not.toHaveBeenCalled();
  });

  it("settles the invoice and emits app.invoice.paid when the balance reaches zero", async () => {
    const invoice = { id: 8, userId: 101, amount: "500.00", status: "sent", invoiceNumber: "INV-8" };
    const fake = makeLedgerDb(invoice, [{ amountCents: 20000 }]);
    mocks.getDb.mockResolvedValue(fake.db);
    const caller = appRouter.createCaller(makeContext(101));

    const result = await caller.invoices.recordPayment({ id: 8, amountCents: 30000, method: "check" });

    expect(result).toEqual({ success: true, paidCents: 50000, balanceCents: 0, state: "paid", settled: true });
    expect(fake.updates).toHaveLength(1);
    expect(fake.updates[0]).toMatchObject({ status: "paid" });
    expect(mocks.deliverWebhook).toHaveBeenCalledWith(expect.anything(), 101, "app.invoice.paid", expect.objectContaining({ invoiceId: 8, amount: 500 }));
  });

  it("rejects overpayment and a second payment on a settled invoice", async () => {
    const invoice = { id: 9, userId: 101, amount: "300.00", status: "sent", invoiceNumber: "INV-9" };
    const fake = makeLedgerDb(invoice, [{ amountCents: 30000 }]);
    mocks.getDb.mockResolvedValue(fake.db);
    const caller = appRouter.createCaller(makeContext(101));

    await expect(caller.invoices.recordPayment({ id: 9, amountCents: 100 })).rejects.toThrow(/no remaining balance/);
    expect(fake.payments).toHaveLength(1);

    const invoice2 = { id: 10, userId: 101, amount: "100.00", status: "sent", invoiceNumber: "INV-10" };
    const fake2 = makeLedgerDb(invoice2, []);
    mocks.getDb.mockResolvedValue(fake2.db);
    await expect(caller.invoices.recordPayment({ id: 10, amountCents: 10001 })).rejects.toThrow(/cannot exceed/);
    expect(fake2.payments).toHaveLength(0);
  });

  it("does not let a different owner pay or list an invoice", async () => {
    const invoice = { id: 11, userId: 101, amount: "100.00", status: "sent", invoiceNumber: "INV-11" };
    const fake = makeLedgerDb(invoice, [], { viewerId: 202 });
    mocks.getDb.mockResolvedValue(fake.db);
    const otherCaller = appRouter.createCaller(makeContext(202));

    await expect(otherCaller.invoices.recordPayment({ id: 11, amountCents: 100 })).rejects.toThrow(/Invoice not found/);
    expect(fake.payments).toHaveLength(0);
  });

  it("rolls back the ledger insert when the settlement update fails", async () => {
    const invoice = { id: 12, userId: 101, amount: "100.00", status: "sent", invoiceNumber: "INV-12" };
    const fake = makeLedgerDb(invoice, [], { failInvoiceUpdate: true });
    mocks.getDb.mockResolvedValue(fake.db);
    const caller = appRouter.createCaller(makeContext(101));

    await expect(caller.invoices.recordPayment({ id: 12, amountCents: 10000, method: "cash" })).rejects.toThrow(/simulated invoice update failure/);

    expect(fake.transaction).toHaveBeenCalledTimes(1);
    expect(fake.payments).toHaveLength(0); // payment row rolled back
    expect(fake.updates).toHaveLength(0);
    expect(invoice.status).toBe("sent"); // invoice stays open
    expect(mocks.deliverWebhook).not.toHaveBeenCalled();
  });
});

describe("invoices.markPaid ledger transaction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rolls back the ledger row when the paid-status update fails", async () => {
    const invoice = { id: 13, userId: 101, amount: "100.00", status: "sent", invoiceNumber: "INV-13" };
    const fake = makeLedgerDb(invoice, [], { failInvoiceUpdate: true });
    mocks.getDb.mockResolvedValue(fake.db);
    const caller = appRouter.createCaller(makeContext(101));

    await expect(caller.invoices.markPaid({ id: 13 })).rejects.toThrow(/simulated invoice update failure/);

    expect(fake.transaction).toHaveBeenCalledTimes(1);
    expect(fake.payments).toHaveLength(0);
    expect(invoice.status).toBe("sent");
    expect(mocks.deliverWebhook).not.toHaveBeenCalled();
  });
});

describe("invoices.recordRefund ledger transaction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("records a partial refund as a negative ledger row and reopens a paid invoice", async () => {
    const invoice = { id: 14, userId: 101, amount: "100.00", status: "paid", invoiceNumber: "INV-14" };
    const fake = makeLedgerDb(invoice, [{ amountCents: 10000 }]);
    mocks.getDb.mockResolvedValue(fake.db);
    const caller = appRouter.createCaller(makeContext(101));

    const result = await caller.invoices.recordRefund({ id: 14, amountCents: 2500, method: "card", note: "Service credit" });

    expect(result).toEqual({ success: true, refundedCents: 2500, paidCents: 7500, balanceCents: 2500, state: "partial" });
    expect(fake.payments).toHaveLength(2);
    expect(fake.payments[1]).toMatchObject({ amountCents: -2500, method: "card" });
    expect(fake.updates[0]).toMatchObject({ status: "sent", paidAt: null });
    expect(invoice.status).toBe("sent");
  });

  it("reopens the invoice as unpaid after a full refund", async () => {
    const invoice = { id: 16, userId: 101, amount: "100.00", status: "paid", invoiceNumber: "INV-16" };
    const fake = makeLedgerDb(invoice, [{ amountCents: 10000 }]);
    mocks.getDb.mockResolvedValue(fake.db);
    const caller = appRouter.createCaller(makeContext(101));

    const result = await caller.invoices.recordRefund({ id: 16, amountCents: 10000, method: "stripe" });

    expect(result).toEqual({ success: true, refundedCents: 10000, paidCents: 0, balanceCents: 10000, state: "unpaid" });
    expect(invoice.status).toBe("sent");
    // A second refund cannot exceed what is still paid.
    await expect(caller.invoices.recordRefund({ id: 16, amountCents: 1 })).rejects.toThrow(/no recorded payments to refund/);
  });

  it("rejects a refund above the amount paid", async () => {
    const invoice = { id: 15, userId: 101, amount: "100.00", status: "sent", invoiceNumber: "INV-15" };
    const fake = makeLedgerDb(invoice, [{ amountCents: 4000 }]);
    mocks.getDb.mockResolvedValue(fake.db);
    const caller = appRouter.createCaller(makeContext(101));

    await expect(caller.invoices.recordRefund({ id: 15, amountCents: 4001 })).rejects.toThrow(/cannot exceed the amount paid/);
    expect(fake.payments).toHaveLength(1);
    expect(invoice.status).toBe("sent");
  });
});

describe("invoices.update status paid settles the ledger", () => {
  beforeEach(() => vi.clearAllMocks());

  it("records the remaining balance when the edit form marks an invoice paid", async () => {
    const invoice = { id: 40, userId: 101, amount: "100.00", status: "sent", invoiceNumber: "INV-40" };
    const fake = makeLedgerDb(invoice, [{ amountCents: 2500 }]);
    mocks.getDb.mockResolvedValue(fake.db);
    const caller = appRouter.createCaller(makeContext(101));

    await caller.invoices.update({ id: 40, status: "paid", notes: "Paid in cash" });

    expect(fake.payments).toHaveLength(2);
    expect(fake.payments[1]).toMatchObject({ amountCents: 7500, method: "other" });
    expect(invoice.status).toBe("paid");
  });

  it("does not add a ledger row for ordinary edits", async () => {
    const invoice = { id: 41, userId: 101, amount: "100.00", status: "sent", invoiceNumber: "INV-41" };
    const fake = makeLedgerDb(invoice, []);
    mocks.getDb.mockResolvedValue(fake.db);
    const caller = appRouter.createCaller(makeContext(101));

    await caller.invoices.update({ id: 41, notes: "Call before arriving" });

    expect(fake.payments).toHaveLength(0);
    expect(invoice.status).toBe("sent");
  });
});

describe("invoices.markPaid backfills a paid invoice with no ledger row", () => {
  beforeEach(() => vi.clearAllMocks());

  it("adds the missing ledger row when an already-paid invoice has no payments recorded", async () => {
    const invoice = { id: 42, userId: 101, amount: "60.00", status: "paid", invoiceNumber: "INV-42" };
    const fake = makeLedgerDb(invoice, []);
    mocks.getDb.mockResolvedValue(fake.db);
    const caller = appRouter.createCaller(makeContext(101));

    await caller.invoices.markPaid({ id: 42 });

    expect(fake.payments).toHaveLength(1);
    expect(fake.payments[0]).toMatchObject({ amountCents: 6000, method: "other" });
  });
});

describe("terminal.recordCardPresent ledger transaction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("records a card-present payment in the ledger and settles the balance", async () => {
    const invoice = { id: 30, userId: 101, amount: "80.00", status: "sent", invoiceNumber: "INV-30" };
    const fake = makeLedgerDb(invoice, []);
    mocks.getDb.mockResolvedValue(fake.db);
    const caller = appRouter.createCaller(makeContext(101));

    const result = await caller.terminal.recordCardPresent({ invoiceId: 30, readerNote: "Counter reader" });

    expect(result).toMatchObject({ success: true, paidCents: 8000, balanceCents: 0, state: "paid", settled: true });
    expect(fake.payments).toHaveLength(1);
    expect(fake.payments[0]).toMatchObject({ amountCents: 8000, method: "card" });
    expect(fake.updates[0]).toMatchObject({ status: "paid" });
    expect(mocks.deliverWebhook).toHaveBeenCalledWith(expect.anything(), 101, "app.invoice.paid", expect.objectContaining({ invoiceId: 30, method: "card_present" }));
  });

  it("records a partial card-present payment without marking the invoice paid", async () => {
    const invoice = { id: 31, userId: 101, amount: "80.00", status: "sent", invoiceNumber: "INV-31" };
    const fake = makeLedgerDb(invoice, [{ amountCents: 2000 }]);
    mocks.getDb.mockResolvedValue(fake.db);
    const caller = appRouter.createCaller(makeContext(101));

    const result = await caller.terminal.recordCardPresent({ invoiceId: 31, amountCents: 3000 });

    expect(result).toMatchObject({ paidCents: 5000, balanceCents: 3000, state: "partial", settled: false });
    expect(fake.updates).toHaveLength(0);
    expect(mocks.deliverWebhook).not.toHaveBeenCalled();
  });
});

describe("Stripe webhook invoice settlement transaction", () => {
  beforeEach(() => vi.clearAllMocks());
  const session = {
    id: "cs_test_ledger",
    metadata: { invoice_id: "21", client_name: "Jane" },
    payment_status: "paid",
    amount_total: 10000,
    customer: null,
    subscription: null,
  };

  it("rolls back the Stripe ledger row when the paid-status update fails", async () => {
    const invoice = { id: 21, userId: 101, amount: "100.00", status: "sent", invoiceNumber: "INV-21" };
    const fake = makeLedgerDb(invoice, [], { failInvoiceUpdate: true });
    mocks.getDb.mockResolvedValue(fake.db);

    await expect(processStripeEvent("checkout.session.completed", session as any, "acct_test")).rejects.toThrow(/simulated invoice update failure/);

    expect(fake.transaction).toHaveBeenCalledTimes(1);
    expect(fake.payments).toHaveLength(0);
    expect(invoice.status).toBe("sent");
    expect(mocks.notifyOwner).not.toHaveBeenCalled();
  });

  it("commits the Stripe ledger row and paid status together", async () => {
    const invoice = { id: 22, userId: 101, amount: "100.00", status: "sent", invoiceNumber: "INV-22" };
    const fake = makeLedgerDb(invoice, [], {});
    mocks.getDb.mockResolvedValue(fake.db);

    await processStripeEvent("checkout.session.completed", { ...session, metadata: { invoice_id: "22", client_name: "Jane" } } as any, "acct_test");

    expect(fake.transaction).toHaveBeenCalledTimes(1);
    expect(fake.payments).toHaveLength(1);
    expect(fake.payments[0].method).toBe("stripe");
    expect(invoice.status).toBe("paid");
  });

  it("records a partial Stripe payment and leaves the invoice open with a remaining balance", async () => {
    const invoice = { id: 23, userId: 101, amount: "100.00", status: "sent", invoiceNumber: "INV-23" };
    const fake = makeLedgerDb(invoice, [], {});
    mocks.getDb.mockResolvedValue(fake.db);

    await processStripeEvent("checkout.session.completed", { ...session, amount_total: 4000, metadata: { invoice_id: "23", client_name: "Jane" } } as any, "acct_test");

    expect(fake.transaction).toHaveBeenCalledTimes(1);
    expect(fake.payments).toHaveLength(1);
    expect(fake.payments[0]).toMatchObject({ amountCents: 4000, method: "stripe" });
    expect(invoice.status).toBe("sent");
    expect(fake.updates.at(-1)).toMatchObject({ activeStripeCheckoutSessionId: null });
    expect(mocks.notifyOwner).toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringContaining("Partial Payment") }));
  });

  it("tags the ledger row with the checkout session id for idempotent replays", async () => {
    const invoice = { id: 24, userId: 101, amount: "100.00", status: "sent", invoiceNumber: "INV-24" };
    const fake = makeLedgerDb(invoice, [], {});
    mocks.getDb.mockResolvedValue(fake.db);

    await processStripeEvent("checkout.session.completed", { ...session, id: "cs_session_ref", amount_total: 4000, metadata: { invoice_id: "24", client_name: "Jane" } } as any, "acct_test");

    expect(fake.payments).toHaveLength(1);
    expect(fake.payments[0]).toMatchObject({ amountCents: 4000, stripeCheckoutSessionId: "cs_session_ref" });
  });

  it("ignores a replayed session that is already in the ledger", async () => {
    const invoice = { id: 25, userId: 101, amount: "100.00", status: "sent", invoiceNumber: "INV-25" };
    const fake = makeLedgerDb(invoice, [{ amountCents: 4000, stripeCheckoutSessionId: "cs_test_ledger" }] as any, {});
    mocks.getDb.mockResolvedValue(fake.db);

    await processStripeEvent("checkout.session.completed", { ...session, metadata: { invoice_id: "25", client_name: "Jane" } } as any, "acct_test");

    expect(fake.payments).toHaveLength(1);
    expect(invoice.status).toBe("sent");
    expect(mocks.notifyOwner).not.toHaveBeenCalled();
  });

  it("fails instead of guessing when Stripe omits the paid amount", async () => {
    const invoice = { id: 26, userId: 101, amount: "100.00", status: "sent", invoiceNumber: "INV-26" };
    const fake = makeLedgerDb(invoice, [], {});
    mocks.getDb.mockResolvedValue(fake.db);

    await expect(processStripeEvent("checkout.session.completed", { ...session, amount_total: null, metadata: { invoice_id: "26", client_name: "Jane" } } as any, "acct_test"))
      .rejects.toThrow(/did not report a paid amount/);

    expect(fake.payments).toHaveLength(0);
    expect(invoice.status).toBe("sent");
  });
});
