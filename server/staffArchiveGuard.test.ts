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

function queryChain(rows: unknown[]) {
  const limited = {
    limit: vi.fn(async () => rows),
    then: <TResult1 = unknown[], TResult2 = never>(
      onfulfilled?: ((value: unknown[]) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) => Promise.resolve(rows).then(onfulfilled, onrejected),
  };
  const builder = {
    from: vi.fn(),
    innerJoin: vi.fn(),
    where: vi.fn(),
    orderBy: vi.fn(),
  };
  builder.from.mockReturnValue(builder);
  builder.innerJoin.mockReturnValue(builder);
  builder.where.mockReturnValue(limited);
  builder.orderBy.mockReturnValue(limited);
  return builder;
}

function installDb(selectRows: unknown[][]) {
  const setCalls: Array<{ table: unknown; values: Record<string, unknown> }> = [];
  const db = {
    select: vi.fn(() => queryChain(selectRows.shift() ?? [])),
    update: vi.fn((table: unknown) => ({
      set: vi.fn((values: Record<string, unknown>) => {
        setCalls.push({ table, values });
        return { where: vi.fn(async () => [{ affectedRows: 1 }]) };
      }),
    })),
  };
  mocks.getDb.mockResolvedValue(db);
  return { db, setCalls };
}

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

describe("team archive revokes staff access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("revokes active staff memberships and pending invites when a member is archived", async () => {
    // First select is the protected-procedure staff-membership guard (no active membership).
    const { setCalls } = installDb([[]]);
    const caller = appRouter.createCaller(makeContext());

    const result = await caller.team.update({ id: 301, active: false });

    expect(result).toEqual({ success: true, revokedInviteCount: 1, revokedMembershipCount: 1 });
    // Three updates: the roster archive plus the membership and invite revocations.
    expect(setCalls).toHaveLength(3);
    expect(setCalls[0].values).toMatchObject({ active: false });
    expect(setCalls[1].values).toMatchObject({ revoked: true });
    expect(setCalls[2].values).toMatchObject({ active: false });
    expect(setCalls[2].values.revokedAt).toBeInstanceOf(Date);
  });

  it("does not touch staff access for an ordinary roster edit or reactivation", async () => {
    const { setCalls } = installDb([[]]);
    const caller = appRouter.createCaller(makeContext());

    await caller.team.update({ id: 301, name: "Renamed Member" });
    await caller.team.update({ id: 301, active: true });

    expect(setCalls).toHaveLength(2);
    expect(setCalls[0].values).toMatchObject({ name: "Renamed Member" });
    expect(setCalls[1].values).toMatchObject({ active: true });
  });

  it("reports a missing member before attempting any access revocation", async () => {
    const setCalls: unknown[] = [];
    const db = {
      select: vi.fn(() => queryChain([])),
      update: vi.fn(() => ({
        set: vi.fn((values: Record<string, unknown>) => {
          setCalls.push(values);
          return { where: vi.fn(async () => [{ affectedRows: 0 }]) };
        }),
      })),
    };
    mocks.getDb.mockResolvedValue(db);
    const caller = appRouter.createCaller(makeContext());

    await expect(caller.team.update({ id: 999, active: false })).rejects.toThrow("Team member not found.");
    expect(setCalls).toHaveLength(1);
  });
});
