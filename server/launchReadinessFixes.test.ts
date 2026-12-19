import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import { clients, notifications } from "../drizzle/schema";
import { NON_RETRYABLE_TRPC_CODES, isNonRetryableTrpcCode, shouldRetryTrpcCall } from "../shared/trpcRetryPolicy";

const mocks = vi.hoisted(() => ({ getDb: vi.fn(), deliverWebhook: vi.fn(async () => undefined) }));

vi.mock("./db", () => ({ getDb: mocks.getDb }));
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
import { createInAppNotification } from "./_core/notification";

const routersSource = readFileSync(resolve(import.meta.dirname, "routers.ts"), "utf8");
const webhookSource = readFileSync(resolve(import.meta.dirname, "stripeWebhook.ts"), "utf8");
const mainSource = readFileSync(resolve(import.meta.dirname, "../client/src/main.tsx"), "utf8");
const homeSource = readFileSync(resolve(import.meta.dirname, "../client/src/pages/Home.tsx"), "utf8");
const invoicesPanelSource = readFileSync(resolve(import.meta.dirname, "../client/src/pages/dashboard/InvoicesPanel.tsx"), "utf8");

function makeContext(): TrpcContext {
  return {
    user: {
      id: 101,
      openId: "email:owner@example.test",
      name: "Disposable Owner",
      email: "owner@example.test",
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

/** Minimal DB mock that records inserts and answers the client-email lookup. */
function makeInvoiceDb(matchedClient: { id: number } | null) {
  const inserts: Array<{ table: unknown; values: Record<string, unknown> }> = [];
  const select = vi.fn(() => {
    let table: unknown = null;
    const builder: Record<string, unknown> = {};
    builder.from = vi.fn((nextTable: unknown) => { table = nextTable; return builder; });
    builder.where = vi.fn(() => builder);
    builder.limit = vi.fn(async () => (table === clients && matchedClient ? [matchedClient] : []));
    return builder;
  });
  const insert = vi.fn((table: unknown) => ({
    values: vi.fn(async (values: Record<string, unknown>) => {
      inserts.push({ table, values });
      return [{ insertId: 77 }];
    }),
  }));
  return { db: { select, insert }, inserts };
}

describe("client retry policy", () => {
  it("does not retry permanent client errors, including an unconfigured AI provider", () => {
    expect(NON_RETRYABLE_TRPC_CODES).toContain("PRECONDITION_FAILED");
    for (const code of ["UNAUTHORIZED", "FORBIDDEN", "NOT_FOUND", "BAD_REQUEST", "PRECONDITION_FAILED"]) {
      expect(isNonRetryableTrpcCode(code)).toBe(true);
      expect(shouldRetryTrpcCall(0, 3, code)).toBe(false);
      expect(shouldRetryTrpcCall(0, 2, code)).toBe(false);
    }
  });

  it("retries transient failures until the retry cap is reached", () => {
    expect(isNonRetryableTrpcCode("INTERNAL_SERVER_ERROR")).toBe(false);
    expect(isNonRetryableTrpcCode(undefined)).toBe(false);
    expect(shouldRetryTrpcCall(0, 3, "INTERNAL_SERVER_ERROR")).toBe(true);
    expect(shouldRetryTrpcCall(2, 3, undefined)).toBe(true);
    expect(shouldRetryTrpcCall(3, 3, undefined)).toBe(false);
  });

  it("is wired into both the query and the mutation retry settings", () => {
    expect(mainSource).toContain('import { shouldRetryTrpcCall } from "@shared/trpcRetryPolicy"');
    expect(mainSource).toContain("shouldRetryTrpcCall(failureCount, 3,");
    expect(mainSource).toContain("shouldRetryTrpcCall(failureCount, 2,");
    expect(mainSource).not.toContain('code === "PRECONDITION_FAILED"');
  });
});

describe("Home page feature preview controls", () => {
  it("keeps the mock-up Send Now and Edit controls non-interactive", () => {
    expect(homeSource).not.toContain(">Send Now</button>");
    expect(homeSource).not.toContain(">Edit</button>");
    expect(homeSource).toContain('aria-hidden="true">Send Now</span>');
    expect(homeSource).toContain('aria-hidden="true">Edit</span>');
  });
});

describe("invoice to client linking", () => {
  beforeEach(() => vi.clearAllMocks());

  it("links a new invoice to the matching client record when only an email is given", async () => {
    const fake = makeInvoiceDb({ id: 55 });
    mocks.getDb.mockResolvedValue(fake.db);
    const caller = appRouter.createCaller(makeContext());

    await caller.invoices.create({
      clientName: "Acme Studio",
      clientEmail: "billing@acme.test",
      service: "Lighting",
      amount: 250,
      status: "sent",
    });

    const invoiceInsert = fake.inserts.find((row) => row.table !== undefined && "invoiceNumber" in row.values);
    expect(invoiceInsert?.values.clientId).toBe(55);
    expect(mocks.deliverWebhook).toHaveBeenCalledWith(expect.anything(), 101, "app.invoice.created", expect.objectContaining({ clientId: 55 }));
  });

  it("leaves the client link empty when no client matches the email", async () => {
    const fake = makeInvoiceDb(null);
    mocks.getDb.mockResolvedValue(fake.db);
    const caller = appRouter.createCaller(makeContext());

    await caller.invoices.create({ clientName: "Walk-in", clientEmail: "walkin@example.test", amount: 80 });

    const invoiceInsert = fake.inserts.find((row) => row.table !== undefined && "invoiceNumber" in row.values);
    expect(invoiceInsert?.values.clientId).toBeNull();
  });

  it("passes the selected client id from the invoice form", () => {
    expect(invoicesPanelSource).toContain("clientId: form.clientId ? Number(form.clientId) : undefined");
    expect(invoicesPanelSource).toContain("clientId: String(c.id)");
  });

  it("ships the 0096 backfill migration and its journal entry", () => {
    const sql = readFileSync(resolve(process.cwd(), "drizzle/0096_backfill_invoice_client_links.sql"), "utf8");
    const journal = readFileSync(resolve(process.cwd(), "drizzle/meta/_journal.json"), "utf8");
    expect(sql).toContain("INNER JOIN `clients` `c`");
    expect(sql).toContain("LOWER(`c`.`email`) = LOWER(`i`.`clientEmail`)");
    expect(sql).toContain("WHERE `i`.`clientId` IS NULL");
    expect(sql).toContain("SET `i`.`clientId` = `c`.`id`");
    expect(journal).toContain('"tag": "0096_backfill_invoice_client_links"');
  });
});

describe("in-app notifications for owner events", () => {
  beforeEach(() => vi.clearAllMocks());

  it("writes trimmed notification rows to the bell table", async () => {
    const fake = makeInvoiceDb(null);
    mocks.getDb.mockResolvedValue(fake.db);

    await createInAppNotification({
      userId: 9,
      title: "  New Booking — Jane Doe  ",
      body: "  Jane booked a session.  ",
      type: "success",
      link: "/dashboard?panel=scheduling",
    });

    const row = fake.inserts.find((entry) => entry.table === notifications);
    expect(row?.values).toMatchObject({
      userId: 9,
      title: "New Booking — Jane Doe",
      body: "Jane booked a session.",
      type: "success",
      link: "/dashboard?panel=scheduling",
    });
  });

  it("wires the bell into public bookings, proposal signing, and paid Stripe events", () => {
    expect(routersSource).toContain("await createInAppNotification({\n            userId: hostId,");
    expect(routersSource).toContain("title: `Proposal Signed: ${row.title}`,");
    expect(routersSource).toContain("userId: row.userId,");
    expect(webhookSource).toContain("userId: existingInv.userId,");
    expect(webhookSource).toContain("userId: existingBooking.userId,");
    expect(webhookSource).toContain("title: `Invoice Paid — ${session.metadata?.client_name ?? \"Client\"}`,");
  });
});
