# Invoice and payment accuracy audit — 2026-12-20

Scope: invoice CRUD, manual payments and refunds, Stripe Checkout invoice payment (owner, public pay link, client portal, webhook), receipts and reminders, accounting export, overdue detection and digest, recurring invoice generation, and every revenue/receivable figure shown in the app.

## Defects found and fixed

1. **Editing a paid invoice reset `paidAt`.** A notes-only edit moved paid invoices into the current revenue period. Existing `paidAt` is now preserved; it is set only when an invoice first becomes paid.
2. **Reopening a paid invoice via the edit form left the ledger fully paid.** Now blocked with "Record a refund to reopen a paid invoice"; `recordRefund` is the only way to return money.
3. **Raising the total of a paid invoice left a balance while status stayed paid.** The edit form now records the difference in the ledger in the same transaction.
4. **Lowering an open invoice's total below payments already received left it open.** It now settles to paid when the ledger covers the new total.
5. **`markPaid` was not idempotent.** A second call reset `paidAt`, emitted another `app.invoice.paid` event, and re-sent receipt/testimonial emails. Repeat calls now return `alreadyPaid: true` with no side effects.
6. **Future-dated payments were accepted.** Manual tRPC payments and public API payments now reject dates more than 5 minutes ahead of server time.
7. **Refunds reopened past-due invoices as "sent".** They now reopen as "overdue" when the due date has passed.
8. **`markOverdue` could mark a paid invoice overdue.** Paid invoices are now rejected.
9. **Stripe webhook could record the same checkout session twice.** A crash between transaction commit and receipt update, or a replay, could double-count a partial payment. Added `invoicePayments.stripeCheckoutSessionId` with a unique index (migration `0098_invoice_payment_session_ref.sql`), a pre-insert check, and duplicate-key handling.
10. **Stripe webhook guessed the paid amount.** When `session.amount_total` was null it settled the full remaining balance. It now fails and retries instead of assuming.
11. **Pay link reused a stale partial Checkout session for a full-balance request.** The stored session is now reused only after confirming with Stripe that it is open and still charges the current full balance.
12. **Client portal checkout charged the full invoice total after partial payments.** Portal payment, public pay link, and owner `payNow` all charge the remaining ledger balance.
13. **Receipts used the invoice total and today's date.** Receipts now show the ledger paid amount and the recorded `paidAt` date, and HTML-escape client name, service, and invoice number.
14. **Reminder emails showed the gross amount after partial payments.** Reminders and the daily digest now show the remaining balance.
15. **Accounting export dropped payments received in range when the invoice was created outside the range.** The ledger query now joins the invoice so the payments CSV and monthly cash summary keep those receipts; the dialog summary stays limited to invoices in the export.
16. **Revenue figures disagreed across the app.** Invoice stats, analytics overview, P&L, revenue forecast, client LTV, top services, dashboard action cards, client portal, monthly report, and `getAnalyticsOverview` used gross paid-invoice amounts and ignored partial payments/refunds. All now use one shared ledger summary (`summarizeInvoicePortfolio`) or ledger receipts; refunds subtract.
17. **Daily digest overdue dates printed `NaNd` and compared a text date to a timestamp.** Fixed with UTC date helpers (`daysPastDueUtc`, `utcDateString`); digest overdue totals use remaining balance.
18. **Recurring invoices could duplicate after a crash or concurrent run.** Schedule claim (conditional update on old `nextDueAt`) and invoice insert now commit in one transaction; recurring amount input is validated and normalized.
19. **Line-item totals used floating-point addition.** Totals are summed in whole cents and stored as `0.00` strings.
20. **Invoices panel:** "Unpaid" filter now includes overdue; CSV export quotes cells and guards formula prefixes.

## Second pass — more defects found and fixed

21. **Invoice PDF ignored line items and partial payments.** The PDF showed one line for the owner amount and a gross "TOTAL DUE". It now renders stored line items (with page breaks), shows invoice total and paid-to-date when money was recorded, and prints the ledger balance due.
22. **Stripe webhook skipped any invoice whose status was already "paid".** A legacy paid row with missing ledger history lost the incoming payment. The webhook now always checks the ledger inside the transaction, counts the payment when money is owed, preserves the original `paidAt`, and reopens a previously paid row to `sent`/`overdue` when a partial payment still leaves a balance.
23. **Booking deposit settlement accepted a null Stripe amount.** It now requires a positive integer deposit and an exact `amount_total` match. The update is conditional on the deposit not being paid, so two sessions cannot both record it or notify twice.
24. **Paid dates were reset on legacy paid invoices.** `recordPayment`, `terminal.recordCardPresent`, and the public API payment endpoint now keep the existing `paidAt`. Backfilling a legacy paid invoice through the edit form or terminal now dates the ledger row at the original `paidAt` so cash does not move into the current month.
25. **Client portal showed and charged draft invoices.** Drafts are excluded from the portal view, and `portal.payInvoice` rejects draft invoices.
26. **Pay-link checkout could return another request's session URL.** On a claim conflict, the API now never returns a stored Checkout URL that may charge a different partial amount. It asks the caller to retry. Stale sessions with a URL but no session id are now cleared correctly.
27. **Invoice delete was not atomic.** Ledger rows and the invoice now delete in one transaction.
28. **Duplicate invoice dropped line items.** Duplicates now copy `lineItems`.
29. **Reminders could be sent for drafts, paid invoices, or zero balances.** `sendReminder` now rejects those cases.
30. **Overdue detection in `invoices.stats` wrote without owner scope and ignored invalid dates.** The update is now owner-scoped, awaited, and only matches valid `YYYY-MM-DD` due dates.
31. **Legacy analytics helper exposed unsafe writes.** Removed unused `createInvoice` and `updateInvoiceStatus` helpers that could write paid status without ledger rows.
32. **`getAnalyticsOverview` under-counted pending invoices and monthly revenue.** Pending now includes overdue invoices; the six-month series uses UTC ledger receipts plus legacy paid invoices with no ledger rows; refunds subtract.
33. **Client Pulse revenue ignored partial payments and refunds.** Revenue windows now read the payment ledger joined to the owner's invoices, in whole cents.
34. **Public API invoice creation stored raw amount and arbitrary due dates.** Amounts are normalized to two decimals; `dueDate` must be `YYYY-MM-DD` (or empty).
35. **Create/Edit invoice line-item buttons could submit zero-dollar invoices.** The buttons now disable when no line item has a description.

## Third pass — more defects found and fixed

36. **Communication wallet top-up was not atomic.** The credit row insert and the wallet balance increment are now in one transaction. A duplicate session insert skips the increment, so a retry or concurrent webhook cannot credit twice.
37. **Legacy paid invoices with no ledger rows looked unpaid outside the portfolio totals.** Invoice list, Client Portal, public pay link, public API get, and payment validation now use `summarizeInvoiceWithStatus`, which treats a paid invoice with no ledger rows as fully paid. This blocks double charging and shows the paid amount on receipts/refunds.
38. **Analytics overview under-counted legacy paid invoices.** The six-month cash chart credits legacy paid rows in their UTC paid month, and top services and client LTV use the same collected amount as the portfolio. Client growth and forecast months use UTC.
39. **P&L monthly chart lost all expenses when a year or month filter was set.** The filter changed the shared expense list before the monthly loop. Period totals and by-category use filtered expenses; the 12-month chart always uses the unfiltered list. Month buckets use UTC.
40. **Receipt line items added to a paid invoice bypassed the ledger.** `jobPhotos.addToInvoice` used floating-point sums, raised the total while status stayed paid, and crashed on corrupt JSON. It now runs in one transaction, sums whole cents, reopens a paid invoice when added work leaves a balance, settles an open invoice covered by existing payments, and handles bad JSON safely.
41. **Invoice line-item input accepted empty arrays and blank descriptions.** Create, update, and receipt line items now require at least one item and a non-blank description.
42. **Revenue forecast overstated averages.** It summed the current partial month but divided by completed months only. It now averages year-to-date cash over the elapsed UTC months and uses UTC everywhere.
43. **Accounting export included draft invoices.** Drafts are not issued invoices, so the export query now excludes them. Payments CSV still keeps cash received in range.
44. **Sample data broke the ledger rules.** The paid sample invoice had no ledger row, and clearing sample data deleted invoices but left their payment rows. Seeding now writes the matching payment row; clearing removes those payment rows first.
45. **Smaller display and input fixes:** the dashboard overdue banner sums remaining balances instead of gross totals; the invoice preview shows "Paid in Full" for settled invoices; the edit form handles corrupt `lineItems` JSON; the monthly report email escapes the owner name; revenue card labels say "Net cash collected" to match the ledger.

## Tests and checks

- New `server/invoicePaymentsAudit.test.ts`: 33 tests covering date/status rules, legacy paid status, portfolio totals, accounting export with older invoices, edit/markPaid/refund/markOverdue router behavior, source contracts for all three passes, and a seeded stress run (20,000 random invoice histories with legal payment/refund moves; 2,000 random monthly ledgers checked against export totals).
- Extended `server/invoicePaymentLedger.test.ts`: session-id tagging, replay skip, missing-amount failure (24 tests).
- Updated `server/pulse.test.ts` journal assertion to look up the 0097 entry by tag, so later migrations do not break it.
- Full suite: 205 files, 1,248 tests passed.
- `tsc --noEmit`: pass. `pnpm run lint`: pass. `pnpm run build`: pass. `pnpm run check:bundle`: pass (entry 330.6/560 KiB, dashboard 264.6/650, home 73.8/140, charts 410.4/500, CSS 215.3/240).
- `migrationLedger.test.ts` passes with the new 0098 entry.

## Not verified here

- Migration 0098 and the new queries were not run against MySQL (sandbox has no MySQL/Docker). Drizzle fake-DB tests cover the router logic only.
- No real Stripe webhook or Checkout session was exercised.
- UI changes (Invoices panel filter/export, Client Portal balance display) were not viewed in a browser.
- Changes are uncommitted; migration 0098 will run on the VM via the compose `migrate` service after commit and deploy.
