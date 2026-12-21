import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const routers = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");

function section(startMarker: string, endMarker: string, source = routers) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  return source.slice(start, end);
}

describe("full-app audit round 21: confirmed fixes", () => {
  it("locks the purchase order row while receiving stock", () => {
    const proc = section("receivePurchaseOrder: protectedProcedure", "cancelPurchaseOrder: protectedProcedure");
    expect(proc).toContain('.for("update")');
  });

  it("upserts voice settings instead of read-then-write", () => {
    const proc = section("updateSettings: protectedProcedure", "calls: protectedProcedure");
    expect(proc).toContain(".onDuplicateKeyUpdate(");
    expect(proc).not.toContain("const existing = await db.select().from(voiceSettings)");
  });

  it("re-reads the customer asset token when a concurrent mint wins", () => {
    const proc = section("labelQr: protectedProcedure", "scanStats: protectedProcedure");
    expect(proc).toContain("const [again] = await db.select({ scanToken: customerAssets.scanToken })");
  });
});
