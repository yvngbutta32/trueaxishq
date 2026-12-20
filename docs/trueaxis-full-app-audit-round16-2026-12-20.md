# TrueAxis HQ full-app audit — round 16 (2026-12-20)

## Scope

Continuation of the full-app audit. This round addressed the remaining candidate defects: photo upload existence/URL verification, concurrent timer start race, and invoice row-lock gaps in payment recording.

## Confirmed defects fixed

1. **Owner photo upload confirmation skipped URL verification**
   - `confirmUpload` owner branch only checked the key prefix. A caller could attach an arbitrary URL to a valid key.
   - Fix: added `!input.photoUrl.includes(input.photoKey)` to the guard.

2. **Portal client photo upload confirmation skipped URL verification**
   - `confirmClientUpload` portal branch only checked the key prefix via `isOwnerPhotoKeyForType`. It did not verify the URL matched.
   - Fix: added the same URL consistency check.

3. **Concurrent timer starts could create two running timers**
   - `time.start` stopped running timers and inserted a new one without a lock. Two concurrent calls could both insert.
   - Fix: wrapped stop + insert in a transaction with `.for("update")` on the running-timer select.

4. **Invoice payment recording had a read-then-insert race**
   - `invoices.recordPayment`, `invoices.recordRefund`, and the public API payment endpoint read the invoice outside the transaction, then validated and inserted inside. Concurrent payments could both pass validation.
   - Fix: moved the invoice read inside the transaction with `.for("update")`. Extended the fake DB chains in tests to support `.for` as a passthrough.

## Verification

- Added `server/fullAppAuditRound16.test.ts` with source-contract checks for all six fixes.
- Updated `server/fullAppAuditRound5.test.ts` and `server/invoicePaymentsAudit.test.ts` to match the new locked-invoice source strings.
- Combined checks: `npx tsc --noEmit` (0), full `npx vitest run` (217 files, 1312 tests passed), `npm run lint` (0), `npm run build` (0), `npm run check:bundle` (passed, budgets unchanged).

## Not verified live

- No live MySQL, Stripe, SMTP, or browser run in this environment.
