# TrueAxis HQ — launch readiness fixes (2026-12-19)

Follow-up pass after the full-scope audit commit `310d734`. Provider research was delegated to three web-research subagents (Stripe, email/SMS, AI providers); their steps are in `docs/trueaxis-launch-provider-checklist-2026-12-19.md`.

## Code changes

1. **In-app notifications for owner events.**
   - New helper `createInAppNotification` in `server/_core/notification.ts` writes trimmed rows to the existing `notifications` table (the data behind the dashboard bell).
   - Wired into: public website booking, owner-created booking, signed proposal, Stripe invoice paid, Stripe partial payment, and Stripe booking deposit paid. Each row links to the right panel (Scheduling or Billing).
   - The owner email/console alert (`notifyOwner`) stays as before; the bell write is best-effort and never blocks the action.

2. **Invoices now link to the client record (Client Portal fix).**
   - Cause of the audit finding: invoices created from the dashboard form stored `clientId = NULL`, and the Client Portal lists invoices by `clientId`, so it showed "No invoices yet".
   - `invoices.create` now resolves the client id: the selected client id when present, else a match on the owner's clients by email. Signed proposals do the same inside the signing transaction.
   - The Create Invoice form now sends the selected client id (`InvoicesPanel.tsx`, controlled client select).
   - Migration `0096_backfill_invoice_client_links.sql` links existing invoices with a null `clientId` and a matching client email (case-insensitive). Safe to re-run.

3. **Signed proposals produce a payable Sent invoice.**
   - `proposals.sign` created the linked invoice as `draft`, while the signed screen shows its "Pay now" link. The invoice is now created as `sent` so the status matches the payable link. Copy updated from "Draft invoice …" to "Invoice … is ready in Billing."

4. **Retry policy extracted and tested.**
   - `shared/trpcRetryPolicy.ts` holds the non-retryable codes (`UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `BAD_REQUEST`, `PRECONDITION_FAILED`).
   - `client/src/main.tsx` uses `shouldRetryTrpcCall` for queries (max 3) and mutations (max 2).

## Tests and docs

- New `server/launchReadinessFixes.test.ts` (10 tests) and updated `server/proposalSignQuoteToCash.test.ts`.
- Suite: 202 Vitest files, 1,150 tests. Migrations: 96.
- README and the launch readiness register counts updated.

## Live re-check needed

After restarting the API server and running `npx drizzle-kit migrate` for 0096 on a real database: make a booking and check the bell; create an invoice with a selected client and open the Client Portal; sign a proposal and check the invoice is Sent and the pay page loads. Live provider calls (Stripe, SMTP, Twilio, AI, Google) remain blocked on credentials — see the provider checklist.
