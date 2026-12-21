# TrueAxis HQ full-app audit — round 20 (2026-12-21)

## Scope

Continued the full-app audit. This round checked onboarding seed flows and template loaders for check-then-insert races and a fragile auto-increment assumption.

## Confirmed defects fixed

1. **Demo invoice payment used `insertId + 1`**
   - `onboarding.seedDemoData` assumed the paid invoice's id was the first multi-row insert id plus one. Auto-increment gaps or concurrent inserts could point the ledger row at the wrong invoice.
   - Fix: the paid invoice is now looked up by its invoice number.

2. **Demo data seeding was not atomic**
   - The "already seeded" check and the inserts ran in separate statements.
   - Fix: the user row is now locked with `.for("update")` before the check.

3. **Built-in contract template seeding was not atomic**
   - Same check-then-insert race.
   - Fix: the user row is now locked before the check.

4. **Automation template seeding was not atomic**
   - Same check-then-insert race.
   - Fix: the user row is now locked before the check.

5. **Fast-start kit application was not atomic**
   - The existing-service read and insert could interleave.
   - Fix: the user row is now locked and the read and insert run in one transaction.

## Verification

- Added `server/fullAppAuditRound20.test.ts` with source-contract checks for all five fixes.
- Checks: `tsc --noEmit` passed; focused Vitest run passed.

## Not verified live

- No live MySQL, Stripe, SMTP, webhook endpoint, or browser run in this environment.
