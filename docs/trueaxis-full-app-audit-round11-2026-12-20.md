# TrueAxis HQ — Full-App Audit, Round 11 (2026-12-20)

Eleventh pass. Only confirmed defects were changed.

## Fixes implemented
1. `proposals.update`: editing line items without sending `taxRate` now keeps the proposal's existing tax rate. Before, it reset the rate and total tax to zero.
2. `contracts.create` and `contracts.update`: expiry dates must be real `YYYY-MM-DD` dates. Valid dates are stored as UTC midnight instead of using server-local parsing.
3. `invoices.delete`: deleting an invoice now clears `linkedInvoiceId` on the owner's proposals and contracts in the same transaction. Before, those records stayed linked to a missing invoice and could no longer be converted.
4. `reviews.sendRequest`: when a job is supplied, it must belong to the selected client. A job from another client is rejected.
5. `invoices.stats`: the overdue refresh only changes invoices that are still `sent`. A payment that settles an invoice at the same time can no longer be overwritten as overdue.

## Verification
- New tests: `server/fullAppAuditRound11.test.ts`.
- `tsc --noEmit`, full `vitest run`, `lint`, `build`, and `check:bundle` were run after these changes (results in final report).

## Not verified live
- No live MySQL run. Transactions and claims are checked by code inspection and source contract tests only.
- Changes are uncommitted on the working branch.
