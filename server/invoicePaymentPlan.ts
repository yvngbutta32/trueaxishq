/**
 * Invoice payment-plan split (installments).
 *
 * Turns one invoice total into N monthly payment slices whose amounts add up
 * to the exact total in cents. Due dates start at the owner's chosen first due
 * date and advance one calendar month per slice, clamping to the last day of a
 * shorter month (Jan 31 → Feb 28/29).
 *
 * Pure and deterministic so the arithmetic and date rules are unit-tested.
 */

export const MIN_INSTALLMENTS = 2;
export const MAX_INSTALLMENTS = 12;
export const DEFAULT_FIRST_DUE_DAYS = 14;

export type InstallmentSlice = {
  index: number;
  amountCents: number;
  dueDate: string;
};

function parseDateOnly(value: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  return { year, month, day };
}

/** Adds calendar months to a YYYY-MM-DD date, clamping the day to the month's last day. */
export function addMonthsClamped(dateOnly: string, months: number): string {
  const parsed = parseDateOnly(dateOnly);
  if (!parsed) throw new RangeError("Invalid date.");
  const totalMonths = parsed.year * 12 + (parsed.month - 1) + months;
  const year = Math.floor(totalMonths / 12);
  const month = (totalMonths % 12) + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(parsed.day, lastDay);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Default first due date: 14 days from today (UTC). */
export function defaultFirstDueDate(today: Date = new Date()): string {
  const due = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + DEFAULT_FIRST_DUE_DAYS));
  return due.toISOString().slice(0, 10);
}

/**
 * Splits a total into monthly installments. Every slice gets the floor share;
 * the final slice absorbs the remainder cents so the sum is always exact.
 */
export function buildInstallmentSchedule(input: {
  totalCents: number;
  installments: number;
  firstDueDate?: string | null;
  today?: Date;
}): InstallmentSlice[] {
  const { totalCents, installments } = input;
  if (!Number.isInteger(installments) || installments < MIN_INSTALLMENTS || installments > MAX_INSTALLMENTS) {
    throw new RangeError(`Payment plans need between ${MIN_INSTALLMENTS} and ${MAX_INSTALLMENTS} payments.`);
  }
  if (!Number.isInteger(totalCents) || totalCents < installments) {
    throw new RangeError("The invoice total is too small to split into that many payments.");
  }
  const trimmedFirst = input.firstDueDate?.trim() ?? "";
  const first = parseDateOnly(trimmedFirst) ? trimmedFirst : defaultFirstDueDate(input.today);
  const base = Math.floor(totalCents / installments);
  const slices: InstallmentSlice[] = [];
  for (let i = 0; i < installments; i++) {
    slices.push({
      index: i + 1,
      amountCents: i === installments - 1 ? totalCents - base * (installments - 1) : base,
      dueDate: i === 0 ? first : addMonthsClamped(first, i),
    });
  }
  return slices;
}
