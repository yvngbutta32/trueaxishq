# TrueAxis HQ — full-scope audit, round 2 (2026-12-19)

Second live pass after the launch-readiness commit `e25abdb`. Run against a fresh MySQL 8.4 database with all 96 migrations and seeded owner data, at desktop (1440×900) and phone (375×812) widths.

## Scope checked

- **Public pages** (desktop and phone width): `/`, `/pricing`, `/about`, `/help`, `/contact`, `/privacy`, `/terms`, `/security`, `/status`, `/changelog`, `/compare`, `/register`, `/forgot-password`, `/staff-access`, `/admin-login`, `/404`, and expired-token pages for proposals, pay links, tracking, assets, portal, intake and booking manage. Zero console errors (except the preview host's manifest/icon 403 noise), zero horizontal overflow, zero unlabeled fields or buttons. Expired links show friendly messages; their 404 API responses are expected.
- **All 35 dashboard panels**: every panel loaded with 0 failed API requests, 0 console errors and 0 error boundaries. Legacy aliases (`invoices`, `followups`, `analytics`, `pulse`, `contracts`, `time`, `inbox`, `testimonials`, `services`, `expenses`, `proposals`, `automations`) redirect to their live parent panel.
- **Static scans**: `eslint client` clean; every `<button>` has an `onClick`, `disabled`, or submit type; no `href="#"`; every internal link matches a real route.
- **Write flows exercised through the UI**: client add and delete (with confirm/cancel), scheduling booking, team member add, subcontractor add (and required-phone validation), inventory item add, expense add, custom report preview, webhook endpoint validation (HTTPS required), contact form submit, optional password reset request, notification bell open and navigate, global search, dark mode toggle, profile/business info save, AI chat error toast, AI follow-up generate.

## Issues found and fixed

1. **Nested `<main>` landmarks and duplicated skip links.** `App.tsx` already renders the skip link and `<main id="main-content">`, while 18 page/route components rendered a second `<main>` (six with the same id and their own skip link). This produced duplicate ids and invalid nested landmarks on almost every page. Pages now use styled `<div>` wrappers; `App.tsx` is the single owner of the main landmark and skip link.
2. **Notification bell rows were not clickable.** Each bell row showed its title and body but ignored its `link`, so clicking did nothing. The text is now a button that closes the popover and opens the linked panel (Scheduling or Billing).
3. **Password reset copy claimed delivery that never happened.** The success screen said the link was "delivered to the account owner's notification inbox". It now says the link was sent, asks the user to check inbox and spam, and notes that email delivery may not be set up. The heading changed from "Reset link sent" to "Check your email".
4. **AI follow-up preview had a blank name, blank recipient, and an overstated AI toast.** The server response omitted `clientName`, `clientEmail`, and the generation source, so the preview showed "Hi ," and an empty "To" line. The response now returns all three, the preview no longer adds a second greeting, and the toast says "AI is not configured — a standard follow-up template was created" when the LLM was not used.
5. **Smart schedule toast hardcoded "3" slots.** It now reports the real number of suggestions.

## Tests and docs

- New `server/fullScopeAuditFixes.test.ts` (8 tests): single-main/skip-link contract, bell navigation wiring, honest copy checks, and behaviour tests for `followUps.generate` (template fallback vs AI path).
- Suite: 203 Vitest files, 1,158 tests. `tsc --noEmit`, `eslint client`, `vite build` and the bundle budget all pass.
- Migrations: 96 (no schema change in this pass).

## Not verified here

Live provider deliveries (Stripe, SMTP, SMS, AI, Google Calendar) still require real keys. Mobile checks used a desktop-emulated 375×812 viewport, not a real phone.
