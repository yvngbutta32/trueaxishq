import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const routers = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");
const generator = readFileSync(resolve(process.cwd(), "server/recurringServiceVisitGenerator.ts"), "utf8");

function section(startMarker: string, endMarker: string, source = routers) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  return source.slice(start, end);
}

describe("full-app audit round 19: confirmed fixes", () => {
  it("claims service-visit cancellation atomically instead of allowing duplicate activity", () => {
    const cancelVisit = section("cancelVisit: protectedProcedure", "recurringServicePlans: router({");
    expect(cancelVisit).toContain('ne(serviceVisits.status, "cancelled")');
    expect(cancelVisit).toContain("if (cancelledNow && visit.status !== \"cancelled\")");
  });

  it("locks the visit row and revokes tracking links inside the tracking.start transaction", () => {
    const start = section("start: protectedProcedure", "/** A field device reports its position");
    expect(start).toContain("db.transaction(async (tx) => {");
    expect(start).toContain('.limit(1).for("update")');
    expect(start).toContain("eq(serviceVisitTrackLinks.visitId, visit.id), eq(serviceVisitTrackLinks.active, true)");
  });

  it("locks the recurring plan row inside generateNextVisit", () => {
    expect(generator).toContain("db.transaction(async (tx: any) => {");
    expect(generator).toContain('.limit(1).for("update")');
    expect(routers).toContain("generateNextServiceVisit(db, input.id, ctx.user.id)");
  });

  it("recomputes the purchase order number on every retry attempt", () => {
    const create = section("createPurchaseOrder: protectedProcedure", "updatePurchaseOrder: protectedProcedure");
    expect(create).toContain("const existing = await db.select({ id: purchaseOrders.id }).from(purchaseOrders).where(eq(purchaseOrders.userId, ctx.user.id));");
    // existing query must be inside the retry loop
    const loopIndex = create.indexOf("for (let attempt = 0; attempt < 3 && !order; attempt++)");
    const existingIndex = create.indexOf("const existing = await db.select");
    expect(existingIndex).toBeGreaterThan(loopIndex);
  });

  it("locks the job row and computes the phase position inside a transaction", () => {
    const addPhase = section("addPhase: protectedProcedure", "updatePhase: protectedProcedure");
    expect(addPhase).toContain("db.transaction(async (tx) => {");
    expect(addPhase).toContain('.limit(1).for("update")');
  });
});
