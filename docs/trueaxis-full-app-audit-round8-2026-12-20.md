# TrueAxis HQ — Full-App Audit, Round 8 (2026-12-20)

Eighth pass. Only confirmed defects were changed.

## Fixes implemented
1. `client/src/pages/BookingPage.tsx`: the success-screen `.ics` download and Google Calendar link now use `parseBookingStartUtc` and write UTC times with `Z`. Before, they treated the saved booking time as the browser's local time, so the same booking showed a different hour than the server iCal feed and Google Calendar sync.
2. The same client calendar generator now escapes text once with RFC 5545 escapes for backslashes, newlines, commas, and semicolons. Removed the pre-escaped `\\n\\nBooked via TrueAxis HQ` text and build the description with real newlines.

## Verification
- New tests: `server/fullAppAuditRound8.test.ts`.
- `tsc --noEmit`, full `vitest run`, `lint`, `build`, and `check:bundle` were run after these changes (results in final report).

## Not verified live
- No browser download or calendar app import was run.
- Changes are uncommitted on the working branch.
