# TrueAxis HQ — full-scope app audit (2026-12-19)

Live audit against a fresh MySQL 8.4 database with all 95 migrations applied and seeded owner data.
No unit tests or migration counts changed (201 test files / 1,140 tests / 95 migrations).

## Scope checked in the cloud browser

- **All 35 dashboard panels** rendered with 0 failed API requests, 0 console errors and 0 error boundaries:
  overview, executive, launch, clients, scheduling, jobs, team, dispatch, field, integrations, webhooks,
  billing, invoices, followups, analytics, settings, ai, pulse, contracts, time, inbox, testimonials,
  services, expenses, proposals, automations, outreach, deals, insights, photos, inventory, reports,
  import, subs, agency (legacy aliases redirect to their live parent panel).
- **16 public pages** rendered cleanly: `/`, `/pricing`, `/compare`, `/about`, `/help`, `/contact`,
  `/privacy`, `/terms`, `/security`, `/status`, `/changelog`, `/register`, `/forgot-password`,
  `/staff-access`, `/404`, `/admin-login`.
- **Static button scan**: 389 `<button>` tags in 149 TSX files; 2 had no handler. Both were decorative
  mock-up buttons ("Send Now", "Edit") inside the AI Follow-Ups preview on the Home page. Changed them
  to non-interactive spans so they no longer look clickable.

## Write flows exercised through the UI

- Login, global search (found client + invoice), notifications panel, dark mode toggle, sidebar collapse.
- Clients: create client; open client profile; generate client portal link; `/portal/:token` rendered
  client info, work progress, milestones, updates, message box and photo upload.
- Jobs: change job status (Scheduled → Approved) — "Job updated".
- Invoices: create invoice with client autofill ($500); record partial payment ($300 → $900 left);
  over-refund rejected with message; partial refund ($100 → $200 paid, $1,000 left); generate direct pay
  link; public `/pay/:token` showed the correct balance and partial-amount input; "Continue to pay"
  showed the friendly "connect Stripe first" notice when Stripe is not configured.
- Accounting export: Payments ledger downloaded through the modal.
- Billing → Time Tracking: timer start/stop saved a time entry.
- Scheduling: public booking page (`/book/demo-owner`) completed all 3 steps and created the booking;
  booking appeared in Scheduling; status changed to Completed.
- Proposals: created a draft proposal, generated its secure token, opened `/proposal/:token`, signed it
  as the client; invoice draft linked and confirmation links rendered.
- Field Mode: job picker, checklist, proof capture and update controls rendered with a real job.
- Settings: booking handle saved and immediately resolved on the public booking page.
- API Keys: generated a live key; activity log recorded invoice events.
- Public REST API v1 (live server): `GET /me`, `GET /invoices/2`, `POST /invoices/2/payments` with dollar
  `amount` 100.50 → 201 (paid 30050, balance 29950, partial); overpay, both `amount`+`amountCents`, and
  3-decimal amounts each returned clear 400 validation errors.

## Issues found and fixed

1. **AI Assistant stayed on "Thinking…" when AI is not configured.** `POST /api/trpc/ai.chat` returns
   412 `PRECONDITION_FAILED` ("AI assistant is not configured on this deployment yet…"). The client
   retry policy retried mutations on 412 and, in a hidden tab, left the mutation pending indefinitely
   with no error toast. `client/src/main.tsx` no longer retries `PRECONDITION_FAILED` for queries or
   mutations. Verified live: the error toast now appears and the pending state clears immediately.
2. **Home page mock-up buttons did nothing.** `client/src/pages/Home.tsx` decorative "Send Now" / "Edit"
   controls in the AI Follow-Ups feature preview are now non-interactive spans.

## Not verified here

- Live Stripe checkout/webhooks (no Stripe keys; friendly not-configured message confirmed).
- Live Twilio SMS, SMTP email delivery, Google Calendar, and AI provider responses (no credentials;
  graceful missing-configuration paths confirmed for SMTP, Stripe and AI).
- Mobile layouts and real-device touch input.
- Email/password reset delivery (SMTP not configured).

## Checks after fixes

- `npx tsc --noEmit` — pass.
- `npx vitest run` — 201 files / 1,140 tests pass.
- `npx vite build` + `node scripts/check-bundle-budget.mjs` — pass.
- App server log for the whole session: 0 errors.
