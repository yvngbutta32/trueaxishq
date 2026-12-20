/**
 * Client Pulse Engine — tests against the REAL engine functions.
 *
 * Earlier versions of this file re-implemented a different scoring formula
 * inline, so the production engine (server/pulseEngine.ts) was never
 * exercised. These tests import the engine directly, mock only the database
 * and the LLM, and pin the score bands, every threshold boundary, the
 * fallback copy, the upsert path, and invariants over 100,000 seeded random
 * clients.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./_core/llm", () => ({
  invokeLLM: vi.fn(),
}));
vi.mock("./db", () => ({
  getDb: vi.fn(),
}));

import { invokeLLM } from "./_core/llm";
import { getDb } from "./db";
import {
  PULSE_BANDS,
  actionTypeFor,
  buildFallbackInsight,
  classifyRisks,
  collectSignals,
  computeAllClientPulses,
  computeClientPulse,
  computeHealthScore,
  computeMomentumAdjustment,
  daysSince,
  generatePulseInsight,
  type PulseSignals,
} from "./pulseEngine";

const DAY_MS = 24 * 60 * 60 * 1000;
// Relative to the real clock: computeClientPulse() reads new Date() itself, so
// fixtures built from a later clock would land one day short.
const NOW = new Date();
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS);

function signals(overrides: Partial<PulseSignals> = {}): PulseSignals {
  return {
    daysSinceLastContact: 5,
    daysSinceLastBooking: 5,
    daysSinceLastInvoice: 5,
    totalInvoicesPaid: 1,
    totalBookings: 1,
    revenueLastThirtyDays: 0,
    revenueLastNinetyDays: 0,
    followUpResponseRate: 50,
    clientCreatedDaysAgo: 120,
    ...overrides,
  };
}

// ─── Fake database ────────────────────────────────────────────────────────────
// Mirrors the drizzle chain calls pulseEngine makes. Each awaited query pops
// the next queued result row set, so the order of queries is pinned too.

interface FakeDb {
  db: unknown;
  inserts: Record<string, unknown>[];
  remaining: () => number;
}

interface FakeQuery extends PromiseLike<unknown[]> {
  from: () => FakeQuery;
  innerJoin: () => FakeQuery;
  where: () => FakeQuery;
  orderBy: () => FakeQuery;
  limit: () => FakeQuery;
}

function fakeDb(results: unknown[][]): FakeDb {
  const queue = [...results];
  const inserts: Record<string, unknown>[] = [];

  const selectBuilder = (): FakeQuery => {
    const builder = {} as FakeQuery;
    builder.from = () => builder;
    builder.innerJoin = () => builder;
    builder.where = () => builder;
    builder.orderBy = () => builder;
    builder.limit = () => builder;
    builder.then = (onFulfilled, onRejected) => {
      if (queue.length === 0) {
        return Promise.reject(new Error("fakeDb: unexpected query (queue empty)")).then(onFulfilled, onRejected);
      }
      return Promise.resolve(queue.shift() as unknown[]).then(onFulfilled, onRejected);
    };
    return builder;
  };

  const db = {
    select: () => selectBuilder(),
    insert: () => ({
      values: (payload: Record<string, unknown>) => {
        inserts.push(payload);
        return {
          onDuplicateKeyUpdate: () => Promise.resolve([{ affectedRows: 1 }]),
        };
      },
    }),
  };

  return { db, inserts, remaining: () => queue.length };
}

function mockDb(fake: FakeDb | null) {
  vi.mocked(getDb).mockResolvedValue((fake ? fake.db : null) as unknown as Awaited<ReturnType<typeof getDb>>);
}

function fullSignalQueue(now: Date = NOW): unknown[][] {
  return [
    [{ id: 7, userId: 1, createdAt: daysAgoFrom(now, 100), lastContactedAt: daysAgoFrom(now, 10) }],
    [{ id: 70, createdAt: daysAgoFrom(now, 5) }],
    [{ count: 4 }],
    [{ id: 80, createdAt: daysAgoFrom(now, 3) }],
    [{ count: 6 }],
    [{ total: "60050" }],
    [{ total: "150025" }],
    [{ count: 10 }],
    [{ count: 7 }],
  ];
}

function daysAgoFrom(now: Date, days: number): Date {
  return new Date(now.getTime() - days * DAY_MS);
}

beforeEach(() => {
  vi.mocked(invokeLLM).mockReset();
  vi.mocked(getDb).mockReset();
});

// ─── Date math ────────────────────────────────────────────────────────────────

describe("daysSince — exact whole-day math, clamped", () => {
  it("counts completed 24-hour periods", () => {
    expect(daysSince(NOW, NOW)).toBe(0);
    expect(daysSince(NOW, new Date(NOW.getTime() - (DAY_MS - 1)))).toBe(0);
    expect(daysSince(NOW, new Date(NOW.getTime() - DAY_MS))).toBe(1);
    expect(daysSince(NOW, new Date(NOW.getTime() - 30 * DAY_MS))).toBe(30);
    expect(daysSince(NOW, new Date(NOW.getTime() - 365 * DAY_MS))).toBe(365);
  });

  it("returns 0 for future, missing, or invalid dates", () => {
    expect(daysSince(NOW, new Date(NOW.getTime() + 60_000))).toBe(0);
    expect(daysSince(NOW, new Date(NOW.getTime() + 40 * DAY_MS))).toBe(0);
    expect(daysSince(NOW, null)).toBe(0);
    expect(daysSince(NOW, undefined)).toBe(0);
    expect(daysSince(NOW, new Date("not-a-date"))).toBe(0);
  });

  it("accepts ISO strings", () => {
    expect(daysSince(NOW, new Date(NOW.getTime() - DAY_MS).toISOString())).toBe(1);
    expect(daysSince(NOW, new Date(NOW.getTime() - DAY_MS + 1).toISOString())).toBe(0);
  });
});

// ─── Momentum ─────────────────────────────────────────────────────────────────

describe("computeMomentumAdjustment — 30 days vs the prior 60 days", () => {
  it("no revenue is neutral", () => {
    expect(computeMomentumAdjustment(0, 0)).toBe(0);
  });

  it("revenue in 90 days but none in 30 days is declining", () => {
    expect(computeMomentumAdjustment(0, 500)).toBe(-10);
  });

  it("revenue only in the last 30 days is new revenue, not a trend", () => {
    expect(computeMomentumAdjustment(500, 500)).toBe(8);
  });

  it("steady revenue earns the stable bonus", () => {
    expect(computeMomentumAdjustment(300, 900)).toBe(8); // prior avg 300
  });

  it("growth of more than 20% earns the growing bonus", () => {
    expect(computeMomentumAdjustment(400, 1000)).toBe(15); // prior avg 300, 400 > 360
    expect(computeMomentumAdjustment(500, 1100)).toBe(15);
  });

  it("a drop below 80% of the prior average is declining", () => {
    expect(computeMomentumAdjustment(200, 800)).toBe(-10); // prior avg 300, 200 < 240
    expect(computeMomentumAdjustment(239, 839)).toBe(-10);
  });

  it("boundaries are exact: exactly 1.2× is stable, exactly 0.8× is stable", () => {
    expect(computeMomentumAdjustment(360, 960)).toBe(8); // 1.2× of 300 is stable
    expect(computeMomentumAdjustment(361, 961)).toBe(15); // one cent more is growing
    expect(computeMomentumAdjustment(240, 840)).toBe(8); // 0.8× of 300 is stable
  });

  it("growing and stable are decided on the prior 60 days only", () => {
    // Older formula compared with (rev30 + prior)/3 and would call this stable.
    expect(computeMomentumAdjustment(400, 1000)).toBe(15);
    expect(computeMomentumAdjustment(200, 800)).toBe(-10);
  });

  it("negative and non-finite inputs are treated as zero", () => {
    expect(computeMomentumAdjustment(-100, 900)).toBe(-10);
    expect(computeMomentumAdjustment(Number.NaN, 900)).toBe(-10);
    expect(computeMomentumAdjustment(0, Number.NaN)).toBe(0);
    expect(computeMomentumAdjustment(100, 50)).toBe(8); // inconsistent rev90 < rev30 → no negative baseline
  });
});

// ─── Score thresholds ─────────────────────────────────────────────────────────

describe("computeHealthScore — exact threshold boundaries", () => {
  it("ships the documented bands", () => {
    expect(PULSE_BANDS).toEqual({ healthyMin: 75, maintainMin: 50, goingSilentMin: 25 });
  });

  it("contact penalty starts only after each boundary day", () => {
    const cases: [number, number][] = [
      [0, 100],
      [7, 100],
      [8, 98],
      [14, 98],
      [15, 93],
      [30, 93],
      [31, 83],
      [60, 83],
      [61, 73],
      [90, 73],
      [91, 63],
      [400, 63],
    ];
    for (const [days, expected] of cases) {
      expect(computeHealthScore(signals({ daysSinceLastContact: days })), `contact ${days}d`).toBe(expected);
    }
  });

  it("booking penalty starts only after each boundary day", () => {
    const cases: [number, number][] = [
      [0, 100],
      [14, 100],
      [15, 98],
      [30, 98],
      [31, 93],
      [60, 93],
      [61, 85],
      [90, 85],
      [91, 78],
    ];
    for (const [days, expected] of cases) {
      expect(computeHealthScore(signals({ daysSinceLastBooking: days })), `booking ${days}d`).toBe(expected);
    }
  });

  it("invoice penalty starts only after each boundary day", () => {
    const cases: [number, number][] = [
      [0, 100],
      [30, 100],
      [31, 97],
      [60, 97],
      [61, 91],
      [90, 91],
      [91, 83],
    ];
    for (const [days, expected] of cases) {
      expect(computeHealthScore(signals({ daysSinceLastInvoice: days })), `invoice ${days}d`).toBe(expected);
    }
  });

  it("paid-invoice rewards step at 1, 3, and 5 paid invoices", () => {
    const stressed = { daysSinceLastContact: 95 }; // -40, so the score is not clamped
    const cases: [number, number][] = [
      [0, 45], // no paid invoice: -15 for age > 30 days
      [1, 63],
      [2, 63],
      [3, 66],
      [4, 66],
      [5, 70],
      [50, 70],
    ];
    for (const [paid, expected] of cases) {
      expect(
        computeHealthScore(signals({ ...stressed, totalInvoicesPaid: paid })),
        `${paid} paid`
      ).toBe(expected);
    }
  });

  it("a client with no bookings is penalised -20 only after 14 days, never more", () => {
    expect(computeHealthScore(signals({ totalBookings: 0, daysSinceLastBooking: 14, clientCreatedDaysAgo: 14 }))).toBe(100);
    expect(computeHealthScore(signals({ totalBookings: 0, daysSinceLastBooking: 15, clientCreatedDaysAgo: 15 }))).toBe(83);
    expect(computeHealthScore(signals({ totalBookings: 0, daysSinceLastBooking: 400, clientCreatedDaysAgo: 400 }))).toBe(83);
  });

  it("momentum is applied inside the total score", () => {
    const stressed = { daysSinceLastContact: 95 }; // 60 before momentum/bonus, +3 paid = 63 baseline
    expect(computeHealthScore(signals({ ...stressed, revenueLastThirtyDays: 0, revenueLastNinetyDays: 0 }))).toBe(63);
    expect(computeHealthScore(signals({ ...stressed, revenueLastThirtyDays: 0, revenueLastNinetyDays: 900 }))).toBe(53);
    expect(computeHealthScore(signals({ ...stressed, revenueLastThirtyDays: 300, revenueLastNinetyDays: 900 }))).toBe(71);
    expect(computeHealthScore(signals({ ...stressed, revenueLastThirtyDays: 400, revenueLastNinetyDays: 1000 }))).toBe(78);
    expect(computeHealthScore(signals({ ...stressed, revenueLastThirtyDays: 200, revenueLastNinetyDays: 800 }))).toBe(53);
    expect(computeHealthScore(signals({ ...stressed, revenueLastThirtyDays: 500, revenueLastNinetyDays: 500 }))).toBe(71);
  });

  it("a perfectly active client is clamped at 100", () => {
    const score = computeHealthScore({
      daysSinceLastContact: 1,
      daysSinceLastBooking: 1,
      daysSinceLastInvoice: 1,
      totalInvoicesPaid: 10,
      totalBookings: 8,
      revenueLastThirtyDays: 1000,
      revenueLastNinetyDays: 2800,
      followUpResponseRate: 90,
      clientCreatedDaysAgo: 400,
    });
    expect(score).toBe(100);
  });

  it("a never-booked client floors at 25; a lapsed client floors at 20", () => {
    const worstLead = computeHealthScore({
      daysSinceLastContact: 400,
      daysSinceLastBooking: 400,
      daysSinceLastInvoice: 400,
      totalInvoicesPaid: 0,
      totalBookings: 0,
      revenueLastThirtyDays: 0,
      revenueLastNinetyDays: 0,
      followUpResponseRate: 0,
      clientCreatedDaysAgo: 400,
    });
    expect(worstLead).toBe(25);

    const lapsedClient = computeHealthScore({
      daysSinceLastContact: 400,
      daysSinceLastBooking: 400,
      daysSinceLastInvoice: 400,
      totalInvoicesPaid: 0,
      totalBookings: 1,
      revenueLastThirtyDays: 0,
      revenueLastNinetyDays: 0,
      followUpResponseRate: 0,
      clientCreatedDaysAgo: 400,
    });
    expect(lapsedClient).toBe(20);
  });

  it("future or negative day inputs are clamped, not rewarded", () => {
    const clamped = signals({ daysSinceLastContact: -30, daysSinceLastBooking: -30, daysSinceLastInvoice: -30, clientCreatedDaysAgo: -5 });
    expect(computeHealthScore(clamped)).toBe(computeHealthScore(signals({ daysSinceLastContact: 0, daysSinceLastBooking: 0, daysSinceLastInvoice: 0, clientCreatedDaysAgo: 0 })));
  });

  it("never returns a non-integer or a value outside 0-100", () => {
    for (let i = 0; i < 500; i++) {
      const score = computeHealthScore({
        daysSinceLastContact: (i * 37) % 500 - 10,
        daysSinceLastBooking: (i * 53) % 500 - 10,
        daysSinceLastInvoice: (i * 71) % 500 - 10,
        totalInvoicesPaid: i % 13 - 2,
        totalBookings: i % 17 - 2,
        revenueLastThirtyDays: i % 5 === 0 ? Number.NaN : (i * 13) % 2000 - 100,
        revenueLastNinetyDays: (i * 29) % 6000 - 100,
        followUpResponseRate: i % 101,
        clientCreatedDaysAgo: (i * 19) % 900 - 20,
      });
      expect(Number.isInteger(score)).toBe(true);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }
  });
});

// ─── Risk classification ──────────────────────────────────────────────────────

describe("classifyRisks — bands, stale rules, and exclusivity", () => {
  const active = signals({
    daysSinceLastContact: 5,
    daysSinceLastBooking: 5,
    totalInvoicesPaid: 5,
    totalBookings: 5,
    revenueLastThirtyDays: 500,
    revenueLastNinetyDays: 1500,
  });

  it("score 24 is churn risk; 25 is going silent", () => {
    expect(classifyRisks(24, active)).toEqual({ churnRisk: true, upsellReady: false, goingSilent: false });
    expect(classifyRisks(25, active)).toEqual({ churnRisk: false, upsellReady: false, goingSilent: true });
  });

  it("score 49 is going silent; 50 is maintain (no flags)", () => {
    expect(classifyRisks(49, active).goingSilent).toBe(true);
    expect(classifyRisks(50, active)).toEqual({ churnRisk: false, upsellReady: false, goingSilent: false });
    expect(classifyRisks(74, active)).toEqual({ churnRisk: false, upsellReady: false, goingSilent: false });
  });

  it("score 75 with a strong active client is upsell ready", () => {
    expect(classifyRisks(75, active)).toEqual({ churnRisk: false, upsellReady: true, goingSilent: false });
  });

  it("no contact for 61+ days with payment history is churn risk even with a high score", () => {
    expect(classifyRisks(80, { ...active, daysSinceLastContact: 60 }).churnRisk).toBe(false);
    expect(classifyRisks(80, { ...active, daysSinceLastContact: 61 }).churnRisk).toBe(true);
    expect(classifyRisks(80, { ...active, daysSinceLastContact: 61, totalInvoicesPaid: 0 }).churnRisk).toBe(false);
  });

  it("no contact AND no booking for 31+ days each is going silent even with a high score", () => {
    const stale = { ...active, daysSinceLastContact: 31, daysSinceLastBooking: 31 };
    expect(classifyRisks(85, stale)).toEqual({ churnRisk: false, upsellReady: false, goingSilent: true });
    const borderline = { ...active, daysSinceLastContact: 30, daysSinceLastBooking: 30 };
    expect(classifyRisks(85, borderline)).toEqual({ churnRisk: false, upsellReady: true, goingSilent: false });
    // one stale signal alone is not enough
    expect(classifyRisks(85, { ...active, daysSinceLastContact: 31, daysSinceLastBooking: 5 })).toEqual({ churnRisk: false, upsellReady: false, goingSilent: false });
  });

  it("upsell needs 3+ paid invoices, contact within 30 days, and 90-day revenue", () => {
    expect(classifyRisks(80, { ...active, totalInvoicesPaid: 2 }).upsellReady).toBe(false);
    expect(classifyRisks(80, { ...active, totalInvoicesPaid: 3 }).upsellReady).toBe(true);
    expect(classifyRisks(80, { ...active, daysSinceLastContact: 31 }).upsellReady).toBe(false);
    expect(classifyRisks(80, { ...active, revenueLastNinetyDays: 0 }).upsellReady).toBe(false);
    expect(classifyRisks(80, { ...active, daysSinceLastContact: 30 }).upsellReady).toBe(true);
  });

  it("churn takes priority over every other flag", () => {
    expect(classifyRisks(10, active)).toEqual({ churnRisk: true, upsellReady: false, goingSilent: false });
  });

  it("handles non-finite input without throwing", () => {
    expect(classifyRisks(Number.NaN, active)).toEqual({ churnRisk: true, upsellReady: false, goingSilent: false });
  });
});

describe("actionTypeFor", () => {
  it("maps risks to the correct action", () => {
    expect(actionTypeFor({ churnRisk: true, upsellReady: false, goingSilent: false })).toBe("re_engage");
    expect(actionTypeFor({ churnRisk: false, upsellReady: true, goingSilent: false })).toBe("upsell");
    expect(actionTypeFor({ churnRisk: false, upsellReady: false, goingSilent: true })).toBe("check_in");
    expect(actionTypeFor({ churnRisk: false, upsellReady: false, goingSilent: false })).toBe("maintain");
  });

  it("prioritises churn, then upsell, then check-in", () => {
    expect(actionTypeFor({ churnRisk: true, upsellReady: true, goingSilent: true })).toBe("re_engage");
    expect(actionTypeFor({ churnRisk: false, upsellReady: true, goingSilent: true })).toBe("upsell");
  });
});

// ─── Fallback insight copy ────────────────────────────────────────────────────

describe("buildFallbackInsight — only claims what the signals support", () => {
  it("re_engage mentions lost revenue only when revenue actually stopped", () => {
    const stopped = buildFallbackInsight("Ada", 18, signals({ daysSinceLastContact: 120, revenueLastThirtyDays: 0, revenueLastNinetyDays: 500 }), "re_engage");
    expect(stopped.insight).toContain("no contact for 120 days");
    expect(stopped.insight).toContain("no revenue in the last 30 days");

    const stillPaying = buildFallbackInsight("Ada", 18, signals({ daysSinceLastContact: 120, revenueLastThirtyDays: 300, revenueLastNinetyDays: 900 }), "re_engage");
    expect(stillPaying.insight).toContain("no contact for 120 days");
    expect(stillPaying.insight).not.toMatch(/revenue/i);
  });

  it("upsell never claims payments were on time (the app does not track that)", () => {
    const copy = buildFallbackInsight("Ada", 88, signals({ totalInvoicesPaid: 6 }), "upsell");
    expect(copy.insight).toContain("88/100");
    expect(copy.insight).toContain("6 paid invoices");
    expect(copy.insight).not.toMatch(/on time/i);
  });

  it("check_in reports the real contact and booking ages", () => {
    const copy = buildFallbackInsight("Ada", 40, signals({ daysSinceLastContact: 42, daysSinceLastBooking: 51 }), "check_in");
    expect(copy.insight).toContain("42 days ago");
    expect(copy.insight).toContain("51 days ago");
  });

  it("maintain reports the real score", () => {
    const copy = buildFallbackInsight("Ada", 64, signals(), "maintain");
    expect(copy.insight).toContain("64/100");
  });
});

describe("generatePulseInsight — LLM path and fallback path", () => {
  const active = signals({
    daysSinceLastContact: 5,
    totalInvoicesPaid: 5,
    revenueLastThirtyDays: 500,
    revenueLastNinetyDays: 1500,
  });

  it("uses the deterministic fallback when the LLM fails", async () => {
    vi.mocked(invokeLLM).mockRejectedValue(new Error("AI_API_KEY is not configured"));
    const risks = classifyRisks(90, active);
    const result = await generatePulseInsight("Ada", 90, active, risks);
    expect(result.actionType).toBe("upsell");
    expect(result.insight).toBe(buildFallbackInsight("Ada", 90, active, "upsell").insight);
    expect(result.action).toBe(buildFallbackInsight("Ada", 90, active, "upsell").action);
  });

  it("uses the LLM JSON when it is valid", async () => {
    vi.mocked(invokeLLM).mockResolvedValue({
      choices: [{ message: { content: JSON.stringify({ insight: "LLM insight", action: "LLM action" }) } }],
    } as Awaited<ReturnType<typeof invokeLLM>>);
    const risks = classifyRisks(90, active);
    const result = await generatePulseInsight("Ada", 90, active, risks);
    expect(result).toEqual({ insight: "LLM insight", action: "LLM action", actionType: "upsell" });
  });

  it("falls back per field when the LLM returns blanks", async () => {
    vi.mocked(invokeLLM).mockResolvedValue({
      choices: [{ message: { content: JSON.stringify({ insight: "  ", action: "Keep this" }) } }],
    } as Awaited<ReturnType<typeof invokeLLM>>);
    const activeRisks = classifyRisks(90, active);
    const result = await generatePulseInsight("Ada", 90, active, activeRisks);
    const fallback = buildFallbackInsight("Ada", 90, active, "upsell");
    expect(result.insight).toBe(fallback.insight);
    expect(result.action).toBe("Keep this");
  });

  it("falls back on malformed JSON or a non-string content", async () => {
    const activeRisks = classifyRisks(90, active);
    vi.mocked(invokeLLM).mockResolvedValue({
      choices: [{ message: { content: "{not json" } }],
    } as Awaited<ReturnType<typeof invokeLLM>>);
    expect((await generatePulseInsight("Ada", 90, active, activeRisks)).insight).toBe(
      buildFallbackInsight("Ada", 90, active, "upsell").insight
    );

    vi.mocked(invokeLLM).mockResolvedValue({
      choices: [{ message: { content: [{ type: "text", text: "hi" }] } }],
    } as unknown as Awaited<ReturnType<typeof invokeLLM>>);
    expect((await generatePulseInsight("Ada", 90, active, activeRisks)).action).toBe(
      buildFallbackInsight("Ada", 90, active, "upsell").action
    );
  });

  it("maps every risk combination to its action type", async () => {
    vi.mocked(invokeLLM).mockRejectedValue(new Error("offline"));
    const cases: [number, Partial<PulseSignals>, string][] = [
      [10, {}, "re_engage"],
      [90, {}, "upsell"],
      [30, {}, "check_in"],
      [90, { totalInvoicesPaid: 0 }, "maintain"],
    ];
    for (const [score, override, expected] of cases) {
      const s = signals({ ...active, ...override });
      const result = await generatePulseInsight("Ada", score, s, classifyRisks(score, s));
      expect(result.actionType, `score ${score}`).toBe(expected);
    }
  });
});

// ─── Signal collection ────────────────────────────────────────────────────────

describe("collectSignals — real signal collection against a fake database", () => {
  it("returns null when the database is unavailable", async () => {
    mockDb(null);
    expect(await collectSignals(1, 7, NOW)).toBeNull();
  });

  it("returns null when the client is missing or not owned by the user", async () => {
    const fake = fakeDb([[]]);
    mockDb(fake);
    expect(await collectSignals(1, 999, NOW)).toBeNull();
    expect(fake.remaining()).toBe(0);
  });

  it("maps database rows to exact signals and consumes every query", async () => {
    const fake = fakeDb(fullSignalQueue());
    mockDb(fake);
    const result = await collectSignals(1, 7, NOW);
    expect(result).toEqual({
      daysSinceLastContact: 10,
      daysSinceLastBooking: 5,
      daysSinceLastInvoice: 3,
      totalInvoicesPaid: 6,
      totalBookings: 4,
      revenueLastThirtyDays: 600.5,
      revenueLastNinetyDays: 1500.25,
      followUpResponseRate: 70,
      clientCreatedDaysAgo: 100,
    });
    expect(fake.remaining()).toBe(0);
  });

  it("falls back to client age when contact, booking, or invoice data is missing", async () => {
    const fake = fakeDb([
      [{ id: 7, userId: 1, createdAt: daysAgo(200), lastContactedAt: null }],
      [],
      [{ count: 0 }],
      [],
      [{ count: 0 }],
      [{ total: "0" }],
      [{ total: "0" }],
      [{ count: 0 }],
      [{ count: 0 }],
    ]);
    mockDb(fake);
    const result = await collectSignals(1, 7, NOW);
    expect(result).toEqual({
      daysSinceLastContact: 200,
      daysSinceLastBooking: 200,
      daysSinceLastInvoice: 200,
      totalInvoicesPaid: 0,
      totalBookings: 0,
      revenueLastThirtyDays: 0,
      revenueLastNinetyDays: 0,
      followUpResponseRate: 0,
      clientCreatedDaysAgo: 200,
    });
  });

  it("clamps future timestamps to 0 and survives garbage totals and string counts", async () => {
    const fake = fakeDb([
      [{ id: 7, userId: 1, createdAt: new Date(NOW.getTime() + 5 * DAY_MS), lastContactedAt: new Date(NOW.getTime() + DAY_MS) }],
      [{ id: 70, createdAt: new Date(NOW.getTime() + DAY_MS) }],
      [{ count: "3" }],
      [{ id: 80, createdAt: new Date(NOW.getTime() + DAY_MS) }],
      [{ count: "2" }],
      [{ total: "not-a-number" }],
      [{ total: null }],
      [{ count: "4" }],
      [{ count: "1" }],
    ]);
    mockDb(fake);
    const result = await collectSignals(1, 7, NOW);
    expect(result).not.toBeNull();
    expect(result!.daysSinceLastContact).toBe(0);
    expect(result!.daysSinceLastBooking).toBe(0);
    expect(result!.daysSinceLastInvoice).toBe(0);
    expect(result!.clientCreatedDaysAgo).toBe(0);
    expect(result!.totalBookings).toBe(3);
    expect(result!.totalInvoicesPaid).toBe(2);
    expect(result!.revenueLastThirtyDays).toBe(0);
    expect(result!.revenueLastNinetyDays).toBe(0);
    expect(result!.followUpResponseRate).toBe(25);
  });
});

// ─── computeClientPulse ───────────────────────────────────────────────────────

describe("computeClientPulse — one row per client, safe upsert", () => {
  it("returns null when the database is unavailable", async () => {
    mockDb(null);
    expect(await computeClientPulse(1, 7, "Ada")).toBeNull();
  });

  it("returns null and writes nothing when the client does not exist", async () => {
    const fake = fakeDb([[]]);
    mockDb(fake);
    vi.mocked(invokeLLM).mockRejectedValue(new Error("offline"));
    expect(await computeClientPulse(1, 999, "Ghost")).toBeNull();
    expect(fake.inserts).toHaveLength(0);
  });

  it("computes, stores, and returns the exact result", async () => {
    const fake = fakeDb(fullSignalQueue());
    mockDb(fake);
    vi.mocked(invokeLLM).mockRejectedValue(new Error("offline"));

    const result = await computeClientPulse(1, 7, "Ada");
    expect(result).not.toBeNull();
    expect(result!.signals.revenueLastThirtyDays).toBe(600.5);
    expect(result!.healthScore).toBe(100);
    expect(result!.upsellReady).toBe(true);
    expect(result!.churnRisk).toBe(false);
    expect(result!.goingSilent).toBe(false);
    expect(result!.aiActionType).toBe("upsell");
    expect(result!.aiInsight).toContain("Ada");

    expect(fake.inserts).toHaveLength(1);
    expect(fake.inserts[0]).toMatchObject({
      userId: 1,
      clientId: 7,
      healthScore: 100,
      upsellReady: true,
      churnRisk: false,
      goingSilent: false,
      followUpResponseRate: "70.00",
      revenueLastThirtyDays: "600.50",
      revenueLastNinetyDays: "1500.25",
      aiActionType: "upsell",
      daysSinceLastContact: 10,
      daysSinceLastBooking: 5,
      daysSinceLastInvoice: 3,
      totalInvoicesPaid: 6,
      totalBookings: 4,
    });
    expect(fake.inserts[0].lastComputedAt).toBeInstanceOf(Date);
    expect(fake.remaining()).toBe(0);
  });

  it("coalesces concurrent computes for the same client into one run", async () => {
    const fake = fakeDb(fullSignalQueue());
    mockDb(fake);
    vi.mocked(invokeLLM).mockRejectedValue(new Error("offline"));

    const first = computeClientPulse(501, 77, "Ada");
    const second = computeClientPulse(501, 77, "Ada");
    expect(second).toBe(first);
    const [a, b] = await Promise.all([first, second]);
    expect(a).toEqual(b);
    expect(vi.mocked(invokeLLM)).toHaveBeenCalledTimes(1);
    expect(fake.inserts).toHaveLength(1);

    // After the run settles, a new request starts a new computation.
    mockDb(fakeDb(fullSignalQueue()));
    const third = computeClientPulse(501, 77, "Ada");
    expect(third).not.toBe(first);
    await third;
  });

  it("coalesces concurrent computeAll batches for the same user", async () => {
    mockDb(null);
    const first = computeAllClientPulses(601);
    const second = computeAllClientPulses(601);
    expect(second).toBe(first);
    await first;
    const third = computeAllClientPulses(601);
    expect(third).not.toBe(first);
    await third;
  });
});

// ─── Contract/regression guards ───────────────────────────────────────────────

describe("Client Pulse contract guards", () => {
  const root = resolve(import.meta.dirname, "..");
  const engineSrc = readFileSync(resolve(root, "server/pulseEngine.ts"), "utf8");

  it("every client-scoped query filters by userId", () => {
    expect(engineSrc).toContain("eq(clients.userId, userId)");
    expect(engineSrc).toContain("eq(bookings.userId, userId)");
    expect(engineSrc).toContain("eq(invoices.userId, userId)");
    expect(engineSrc).toContain("eq(followUps.userId, userId)");
  });

  it("both revenue windows read the payment ledger and exclude future-dated payments", () => {
    expect(engineSrc).toContain("eq(invoicePayments.userId, userId)");
    const matches = engineSrc.match(/lte\(invoicePayments\.receivedAt,\s*now\)/g) ?? [];
    expect(matches.length).toBeGreaterThanOrEqual(2);
  });

  it("the pulse write is an atomic upsert backed by a unique index", () => {
    expect(engineSrc).toContain(".onDuplicateKeyUpdate(");
    expect(engineSrc).not.toContain(".update(clientPulse)");
    const schemaSrc = readFileSync(resolve(root, "drizzle/schema.ts"), "utf8");
    expect(schemaSrc).toContain('uniqueIndex("clientPulse_userId_clientId_unique")');
    const sql = readFileSync(resolve(root, "drizzle/0097_clientpulse_unique_client.sql"), "utf8");
    expect(sql).toContain("CREATE UNIQUE INDEX `clientPulse_userId_clientId_unique` ON `clientPulse` (`userId`, `clientId`)");
    expect(sql).toMatch(/DELETE `p1` FROM `clientPulse`/);
    const journal = JSON.parse(readFileSync(resolve(root, "drizzle/meta/_journal.json"), "utf8")) as { entries: { idx: number; tag: string }[] };
    const entry = journal.entries.find(item => item.tag === "0097_clientpulse_unique_client");
    expect(entry?.idx).toBe(96);
  });

  it("UI thresholds match the server bands", () => {
    const page = readFileSync(resolve(root, "client/src/pages/ClientPulse.tsx"), "utf8");
    expect(page).toContain("const HEALTHY_MIN = 75;");
    expect(page).toContain("const MAINTAIN_MIN = 50;");
    expect(page).toContain("return \"#C0392B\";");

    const clients = readFileSync(resolve(root, "client/src/pages/dashboard/ClientsPanel.tsx"), "utf8");
    expect(clients).toContain("const isGood = score >= 75;");
    expect(clients).toContain("const isMid = score >= 50;");
    expect(clients).toContain("const isWatch = score >= 25;");

    const overview = readFileSync(resolve(root, "client/src/pages/dashboard/OverviewPanel.tsx"), "utf8");
    expect(overview).toContain("avgScore >= 75");
    expect(overview).toContain("avgScore >= 50");
  });
});

// ─── Seeded stress test ───────────────────────────────────────────────────────

describe("Client Pulse — seeded stress test (100,000 random clients)", () => {
  it("holds every documented rule with deterministic, bounded, fast results", () => {
    let seed = 0x5eedc0de;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const pick = (n: number) => Math.floor(rand() * n);

    const violations: string[] = [];
    const started = performance.now();

    for (let i = 0; i < 100_000; i++) {
      const rev30 = rand() < 0.2 ? 0 : pick(500_000) / 100;
      const prior = rand() < 0.2 ? 0 : pick(1_000_000) / 100;
      const s: PulseSignals = {
        daysSinceLastContact: pick(400) - 5,
        daysSinceLastBooking: pick(400) - 5,
        daysSinceLastInvoice: pick(400) - 5,
        totalInvoicesPaid: pick(12),
        totalBookings: pick(15),
        revenueLastThirtyDays: rev30,
        revenueLastNinetyDays: rev30 + prior,
        followUpResponseRate: pick(101),
        clientCreatedDaysAgo: pick(800) - 10,
      };

      const score = computeHealthScore(s);
      if (!Number.isInteger(score) || score < 0 || score > 100) violations.push(`bounds@${i}=${score}`);
      if (computeHealthScore(s) !== score) violations.push(`determinism@${i}`);

      const risks = classifyRisks(score, s);
      const flags = Number(risks.churnRisk) + Number(risks.goingSilent) + Number(risks.upsellReady);
      if (flags > 1) violations.push(`exclusive@${i}`);
      if (score < 25 && !risks.churnRisk) violations.push(`churn-band@${i}`);
      if (score >= 25 && score < 50 && !risks.churnRisk && !risks.goingSilent) violations.push(`silent-band@${i}`);
      if (score >= 50 && !risks.churnRisk && risks.goingSilent && !(s.daysSinceLastContact > 30 && s.daysSinceLastBooking > 30)) {
        violations.push(`silent-rule@${i}`);
      }
      if (risks.upsellReady) {
        if (score < 75) violations.push(`upsell-band@${i}`);
        if (s.totalInvoicesPaid < 3 || s.revenueLastNinetyDays <= 0 || s.daysSinceLastContact > 30) violations.push(`upsell-signals@${i}`);
      }
      if (s.daysSinceLastContact > 60 && s.totalInvoicesPaid > 0 && !risks.churnRisk) violations.push(`churn-stale@${i}`);

      const nextDay = { ...s, daysSinceLastContact: Math.max(0, s.daysSinceLastContact) + 1 };
      if (computeHealthScore(nextDay) > score) violations.push(`monotonic-contact@${i}`);

      if (violations.length > 10) break;
    }

    const elapsedMs = performance.now() - started;
    expect(violations).toEqual([]);
    expect(elapsedMs).toBeLessThan(10_000);
  });
});
