/**
 * Durable offline write queue for Field Mode (ServiceM8-style offline parity).
 *
 * Field technicians lose connectivity mid-job. Instead of blocking writes, we
 * queue them locally and replay sequentially once the browser reports online.
 * The module is storage-agnostic so it can be unit-tested with a plain Map.
 */

export type QueuedOperationKind = "update" | "photo";

export type QueuedOperation = {
  id: string;
  /** Trpc procedure path, e.g. "jobs.addUpdate". */
  proc: string;
  payload: unknown;
  queuedAt: number;
  attempts: number;
  /** Coarse UI category so the sync banner can say "2 updates and 1 photo".
   * Optional for backwards compatibility with queues persisted by older
   * builds, which load as plain updates. */
  kind?: QueuedOperationKind;
};

export type QueueStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export const QUEUE_KEY = "trueaxis-field-queue";
export const MAX_QUEUE_SIZE = 50;
export const MAX_ATTEMPTS = 5;

/** A window-safe localStorage shim (private mode, quota, SSR). */
export function safeBrowserStorage(): QueueStorage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const probe = "__trueaxis_probe__";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadQueue(storage: QueueStorage | null): QueuedOperation[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is QueuedOperation =>
      typeof entry === "object" && entry !== null &&
      typeof (entry as QueuedOperation).id === "string" &&
      typeof (entry as QueuedOperation).proc === "string" &&
      typeof (entry as QueuedOperation).attempts === "number");
  } catch {
    return [];
  }
}

export function saveQueue(storage: QueueStorage | null, queue: QueuedOperation[]): void {
  if (!storage) return;
  try {
    if (queue.length === 0) storage.removeItem(QUEUE_KEY);
    else storage.setItem(QUEUE_KEY, JSON.stringify(queue.slice(-MAX_QUEUE_SIZE)));
  } catch {
    // Quota errors drop persistence for this session; in-memory queue still works.
  }
}

let nextSequence = 0;
export function enqueueOperation(
  queue: QueuedOperation[],
  proc: string,
  payload: unknown,
  now = Date.now(),
  kind: QueuedOperationKind = "update",
): QueuedOperation[] {
  if (queue.length >= MAX_QUEUE_SIZE) queue = queue.slice(1);
  nextSequence += 1;
  const operation: QueuedOperation = {
    id: `${now}-${nextSequence}`,
    proc,
    payload,
    queuedAt: now,
    attempts: 0,
    kind,
  };
  return [...queue, operation];
}

export type ReplayExecutor = (proc: string, payload: unknown) => Promise<unknown>;
export type ReplayFailureHandler = (operation: QueuedOperation, error: unknown) => void;
export type ReplayResult = {
  synced: number;
  dropped: number;
  remaining: QueuedOperation[];
};

/** Pending counts per kind, for the visible sync-state banner. */
export function countByKind(queue: QueuedOperation[]): { updates: number; photos: number } {
  let updates = 0;
  let photos = 0;
  for (const operation of queue) {
    if (operation.kind === "photo") photos += 1;
    else updates += 1;
  }
  return { updates, photos };
}

/**
 * Replays queued operations one at a time, in order. An operation that fails is
 * retried on the next replay (up to MAX_ATTEMPTS total, then it is dropped so a
 * permanently bad operation can never wedge the queue).
 */
export async function replayQueue(queue: QueuedOperation[], executor: ReplayExecutor, onDrop?: ReplayFailureHandler): Promise<ReplayResult> {
  const remaining: QueuedOperation[] = [];
  let synced = 0;
  let dropped = 0;

  for (const operation of queue) {
    try {
      await executor(operation.proc, operation.payload);
      synced += 1;
    } catch (error) {
      const attempts = operation.attempts + 1;
      if (attempts >= MAX_ATTEMPTS) {
        dropped += 1;
        onDrop?.(operation, error);
      } else remaining.push({ ...operation, attempts });
    }
  }
  return { synced, dropped, remaining };
}

// ─── Failed (terminal) operations ────────────────────────────────────────────
// An operation that hits MAX_ATTEMPTS leaves the active queue so it cannot wedge
// later writes. It is kept in a separate, bounded "needs attention" list so the
// owner can still see what did not sync, retry it, or discard it deliberately.
// A discarded or evicted photo also deletes its stored blob from the device.

export type FailedOperation = {
  operation: QueuedOperation;
  failedAt: number;
  reason: string;
};

export const FAILED_KEY = "trueaxis-field-failed";
export const MAX_FAILED_ITEMS = 20;
export const MAX_FAILED_REASON_LENGTH = 200;

export function describeOperationFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const trimmed = message.trim();
  return (trimmed || "The change could not be synced.").slice(0, MAX_FAILED_REASON_LENGTH);
}

/** Short owner-facing label for a failed operation. Never includes payload text. */
export function fieldFailureLabel(operation: QueuedOperation): string {
  if (operation.proc === "photos.captureProof") return "Photo";
  if (operation.proc === "jobs.addUpdate") return "Client update";
  if (operation.proc === "jobs.updateTask") return "Checklist change";
  return "Queued change";
}

/** Blob key of a queued offline photo, or null for non-photo operations. */
export function photoBlobKeyOf(operation: QueuedOperation): string | null {
  if (operation.proc !== "photos.captureProof") return null;
  const payload = operation.payload as { blobKey?: unknown } | null;
  return payload && typeof payload.blobKey === "string" && payload.blobKey ? payload.blobKey : null;
}

function isFailedOperation(value: unknown): value is FailedOperation {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as FailedOperation;
  return typeof entry.failedAt === "number" &&
    typeof entry.reason === "string" &&
    typeof entry.operation === "object" && entry.operation !== null &&
    typeof entry.operation.id === "string" &&
    typeof entry.operation.proc === "string" &&
    typeof entry.operation.attempts === "number";
}

export function loadFailedOperations(storage: QueueStorage | null): FailedOperation[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(FAILED_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isFailedOperation).slice(-MAX_FAILED_ITEMS);
  } catch {
    return [];
  }
}

export function saveFailedOperations(storage: QueueStorage | null, items: FailedOperation[]): void {
  if (!storage) return;
  try {
    if (items.length === 0) storage.removeItem(FAILED_KEY);
    else storage.setItem(FAILED_KEY, JSON.stringify(items.slice(-MAX_FAILED_ITEMS)));
  } catch {
    // Quota errors drop persistence for this session; in-memory state still shows the list.
  }
}

export function addFailedOperations(
  existing: FailedOperation[],
  entries: FailedOperation[],
): { items: FailedOperation[]; evicted: FailedOperation[] } {
  const combined = [...existing, ...entries];
  if (combined.length <= MAX_FAILED_ITEMS) return { items: combined, evicted: [] };
  const overflow = combined.length - MAX_FAILED_ITEMS;
  return { items: combined.slice(overflow), evicted: combined.slice(0, overflow) };
}

export function removeFailedOperation(items: FailedOperation[], id: string): { items: FailedOperation[]; removed: FailedOperation | null } {
  const removed = items.find(entry => entry.operation.id === id) ?? null;
  if (!removed) return { items, removed: null };
  return { items: items.filter(entry => entry.operation.id !== id), removed };
}

/** Moves a failed operation back into the active queue with fresh attempts. */
export function requeueFailedOperation(
  queue: QueuedOperation[],
  items: FailedOperation[],
  id: string,
): { queue: QueuedOperation[]; items: FailedOperation[]; removed: FailedOperation | null; evicted: QueuedOperation[] } {
  const { items: remaining, removed } = removeFailedOperation(items, id);
  if (!removed) return { queue, items: remaining, removed: null, evicted: [] };
  const requeued: QueuedOperation = { ...removed.operation, attempts: 0 };
  if (queue.length >= MAX_QUEUE_SIZE) {
    return { queue: [...queue.slice(1), requeued], items: remaining, removed, evicted: queue.slice(0, 1) };
  }
  return { queue: [...queue, requeued], items: remaining, removed, evicted: [] };
}
