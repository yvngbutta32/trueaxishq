import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { getPhotoBlobStore } from "@/lib/photoStore";
import {
  addFailedOperations,
  countByKind,
  describeOperationFailure,
  enqueueOperation,
  loadFailedOperations,
  loadQueue,
  MAX_ATTEMPTS,
  MAX_QUEUE_SIZE,
  photoBlobKeyOf,
  removeFailedOperation,
  replayQueue,
  requeueFailedOperation,
  safeBrowserStorage,
  saveFailedOperations,
  saveQueue,
  type FailedOperation,
  type QueuedOperation,
  type QueuedOperationKind,
} from "@/lib/offlineQueue";

/** Payload for a photo captured offline; the image blob lives in the
 * photoStore under `blobKey` and is uploaded during replay. */
export type PendingPhotoPayload = {
  jobId: number;
  clientId: number;
  bookingId?: number;
  caption: string;
  blobKey: string;
};

export type OfflineQueueHandle = {
  /** Trpc procedure, e.g. "jobs.addUpdate", or "photos.captureProof" with a PendingPhotoPayload. */
  queueOperation: (proc: string, payload: unknown, kind?: QueuedOperationKind) => void;
  pendingCount: number;
  pendingByKind: { updates: number; photos: number };
  syncing: boolean;
  replay: () => void;
  /** Operations that hit the retry cap and left the active queue. Visible until retried or discarded. */
  failedOperations: FailedOperation[];
  /** Moves a failed operation back into the active queue with fresh attempts. */
  retryFailedOperation: (id: string) => Promise<"queued" | "missing_photo" | "not_found">;
  /** Removes a failed operation for good and deletes its stored photo blob, if any. */
  discardFailedOperation: (id: string) => Promise<boolean>;
};

/**
 * Durable offline write queue for Field Mode. Mutations that can be safely
 * deferred (checklist toggles, client updates, photo captures) are persisted
 * locally when the technician is offline and replayed in order when the
 * connection returns. Photos are executed through `replayPhoto` (upload →
 * confirm → attach → blob cleanup) instead of a trpc call; callers decide
 * which operations are queueable — billing-sensitive writes like timer
 * start/stop stay online-only by design.
 */
export function useOfflineQueue(
  isOnline: boolean,
  /** Memoized photo replay (upload → confirm → attach → cleanup). Called only
   * during queue replay, never inline — pass a useCallback/undefined. */
  replayPhoto?: (payload: PendingPhotoPayload) => Promise<void>,
): OfflineQueueHandle {
  const utils = trpc.useUtils();
  const [pendingCount, setPendingCount] = useState(0);
  const [pendingByKind, setPendingByKind] = useState({ updates: 0, photos: 0 });
  const [syncing, setSyncing] = useState(false);
  const [failedOperations, setFailedOperations] = useState<FailedOperation[]>([]);
  const replayingRef = useRef(false);

  const persist = useCallback((queue: QueuedOperation[]) => {
    saveQueue(safeBrowserStorage(), queue);
    setPendingCount(queue.length);
    setPendingByKind(countByKind(queue));
  }, []);

  const updateFailed = useCallback((items: FailedOperation[]) => {
    saveFailedOperations(safeBrowserStorage(), items);
    setFailedOperations(items);
  }, []);

  // Delete a stored offline photo once its queue item is gone for good, so
  // discarded or evicted photos do not leak device storage.
  const deleteStoredPhoto = useCallback(async (operation: QueuedOperation) => {
    const blobKey = photoBlobKeyOf(operation);
    if (!blobKey) return;
    try {
      await getPhotoBlobStore().delete(blobKey);
    } catch {
      // A missing or unavailable device store must not block queue cleanup.
    }
  }, []);

  const queueOperation = useCallback((proc: string, payload: unknown, kind: QueuedOperationKind = "update") => {
    const storage = safeBrowserStorage();
    const current = loadQueue(storage);
    const evicted = current.length >= MAX_QUEUE_SIZE ? current[0] : null;
    const next = enqueueOperation(current, proc, payload, Date.now(), kind);
    persist(next);
    if (evicted) void deleteStoredPhoto(evicted);
    toast.success(kind === "photo" ? "Photo saved offline. It will upload when your connection returns." : "Saved offline. It will sync when your connection returns.");
  }, [deleteStoredPhoto, persist]);

  const replay = useCallback(async () => {
    if (replayingRef.current || !navigator.onLine) return;
    const storage = safeBrowserStorage();
    const queue = loadQueue(storage);
    if (queue.length === 0) return;
    replayingRef.current = true;
    setSyncing(true);
    try {
      const newlyFailed: FailedOperation[] = [];
      const { synced, dropped, remaining } = await replayQueue(queue, async (proc, payload) => {
        if (proc === "photos.captureProof") {
          if (!replayPhoto) throw new Error("Photo replay is unavailable.");
          await replayPhoto(payload as PendingPhotoPayload);
          return;
        }
        await utils.client.mutation(proc, payload as never);
      }, (operation, error) => {
        newlyFailed.push({ operation, failedAt: Date.now(), reason: describeOperationFailure(error) });
      });
      persist(remaining);
      if (newlyFailed.length > 0) {
        const { items, evicted } = addFailedOperations(loadFailedOperations(safeBrowserStorage()), newlyFailed);
        updateFailed(items);
        for (const entry of evicted) await deleteStoredPhoto(entry.operation);
      }
      if (synced > 0) {
        toast.success(`Synced ${synced} offline ${synced === 1 ? "change" : "changes"}.`);
        // Replays touch jobs, their updates, and attached photos — refresh everything Field Mode shows.
        await utils.jobs.list.invalidate();
        await utils.time.runningEntry.invalidate();
        await utils.jobs.get.invalidate();
      }
      if (dropped > 0) {
        toast.error(`${dropped} queued ${dropped === 1 ? "change" : "changes"} could not be synced after ${MAX_ATTEMPTS} tries. Review ${dropped === 1 ? "it" : "them"} under Needs attention.`);
      }
    } finally {
      replayingRef.current = false;
      setSyncing(false);
    }
  }, [replayPhoto, persist, utils, updateFailed, deleteStoredPhoto]);

  const retryFailedOperation = useCallback(async (id: string): Promise<"queued" | "missing_photo" | "not_found"> => {
    const storage = safeBrowserStorage();
    const items = loadFailedOperations(storage);
    const target = items.find(entry => entry.operation.id === id);
    if (!target) {
      setFailedOperations(items);
      return "not_found";
    }
    // A photo cannot be retried after its blob is gone from this device.
    if (photoBlobKeyOf(target.operation)) {
      let blob = null;
      try {
        blob = await getPhotoBlobStore().get(photoBlobKeyOf(target.operation) as string);
      } catch {
        blob = null;
      }
      if (!blob) return "missing_photo";
    }
    const result = requeueFailedOperation(loadQueue(storage), items, id);
    if (!result.removed) return "not_found";
    persist(result.queue);
    updateFailed(result.items);
    for (const evicted of result.evicted) await deleteStoredPhoto(evicted);
    return "queued";
  }, [deleteStoredPhoto, persist, updateFailed]);

  const discardFailedOperation = useCallback(async (id: string): Promise<boolean> => {
    const storage = safeBrowserStorage();
    const { items, removed } = removeFailedOperation(loadFailedOperations(storage), id);
    if (!removed) return false;
    updateFailed(items);
    await deleteStoredPhoto(removed.operation);
    return true;
  }, [deleteStoredPhoto, updateFailed]);

  // Replay on mount when already online, and whenever the browser regains the connection.
  useEffect(() => {
    if (isOnline) void replay();
  }, [isOnline, replay]);

  useEffect(() => {
    const storage = safeBrowserStorage();
    const queue = loadQueue(storage);
    setPendingCount(queue.length);
    setPendingByKind(countByKind(queue));
    setFailedOperations(loadFailedOperations(storage));
  }, []);

  return { queueOperation, pendingCount, pendingByKind, syncing, replay, failedOperations, retryFailedOperation, discardFailedOperation };
}
