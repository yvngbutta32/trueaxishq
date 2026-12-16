# TrueAxis HQ launch audit — 2026-12-16

## Result

The repository passes every automated quality gate run in this audit. Two production issues were fixed: the active payment-return allowlist no longer trusts the retired `skillbridge-gipzwtye.manus.space` hostname, and the dependency security overrides now use pnpm's supported workspace configuration. Historical migration files were not rewritten.

Automated results after the fix:

- TypeScript: passed (`pnpm check`)
- Vitest: 193 test files passed, 1,067 tests passed
- ESLint: passed (`pnpm lint`)
- Production build: passed (`pnpm build`)
- Bundle budgets: passed (`pnpm check:bundle`)
- Focused payment-origin and public-invoice integrity tests: 42 passed
- Frozen dependency install: passed after regenerating `pnpm-lock.yaml`

## Scope reviewed

The audit covered the React client, Express/tRPC server, Drizzle schema and migration ledger, payment-return and public-invoice flows, Stripe webhook idempotency code, public portal and upload-token boundaries, authentication navigation, client/server procedure naming, runtime branding references, and frontend build budgets.

The schema contains approximately 90 MySQL tables. The migration directory contains 92 numbered SQL files, and `drizzle/meta/_journal.json` contains 92 entries. The apparent `0061`/`0089` numbering concern is not an active ledger gap: the journal indexes and SQL files agree, with `0090` following `0088` in the applied history.

The client inventory found 382 literal tRPC hook references. The two terminal names that did not match a shallow top-level parser, `health` and `testConnections`, are valid nested procedures under `system` in `server/_core/systemRouter.ts`.

Authentication login and registration set the `auth.me` cache before navigating to `/dashboard`. The reviewed portal and payment origin paths use the trusted-origin helper or explicit configured origin rules. Existing tests cover portal expiry, public upload expiry and ownership, invoice payment-link lifecycle, webhook idempotency, and tenant ownership predicates.

## Change made

`server/paymentReturnOrigin.ts` no longer includes the retired SkillBridge hostname in `trustedProductionHosts`.

`server/paymentReturnOrigin.test.ts` removes that hostname from the trusted-origin cases and adds a regression assertion that it is rejected.

`package.json` no longer contains the ignored package-level `pnpm.overrides` block. `pnpm-workspace.yaml` now declares the single repository root and applies the five security overrides. The lockfile was regenerated and verified with `pnpm install --frozen-lockfile`.

The pre-existing untracked `client/public/manus-routes.json` file was not added or changed by this audit.

## Warnings recorded

The test run prints the expected development warning that `JWT_SECRET` is absent in the test environment. Production must provide a strong secret.

Proposal quote-to-cash tests print a webhook-dispatch warning because their database doubles intentionally omit webhook tables. The dispatcher catches this optional-delivery failure so the proposal transaction remains testable. This is not a failing test or evidence of provider delivery.

pnpm reports unrelated dependency maintenance warnings: the `@types/bcryptjs` stub is deprecated, Recharts 2.x is inactive, four transitive packages are deprecated, and a Vite peer range is older than the installed Vite 7 version. They did not fail the gates and were not upgraded during this launch-hardening pass.

## Production boundaries

This repository audit does not verify live database rows, migration application against the production database, provider credentials, Stripe account configuration, SMTP or SMS delivery, external calendar authorization, DNS, TLS, Oracle hosting, browser/device diversity, load behavior, backup restoration, or production deployment health. No destructive database push was run.

The automated evidence supports a clean repository validation result and the specific origin-allowlist correction. It does not establish zero defects or a production guarantee.
