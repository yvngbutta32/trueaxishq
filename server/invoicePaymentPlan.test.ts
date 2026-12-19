import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { addMonthsClamped, buildInstallmentSchedule, defaultFirstDueDate } from "./invoicePaymentPlan";

describe("invoice payment plan schedule", () => {
  it("splits an amount into monthly installments that sum to the exact total in cents", () => {
    const plan = buildInstallmentSchedule({ totalCents: 100_000, installments: 3, firstDueDate: "2026-12-18" });
    expect(plan.map(slice => slice.amountCents)).toEqual([33_333, 33_333, 33_334]);
    expect(plan.reduce((sum, slice) => sum + slice.amountCents, 0)).toBe(100_000);
    expect(plan.map(slice => slice.index)).toEqual([1, 2, 3]);
    expect(plan.map(slice => slice.dueDate)).toEqual(["2026-12-18", "2027-01-18", "2027-02-18"]);
  });

  it("puts the remainder cents on the final installment for small totals", () => {
    const plan = buildInstallmentSchedule({ totalCents: 10, installments: 3, firstDueDate: "2026-12-18" });
    expect(plan.map(slice => slice.amountCents)).toEqual([3, 3, 4]);
  });

  it("clamps month-end due dates to the last day of shorter months, including leap years", () => {
    expect(addMonthsClamped("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsClamped("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonthsClamped("2026-08-31", 6)).toBe("2027-02-28");
    const plan = buildInstallmentSchedule({ totalCents: 30_000, installments: 2, firstDueDate: "2026-12-31" });
    expect(plan.map(slice => slice.dueDate)).toEqual(["2026-12-31", "2027-01-31"]);
  });

  it("uses 14 days from today when no valid first due date is supplied", () => {
    const today = new Date("2026-12-18T12:00:00Z");
    expect(defaultFirstDueDate(today)).toBe("2027-01-01");
    const plan = buildInstallmentSchedule({ totalCents: 20_000, installments: 2, firstDueDate: "not-a-date", today });
    expect(plan[0].dueDate).toBe("2027-01-01");
    expect(plan[1].dueDate).toBe("2027-02-01");
  });

  it("rejects plans outside 2–12 payments and totals too small to split", () => {
    expect(() => buildInstallmentSchedule({ totalCents: 10_000, installments: 1 })).toThrow(/between 2 and 12/);
    expect(() => buildInstallmentSchedule({ totalCents: 10_000, installments: 13 })).toThrow(/between 2 and 12/);
    expect(() => buildInstallmentSchedule({ totalCents: 2, installments: 3 })).toThrow(/too small/);
    expect(() => buildInstallmentSchedule({ totalCents: 10_050.5, installments: 3 })).toThrow(/too small/);
  });
});

describe("invoice payment plan wiring contract", () => {
  it("keeps installment creation owner-scoped, bounded, and webhook-emitting per invoice", () => {
    const source = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");
    const invoicesRouter = source.indexOf("invoices: router({");
    const start = source.indexOf("    create: protectedProcedure", invoicesRouter);
    const end = source.indexOf("    update: protectedProcedure", start);
    const section = source.slice(start, end);

    expect(section).toContain("installments: z.number().int().min(1).max(12).optional()");
    expect(section).toContain("buildInstallmentSchedule({ totalCents: Math.round(totalAmount * 100)");
    expect(section).toContain("await db.transaction(async (tx) => {");
    expect(section).toContain("eq(clients.userId, ctx.user.id)");
    expect(section).toContain("userId: ctx.user.id");
    expect(section).toContain("await deliverWorkflowWebhookEvent(db, ctx.user.id, \"app.invoice.created\"");
    expect(section).toContain("invoiceIds");
    expect(section).not.toContain("amount: input.amount");
  });

  it("offers the payment plan selector in the invoice form and sends the count", () => {
    const panel = readFileSync(resolve(process.cwd(), "client/src/pages/dashboard/InvoicesPanel.tsx"), "utf8");
    expect(panel).toContain("Payment plan");
    expect(panel).toContain("installments: Number(installments)");
    expect(panel).toContain("installment invoices!");
  });
});
