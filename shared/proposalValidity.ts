const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** True only for a real calendar date in YYYY-MM-DD form. */
export function isValidProposalDate(value: string | null | undefined): value is string {
  if (!value || !DATE_ONLY.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** A proposal date is valid through 23:59:59.999 UTC on the specified day. */
export function isProposalExpired(validUntil: string | null | undefined, now = new Date()): boolean {
  if (!validUntil) return false;
  if (!isValidProposalDate(validUntil)) return true;
  const finalMoment = Date.parse(`${validUntil}T23:59:59.999Z`);
  return !Number.isFinite(finalMoment) || now.getTime() > finalMoment;
}

/** Whole days remaining before the proposal expires (negative once expired).
 *  Returns null when no valid date-only deadline is set. */
export function daysUntilProposalExpiry(validUntil: string | null | undefined, now = new Date()): number | null {
  if (!isValidProposalDate(validUntil)) return null;
  const finalMoment = Date.parse(`${validUntil}T23:59:59.999Z`);
  if (!Number.isFinite(finalMoment)) return null;
  return Math.floor((finalMoment - now.getTime()) / 86_400_000);
}
