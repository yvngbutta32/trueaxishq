# TrueAxis HQ — Full-App Audit, Round 7 (2026-12-20)

Seventh pass. Only confirmed defects were changed.

## Fixes implemented
1. `shared/publicBookingRules.ts`: `parseBookingStartUtc` no longer uses `09:00` when the time is empty. Round 6 added the default, which would have synced or exported an untimed booking at 9 AM instead of skipping it.
2. `server/routers.ts`: `hoursUntilBooking` now uses `parseBookingStartUtc`. The 24-hour change window now reads booking times in UTC, as the rest of the booking system does, instead of server local time.
3. `shared/recurringServicePlans.ts`: start dates and end dates must be real calendar dates. Rejects dates like `2026-02-31`. Weekday and day-of-month must be integers. `nextRecurringServiceDate` also rejects an impossible `afterDate`.
4. `server/invoicePayments.ts` and `server/invoicePdf.ts`: added `formatUtcDisplayDate`. Invoice PDF dates now display in UTC, so a date-only due date does not move back one day on servers west of UTC. Unparseable legacy date text is shown as stored.

## Verification
- New tests: `server/fullAppAuditRound7.test.ts`.
- `tsc --noEmit`, full `vitest run`, `lint`, `build`, and `check:bundle` were run after these changes (results in final report).

## Not verified live
- No live MySQL, SMTP, Google Calendar, or PDF browser download run.
- Changes are uncommitted on the working branch.
