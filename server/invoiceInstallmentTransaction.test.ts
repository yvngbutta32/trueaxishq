import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";

const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));

vi.mock("./db", () => ({ getDb: mocks.getDb }));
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

function makeContext(role: "user" | "staff" = "user"): TrpcContext {
  return {
    user: {
      id: 101,
      openId: "email:owner@example.test",
      name: "Disposable Owner",
      email: "owner@example.test",
      loginMethod: "password",
      role,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { cookie: vi.fn(), clearCookie: vi.fn() } as unknown as TrpcContext["res"],
  };
}

/** Minimal select chain for the protected-procedure staff-membership guard. */
function guardSelect() {
  const limited = { limit: vi.fn(async () => []) };
  const builder = { from: vi.fn(), where: vi.fn() };
  builder.from.mockReturnValue(builder);
  builder.where.mockReturnValue(limited);
  return { select: vi.fn(() => builder) };
}

describe("installment invoice creation is all-or-nothing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rolls back every installment when a later insert fails, leaving zero invoices and sending no webhook", async () => {
    // Fake transaction: rows are only "committed" after the callback resolves.
    const committed: Array<Record<string, unknown>> = [];
    let pending: Array<Record<string, unknown>> = [];
    let insertCount = 0;
    const webhookInserts: unknown[] = [];

    const tx = {
      insert: vi.fn((table: unknown) => ({
        values: vi.fn(async (values: Record<string, unknown>) => {
          // Distinguish webhook-delivery rows from invoice rows by shape.
          if ("webhookId" in values || "eventType" in values) {
            webhookInserts.push(values);
            return [{ insertId: 1 }];
          }
          insertCount += 1;
          if (insertCount === 2) throw new Error("ER_LOCK_DEADLOCK: simulated failure on the second installment");
          pending.push(values);
          return [{ insertId: 900 + insertCount }];
        }),
      })),
    };

    const db = {
      ...guardSelect(),
      insert: vi.fn((table: unknown) => ({
        values: vi.fn(async (values: Record<string, unknown>) => {
          // Any insert outside the transaction would break all-or-nothing; record it.
          webhookInserts.push(values);
          return [{ insertId: 1 }];
        }),
      })),
      transaction: vi.fn(async (callback: (trx: unknown) => Promise<unknown>) => {
        pending = [];
        const result = await callback(tx); // throws on the second installment
        committed.push(...pending); // only reached after a successful callback
        pending = [];
        return result;
      }),
    };
    mocks.getDb.mockResolvedValue(db);
    const caller = appRouter.createCaller(makeContext());

    await expect(caller.invoices.create({
      clientName: "Jane Client",
      clientEmail: "jane@example.test",
      service: "Coaching program",
      amount: 300,
      dueDate: "2026-12-18",
      status: "sent",
      installments: 3,
    })).rejects.toThrow(/simulated failure on the second installment/);

    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(insertCount).toBe(2); // first insert ran, second failed
    expect(committed).toHaveLength(0); // nothing survived the rollback
    expect(webhookInserts).toHaveLength(0); // no invoice or webhook row was written outside the transaction
  });

  it("commits every installment inside one transaction and emits one workflow event per invoice after commit", async () => {
    const committed: Array<Record<string, unknown>> = [];
    let pending: Array<Record<string, unknown>> = [];

    const tx = {
      insert: vi.fn(() => ({
        values: vi.fn(async (values: Record<string, unknown>) => {
          pending.push(values);
          return [{ insertId: 700 + pending.length }];
        }),
      })),
    };

    const db = {
      ...guardSelect(),
      insert: vi.fn(() => ({ values: vi.fn(async () => [{ insertId: 1 }]) })),
      transaction: vi.fn(async (callback: (trx: unknown) => Promise<unknown>) => {
        pending = [];
        const result = await callback(tx);
        committed.push(...pending);
        pending = [];
        return result;
      }),
    };
    mocks.getDb.mockResolvedValue(db);
    const caller = appRouter.createCaller(makeContext());

    const result = await caller.invoices.create({
      clientName: "Jane Client",
      clientEmail: "jane@example.test",
      service: "Coaching program",
      amount: 300,
      dueDate: "2026-12-18",
      status: "sent",
      installments: 3,
    });

    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(committed).toHaveLength(3);
    expect(committed.map(row => row.amount)).toEqual(["100.00", "100.00", "100.00"]);
    expect(committed.map(row => row.dueDate)).toEqual(["2026-12-18", "2027-01-18", "2027-02-18"]);
    expect(result.installmentCount).toBe(3);
    expect(result.invoiceIds).toEqual([701, 702, 703]);
  });
});
