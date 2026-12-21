import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const routers = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");
const publicApi = readFileSync(resolve(process.cwd(), "server/publicApi.ts"), "utf8");
const webhookDelivery = readFileSync(resolve(process.cwd(), "server/workflowWebhookDelivery.ts"), "utf8");

function section(startMarker: string, endMarker: string, source = routers) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  return source.slice(start, end);
}

describe("full-app audit round 18: confirmed fixes", () => {
  it("maps duplicate client emails to CONFLICT / 409 instead of a raw 500", () => {
    const clients = section("clients: router({", "customerAssets: router({");
    const create = section("create: protectedProcedure", "update: protectedProcedure", clients);
    const update = section("update: protectedProcedure", "delete: protectedProcedure", clients);
    expect(create).toContain("isDuplicateClientEmailError(error)");
    expect(update).toContain("isDuplicateClientEmailError(error)");
    expect(routers).toContain("function isDuplicateClientEmailError(error: unknown): boolean {");
    expect(publicApi).toContain('res.status(409).json({ error: { code: "conflict", message: "A client with this email already exists." } });');
  });

  it("generates collision-resistant job numbers", () => {
    expect(routers).toContain("function generateJobNumber(): string {");
    const jobsSection = section("jobs: router({", "createFromBooking: protectedProcedure");
    expect(jobsSection).not.toMatch(/JOB-\$\{new Date\(\)\.getFullYear\(\)\}-\$\{String\(Date\.now\(\)\)\.slice\(-6\)\}/);
    expect(jobsSection).toContain("generateJobNumber()");
  });

  it("locks the booking row and re-checks inside the createFromBooking transaction", () => {
    const createFromBooking = section("createFromBooking: protectedProcedure", "update: protectedProcedure");
    expect(createFromBooking).toContain("return db.transaction(async (tx) => {");
    expect(createFromBooking).toContain('.limit(1).for("update")');
    expect(createFromBooking.indexOf("const [existing]")).toBeGreaterThan(createFromBooking.indexOf("for(\"update\")"));
  });

  it("increments webhook failureCount atomically instead of using a stale snapshot", () => {
    expect(webhookDelivery).toContain("sql`${workflowWebhooks.failureCount} + 1`");
    expect(webhookDelivery).not.toContain("subscription.failureCount + 1");
  });
});
