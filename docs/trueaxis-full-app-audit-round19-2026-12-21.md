# TrueAxis HQ full-app audit — round 19 (2026-12-21)

## Scope

Continued the full-app audit. This round checked dispatch, live tracking, recurring service plans, purchase orders, and job phases for read-then-write races and duplicate side effects.

## Confirmed defects fixed

1. **Service-visit cancellation could insert duplicate activity rows**
   - `dispatch.cancelVisit` updated the visit status and then inserted an activity row based on a stale read.
   - Fix: the status update now requires `status <> "cancelled"` and the activity row is only inserted when the update actually changed a row.

2. **Live tracking start was not atomic**
   - `tracking.start` revoked prior links, inserted a new link, and moved the visit to en route in separate statements.
   - Fix: the visit row is now locked with `.for("update")` inside a transaction, and the revoke, insert, status change, and activity insert run together.

3. **Recurring plan generation could advance `nextVisitAt` twice**
   - `recurringServicePlans.generateNextVisit` read the plan outside a transaction.
   - Fix: the plan row is now locked with `.for("update")` inside a transaction, and the existing-visit check and `nextVisitAt` update run after the lock.

4. **Purchase order numbers used a stale count on retry**
   - `createPurchaseOrder` computed the sequential number once before the retry loop.
   - Fix: the count is now recomputed on every attempt.

5. **Job phase positions could collide under concurrent adds**
   - `jobs.addPhase` computed the next position from a stale read.
   - Fix: the job row is now locked with `.for("update")` and the position is computed inside the transaction.

## Verification

- Added `server/fullAppAuditRound19.test.ts` with source-contract checks for all five fixes.
- Checks: `tsc --noEmit` passed; focused Vitest run passed.

## Not verified live

- No live MySQL, Stripe, SMTP, webhook endpoint, or browser run in this environment.
