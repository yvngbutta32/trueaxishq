# TrueAxis HQ — Full-App Audit, Round 4 (2026-12-20)

Fourth full-app pass after the invoice/payment audit. Focus: authentication, secret exposure, Stripe account boundaries, booking integrity, public API ownership/atomicity, automation and background jobs, voice callbacks.

## Fixes implemented

### Authentication and secret exposure
1. `auth.login`: rethrows `TRPCError` from the try block. Missing/incorrect two-factor codes now reach the login UI as `TWO_FACTOR_CODE_REQUIRED` / `Invalid two-factor code.` instead of a 500.
2. `auth.smsVerify`: checks TOTP before consuming the single-use SMS code. A missing or wrong authenticator code no longer burns the SMS code.
3. `auth.resetPassword`: clears failed-login lockout after a successful reset.
4. `settings.get`: strips `passwordHash` and `twoFactorSecret` from the returned user row.
5. `admin.listUsers`: strips `passwordHash` and `twoFactorSecret` from every returned row.

### Stripe and plan entitlements
6. `stripeWebhook.ts`:
   - Wallet top-ups require a platform event (`!accountId`) and Checkout `mode === "payment"`.
   - Subscription activation requires a platform event and Checkout `mode === "subscription"`.
   - `customer.subscription.updated/deleted`, `invoice.paid`, and `invoice.payment_failed` ignore connected-account events.
   - Subscription checkout `user_id` is validated as a positive integer.
7. `billing.createCheckout`: blocks a new Checkout whenever any active subscription exists, so plan changes go through the billing portal instead of creating a second subscription.
8. `_core/entitlements.ts`: agency sub-accounts get the Pro tier only while their parent workspace is on the Agency plan; otherwise they fall back to Free.

### Bookings and scheduling
9. Public reschedule now checks overlapping bookings (with the owner's booking buffer) through `assertRescheduleSlotAvailable`; token reschedule and portal reschedule use the same check.
10. Portal reschedule and cancel enforce the same 24-hour change window as the token link.
11. `bookings.create` and `bookings.updateStatus` map duplicate slot-key errors to `CONFLICT` instead of a raw database error.
12. `booking.submit` runs workflow webhooks and push notifications only after the booking transaction commits, so rolled-back bookings are not announced.

### Proposals, invoices, and cross-tenant references
13. Proposal send email escapes `clientName`, `title`, and link HTML.
14. Proposal signature-created invoices get the same 90-day pay-link expiry as generated pay links.
15. Proposal `convertToInvoice` validates stored line-item JSON, runs in a transaction, and claims the proposal with a conditional update on `linkedInvoiceId IS NULL`.
16. Invoice `dueDate` (router `create`/`update` and public API `POST /invoices`) and public API job `targetDate` must be real `YYYY-MM-DD` calendar dates (`isValidDateOnly`).
17. `followUps.generate` and `testimonials.request` verify that a supplied `clientId` / `invoiceId` belongs to the caller.

### Public API
18. Subcontractor API transitions (`accept`, `decline`, `complete`) are conditional updates on the old status inside a transaction with the note and activity rows; concurrent responses return `409`.
19. Subcontractor assignment loading and client contact lookup are owner-scoped (`jobs.userId = assignment.userId`; `clients.userId = assignment.userId`).
20. Live-tracking visit lookup is scoped to the link owner (`serviceVisits.userId = link.userId`).
21. API `PATCH /jobs/:id` preserves an existing `completedAt` on repeated completed updates and clears it when status leaves `completed`.

### Portal tokens
22. `portal.getToken` replaces the lock/transaction race with a compare-and-swap update on the previous token value plus a unique `(userId, clientId)` key. Concurrent calls retry and return the winner's token instead of invalidating a link.

### Automation and background jobs
23. `automationEngine.processDueAutomations` claims each target by inserting its `automationLogs` row under a unique `(automationId, entityType, entityId)` key before running actions. External email/notification/webhook work runs outside a DB transaction. The `GET_LOCK` transaction and release-before-commit race are removed.
24. `nextDueDate` clamps monthly/quarterly/yearly dates to the end of the target month (Jan 31 + 1 month = Feb 28/29).
25. Booking reminder and check-in queries include SMS-only opted-in clients. Successful SMS delivery stamps `reminderSentAt` / `checkInSentAt` when email was not accepted, so hourly sweeps do not send duplicates.

### Voice
26. `/api/voice/dial-end` and `/api/voice/completed` scope `voiceCalls` lookups by the owner id from `?u=`.
27. Removed dead transcript branch in `/gather`.

## Migrations added
- `drizzle/0099_automation_log_claim.sql`: deduplicates legacy `automationLogs` targets, adds `running` to the status enum, and adds `automationLogs_target_unique`.
- `drizzle/0100_portal_token_unique.sql`: deduplicates portal tokens per owner/client and adds `clientPortalTokens_userId_clientId_unique`.

Both migrations are registered in `drizzle/meta/_journal.json` with statement breakpoints.

## Verification
- New contract tests: `server/fullAppAuditRound4.test.ts`.
- Passing after these changes: `tsc --noEmit`; full `vitest run` (206 files, 1266 tests); `lint`; `build`; `check:bundle` (entry 330.6/560 KiB, dashboard 264.6/650 KiB, home 73.8/140 KiB, charts 410.4/500 KiB, CSS 215.3/240 KiB).

## Not verified live
- No MySQL or Docker in the sandbox: migrations 0099/0100 were not applied to a live database, and new SQL/queries were not executed against MySQL.
- No live Stripe webhook/Checkout, SMTP, Twilio SMS/voice callback, or browser UI run.
- Changes are uncommitted on the working branch.
