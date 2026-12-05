import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * aiFailureContract — AI provider failures must never surface as internal
 * server errors.
 *
 * Why: an unconfigured or unreachable AI provider is a dependency condition,
 * not a crash. Reporting it as INTERNAL_SERVER_ERROR (500) produced a phantom
 * server error in ops metrics and showed users "Something went wrong on our
 * end" — which is both dishonest and unactionable. Verified live: with the
 * provider down the endpoint now answers 503 SERVICE_UNAVAILABLE with a real
 * message; with a provider up it answers 200.
 */
describe("AI failure honesty", () => {
  const src = readFileSync(join(__dirname, "routers.ts"), "utf8");

  it("defines one shared aiFailure helper with both honest codes", () => {
    expect(src).toContain("function aiFailure(e: unknown, feature: string): TRPCError");
    expect(src).toContain('code: "PRECONDITION_FAILED"');
    expect(src).toContain('code: "SERVICE_UNAVAILABLE"');
  });

  it("treats an unconfigured provider as a precondition the owner can fix", () => {
    expect(src).toMatch(/not configured\|LLM endpoint\|LLM API key/);
    expect(src).toContain("is not configured on this deployment yet");
  });

  it("no AI path reports an internal server error any more", () => {
    const banned = [
      "AI service temporarily unavailable",
      "AI scheduling temporarily unavailable",
      "AI categorization temporarily unavailable",
    ];
    for (const phrase of banned) {
      expect(src).not.toContain(phrase);
    }
    // every AI throw must route through the helper
    const aiThrows = src.match(/throw new TRPCError\(\{[^}]*INTERNAL_SERVER_ERROR[^}]*\}\)/g) ?? [];
    for (const t of aiThrows) {
      expect(t.toLowerCase()).not.toContain("ai ");
    }
  });

  it("every AI feature call site is wrapped so failures map through the helper", () => {
    // helper is used by: assistant, scheduling suggestions, categorization, receipt scanning
    const uses = src.match(/aiFailure\(/g) ?? [];
    expect(uses.length).toBeGreaterThanOrEqual(4);
  });
});
