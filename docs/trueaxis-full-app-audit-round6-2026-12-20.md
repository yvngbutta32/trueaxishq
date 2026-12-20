# TrueAxis HQ — Full-App Audit, Round 6 (2026-12-20)

Sixth pass. Only confirmed defects were changed.

## Fixes implemented
1. `reviewRequests.ts`: removed the early `allowance.overFairUse` return that always skipped review SMS because the included SMS allowance is zero for every plan. Review SMS now goes through `sendMeteredSms`, so prepaid wallets and BYO Twilio work, while zero-credit accounts still get the honest funding message.
2. `shared/publicBookingRules.ts`: added `parseBookingStartUtc(date, time)`. It reads both 12-hour (`9:00 AM`) and 24-hour (`14:30`) times into a valid UTC start date.
3. `googleCalendarSync.ts` and `icalExport.ts`: both now use `parseBookingStartUtc`. Public bookings stored as `9:00 AM` are no longer skipped by calendar sync and iCal feeds.
4. `icalExport.ts`: stopped double-escaping the `DESCRIPTION` fields. Names, emails, and notes are escaped once as a whole line.
5. Google OAuth callback: reconnect no longer overwrites an existing encrypted `refreshToken` with null when Google omits a new refresh token.

## Verification
- New contract tests: `server/fullAppAuditRound6.test.ts`.
- After the final edit: `tsc --noEmit` passes; full `vitest run` passes (208 files, 1278 tests). `lint`, `build`, and `check:bundle` passed earlier in this pass before the final one-line OAuth fix.

## Not verified live
- No live Google Calendar, MySQL, SMTP, or Twilio run.
- Changes are uncommitted on the working branch.
