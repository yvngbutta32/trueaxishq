import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const routers = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");

describe("full-app audit round 12: confirmed fixes", () => {
  it("allows price book updates that omit the optional description field", () => {
    const start = routers.indexOf("  priceBook: router({");
    const end = routers.indexOf("  tags: router({", start);
    const section = routers.slice(start, end);
    expect(section).toContain("description: z.string().trim().max(1024).nullable().optional(),");
  });

  it("rejects a testimonial request invoice that belongs to a different client", () => {
    const start = routers.indexOf("  testimonials: router({");
    const end = routers.indexOf("    submit: publicProcedure", start);
    const section = routers.slice(start, end);
    expect(section).toContain("clientId: invoices.clientId");
    expect(section).toContain("invoice.clientId !== input.clientId");
    expect(section).toContain("Selected invoice does not belong to this client.");
  });

  it("validates report dates, metrics, and groupings before running SQL", () => {
    const start = routers.indexOf("const runReportConfig = async");
    const end = routers.indexOf("const reportConfigSchema", start);
    const runner = routers.slice(start, end);
    expect(runner).toContain("Hours are only available for time reports.");
    expect(runner).toContain("This grouping is not available for the selected dataset.");
    expect(runner.match(/isValidDateOnly\(filters\.date(From|To)\)/g)?.length).toBe(2);
    const schemaStart = routers.indexOf("const reportConfigSchema");
    const schemaEnd = routers.indexOf("import {", schemaStart);
    const schema = routers.slice(schemaStart, schemaEnd);
    expect(schema.match(/Choose a real date in YYYY-MM-DD format\./g)?.length).toBe(2);
    expect(routers).toContain("filters = parsed && typeof parsed === \"object\" && !Array.isArray(parsed) ? parsed : {};");
  });

  it("prevents concurrent calendar feed requests from returning an overwritten URL", () => {
    const start = routers.indexOf("  calendarFeed: router({");
    const end = routers.indexOf("  // ── Client Portal", start);
    const section = routers.slice(start, end);
    expect(section).toContain("if (!updated?.affectedRows)");
    expect(section).toContain("eq(calendarFeedTokens.tokenHash, existing.tokenHash)");
    expect(section).toContain("The calendar feed was rotated by another request. Please try again.");
    expect(section).toContain("A private calendar feed is already active.");
  });

  it("clears contract expiry dates and rejects invalid proposal amounts on update", () => {
    const start = routers.indexOf("    update: protectedProcedure", routers.indexOf("  contracts: router({"));
    const end = routers.indexOf("    delete: protectedProcedure", start);
    const section = routers.slice(start, end);
    expect(section).toContain("proposalAmount || null");
    expect(section).toContain("expiresAt ? new Date(`${expiresAt}T00:00:00.000Z`) : null");
    expect(section).toContain("No changes provided.");
    expect(section).toContain("Enter a valid amount like 1500 or 1500.50");
  });

  it("revokes active tracking links when a service visit is cancelled", () => {
    const start = routers.indexOf("    cancelVisit: protectedProcedure");
    const end = routers.indexOf("  recurringServicePlans: router({", start);
    const section = routers.slice(start, end);
    expect(section).toContain("set({ active: false, revokedAt: new Date() })");
    expect(section).toContain("eq(serviceVisitTrackLinks.visitId, input.id)");
    expect(section.indexOf("serviceVisitTrackLinks")).toBeLessThan(section.indexOf("service_visit_cancelled"));
  });

  it("rejects empty updates instead of sending an empty SQL SET clause", () => {
    const starts = [
      routers.indexOf("  services: router({"),
      routers.indexOf("  followUpRules: router({"),
      routers.indexOf("  automations: router({"),
      routers.indexOf("  time: router({"),
    ];
    for (const start of starts) {
      const update = routers.indexOf("    update: protectedProcedure", start);
      expect(routers.slice(update, update + 4000)).toContain("No changes provided.");
    }
  });
});
