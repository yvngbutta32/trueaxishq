import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  addFailedOperations,
  describeOperationFailure,
  enqueueOperation,
  FAILED_KEY,
  fieldFailureLabel,
  loadFailedOperations,
  MAX_ATTEMPTS,
  MAX_FAILED_ITEMS,
  MAX_QUEUE_SIZE,
  photoBlobKeyOf,
  removeFailedOperation,
  replayQueue,
  requeueFailedOperation,
  saveFailedOperations,
  type FailedOperation,
  type QueueStorage,
} from "../client/src/lib/offlineQueue";

function memoryStorage(initial: Record<string, string> = {}): QueueStorage {
  const map = new Map(Object.entries(initial));
  return {
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
    removeItem: key => { map.delete(key); },
  };
}

function failedEntry(id: string, overrides: Partial<FailedOperation> = {}): FailedOperation {
  return {
    operation: { id, proc: "jobs.addUpdate", payload: { jobId: 1, message: `msg-${id}` }, queuedAt: 1, attempts: MAX_ATTEMPTS, kind: "update" },
    failedAt: 100,
    reason: "Server rejected the change.",
    ...overrides,
  };
}

const fieldModeSource = () => readFileSync(resolve(process.cwd(), "client/src/pages/FieldMode.tsx"), "utf8");
const hookSource = () => readFileSync(resolve(process.cwd(), "client/src/hooks/useOfflineQueue.ts"), "utf8");

describe("Field Mode terminal failures stay visible", () => {
  it("reports dropped operations to the failure handler only after the attempt cap", async () => {
    let queue = enqueueOperation([], "jobs.addUpdate", { jobId: 5, message: "Retry me" });
    const reported: Array<{ id: string; message: string }> = [];
    const failing = async () => { throw new Error("Validation failed"); };

    for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt++) {
      const result = await replayQueue(queue, failing, operation => reported.push({ id: operation.id, message: "dropped" }));
      expect(result.dropped).toBe(0);
      expect(reported).toHaveLength(0);
      queue = result.remaining;
    }
    const final = await replayQueue(queue, failing, (operation, error) => {
      reported.push({ id: operation.id, message: error instanceof Error ? error.message : "unknown" });
    });
    expect(final.dropped).toBe(1);
    expect(reported).toEqual([{ id: queue[0].id, message: "Validation failed" }]);
  });

  it("saves, loads, and bounds the failed list", () => {
    const storage = memoryStorage();
    const entries = Array.from({ length: MAX_FAILED_ITEMS + 3 }, (_, index) => failedEntry(`op-${index}`));
    const { items, evicted } = addFailedOperations([], entries);
    expect(items).toHaveLength(MAX_FAILED_ITEMS);
    expect(evicted.map(entry => entry.operation.id)).toEqual(["op-0", "op-1", "op-2"]);
    expect(items[0].operation.id).toBe("op-3");

    saveFailedOperations(storage, items);
    expect(loadFailedOperations(storage).map(entry => entry.operation.id)).toEqual(items.map(entry => entry.operation.id));
    saveFailedOperations(storage, []);
    expect(storage.getItem(FAILED_KEY)).toBeNull();
  });

  it("tolerates corrupt or malformed failed lists", () => {
    expect(loadFailedOperations(memoryStorage({ [FAILED_KEY]: "{bad" }))).toEqual([]);
    expect(loadFailedOperations(memoryStorage({ [FAILED_KEY]: JSON.stringify([{ operation: {}, failedAt: 1, reason: "x" }]) }))).toEqual([]);
    expect(loadFailedOperations(memoryStorage({ [FAILED_KEY]: JSON.stringify(["nope", null]) }))).toEqual([]);
    expect(loadFailedOperations(null)).toEqual([]);
  });

  it("removes a failed item for discard and requeues it with fresh attempts for retry", () => {
    const items = [failedEntry("a"), failedEntry("b")];
    const removed = removeFailedOperation(items, "a");
    expect(removed.removed?.operation.id).toBe("a");
    expect(removed.items.map(entry => entry.operation.id)).toEqual(["b"]);
    expect(removeFailedOperation(items, "missing")).toEqual({ items, removed: null });

    const requeued = requeueFailedOperation([], items, "b");
    expect(requeued.removed?.operation.id).toBe("b");
    expect(requeued.items.map(entry => entry.operation.id)).toEqual(["a"]);
    expect(requeued.queue).toHaveLength(1);
    expect(requeued.queue[0]).toMatchObject({ id: "b", attempts: 0, proc: "jobs.addUpdate" });
    expect(requeued.evicted).toEqual([]);
  });

  it("keeps the active queue capped when a failed item is requeued and reports the evicted item", () => {
    let queue: ReturnType<typeof enqueueOperation> = [];
    for (let index = 0; index < MAX_QUEUE_SIZE; index++) queue = enqueueOperation(queue, "jobs.updateTask", { index });
    const oldest = queue[0].id;
    const result = requeueFailedOperation(queue, [failedEntry("failed-1")], "failed-1");
    expect(result.queue).toHaveLength(MAX_QUEUE_SIZE);
    expect(result.queue[result.queue.length - 1].id).toBe("failed-1");
    expect(result.evicted.map(operation => operation.id)).toEqual([oldest]);
  });

  it("identifies photo items so their stored blob can be cleaned up", () => {
    const photo = enqueueOperation([], "photos.captureProof", { jobId: 1, blobKey: "photo-abc" }, 1, "photo")[0];
    const update = enqueueOperation([], "jobs.addUpdate", { jobId: 1, blobKey: "not-used" }, 1)[0];
    expect(photoBlobKeyOf(photo)).toBe("photo-abc");
    expect(photoBlobKeyOf(update)).toBeNull();
    expect(photoBlobKeyOf(enqueueOperation([], "photos.captureProof", { jobId: 1 }, 1, "photo")[0])).toBeNull();
  });

  it("gives owner-facing labels without leaking payload text and bounds the reason", () => {
    expect(fieldFailureLabel(enqueueOperation([], "photos.captureProof", { jobId: 1 }, 1, "photo")[0])).toBe("Photo");
    expect(fieldFailureLabel(enqueueOperation([], "jobs.addUpdate", { message: "Private text" }, 1)[0])).toBe("Client update");
    expect(fieldFailureLabel(enqueueOperation([], "jobs.updateTask", {}, 1)[0])).toBe("Checklist change");
    expect(fieldFailureLabel(enqueueOperation([], "jobs.unknown", {}, 1)[0])).toBe("Queued change");
    expect(describeOperationFailure(new Error("  "))).toBe("The change could not be synced.");
    expect(describeOperationFailure("short")).toBe("short");
    expect(describeOperationFailure(new Error("x".repeat(500)))).toHaveLength(200);
  });
});

describe("Field Mode failed-items UI contract", () => {
  it("queues terminal failures into the visible list and deletes photo blobs on discard or eviction", () => {
    const hook = hookSource();
    expect(hook).toContain("failedOperations: FailedOperation[]");
    expect(hook).toContain("retryFailedOperation: (id: string) => Promise<\"queued\" | \"missing_photo\" | \"not_found\">");
    expect(hook).toContain("discardFailedOperation: (id: string) => Promise<boolean>");
    expect(hook).toContain("describeOperationFailure(error)");
    expect(hook).toContain("addFailedOperations(loadFailedOperations(safeBrowserStorage()), newlyFailed)");
    expect(hook).toContain("await getPhotoBlobStore().delete(blobKey)");
    expect(hook).toContain("await deleteStoredPhoto(removed.operation)");
    expect(hook).toContain("for (const evicted of result.evicted) await deleteStoredPhoto(evicted)");
    expect(hook).toContain("if (evicted) void deleteStoredPhoto(evicted)");
    expect(hook).toContain("if (!blob) return \"missing_photo\"");
    expect(hook).toContain("setFailedOperations(loadFailedOperations(storage))");
    expect(hook).toContain("updateFailed(items)");
    expect(hook).not.toContain("could not be synced and was discarded");
  });

  it("renders an accessible Needs attention list with manual Retry and Discard only", () => {
    const source = fieldModeSource();
    expect(source).toContain('import { fieldFailureLabel } from "@/lib/offlineQueue";');
    expect(source).toContain("const { failedOperations, retryFailedOperation, discardFailedOperation } = offlineQueue;");
    expect(source).toContain("failedOperations.length > 0 && <section role=\"region\" aria-labelledby=\"field-failed-heading\"");
    expect(source).toContain("<h2 id=\"field-failed-heading\" className=\"font-bold\">Needs attention</h2>");
    expect(source).toContain("These changes stopped after five failed sync attempts.");
    expect(source).toContain("A discarded photo is deleted from this device.");
    expect(source).toContain("Nothing is sent to the client automatically.");
    expect(source).toContain("aria-label={`Retry failed ${fieldFailureLabel(entry.operation).toLowerCase()}`}");
    expect(source).toContain("aria-label={`Discard failed ${fieldFailureLabel(entry.operation).toLowerCase()}`}");
    expect(source).toContain("await retryFailedOperation(id)");
    expect(source).toContain("await discardFailedOperation(id)");
    expect(source).toContain("if (isOnline) replay();");
    // Retry and discard are explicit owner actions; the list never auto-posts a client update.
    expect(source).not.toContain("postUpdate.mutate({ jobId: entry");
  });
});
