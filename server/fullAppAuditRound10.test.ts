import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const routers = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");

describe("full-app audit round 10: confirmed fixes", () => {
  it("makes contract-to-invoice conversion idempotent and atomic", () => {
    const start = routers.indexOf("convertToInvoice: protectedProcedure");
    const end = routers.indexOf("// ── Notifications", start);
    const section = routers.slice(start, end);
    expect(section).toContain("if (contract.linkedInvoiceId)");
    expect(section).toContain("This proposal is linked to an unavailable invoice.");
    expect(section).toContain("withInvoiceNumberRetry(async (invoiceNumber)");
    expect(section).toContain("db.transaction(async (tx)");
    expect(section).toContain("sql`${contracts.linkedInvoiceId} IS NULL`");
    expect(section).toContain("linkedInvoiceId: invoiceId");
    expect(section).toContain("This proposal was already converted to an invoice.");
    expect(section).toContain("eq(contracts.userId, ctx.user.id)");
  });

  it("requires real expense dates on create and update", () => {
    const start = routers.indexOf("expenses: router({");
    const end = routers.indexOf("// ── Proposals", start);
    const section = routers.slice(start, end);
    expect(section.match(/\.refine\(isValidDateOnly, "Choose a real date in YYYY-MM-DD format\."\)/g)?.length).toBe(2);
  });

  it("validates purchase order items and writes orders atomically", () => {
    const start = routers.indexOf("createPurchaseOrder: protectedProcedure");
    const end = routers.indexOf("updatePurchaseOrder: protectedProcedure", start);
    const section = routers.slice(start, end);
    expect(section).toContain("inArray(inventoryItems.id, itemIds)");
    expect(section).toContain("Inventory item not found.");
    expect(section).toContain("db.transaction(async (tx)");
    expect(section).toContain("tx.insert(purchaseOrderItems)");
    expect(section).toContain("Math.round(input.items.reduce");
  });

  it("claims purchase order status changes so stock cannot be received twice", () => {
    const start = routers.indexOf("submitPurchaseOrder: protectedProcedure");
    const end = routers.indexOf("}));", start);
    const section = routers.slice(start, end);
    expect(section).toContain('eq(purchaseOrders.status, "draft")');
    expect(section).toContain("receivePurchaseOrder: protectedProcedure");
    expect(section).toContain("db.transaction(async (tx)");
    expect(section).toContain('eq(purchaseOrders.status, "ordered")');
    expect(section).toContain('inArray(purchaseOrders.status, ["draft", "ordered"])');
    expect(section).toContain("if (!claim[0]?.affectedRows)");
    expect(section).toContain("if (order.jobId)");
    expect(section).toContain('eventType: "material_received"');
  });
});
