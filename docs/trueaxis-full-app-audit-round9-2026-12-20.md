# TrueAxis HQ — Full-App Audit, Round 9 (2026-12-20)

Ninth pass. Only confirmed defects were changed.

## Fixes implemented
1. `server/routers.ts` time entries: hourly rates now must be a non-negative amount with up to two decimals. Manual time dates must be real `YYYY-MM-DD` dates. Manual duration must be a whole number of minutes.
2. Time-entry invoicing now checks that the rate is finite before multiplying. Existing bad rate text can no longer create an invoice amount of `NaN`.
3. Single and bulk time-entry invoicing now claim the entries and create the invoice in one database transaction. Only an uninvoiced, ended entry can move to invoiced. A race or retry can no longer create two invoices for the same time.
4. Time-entry invoices now use the shared random invoice-number generator with collision retry. Removed the number scan that read digits from `INV-YYYYMM-hex` values and produced oversized numbers.
5. Time-entry invoice due dates now must be real `YYYY-MM-DD` dates when supplied. The default due date is calculated in UTC.
6. Proposals: expiry dates must be real calendar dates, so `2026-02-31` is rejected. Proposal subtotal and total values are rounded to cents, including package subtotals.
7. Time summary totals skip non-finite hourly rates instead of returning `NaN`.

## Verification
- New tests: `server/fullAppAuditRound9.test.ts`.
- `tsc --noEmit`, full `vitest run`, `lint`, `build`, and `check:bundle` were run after these changes (results in final report).

## Not verified live
- No live MySQL run. Transactions and claims are checked by code inspection and source contract tests only.
- Changes are uncommitted on the working branch.
