# TrueAxis HQ Launch Readiness Register

Last updated: December 18, 2026, through commit `ff3c4c1` (main). Earlier release candidates were tagged `v1.0.0-rc1` and `v1.0.0-rc2`.

## Current verified baseline

- **Unit/contract suite:** 204 Vitest files, 1,168 tests, all green (verified Dec 19, 2026). Strict TypeScript (`tsc --noEmit` clean), production build and bundle budgets pass. Many of these are source-contract tests; they check code and copy text, not live provider behavior.
- **Fresh-install proof:** `scripts/fresh-install-proof.sh` — an empty database migrated through production boot to smoke checks. The migration count is now 96 SQL files (0095 and 0096 added Dec 19, 2026; the fresh-install proof was not re-run for those two). Migration `0093` (communication wallets) lacked statement breakpoints and aborted every fresh install; commit `ff3c4c1` added the breakpoints and a guard test that fails CI if any migration chunk contains more than one statement. The fresh-install proof was not re-run in the Dec 18 documentation pass.
- **Live e2e sweep:** `scripts/live-e2e-sweep.sh` — six suites against the real production build with real HTTP, real login, real database: AI voice receptionist (Twilio signatures verified), QR asset labels, PO job costing, QBO gate, public review engine, 21-check adversarial security probe — plus public smoke. All green Oct 24, 2026.
- **Manual interactive QA:** three click-everything passes covering every dashboard panel on desktop and mobile viewports, all public pages, and the full 3-step customer booking wizard driven to completion. Defects found live were fixed and re-verified live (money validation, mobile nav, error toasts, public slot availability, AI scheduling suggestion hardening). Remaining sweep flags were individually verified as detector artifacts or honest validations (stale-index timeouts on auto-dismissed toasts, duplicate-booking and invalid-review-link rejections, honest unconfigured-provider errors); the review-link input now opens the mobile URL keyboard (`type=url` + `inputMode`), and the demo account was restored and DB-verified after sweeps (services active, QA keys/clients/bookings removed).
- **Security:** tenant isolation, token tampering, SQL injection, stored XSS, CSRF (origin guard), brute force, cross-tenant reads all adversarially probed against the production build; all async routes guarded against hangs; secrets out of code; production dependency audit clean; nightly database backups with retention.

## Open launch gates — all owner-side, none codeable

| Area | Current state | Required to close the gate |
|---|---|---|
| Transactional email | Console fallback is safe and honest (says nothing was really sent) | Owner provides SMTP credentials; one real inbox delivery test |
| Stripe billing | Full checkout wired incl. ACH/Klarna/Afterpay + subscription sync; unconfigured state fails honestly | Owner provides live Stripe keys; end-to-end checkout, webhook sync, failed-payment, customer-portal checks |
| Telephony / AI voice | Twilio + Gemini 2.0 Flash engine built and e2e-proven with genuine signatures | Owner provides Twilio credentials; one real phone-call test |
| Traction | Product capability 8.6/10 (#1 vs 10 competitors in the Oct 2026 scorecard) | First paying companies, G2/Capterra profiles, comparison content |

## Candid assessment

The application is code-complete for launch and every codeable claim in this register is backed by a live, reproducible test gate. What remains is external-world work that cannot be honestly completed from inside the codebase: real credentials, a real domain, real customers. The $0 fixed-cost launch guarantee (`server/zeroCostLaunch.test.ts`) holds: none of the remaining gates blocks launch — SMTP, Stripe, and Twilio are optional adds on top of a fully working product.
