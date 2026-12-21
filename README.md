# TrueAxis HQ

The all-in-one operations platform for independent home-service businesses —
booking, scheduling, dispatch, quoting, invoicing, client portal, proposals,
intake forms, automations, and reporting in a single deployable app.

## Who collects client money (Stripe Connect architecture)

Client money — invoice payments, booking deposits, portal payments — always lands
in the freelancer's OWN connected Stripe account, never the platform's. The
platform's `STRIPE_SECRET_KEY` bills SaaS subscriptions only. Each workspace
connects their own Stripe via Integration Hub → Payments (Express onboarding,
works with just the platform key — no separate OAuth app for you to create).
Without a connected account, card checkout fails honestly; invoices can always
be marked paid manually at $0. The developer never needs a phone number for
anything; `SUPPORT_EMAIL` is the developer's public contact (shown on /status).

## Running at $0 (no external companies required)

TrueAxis HQ is fully usable with **zero paid services**. A contract test
(`server/zeroCostLaunch.test.ts`) pins this so it cannot regress:

| Capability | Free path (no provider) |
|---|---|
| Payments | Mark invoices paid manually (cash/check/transfer); Stripe online checkout is optional |
| Accounting export | QuickBooks-format CSV built in — no Intuit subscription |
| Email | Console/in-app notification fallback; any SMTP relay works (self-hosted Postfix is free) |
| SMS | Copy-link flows work with zero credentials; Twilio is optional |
| AI features | Honest "not configured" state; any OpenAI-compatible endpoint works, incl. self-hosted Ollama (free) |
| Geocoding / maps | Keyless OpenStreetMap + Nominatim (free, no account); self-hostable |
| Calendar sync | ICS feed built in — no Google account needed |
| Fonts / CDN | Self-hosted; zero third-party requests on page load |
| Hosting | Any Linux host or the included Dockerfile; uploads use a mounted local volume |
| Mobile | PWA install (no app store fees) |

Nothing in that table requires an account, key, or subscription. The database,
`JWT_SECRET`, and a durable `STORAGE_DIR` are required for a complete install.
Optional providers only ever *add* capability (live email/SMS/cards); they are never
required for the app to function, and every one degrades honestly when unset.

### Selling also costs $0 fixed (revenue economics)

You can charge customers from day one with **zero fixed operating cost**:

- **Stripe standard account**: no setup fee, no monthly fee, no minimums. Fees are
  purely usage-based — ~2.9% + 30¢ per transaction, charged only when money comes in.
  No sale, no fee. Plans use inline `price_data`, so there's not even a Stripe
  dashboard configuration step.
- **Hosting**: any Linux box — a home server, a cheap VPS, or free-tier cloud.
  The app is a single Node process + MySQL.
- **Everything else**: already $0 per the table above.

Break-even math on the Starter plan ($49/mo): Stripe takes ~$1.72 per charge, you
net ~$47.28. Fixed cost is $0, so the business is profitable from the first sale.
The only cost that can ever exist is a percentage of revenue you chose to collect.

## Stack

| Layer     | Technology |
|-----------|------------|
| Frontend  | React 19 + TypeScript, Vite, TailwindCSS, wouter, TanStack Query, tRPC client |
| Backend   | Express + tRPC, Drizzle ORM, Zod validation, nodemailer (SMTP) |
| Database  | MySQL (mysql2 pool) |
| Payments  | Stripe (checkout + webhook-driven status) |
| Calendar  | Google Calendar API (OAuth), iCal feed export |
| Tests     | Vitest (1,339 tests), CI-gated typecheck + lint + build + bundle budget |

## Quick start

```bash
pnpm install
pnpm db:push        # create/apply schema (requires DATABASE_URL)
pnpm dev            # dev server with HMR on :3000
```

Production:

```bash
pnpm build         # Vite client build + esbuild server bundle
pnpm start         # NODE_ENV=production node dist/index.js
```

## Environment variables

Copy `.env.example` to `.env` and fill in real values. `DATABASE_URL` and
`JWT_SECRET` are strictly required to boot. `STORAGE_DIR` is required for durable
uploads and defaults to `./data/storage`; mount it as a persistent Docker volume.
Everything else degrades gracefully (see notes in `.env.example`).

**Managed business lines** (phone numbers the platform buys for paid clients,
bundled into their subscription — clients never open a Twilio account) need
`SITE_ORIGIN` set to this deployment's real https origin plus the operator's
Twilio credentials; they stay honestly off otherwise.

## Scripts

| Script             | Purpose |
|--------------------|---------|
| `pnpm dev`         | Development server with watch/reload |
| `pnpm build`       | Client + server production build |
| `pnpm start`       | Run the production bundle |
| `pnpm check`       | TypeScript typecheck (CI gate) |
| `pnpm test`        | Vitest suite (CI gate) |
| `pnpm check:bundle`| Client bundle size budget (CI gate) |
| `pnpm db:push`     | Generate + apply Drizzle migrations |
| `scripts/live-e2e-sweep.sh` | Live gate: boots the production bundle (NODE_ENV=production) and runs all 5 live e2e suites + smoke (run before any release) |
| `pnpm format`      | Prettier |

## Production operations

- **Graceful shutdown**: SIGTERM/SIGINT stop the job scheduler and drain
  in-flight requests (10s hard cap). Deploy platforms can restart safely.
- **Port binding**: in production the server binds exactly `PORT` and fails
  fast if taken (port-scanning is dev-only).
- **Liveness and readiness**: `GET /api/health` is a dependency-free liveness check;
  `GET /api/ready` verifies database connectivity for deployment health checks.
- **Background jobs**: 14 scheduled jobs (overdue detection, recurring invoices,
  follow-up reminders, follow-up rules, monthly report, booking reminders,
  post-session check-ins, automations, calendar sync, review requests,
  scheduled campaigns, recurring service visits, webhook delivery retry,
  Stripe event recovery) run every hour in-process.
  An authenticated cron hook is also available at
  `POST /api/scheduled/dailyDigest` (requires `DIGEST_CRON_SECRET`).
- **Security**: per-IP rate limiting, account lockout, suspicious payload
  detection, full security headers (CSP/HSTS), DB-audited security events —
  see `server/security.ts`.
- **2FA**: TOTP-based two-factor auth for owner accounts; active sessions are
  manageable from Settings.

## Repository layout

```
client/   React app (public pages, dashboard panels, client portal)
server/   Express + tRPC routers, background jobs, security, PDF/iCal
shared/   Types shared between client and server
drizzle/  Schema + 103 migrations
docs/     Audit history and research notes
scripts/  CI gates and admin tooling
```

