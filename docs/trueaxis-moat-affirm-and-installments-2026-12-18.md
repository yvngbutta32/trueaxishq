# Moat review — consumer financing and invoice payment plans (2026-12-18)

Short research and build note. Sources are the current competitor pages and
Stripe docs checked during this pass; this is a product-depth note, not a
market ranking.

## What the market charges extra for

| Competitor moat | Evidence from current public material | TrueAxis HQ position after this pass |
|---|---|---|
| Consumer financing / BNPL | Housecall Pro lists access to business and consumer financing on every plan; ServiceTitan markets consumer financing as a close-rate lift. | Card checkout now also offers Affirm alongside Klarna and Afterpay (one-time USD payments). Accounts without Affirm enabled fall back to card-only. |
| Payment plans | HoneyBook and Dubsado treat installment payment plans as a core clientflow feature. | Owners can split one invoice into 2–12 monthly installment invoices when creating it. Each installment is a normal invoice with its own pay link, due date, and workflow event. |
| Included marketing/reviews and AI receptionist | Jobber lists its Marketing Suite and AI Receptionist as separate paid add-ons. | Review request engine is included on every plan; the AI voice receptionist is included from the Pro plan (not sold as a separate add-on). |
| No-login subcontractor links | Buildertrend users cite subcontractor portal adoption as a top complaint. | Token-only subcontractor page already exists. |
| Partial payments and deposits on invoices | Jobber and Housecall Pro let owners take deposits and record payments over time against one invoice. | Payment ledger added Dec 19: owners record partial payments (cash, check, bank transfer, card, Stripe, other), see paid and balance amounts, and the invoice settles on the final payment. |

## Build details

- `server/_core/checkoutMethods.ts`: USD payment-mode checkout methods now
  include `affirm`. Stripe accepts it only in payment mode for USD/CAD
  domestic charges (minimum 35 USD, enforced by Stripe). The existing
  card-only fallback still protects accounts that have not enabled it.
- `server/invoicePaymentPlan.ts`: pure installment schedule builder. The
  amount is split in cents; the final installment takes the remainder so the
  sum is exact. Month-end first due dates clamp to the last day of shorter
  months (Jan 31 → Feb 28/29).
- `server/routers.ts` `invoices.create`: optional `installments` (1–12).
  Values above 1 create one owner-scoped invoice per slice, each with its own
  number, `app.invoice.created` workflow event, and due date. All installment
  inserts run in one database transaction, and workflow events fire only after
  the commit, so a failed insert leaves no partial invoices and sends no event.
- `client/src/pages/dashboard/InvoicesPanel.tsx`: payment plan selector in the
  create-invoice modal.

## Boundaries

- The schedule is created as separate invoices, not as one invoice with an
  internal balance ledger. Editing or deleting one installment does not change
  the others.
- Affirm is added only to one-time USD checkout sessions. Subscription billing
  stays card + ACH.
- Nothing here was tested against a live Stripe account. Affirm and existing BNPL methods only appear when the connected Stripe account has them enabled.

## Payment ledger (added Dec 19, 2026)

- `drizzle/0094_invoice_payments.sql` and `invoicePayments` in `drizzle/schema.ts` store one row per payment received against an invoice.
- `server/invoicePayments.ts` holds the pure rules: decimal-to-cent conversion, paid/partial/paid summary with an exact balance, and amount validation (positive integer cents, never above the balance).
- `invoices.recordPayment` records a manual payment. A partial payment leaves the invoice open. A payment that clears the balance sets status to paid, sets `paidAt`, and emits `app.invoice.paid`. `invoices.listPayments` returns the ledger for one owner-scoped invoice.
- `invoices.markPaid` writes the remaining balance to the ledger so the ledger stays complete. `invoices.delete` removes the invoice ledger rows too.
- Stripe checkout (`payNow`, public pay link, and the webhook) charges and settles only the remaining balance. The webhook writes a `stripe` ledger row.
- `invoices.stats` counts partial payments received on open invoices as revenue and subtracts them from outstanding.
- Invoices panel shows partial state, paid and balance amounts, and a Record Payment modal. The public pay page shows the remaining balance.

Boundaries of this pass:
- The accounting export payments CSV is still built from paid invoice rows, not from the ledger. Partial payments do not appear in that CSV yet.
- Client-initiated partial payments are not offered on the public pay page; the public checkout always charges the full remaining balance.
- Ledger inserts and invoice settlement updates run in one database transaction in `invoices.recordPayment`, `invoices.markPaid`, and the Stripe webhook. A failed update rolls back the ledger row and fires no webhook event (rollback tests in `server/invoicePaymentLedger.test.ts`).
- Dec 19 browser check (local MySQL 8.4 with the full migration chain, dev server, headless browser): a partial cash payment of $300 on a $1,200 invoice left it open with "Paid $300 · $900 left", then a $900 payment settled it to paid status and matched the ledger rows. Partial and paid totals on the summary cards matched the database. Accounting export CSV and live Stripe settlement were not checked.
