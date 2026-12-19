# TrueAxis HQ — full-scope audit, round 3 (2026-12-19)

Third pass after the round-2 fixes. This time the audit ran the axe-core WCAG 2.1 A/AA rules against the live app (local axe-core 4.14.1) at desktop (1440×900) and phone (375×812) widths, plus a link-contract scan of server notification targets.

## Scope checked

- **axe-core sweep at 1440×900:** all 35 dashboard panel routes (live panels and legacy aliases), 12 public pages, 5 login/staff/admin pages, and the live token pages (pay link, client portal, booking manage, signed proposal, public booking page). Color-contrast and `region` rules excluded in this pass.
- **axe-core sweep at 375×812:** all 23 live dashboard panels, 12 public pages, 5 login/staff/admin pages, and the public booking page.
- **Baseline:** 203 Vitest files, 1,158 tests green; `tsc --noEmit` and `eslint client` clean.

## Issues found and fixed

1. **Client list rows nested a focusable delete button inside a `role="button"` card.** This caused `nested-interactive` and `label-content-name-mismatch` violations on the Clients panel. The row is now a plain wrapper: an overlay `<button>` opens the client profile, and the delete button sits above it as a separate control. Verified live at desktop and 375px: profile opens, delete opens the confirm dialog, cancel closes it.
2. **Bulk email links pointed at an invalid panel id.** Stored notification links and the booking-reschedule/cancel notices used `/dashboard?panel=schedule`, which is not a valid panel id, so the bell opened Overview instead of Scheduling. The server now writes `panel=scheduling`, and Dashboard also accepts the older `schedule` spelling from stored links. Verified live: `/dashboard?panel=schedule` opens Scheduling.
3. **Privacy Policy and Terms rendered `<li>` elements inside `<p>`.** Bullet groups now render through a shared `LegalPolicyBody` component as proper `<ul>`/`<li>` lists (`listitem` violation gone; 5 and 13 list items render on the two pages).
4. **Insufficient accessible names on several controls.**
   - Admin login submit button: `aria-label` was "Sign in" while the visible text is "Sign In to Admin". The label is now only set while the button shows its pending spinner.
   - Mobile nav More button: `aria-label="All features"` did not include the visible "More". It is now "More — all features".
   - Account avatar button: its label now includes the visible initials, and the initials/avatar are hidden from the accessibility tree.
   - Client portal "Pay Now" button label now includes its visible text and the invoice number.
5. **Unlabeled client portal file input.** The "Share a photo" file input now has `aria-label="Share a photo"` (`label` violation gone).
6. **Scrollable tables were not keyboard focusable at 375px.** The 14-day capacity forecast table (Scheduling) and plan comparison table (Pricing) now have `tabIndex={0}`, `role="region"` and an accessible name so keyboard users can scroll them.
7. **Excluded pricing features were unreadable.** The "not included" rows used `opacity-50` plus a 55% text color (1.9:1 contrast). The extra opacity was removed and the color raised to 72%.

## Tests and docs

- New `server/fullScopeAuditRound3.test.ts` (10 tests): valid legal list markup, client row control structure, control labels, portal labels, focusable scroll regions, readable excluded features, server panel-link validation, and the schedule alias normalization.
- Suite: 204 Vitest files, 1,168 tests. `tsc --noEmit`, `eslint client`, `vite build` and the bundle budget all pass.
- Migrations: 96 (no schema change in this pass).

## Not verified here

Brand amber text on light backgrounds still measures 3.77–4.23:1 on the pricing page (just under the 4.5:1 AA threshold for small text). Changing the brand token would touch the whole visual system, so it was left unchanged. Live provider deliveries (Stripe, SMTP, SMS, AI, Google Calendar) still require real keys.
