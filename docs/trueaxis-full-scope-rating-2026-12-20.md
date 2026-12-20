# TrueAxis HQ — full-scope review, rating, and competitor comparison (2026-12-20)

Independent review of the current repository (`main` at `291fb24`) plus a fresh competitor check.
This is a product-quality estimate, not a customer-satisfaction score, security certification, or market-share claim.

## Scope reviewed

| Area | Evidence found |
|---|---|
| Code size | 466 TypeScript/TSX files, ~75,000 lines in `client/`, `server/`, `shared/`; 58 page files |
| Data model | 93 MySQL tables, 96 migrations |
| Front end | 38 routes (public pages, token pages, dashboard, field mode, staff, admin); 35 dashboard panels; React 19 + Vite + Tailwind + tRPC |
| Core workflows | CRM, booking and scheduling, jobs, dispatch board, field mode with offline queue, proposals and e-sign, invoices and installments, client portal, intake forms, contracts, automations, follow-ups, pipeline/deals, expenses, time tracking, job costing, recurring invoices, assets and QR inspections, inventory, reports |
| Payments | Stripe Connect (client money to the owner's own Stripe account), subscriptions, webhooks with durable event ledger |
| Communications | SMTP email, SMS, in-app notifications, web push, AI assistant (optional provider), AI voice receptionist (Twilio) |
| Integrations | Google Calendar, ICS feed, QuickBooks-format CSV export, outbound workflow webhooks, public REST API v1 with API keys |
| Security | Owner-scoped queries, token-scoped public pages, 2FA (TOTP), session management, per-IP rate limits, account lockout, CSRF origin guard, CSP/HSTS headers, audit events |
| Roles and scale | Staff access, subcontractors, Team Operations, Agency sub-accounts |
| Tests | 204 Vitest files, 1,168 tests — all pass on 2026-12-20 (run in this review) |
| Audits on record | Live browser audits (Dec 19) of all 35 panels, 16 public pages, desktop and 375px; axe-core WCAG sweeps; adversarial security probes; fresh-install proof script |

## Rating: 7.5 / 10 today

| Dimension | Score | Reason |
|---|---:|---|
| Feature breadth | 9.0 | Very broad. Covers client-to-cash and field operations in one app. |
| Engineering quality | 8.5 | Strict TypeScript, 1,168 green tests, bundle budget, many audit rounds. Many tests are source-contract checks, not live browser or provider runs. |
| Security design | 8.0 | Strong isolation and token design with adversarial probes. No independent penetration test or certification. |
| UX and accessibility | 7.0 | Two axe-core sweeps fixed most issues. Brand amber on light backgrounds is still slightly below the 4.5:1 AA contrast mark (3.77–4.23:1). No real-phone testing. |
| Integrations and live operations | 6.0 | Stripe, SMTP, SMS/Twilio, AI, and Google Calendar are built but not proven with real keys. No QuickBooks/Xero sync, no Zapier, no native mobile app. |
| Deployment readiness | 6.5 | Dockerfile, health/readiness checks, and free Oracle + Cloudflare Tunnel setup exist. The stack has not yet run live on Oracle. |
| Market proof | 2.0 | No public reviews, paying customers, or production uptime record yet. |
| **Overall** | **7.5** | A strong, code-complete product with real depth. The gap is proven live operation and market trust, not features. |

A 9/10 is reachable once real providers are tested end to end, a few integrations ship, and real customers use it.

## Competitor comparison (December 2026)

| Product | Overall product depth | User review score | Entry price | Where TrueAxis is ahead | Where TrueAxis trails |
|---|---:|---|---|---|---|
| ServiceTitan | 8.8 | 4.3/5 (341 reviews) | Quote only | Simplicity, price, set-up speed | Dispatch scale, workforce, inventory, 70+ integrations |
| Jobber | 8.3 | 4.6/5 (1,487 reviews) | $29–49/mo | Proof-of-work timeline, receipt-to-invoice evidence | Routing, GPS, recurring visits, native app, QuickBooks |
| Housecall Pro | 8.3 | 4.7/5 (2,749 reviews) | $59–79/mo | Transparent client updates, recovery UX | Field adoption, route planning, payments ecosystem |
| Bonsai | 8.0 | 4.6/5 (95 reviews) | $9/user/mo | Field operations, client-safe proof | Agency finance, project planning, integrations |
| HoneyBook | 7.9 | 4.7/5 (695 reviews) | $30–36/mo | Field jobs, assets, dispatch | Templates, ecosystem, market polish |
| **TrueAxis HQ** | **7.5** | No reviews yet | $49/mo Starter (per README) | Price, $0 fixed cost, proof of work, privacy boundaries, broad one-app scope | Integrations, native mobile, live provider proof, brand trust |
| Dubsado | 7.7 | 4.2/5 (61 reviews) | — | Faster set-up, cleaner preflight | Workflow and document configuration, templates |

Competitor user scores come from Software Advice / Capterra public snapshots found on 2026-12-20; prices are published list prices checked in December 2026 and can change. TrueAxis has no public review score yet.

## What would raise the score fastest

1. Prove one real payment, one real email, one real SMS, and one real AI call on the live Oracle deployment.
2. Add QuickBooks Online and Google Calendar sync with visible sync state.
3. Fix the last amber contrast values and test on a real phone.
4. Get the first 5–10 paying businesses and collect reviews on G2 and Capterra.
5. Run an independent security review before selling to larger teams.

## Note

The repo's pinned owner rule keeps deploy runbooks out of the public repository
(`server/launchReadinessContract.test.ts`, `server/pricingStrategy.test.ts`). The Oracle
deploy guide and compose files are kept in the operator's private chat folder, not in this repo.
