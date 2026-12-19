import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  FIELD_RETRY_BASE_DELAY_MS,
  FIELD_RETRY_MAX_DELAY_MS,
  nextFieldRetryDelayMs,
  shouldScheduleFieldRetry,
} from "../client/src/lib/offlineRetry";
import { enqueueOperation, replayQueue } from "../client/src/lib/offlineQueue";

const fieldModeSource = () => readFileSync(resolve(process.cwd(), "client/src/pages/FieldMode.tsx"), "utf8");

describe("Field Mode automatic retry after a failed online replay", () => {
  it("backs off from the base delay and caps the wait", () => {
    expect(nextFieldRetryDelayMs(0)).toBe(FIELD_RETRY_BASE_DELAY_MS);
    expect(nextFieldRetryDelayMs(1)).toBe(FIELD_RETRY_BASE_DELAY_MS * 2);
    expect(nextFieldRetryDelayMs(2)).toBe(FIELD_RETRY_BASE_DELAY_MS * 4);
    expect(nextFieldRetryDelayMs(20)).toBe(FIELD_RETRY_MAX_DELAY_MS);
    expect(nextFieldRetryDelayMs(-3)).toBe(FIELD_RETRY_BASE_DELAY_MS);
    expect(nextFieldRetryDelayMs(1.9)).toBe(FIELD_RETRY_BASE_DELAY_MS * 2);
  });

  it("schedules a retry only while online with pending work and no replay running", () => {
    expect(shouldScheduleFieldRetry({ isOnline: true, pendingCount: 1, syncing: false })).toBe(true);
    expect(shouldScheduleFieldRetry({ isOnline: false, pendingCount: 1, syncing: false })).toBe(false);
    expect(shouldScheduleFieldRetry({ isOnline: true, pendingCount: 0, syncing: false })).toBe(false);
    expect(shouldScheduleFieldRetry({ isOnline: true, pendingCount: 2, syncing: true })).toBe(false);
  });

  it("keeps a transiently failed operation queued so the scheduled retry can send it", async () => {
    const queue = enqueueOperation([], "jobs.addUpdate", { jobId: 5, message: "Arrived on site", clientRequestId: "update-1" });
    const first = await replayQueue(queue, async () => { throw new Error("Temporary network timeout"); });
    expect(first.synced).toBe(0);
    expect(first.dropped).toBe(0);
    expect(first.remaining).toHaveLength(1);
    expect(first.remaining[0].attempts).toBe(1);

    // The retry succeeds once the server is reachable again.
    const second = await replayQueue(first.remaining, async () => undefined);
    expect(second).toEqual({ synced: 1, dropped: 0, remaining: [] });
  });

  it("wires the retry timer into Field Mode through the shared policy helper", () => {
    const source = fieldModeSource();
    expect(source).toContain('import { nextFieldRetryDelayMs, shouldScheduleFieldRetry } from "@/lib/offlineRetry";');
    expect(source).toContain("const offlineQueue = useOfflineQueue(isOnline, replayPhoto);");
    expect(source).toContain("const { queueOperation, pendingCount, pendingByKind, syncing, replay } = offlineQueue;");
    expect(source).toContain("if (!shouldScheduleFieldRetry({ isOnline, pendingCount, syncing })) return;");
    expect(source).toContain("}, nextFieldRetryDelayMs(replayRetriesRef.current));");
    expect(source).toContain("replay();");
    expect(source).toContain("if (pendingCount === 0) replayRetriesRef.current = 0;");
    // The retry timer is cleaned up and never overrides offline-only billing writes.
    expect(source).toContain("return () => window.clearTimeout(timer);");
    expect(source).toContain("disabled={!isOnline || startTimer.isPending}");
    expect(source).toContain("disabled={!isOnline || stopTimer.isPending}");
  });
});
