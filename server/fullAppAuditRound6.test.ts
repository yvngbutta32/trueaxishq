import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseBookingStartUtc } from "../shared/publicBookingRules";
import { bookingToEventResource } from "./googleCalendarSync";

const source = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("full-app audit round 6: confirmed fixes", () => {
  it("lets review SMS use the customer-funded metering path instead of always skipping", () => {
    const review = source("server/_core/reviewRequests.ts");
    expect(review).not.toContain("if (allowance.overFairUse) {");
    expect(review).toContain('sendMeteredSms(db, userId, { to: phone, body }, "review")');
    expect(review).toContain("SMS is not included in the TrueAxis plan");
    expect(review).toContain("overFairUse");
  });

  it("parses 12-hour and 24-hour booking times for calendar feeds", () => {
    expect(parseBookingStartUtc("2026-12-21", "9:00 AM")?.toISOString()).toBe("2026-12-21T09:00:00.000Z");
    expect(parseBookingStartUtc("2026-12-21", "2:30 PM")?.toISOString()).toBe("2026-12-21T14:30:00.000Z");
    expect(parseBookingStartUtc("2026-12-21", "14:30")?.toISOString()).toBe("2026-12-21T14:30:00.000Z");
    expect(parseBookingStartUtc("2026-02-31", "9:00 AM")).toBeNull();
    const event = bookingToEventResource({ id: 1, clientName: "Sam", service: "Call", date: "2026-12-21", time: "9:00 AM", duration: 60 });
    expect(event?.start.dateTime).toBe("2026-12-21T09:00:00.000Z");
    expect(event?.end.dateTime).toBe("2026-12-21T10:00:00.000Z");
  });

  it("uses the shared time parser in both iCal feeds and escapes descriptions once", () => {
    const ical = source("server/icalExport.ts");
    expect(ical).toContain("parseBookingStartUtc(booking.date, booking.time)");
    expect(ical).toContain("parseBookingStartUtc(b.date, b.time)");
    expect(ical).not.toContain("${booking.date}T${booking.time");
    expect(ical).toContain("Client: ${b.clientName}");
    expect(ical).not.toContain("Client: ${escapeIcalText(b.clientName)}");
    expect(source("server/googleCalendarSync.ts")).toContain("parseBookingStartUtc(booking.date, booking.time)");
  });

  it("keeps the saved Google refresh token when reconnect omits a new one", () => {
    const index = source("server/_core/index.ts");
    expect(index).toContain("refreshToken: googleCalendarTokens.refreshToken");
    expect(index).toContain("existing[0]?.refreshToken ?? null");
  });
});
