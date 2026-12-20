import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const routers = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");

describe("full-app audit round 11: confirmed fixes", () => {
  it("keeps the existing tax rate when a proposal's line items change without a new rate", () => {
    const start = routers.indexOf("update: protectedProcedure", routers.indexOf("proposals: router({"));
    const end = routers.indexOf("send: protectedProcedure", start);
    const section = routers.slice(start, end);
    expect(section).toContain("const existingRate = Number(existing.taxRate ?? 0);");
    expect(section).toContain("const rate = taxRate ?? (Number.isFinite(existingRate) ? existingRate : 0);");
  });

  it("requires real contract expiry dates and stores them as UTC midnight", () => {
    const start = routers.indexOf("contracts: router({");
    const end = routers.indexOf("// ── Notifications", start);
    const section = routers.slice(start, end);
    expect(section.match(/\.refine\(value => !value \|\| isValidDateOnly\(value\), "Choose a real date in YYYY-MM-DD format\."\)/g)?.length).toBe(2);
    expect(section.match(/T00:00:00\.000Z/g)?.length).toBe(2);
  });

  it("clears proposal and contract invoice links when an invoice is deleted", () => {
    const start = routers.indexOf("delete: protectedProcedure", routers.indexOf("invoices: router({"));
    const end = routers.indexOf("markOverdue: protectedProcedure", start);
    const section = routers.slice(start, end);
    expect(section).toContain("await tx.update(proposals).set({ linkedInvoiceId: null })");
    expect(section).toContain("await tx.update(contracts).set({ linkedInvoiceId: null })");
    expect(section).toContain("eq(proposals.linkedInvoiceId, input.id)");
    expect(section).toContain("eq(contracts.linkedInvoiceId, input.id)");
  });

  it("rejects a review request job that belongs to a different client", () => {
    const start = routers.indexOf("reviews: router({");
    const end = routers.indexOf("testimonials: router({", start);
    const section = routers.slice(start, end);
    expect(section).toContain("clientId: jobs.clientId");
    expect(section).toContain("job.clientId !== input.clientId");
    expect(section).toContain("Selected job does not belong to this client.");
  });

  it("only flips still-sent invoices to overdue during a stats refresh", () => {
    const start = routers.indexOf("stats: protectedProcedure", routers.indexOf("invoices: router({"));
    const end = routers.indexOf("payNow: protectedProcedure", start);
    const section = routers.slice(start, end);
    expect(section).toContain('inArray(invoices.id, overdueIds), eq(invoices.status, "sent")');
  });
});
