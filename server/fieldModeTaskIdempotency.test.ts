import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const routers = readFileSync(resolve(process.cwd(), "server/routers.ts"), "utf8");
const fieldMode = readFileSync(resolve(process.cwd(), "client/src/pages/FieldMode.tsx"), "utf8");

function section(startMarker: string, endMarker: string, source = routers) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  return source.slice(start, end);
}

describe("Field Mode task idempotency", () => {
  it("destructures clientRequestId out of the jobTasks update payload", () => {
    const proc = section("updateTask: protectedProcedure", "deleteTask: protectedProcedure");
    expect(proc).toContain("clientRequestId: _clientRequestId");
    // The leaked key must not reach the spread that feeds db.update(jobTasks).
    expect(proc).not.toContain("const { id, ...inputUpdates } = input;");
  });

  it("claims the clientRequestId and applies the update in one transaction", () => {
    const proc = section("updateTask: protectedProcedure", "deleteTask: protectedProcedure");
    expect(proc).toContain("db.transaction(async (tx) => {");
    expect(proc).toContain('eventType: "offline_replay_claim"');
    expect(proc).toContain("clientRequestId: input.clientRequestId");
    expect(proc).toContain("if (replayed) return;");
    expect(proc).toContain("if (replayed) return { success: true };");
    expect(proc).toMatch(/Duplicate entry/);
  });

  it("sends clientRequestId on online checklist toggles", () => {
    expect(fieldMode).toContain('updateTask.mutate({ id: task.id, status: task.status === "done" ? "todo" : "done", clientRequestId: randomRequestId("task") })');
  });
});