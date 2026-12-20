# TrueAxis HQ — Full-App Audit, Round 5 (2026-12-20)

Fifth full-app pass after round 4. Focus: reschedule policy enforcement, prepaid SMS cap integrity, overdue webhook idempotency, API invoice payment state, owner scoping, and agency seat races.

## Fixes implemented

### Schedule enforcement on reschedule
1. `shared/publicBookingRules.ts`: added `isOfferedPublicBookingSlot(date, time, schedule)`. It accepts both 12-hour (`9:00 AM`) and 24-hour (`09:00`) times, checks the real calendar date, weekday, and offered slots.
2. `assertRescheduleSlotAvailable` now rejects any reschedule date/time that the owner does not publish. Token reschedule, portal reschedule, and public booking use the same rule.
3. `bookingManage.getByToken` returns the owner's published `bookingAvailability`; `BookingCancel` now shows only the owner's weekdays and time slots instead of hardcoded weekdays and slots.
4. `portal.getBookingAvailability` returns the owner's `schedule`; `ClientPortal` uses the owner's offered slots and compares booked times by minutes so `09:00` and `9:00 AM` match.

### Prepaid SMS monthly cap
5. Added `communicationWallets.smsMonthKey` (migration `0101_wallet_sms_month_key.sql`).
6. `smsMeter.ts`: monthly cap decisions now read the reserved month counter from the row-locked wallet row, reset on the UTC month boundary, and write `priorMonthCents + priceCents` instead of a stale pre-lock value. Concurrent prepaid sends can no longer lose counter updates or exceed the monthly cap.

### Background jobs
7. `runOverdueDetection`: removed the bulk `UPDATE` after `SELECT`. Each invoice flips with a conditional update on `status = 'sent'` and past due date, and the overdue webhook fires only when that worker won the update. Parallel workers cannot send duplicate `app.invoice.overdue` events.

### Public API, portal, proposals, email
8. Public API payment recording rejects draft invoices (`Draft invoices cannot receive payments.`).
9. Portal message notifications scope the client lookup to both client id and portal owner id.
10. Public proposal continuation lookup scopes the linked invoice to the proposal owner.
11. Password reset email escapes the account name.

### Agency sub-accounts
12. `createSubAccount` now runs inside a transaction that locks the parent user row before checking the seat count, so concurrent creates cannot exceed the Agency limit. Duplicate email insert errors return `CONFLICT` instead of a raw database error. The existing pre-check and cap copy are unchanged.

## Verification
- New contract tests: `server/fullAppAuditRound5.test.ts`.
- Passing after these changes: `tsc --noEmit`; full `vitest run` (207 files, 1274 tests); `lint`; `build`; `check:bundle` (entry 330.6/560 KiB, dashboard 264.6/650 KiB, home 73.8/140 KiB, charts 410.4/500 KiB, CSS 215.3/240 KiB).

## Not verified live
- No MySQL or Docker in the sandbox: migration 0101, the row-locked SMS cap flow, and conditional overdue updates were not executed against a live MySQL database.
- Reschedule UI changes in `BookingCancel` and `ClientPortal` were not viewed in a browser.
- No live Stripe, SMTP, Twilio, or background job run.
- Changes are uncommitted on the working branch.
