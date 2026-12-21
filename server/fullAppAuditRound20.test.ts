import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const routers = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");

function section(startMarker: string, endMarker: string, source = routers) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  return source.slice(start, end);
}

describe("full-app audit round 20: confirmed fixes", () => {
  it("looks up the paid demo invoice by number instead of assuming insertId+1", () => {
    const seed = section("seedDemoData: protectedProcedure", "clearDemoData: protectedProcedure");
    expect(seed).not.toContain("Number((invoiceInsert as any).insertId) + 1");
    expect(seed).toContain('eq(invoices.invoiceNumber, `${DEMO_INVOICE_PREFIX}002`)');
  });

  it("locks the user row before seeding demo data", () => {
    const seed = section("seedDemoData: protectedProcedure", "clearDemoData: protectedProcedure");
    expect(seed).toContain('.for("update")');
  });

  it("locks the user row before seeding built-in contract templates", () => {
    const seed = section("seedBuiltIn: protectedProcedure", "create: protectedProcedure");
    expect(seed).toContain('.for("update")');
  });

  it("locks the user row before seeding automation templates", () => {
    const seed = section("seedTemplates: protectedProcedure", "run: protectedProcedure");
    expect(seed).toContain('.for("update")');
  });

  it("locks the user row before applying a fast-start kit", () => {
    const apply = section("applyFastStartKit: protectedProcedure", "demoStatus: protectedProcedure");
    expect(apply).toContain('.for("update")');
  });
});
