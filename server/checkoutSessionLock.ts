import { randomBytes } from "node:crypto";

export const PENDING_CHECKOUT_LEASE_MS = 2 * 60_000;

/** Pending marker with an encoded expiry so a crashed request cannot lock the invoice forever. */
export function createPendingCheckoutMarker(now = Date.now()): string {
  return `pending_${now + PENDING_CHECKOUT_LEASE_MS}_${randomBytes(16).toString("hex")}`;
}

export function isStalePendingCheckoutMarker(
  marker: string | null | undefined,
  updatedAt: Date | string | null | undefined,
  now = Date.now(),
): boolean {
  if (!marker?.startsWith("pending_")) return false;
  const encodedExpiry = /^pending_(\d{13})_[a-f0-9]+$/.exec(marker);
  if (encodedExpiry) return Number(encodedExpiry[1]) <= now;
  // Legacy pending markers have no encoded expiry. Fall back to the row update time.
  const updatedMs = updatedAt instanceof Date ? updatedAt.getTime() : updatedAt ? new Date(updatedAt).getTime() : NaN;
  return !Number.isFinite(updatedMs) || now - updatedMs > PENDING_CHECKOUT_LEASE_MS;
}
