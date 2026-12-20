import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const bookingPage = readFileSync(resolve(process.cwd(), "client/src/pages/BookingPage.tsx"), "utf8");

describe("full-app audit round 8: client booking calendar links", () => {
  it("writes booking calendar links in UTC using the shared booking time parser", () => {
    expect(bookingPage).toContain("parseBookingStartUtc");
    expect(bookingPage).toContain("getUTCFullYear()");
    expect(bookingPage).toContain("00Z`");
    expect(bookingPage).not.toContain("new Date(`${y}-${m}-${d}T${t}:00`)");
    expect(bookingPage).not.toContain("formatICSDate");
    expect(bookingPage).not.toContain("formatGCal");
  });

  it("escapes calendar text once and builds the description with real newlines", () => {
    expect(bookingPage).toContain("escapeIcsText(title)");
    expect(bookingPage).toContain("escapeIcsText(description)");
    expect(bookingPage).toContain("escapeIcsText(`Reminder: ${title} in 1 hour`)");
    expect(bookingPage).not.toContain('replace(/\\n/g, "\\\\n")');
    expect(bookingPage).not.toContain('"\\\\n\\\\nBooked via TrueAxis HQ"');
    expect(bookingPage).toContain('].join("\\n");');
  });
});
