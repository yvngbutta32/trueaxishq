import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { daysUntilProposalExpiry, isProposalExpired, isValidProposalDate } from "../shared/proposalValidity";
import { getProposalPackageSubtotal } from "../shared/proposalPackages";

const source = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("full-app audit round 9: confirmed fixes", () => {
  it("validates time-entry rates and manual dates before saving", () => {
    const routers = source("server/routers.ts");
    expect(routers).toContain("const hourlyRateInput = z.string().trim().max(12).regex(/^\\d+(\\.\\d{1,2})?$/");
    expect(routers).toContain("hourlyRate: hourlyRateInput");
    expect(routers).toContain("date: z.string().regex(/^\\d{4}-\\d{2}-\\d{2}$/).refine(isValidDateOnly");
    expect(routers).toContain("durationMinutes: z.number().int().min(1)");
  });

  it("claims time entries and creates invoices in one transaction without the broken numbering scan", () => {
    const routers = source("server/routers.ts");
    const start = routers.indexOf("time: router({");
    const end = routers.indexOf("// ── Contracts", start);
    const timeSource = routers.slice(start, end);
    expect(timeSource).toContain("withInvoiceNumberRetry(async (invoiceNumber)");
    expect(timeSource).toContain("db.transaction(async (tx)");
    expect(timeSource).toContain("eq(timeEntries.invoiced, false)");
    expect(timeSource).toContain("isNotNull(timeEntries.endedAt)");
    expect(timeSource).toContain("This entry has already been invoiced.");
    expect(timeSource).toContain("One or more time entries were already invoiced.");
    expect(timeSource).toContain("!Number.isFinite(rate) || rate <= 0");
    expect(timeSource).toContain("Due date must be a real date in YYYY-MM-DD format.");
    expect(timeSource).not.toContain("maxNum + 1");
    expect(timeSource).not.toContain("invoiceNumber.replace(/\\D/g, '')");
  });

  it("rejects impossible proposal expiry dates and rounds package subtotals to cents", () => {
    expect(isValidProposalDate("2026-12-21")).toBe(true);
    expect(isValidProposalDate("2026-02-31")).toBe(false);
    expect(isProposalExpired("2026-02-31", new Date("2026-02-01T00:00:00.000Z"))).toBe(true);
    expect(daysUntilProposalExpiry("2026-02-31", new Date("2026-02-01T00:00:00.000Z"))).toBeNull();
    expect(getProposalPackageSubtotal({
      id: "p", name: "P",
      lineItems: [
        { id: "a", name: "A", qty: 1, unitPrice: 0.1, total: 0 },
        { id: "b", name: "B", qty: 1, unitPrice: 0.1, total: 0 },
        { id: "c", name: "C", qty: 1, unitPrice: 0.1, total: 0 },
      ],
    })).toBe(0.3);
    const routers = source("server/routers.ts");
    expect(routers).toContain("isValidProposalDate");
    expect(routers).toContain("Math.round(subtotal * (1 + (input.taxRate / 100)) * 100) / 100");
    expect(routers).toContain("updates.total = String(Math.round(Number(updates.total) * 100) / 100)");
  });
});
