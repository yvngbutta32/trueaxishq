/**
 * Retry policy for Field Mode's durable offline queue.
 *
 * The queue replays when the browser regains its connection or when Field Mode
 * mounts. A replay can still fail while the browser reports "online" (server
 * briefly unreachable, request dropped mid-flight). Without a scheduled retry
 * the remaining operations would sit in the queue until the next reload or
 * online event, even though the banner says they will sync automatically.
 *
 * Retries are scheduled only while online, with a pending queue, and no replay
 * already running. The delay doubles per consecutive failure and is capped.
 */

export const FIELD_RETRY_BASE_DELAY_MS = 15_000;
export const FIELD_RETRY_MAX_DELAY_MS = 120_000;

/** Delay before the next automatic replay attempt. */
export function nextFieldRetryDelayMs(consecutiveRetries: number): number {
  const retries = Math.max(0, Math.floor(consecutiveRetries));
  return Math.min(FIELD_RETRY_MAX_DELAY_MS, FIELD_RETRY_BASE_DELAY_MS * 2 ** retries);
}

/** True only when an automatic replay retry makes sense right now. */
export function shouldScheduleFieldRetry(input: { isOnline: boolean; pendingCount: number; syncing: boolean }): boolean {
  return input.isOnline && input.pendingCount > 0 && !input.syncing;
}
