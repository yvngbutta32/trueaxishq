import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * clientErrorStatusContract — a bad request must never be reported as a server
 * error.
 *
 * Why: the global Express handler answered every thrown error with 500. Express's
 * body parser throws for malformed JSON with status 400, so a truncated or
 * malformed request body produced HTTP 500 {"error":"Internal server error"}.
 * That is a phantom server error: it pollutes error metrics, and it tells the
 * caller to retry something that can never succeed. Verified live: the endpoint
 * now answers 400 with a specific message.
 */
describe("Express error handler status honesty", () => {
  const src = readFileSync(join(__dirname, "_core/index.ts"), "utf8");

  it("reads the real status from the error instead of assuming 500", () => {
    expect(src).toContain("Number(err?.status ?? err?.statusCode ?? 500)");
  });

  it("returns 4xx statuses as-is for client faults", () => {
    expect(src).toContain("status >= 400 && status < 500");
    expect(src).toContain('res.status(status).json({ error: message })');
  });

  it("names malformed JSON and oversized bodies explicitly", () => {
    expect(src).toContain('err?.type === "entity.parse.failed" ? "Malformed JSON body."');
    expect(src).toContain('"Request body too large."');
  });

  it("still logs and 500s genuine server faults", () => {
    expect(src).toContain("[Server] Unhandled Express error:");
    expect(src).toContain('res.status(500).json({ error: "Internal server error" })');
  });
});
