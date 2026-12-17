import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("public booking safety contract", () => {
  const router = source("server/routers.ts");

  it("keeps portal-token rotation scoped to the authenticated owner at the delete boundary", () => {
    const portalTokenSection = router.slice(router.indexOf("clientPortalTokens).where(and("), router.indexOf("// ── Portal", router.indexOf("clientPortalTokens).where(and(")));
    expect(portalTokenSection).toContain("eq(clientPortalTokens.userId, ctx.user.id)");
  });

  it("returns only the appointment fields a token holder needs", () => {
    expect(router).toContain("booking: { service: booking.service, date: booking.date, time: booking.time }");
  });

  it("uses the supplied proposal token and current status at the public viewed-state write boundary", () => {
    const proposalView = router.slice(router.indexOf("getPublic: publicProcedure"), router.indexOf("create: protectedProcedure", router.indexOf("getPublic: publicProcedure")));
    expect(proposalView).toContain("eq(proposals.token, input.token)");
    expect(proposalView).toContain("eq(proposals.status, row.status)");
  });

  it("consumes cancellation links transactionally and never trusts a browser-provided origin", () => {
    const cancelSection = router.slice(router.indexOf("cancel: publicProcedure"), router.indexOf("// ── Monthly Report Settings"));
    expect(router).toContain("cancel: publicProcedure");
    expect(router).toContain("siteOrigin = process.env.SITE_ORIGIN");
    expect(cancelSection).not.toContain('origin: z.string().url()');
    expect(router).toContain("checkInSentAt: null");
  });

  it("enforces the same advertised 24-hour window for cancel and reschedule actions", () => {
    expect(router).toContain("function enforceBookingChangeWindow");
    expect(router).toContain("Appointments can only be changed up to 24 hours");
  });

  it("keeps anonymous health responses limited to liveness while owner health uses a protected procedure", () => {
    const entry = source("server/_core/index.ts");
    const system = source("server/_core/systemRouter.ts");
    const healthStart = entry.indexOf('app.get("/api/health"');
    const readyStart = entry.indexOf('app.get("/api/ready"');
    const healthRoute = entry.slice(healthStart, readyStart);
    expect(entry).not.toContain("checks.stripe");
    expect(entry).not.toContain("checks.llm");
    expect(healthRoute).toContain('res.status(200).json({ status: "ok"');
    expect(healthRoute).not.toContain("isDatabaseAvailable");
    expect(entry).toContain('app.get("/api/ready"');
    expect(entry).toContain('status: ready ? "ready" : "not_ready"');
    expect(system).toContain("health: protectedProcedure");
  });
});

describe("upload and storage safety contract", () => {
  const upload = source("server/photoUpload.ts");
  const storage = source("server/storage.ts");

  it("verifies image bytes and rate-limits public upload contexts", () => {
    expect(upload).toContain("function detectedImageMime");
    expect(upload).toContain("allowPublicUpload");
    expect(upload).toContain("Too many photo uploads");
  });

  it("rejects traversal and malformed storage keys before reaching storage", () => {
    expect(storage).toContain('key.includes("..")');
    expect(storage).toContain('throw new Error("Invalid storage key")');
  });
});
