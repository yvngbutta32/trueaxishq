# TrueAxis HQ — Full-App Audit, Round 10 (2026-12-20)

Tenth pass. Only confirmed defects were changed.

## Fixes implemented
1. `contracts.convertToInvoice` now returns the existing invoice when the contract is already linked. Creating the invoice and setting `linkedInvoiceId` run in one transaction with a conditional claim, so two clicks or requests cannot create two invoices. Invoice numbers use the shared random generator with collision retry.
2. `expenses.create` and `expenses.update` now require real `YYYY-MM-DD` dates. Impossible dates like `2026-02-31` are rejected.
3. `inventory.createPurchaseOrder` now checks that every referenced inventory item belongs to the owner before any write. The purchase order header and line items are inserted in one transaction, so a failed line insert cannot leave an empty order. The order total is rounded to cents.
4. `inventory.updatePurchaseOrder`, `submitPurchaseOrder`, and `cancelPurchaseOrder` now use conditional status updates and report conflicts. A cancel cannot overwrite an order that was just received.
5. `inventory.receivePurchaseOrder` now claims the `ordered` to `received` status and books all stock movements, line received quantities, unit cost updates, and the job activity in one transaction. A double click or concurrent request cannot receive the same stock twice or leave partial receipts.

## Verification
- New tests: `server/fullAppAuditRound10.test.ts`.
- `tsc --noEmit`, full `vitest run`, `lint`, `build`, and `check:bundle` were run after these changes (results in final report).

## Not verified live
- No live MySQL run. Transactions and claims are checked by code inspection and source contract tests only.
- Changes are uncommitted on the working branch.
