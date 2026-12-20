# TrueAxis HQ full-app audit — round 13 (2026-12-20)

## Scope

Continuation of the full-app audit. This round inspected invoice actions, reminders, accounting export, portal checkout, uploads, AI draft actions, and background jobs. Fixes are small and owner-scoped.

## Confirmed defects fixed

1. **Accounting export accepted impossible calendar dates**
   - `invoices.accountingExport` validated `from` and `to` with a regex only. Inputs such as `2026-13-99` passed and produced invalid `Date` values in SQL conditions.
   - Fix: added `isValidDateOnly` refinement to both fields in `server/routers.ts`.

2. **Invoice reminder email left its follow-up in draft**
   - `invoices.sendReminder` inserted a follow-up with `status: "draft"` and sent the reminder email, but never updated the follow-up after configured SMTP accepted the email.
   - Fix: capture the inserted follow-up id, and after `wasAcceptedByConfiguredSmtp(result)` returns true, update that owner-scoped follow-up to `sent` with `sentAt`.

3. **Portal checkout could create duplicate Stripe sessions and return no URL**
   - `portal.payInvoice` created a new Stripe Checkout session on every call, without a per-invoice claim. Concurrent clicks could create two open sessions for the same balance. It also returned `session.url` without checking that Stripe returned one.
   - Fix: reuse an open full-balance session when its amount matches. Expire and clear stale sessions. Claim the invoice with a `pending_` session marker and conditional update, store the new session id and URL only when the marker still matches, roll back the claim on errors, and reject a missing checkout URL.
   - Stale-lock fix: the pending marker now carries a two-minute lease (`server/checkoutSessionLock.ts`). A later request clears an expired pending marker only when the exact marker still matches, so a dead request cannot lock the invoice forever and a live request keeps its lock. Legacy markers without an encoded expiry use the row update time.

## Verification

- Added `server/fullAppAuditRound13.test.ts` with source-contract checks for all three fixes and runtime tests for the portal checkout lease helper.
- Combined checks after the stale-lock fix: `npx tsc --noEmit` (0), full `npx vitest run` (215 files, 1307 tests passed), `npm run lint` (0), `npm run build` (0), `npm run check:bundle` (passed, budgets unchanged).
- Fresh-eyes review of the round 13 changes: the accounting export and reminder changes have no new issues. The public pay-link flow still used a legacy `pending_` marker without an expiry; round 14 fixes it with the same shared lease helper.

## Not verified live

- No live MySQL, Stripe, SMTP, or browser run in this environment. Checkout concurrency and reminder delivery were verified by typecheck, tests, and source review only.
