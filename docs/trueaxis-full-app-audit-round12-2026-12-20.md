# TrueAxis HQ full-app audit — round 12 (2026-12-20)

Scope: one more pass over routers after rounds 6–11. Only confirmed defects were changed. Changes are uncommitted.

## Fixes

1. **Price book update schema** (`server/routers.ts`)
   - `description` was required (nullable but not optional) on `priceBook.update`, so any update without a description failed validation.
   - Now `nullable().optional()`, matching create and the optional field.

2. **Testimonial request client/invoice integrity** (`server/routers.ts`)
   - `testimonials.request` checked that the invoice belonged to the owner, but not that it belonged to the chosen client.
   - It now reads `invoices.clientId` and rejects a mismatch with `BAD_REQUEST`.

3. **Custom report filters and combinations** (`server/routers.ts`)
   - `dateFrom` and `dateTo` accepted arbitrary text, which could reach MySQL as invalid dates or compare timestamp columns wrongly.
   - Schema now requires real `YYYY-MM-DD` dates (or empty), and `runReportConfig` checks saved report dates again.
   - `hours` metric is rejected for non-time datasets; unsupported group-by values are rejected instead of silently returning an all-rows bucket.
   - Saved report filters that parse to a non-object (for example `null`) fall back to `{}`.

4. **Calendar feed create/rotate races** (`server/routers.ts`)
   - Concurrent `create` could overwrite a newly activated feed, and concurrent `rotate` could overwrite the first rotation while both callers received URLs.
   - `create` now checks the conditional update result and translates duplicate inserts to `CONFLICT`.
   - `rotate` reads the current token hash and uses a compare-and-swap on `(id, userId, revoked=false, tokenHash)`; a loser gets `CONFLICT` instead of a dead URL.

5. **Contract update clearing and amounts** (`server/routers.ts`)
   - Clearing `expiresAt` (empty string from the edit form) left the old date in place; it now writes `null`.
   - `proposalAmount` accepted any string and stored `""` into a decimal column; create/update now validate the money string and update stores `null` when cleared.
   - Updates with no fields now return `BAD_REQUEST` instead of sending an empty `SET`.

6. **Visit cancellation tracking links** (`server/routers.ts`)
   - `dispatch.cancelVisit` set the visit to cancelled without revoking active live-tracking links, unlike `updateVisit` when leaving `en_route`.
   - Cancellation now revokes active links for that visit before writing the activity row.

7. **Empty update guards** (`server/routers.ts`)
   - `services.update`, `followUpRules.update`, `automations.update`, and `time.update` could call `.set({})` when called with only an id.
   - Each now returns `BAD_REQUEST` with `No changes provided.`

## Tests

`server/fullAppAuditRound12.test.ts` pins the confirmed fixes as source contracts.

## Verification

Checks run after the edits (see final report): TypeScript, full Vitest suite, lint, production build, and bundle-size check.

## Not verified live

No MySQL, Stripe, SMTP, SMS/Twilio, Google Calendar, or browser UI runtime was available in this workspace. No migrations were needed.
