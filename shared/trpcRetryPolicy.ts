/**
 * Shared retry policy for tRPC queries and mutations on the client.
 *
 * Permanent client errors (auth, missing records, bad input, unconfigured
 * features) must fail at once so the UI shows the real message. Retrying them
 * hides the error behind a spinner and, in a hidden tab, can leave the call
 * pending for a long time.
 */
export const NON_RETRYABLE_TRPC_CODES = [
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "BAD_REQUEST",
  "PRECONDITION_FAILED",
] as const;

export function isNonRetryableTrpcCode(code: string | null | undefined): boolean {
  return !!code && (NON_RETRYABLE_TRPC_CODES as readonly string[]).includes(code);
}

export function shouldRetryTrpcCall(
  failureCount: number,
  maxRetries: number,
  code?: string | null,
): boolean {
  if (isNonRetryableTrpcCode(code)) return false;
  return failureCount < maxRetries;
}
