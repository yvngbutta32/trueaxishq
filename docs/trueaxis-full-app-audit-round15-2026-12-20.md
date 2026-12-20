# TrueAxis HQ full-app audit — round 15 (2026-12-20)

## Scope

Continuation of the full-app audit. This round confirmed three small defects from the candidate list and fixed them.

## Confirmed defects fixed

1. **Client creation webhook email mismatch**
   - `clients.create` stored `email: input.email || null` (empty string became null) but sent the webhook payload with `email: input.email ?? null` (empty string stayed as `""`).
   - Fix: changed the webhook payload to `email: input.email || null` so it matches the DB.

2. **Public proposal response leaked internal ids**
   - `proposals.getPublic` only stripped `declineReason` from the row, leaving `userId`, `clientId`, and `linkedInvoiceId` in the public response.
   - Fix: destructured and dropped all four fields before returning.

3. **Document save did not verify the file URL**
   - `documents.save` checked the file-key prefix but not that `fileUrl` matched the same owner/key path.
   - Fix: added `!input.fileUrl.includes(expectedPrefix)` to the guard.

## Verification

- Added `server/fullAppAuditRound15.test.ts` with source-contract checks for all three fixes.
- Combined checks: `npx tsc --noEmit` (0), full `npx vitest run` (216 files, 1309 tests passed), `npm run lint` (0), `npm run build` (0), `npm run check:bundle` (passed, budgets unchanged).

## Not verified live

- No live MySQL, Stripe, SMTP, or browser run in this environment.
