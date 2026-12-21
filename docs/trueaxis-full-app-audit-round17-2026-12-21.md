# TrueAxis HQ full-app audit — round 17 (2026-12-21)

## Scope

Continuation of the full-app audit. This round checked remaining invoice and payment write paths for read-then-write races and row-lock gaps.

## Confirmed defects fixed

1. **`invoices.markOverdue` could overwrite a newly paid invoice**
   - It read the status, rejected paid, then updated without a status predicate. A payment settling the invoice between the read and the update was overwritten back to `overdue`.
   - Fix: the update now includes `ne(invoices.status, "paid")` and checks `affectedRows`; a lost race returns the paid-invoice error.

2. **`invoices.markPaid` read the invoice and ledger outside the write lock**
   - Two concurrent calls could both read an open ledger and insert the same remaining balance as a payment.
   - Fix: the invoice row is now read inside the transaction with `.for("update")`.

3. **`invoices.addToInvoice` merged line items without locking the invoice row**
   - Concurrent appends could overwrite each other's line items and totals.
   - Fix: the invoice read inside the transaction now uses `.for("update")`.

4. **Stripe invoice settlement transaction did not lock the invoice row**
   - Two different Checkout sessions for the same invoice could both pass the remaining-balance check and record payments.
   - Fix: the settlement transaction now locks the invoice row first with `.for("update")`.

## Verification

- Added `server/fullAppAuditRound17.test.ts` with source-contract checks for all four fixes.
- Checks: `npx tsc --noEmit`, focused vitest files covering invoice payments, Stripe settlement, webhook events, zero-cost launch, and round 11/16 contracts.

## Not verified live

- No live MySQL, Stripe, SMTP, or browser run in this environment.
