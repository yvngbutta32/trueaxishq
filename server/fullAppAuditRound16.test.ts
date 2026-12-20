import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const routers = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");
const publicApi = readFileSync(resolve(process.cwd(), "server/publicApi.ts"), "utf8");

function section(startMarker: string, endMarker: string, source = routers) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  return source.slice(start, end);
}

describe("full-app audit round 16: confirmed fixes", () => {
  it("verifies owner photo uploads against their URL", () => {
    const confirm = section("confirmUpload: protectedProcedure", "confirmClientUpload: publicProcedure");
    expect(confirm).toContain("!input.photoUrl.includes(input.photoKey)");
  });

  it("verifies portal client photo uploads against their URL", () => {
    const confirm = section("confirmClientUpload: publicProcedure", "list: protectedProcedure");
    expect(confirm).toContain("!input.photoUrl.includes(input.photoKey)");
  });

  it("serializes concurrent timer starts with a row lock", () => {
    const time = section("time: router({", "// ── Contracts");
    expect(time).toContain('.limit(1).for("update")');
    expect(time).toContain("db.transaction(async (tx) => {");
  });

  it("locks the invoice row in recordPayment", () => {
    const record = section("recordPayment: protectedProcedure", "recordRefund: protectedProcedure");
    expect(record).toContain('.limit(1).for("update")');
    expect(record).toContain("db.transaction(async (tx) => {");
  });

  it("locks the invoice row in recordRefund", () => {
    const refund = section("recordRefund: protectedProcedure", "listPayments: protectedProcedure");
    expect(refund).toContain('.limit(1).for("update")');
    expect(refund).toContain("db.transaction(async (tx) => {");
  });

  it("locks the invoice row in the public API payment endpoint", () => {
    expect(publicApi).toContain('.limit(1).for("update")');
    expect(publicApi).toContain("db.transaction(async (tx) => {");
  });
});
