import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseBookingStartUtc } from "../shared/publicBookingRules";
import { isValidRecurringServicePlanInput, nextRecurringServiceDate } from "../shared/recurringServicePlans";
import { formatUtcDisplayDate } from "./invoicePayments";

const source = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("full-app audit round 7: confirmed fixes", () => {
  it("does not treat an empty booking time as 09:00", () => {
    expect(parseBookingStartUtc("2026-12-21", "")).toBeNull();
    expect(parseBookingStartUtc("2026-12-21", "   ")).toBeNull();
    expect(parseBookingStartUtc("2026-12-21", null)).toBeNull();
    expect(parseBookingStartUtc("2026-12-21", "9:00 AM")?.toISOString()).toBe("2026-12-21T09:00:00.000Z");
  });

  it("checks the 24-hour booking change window in UTC", () => {
    const routers = source("server/routers.ts");
    const fn = routers.slice(routers.indexOf("function hoursUntilBooking"), routers.indexOf("function enforceBookingChangeWindow"));
    expect(fn).toContain("parseBookingStartUtc(date, time)");
    expect(fn).not.toContain("new Date(`${date}T");
    expect(routers).toContain("parseBookingStartUtc, parseStoredBookingServices");
  });

  it("rejects impossible and non-integer recurring plan dates", () => {
    expect(isValidRecurringServicePlanInput({ frequency: "weekly", weekday: 1, startDate: "2026-02-31" })).toBe(false);
    expect(isValidRecurringServicePlanInput({ frequency: "monthly", dayOfMonth: 15, startDate: "2026-08-01", endDate: "2026-02-31" })).toBe(false);
    expect(isValidRecurringServicePlanInput({ frequency: "weekly", weekday: 1.5, startDate: "2026-08-01" })).toBe(false);
    expect(isValidRecurringServicePlanInput({ frequency: "monthly", dayOfMonth: 1.5, startDate: "2026-08-01" })).toBe(false);
    expect(nextRecurringServiceDate({ frequency: "weekly", weekday: 1, startDate: "2026-08-01" }, "2026-02-31")).toBeNull();
  });

  it("formats invoice PDF dates in UTC so date-only due dates do not shift", () => {
    expect(formatUtcDisplayDate("2026-12-21")).toBe("Dec 21, 2026");
    expect(formatUtcDisplayDate(new Date("2026-12-21T02:00:00.000Z"))).toBe("Dec 21, 2026");
    expect(formatUtcDisplayDate("1/15/2027")).toBe("1/15/2027");
    expect(formatUtcDisplayDate("2026-02-31")).toBe("2026-02-31");
    const pdf = source("server/invoicePdf.ts");
    expect(pdf).toContain("formatUtcDisplayDate(inv.createdAt)");
    expect(pdf).toContain("formatUtcDisplayDate(inv.dueDate)");
    expect(pdf).not.toContain("new Date(inv.dueDate).toLocaleDateString");
  });
});
