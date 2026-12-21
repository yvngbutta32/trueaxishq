import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const routers = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");
const stripeWebhook = readFileSync(resolve(process.cwd(), "server/stripeWebhook.ts"), "utf8");

function section(startMarker: string, endMarker: string, source = routers) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  return source.slice(start, end);
}

describe("full-app audit round 17: confirmed fixes", () => {
  it("marks an invoice overdue only while it is still not paid", () => {
    const markOverdue = section("markOverdue: protectedProcedure", "sendReminder: protectedProcedure");
    expect(markOverdue).toContain('ne(invoices.status, "paid")');
    expect(markOverdue).toContain("if (!overdueResult[0]?.affectedRows)");
  });

  it("locks the invoice row inside markPaid so concurrent calls cannot double-record a payment", () => {
    const markPaid = section("markPaid: protectedProcedure", "recordPayment: protectedProcedure");
    expect(markPaid).toContain("db.transaction(async (tx) => {");
    expect(markPaid).toContain('.limit(1).for("update")');
  });

  it("locks the invoice row inside addToInvoice before merging line items", () => {
    const addToInvoice = section("addToInvoice: protectedProcedure", "receiptTotal: protectedProcedure");
    expect(addToInvoice).toContain('.limit(1).for("update")');
  });

  it("locks the invoice row inside the Stripe settlement transaction", () => {
    const settlement = section("await db.transaction(async (tx) => {", "if (appliedCents <= 0) break;", stripeWebhook.slice(stripeWebhook.indexOf("if (invoiceIdMeta && !subscriptionId)")));
    expect(settlement).toContain('.limit(1).for("update")');
    expect(settlement).toContain("const [lockedInvoice] = await tx.select({ id: invoices.id }).from(invoices)");
  });
});
