# TrueAxis HQ full-app audit — round 14 (2026-12-20)

## Scope

Continuation of the full-app audit. This round fixed the stale checkout lock found in the public pay-link review and checked AI draft save validation. Changes are small.

## Confirmed defects fixed

1. **Public pay-link checkout could keep a stale pending lock**
   - `createStripePaymentForToken` created a `pending_<hex>` marker without an expiry. If the request died before Stripe returned, the public pay link stayed locked and returned a conflict.
   - Fix: use the shared lease helper in `server/checkoutSessionLock.ts`. Release an expired pending marker only when the exact marker still matches. Generate a marker with an encoded expiry. Check that storing the new Stripe session still matched the marker, and return a clear error if the invoice was paid or the lock changed.

2. **AI draft saves could insert invalid amounts, emails, or overlong fields**
   - `ai.saveAction` accepted arbitrary values from AI action data. A non-numeric amount became `NaN` in a decimal column. An invalid email or overlong string could cause a database error.
   - Fix: validate the invoice amount as a finite number from 0 to 999999 and store it in whole cents. Validate email with the existing email schema. Bound text lengths to match the table limits and reject overlong drafts with `BAD_REQUEST`.

## Verification

- Added `server/fullAppAuditRound14.test.ts` and updated `server/fullAppAuditRound13.test.ts` for the shared lease helper.
- Combined checks passed: `npx tsc --noEmit` (0), full `npx vitest run` (216 files, 1309 tests), `npm run lint` (0), `npm run build` (0), `npm run check:bundle` (passed, budgets unchanged).

## Not verified live

- No live MySQL, Stripe, SMTP, or browser run in this environment.
