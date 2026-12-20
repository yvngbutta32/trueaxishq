import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getPublishedBookingSchedule, isOfferedPublicBookingSlot } from "../shared/publicBookingRules";

const source = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const routers = source("server/routers.ts");

describe("full-app audit round 5: scheduling and reschedule safety", () => {
  it("accepts either 12-hour or 24-hour offered times and rejects unoffered dates", () => {
    const schedule = getPublishedBookingSchedule(JSON.stringify({
      weekdays: [1, 2, 3, 4, 5],
      timeSlots: ["9:00 AM", "10:30 AM"],
      bufferMinutes: 15,
    }));
    expect(isOfferedPublicBookingSlot("2026-12-21", "9:00 AM", schedule)).toBe(true);
    expect(isOfferedPublicBookingSlot("2026-12-21", "09:00", schedule)).toBe(true);
    expect(isOfferedPublicBookingSlot("2026-12-21", "10:30", schedule)).toBe(true);
    expect(isOfferedPublicBookingSlot("2026-12-19", "9:00 AM", schedule)).toBe(false);
    expect(isOfferedPublicBookingSlot("2026-12-21", "11:00 AM", schedule)).toBe(false);
    expect(isOfferedPublicBookingSlot("2026-02-31", "9:00 AM", schedule)).toBe(false);
  });

  it("validates public reschedules against the owner's published schedule", () => {
    expect(routers).toContain("if (!isOfferedPublicBookingSlot(date, time, schedule))");
    expect(routers).toContain("Choose an available weekday time slot from this booking page.");
    expect(routers).toContain("schedule: getPublishedBookingSchedule(host?.bookingAvailability)");
    expect(routers).toContain("bookingAvailability: getPublishedBookingSchedule(host?.bookingAvailability),\n        };");
    expect(source("client/src/pages/BookingCancel.tsx")).toContain("bookingAvailability?.timeSlots ?? TIME_SLOTS");
    expect(source("client/src/pages/ClientPortal.tsx")).toContain("bookingAvailability.schedule?.timeSlots ?? PORTAL_RESCHEDULE_TIMES");
  });
});

describe("full-app audit round 5: prepaid SMS cap integrity", () => {
  it("tracks the cap on the locked wallet row with a UTC month key", () => {
    const meter = source("server/_core/smsMeter.ts");
    expect(meter).toContain("smsMonthKey: communicationWallets.smsMonthKey");
    expect(meter).toContain('const monthKey = monthStart.toISOString().slice(0, 7);');
    expect(meter).toContain("monthToDateCents: priorMonthCents + priceCents");
    expect(meter).toContain("smsMonthKey: monthKey");
    expect(source("drizzle/schema.ts")).toContain('smsMonthKey: varchar("smsMonthKey", { length: 7 })');
    expect(source("drizzle/0101_wallet_sms_month_key.sql")).toContain("ADD COLUMN `smsMonthKey` varchar(7)");
  });
});

describe("full-app audit round 5: background, public API, and scoping", () => {
  it("flips overdue invoices conditionally so parallel workers do not duplicate webhooks", () => {
    const jobs = source("server/backgroundJobs.ts");
    expect(jobs).not.toContain("UPDATE invoices SET status = 'overdue'");
    expect(jobs).toContain("if (!flip[0]?.affectedRows) continue;");
    expect(jobs).toContain("flippedCount++");
  });

  it("rejects payments on draft invoices in the public API", () => {
    const api = source("server/publicApi.ts");
    expect(api).toContain('if (lockedInv.status === "draft")');
    expect(api).toContain("Draft invoices cannot receive payments.");
  });

  it("owner-scopes portal message sender lookup and proposal continuation invoice lookup", () => {
    const messageStart = routers.indexOf("send: publicProcedure", routers.indexOf("portalMsg: router({"));
    const messageSection = routers.slice(messageStart, messageStart + 1800);
    expect(messageSection).toContain("eq(clients.id, portalRecord.clientId), eq(clients.userId, portalRecord.userId)");
    const getPublic = routers.slice(routers.indexOf("getPublic: publicProcedure", routers.indexOf("proposals: router({")));
    expect(getPublic.slice(0, 2000)).toContain("eq(invoices.id, row.linkedInvoiceId), eq(invoices.userId, row.userId)");
  });

  it("escapes the account name in password reset emails", () => {
    const email = source("server/_core/email.ts");
    const reset = email.slice(email.indexOf("export function forgotPasswordEmail"), email.indexOf("export function invoiceReminderEmail"));
    expect(reset).toContain('Hi ${esc(opts.name || "there")}');
  });

  it("serializes agency sub-account creation and maps duplicate emails to CONFLICT", () => {
    const section = routers.slice(routers.indexOf("createSubAccount: protectedProcedure"), routers.indexOf("setSubAccountStatus: protectedProcedure"));
    expect(section).toContain("await db.transaction(async (tx) => {");
    expect(section).toContain('.where(eq(users.id, ctx.user.id)).limit(1).for("update")');
    expect(section).toContain("if (Number(countRow.count) >= limit)");
    expect(section).toContain("That email already has a TrueAxis HQ account.");
  });
});
