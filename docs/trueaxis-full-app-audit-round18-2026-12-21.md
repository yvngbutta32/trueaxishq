# TrueAxis HQ full-app audit — round 18 (2026-12-21)

## Scope

Continued the full-app audit. This round checked client write paths, job creation, and webhook delivery bookkeeping for raw errors and read-then-write races.

## Confirmed defects fixed

1. **Duplicate client email returned a raw 500**
   - `clients` has a unique index on `(userId, email)`, but `clients.create`, `clients.update`, and the public API `POST /clients` did not catch duplicate-key errors.
   - Fix: duplicate emails now map to `CONFLICT` in tRPC and HTTP 409 `conflict` in the public API.

2. **Job numbers could collide within the same millisecond**
   - Both `jobs.create` and `jobs.createFromBooking` built `JOB-<year>-<last 6 digits of Date.now()>`. Two jobs created in the same millisecond hit the unique index and failed with a raw 500.
   - Fix: a shared `generateJobNumber()` adds a random hex suffix.

3. **`jobs.createFromBooking` could create duplicate jobs for one booking**
   - It checked for an existing job outside a transaction, so two concurrent clicks could both insert.
   - Fix: the booking row is now locked with `.for("update")` inside a transaction and the existing-job check runs after the lock.

4. **Webhook `failureCount` used a stale read-modify-write value**
   - Concurrent delivery failures could overwrite each other's increments.
   - Fix: failure updates now use an atomic SQL `failureCount + 1` increment.

## Verification

- Added `server/fullAppAuditRound18.test.ts` with source-contract checks for all four fixes.
- Checks: `tsc --noEmit` passed; full Vitest run passed 218 files / 1321 tests. One test (`csrfOriginGuard.test.ts`) fails only when the local development `.env` sets `VITE_SITE_URL=http://localhost:3000`; it passes with a production value, so it is a local environment artifact, not a code regression.

## Not verified live

- No live MySQL, Stripe, SMTP, webhook endpoint, or browser run in this environment.
