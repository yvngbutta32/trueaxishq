# TrueAxis HQ — triple check and stress test (2026-12-20)

Scope: full repository checks run three times, HTTP load/rate-limit stress
against the local server, and a deep accuracy pass on Client Pulse.

## 1. Triple check results

| Check | Result |
|---|---|
| `vitest run` #1 | 204 files, 1,212 tests passed |
| `vitest run` #2 | 204 files, 1,212 tests passed |
| `vitest run` #3 | 204 files, 1,212 tests passed |
| `tsc --noEmit` | exit 0 |
| `eslint client` | exit 0 |
| `pnpm run build` | exit 0 (client + server bundles) |
| `pnpm run check:bundle` | passed (entry 330.6/560 KiB, dashboard 264.6/650, home 73.8/140, charts 410.4/500, CSS 215.3/240) |
| `migrationLedger.test.ts` | passed (journal/SQL parity, one statement per chunk, strictly increasing timestamps) |

Baseline before the fixes was 204 files / 1,168 tests. The count is now 1,212
because `server/pulse.test.ts` was rewritten (12. old tests → 57 real tests).

## 2. Client Pulse defects found and fixed

The old `server/pulse.test.ts` did not import the engine. It copied an older,
different scoring formula inline, so the production algorithm was never
tested. Real defects found by reading and testing `server/pulseEngine.ts`:

1. **Risk bands did not match the documented bands.** The comment promised
   HEALTHY 75-100, MAINTAIN 50-74, GOING_SILENT 25-49, CHURN_RISK 0-24. The
   engine used `score < 30` for churn, `score < 55` for going silent, and
   `score >= 70` for upsell. Fixed to 25 / 50 / 75 via `PULSE_BANDS`.
2. **UI used third and fourth threshold sets.** Client Pulse page, Clients
   panel, and Overview panel used 70/40, 70/40/25, and 70/40. A score of 55
   showed a green "Healthy" badge in Client Pulse. All three now use 75/50/25,
   and a 50-74 client shows "Maintain", not "Healthy".
3. **Revenue momentum was mathematically biased.** It compared the last 30
   days with the 90-day monthly average, which includes those same 30 days.
   Real +33% growth read as "stable" and a -20% drop read as "stable". Now the
   last 30 days are compared with the prior 60-day monthly average only.
4. **Future-dated and invalid dates could lower the score.** `Math.floor((now
   - date) / day)` returned negative days for future timestamps, which skipped
   every recency penalty. `daysSince()` now clamps at 0 and returns 0 for
   invalid dates.
5. **Future-dated payments counted as revenue.** Both revenue windows now use
   `paidAt >= cutoff AND paidAt <= now`.
6. **A missing client produced a fabricated pulse row.** `collectSignals`
   returned fake 999-day signals for a client that does not exist for the
   user, then the engine computed and stored a pulse for it. It now returns
   null, and `computeClientPulse` writes nothing.
7. **Duplicate pulse rows were possible.** The old select-then-insert/update
   could insert two rows for the same client on concurrent runs. Added
   migration `0097_clientpulse_unique_client.sql` (de-duplicates, then unique
   index on `(userId, clientId)`), an atomic `onDuplicateKeyUpdate` upsert,
   and concurrent-call coalescing for both `computeClientPulse` and
   `computeAllClientPulses`.
8. **Stale duplicate reads.** `pulse.getAll` used `find()` (first match) and
   `pulse.getOne` had no ordering. Both now take the newest row.
9. **Fallback AI copy claimed things the data does not show.** "revenue has
   dropped significantly" was printed even when revenue had not dropped, and
   "paid N invoices on time" was printed although on-time payment is not
   tracked. Copy is now built from the real signals.
10. **"followUpResponseRate" is a send rate.** The app only stores follow-ups
    as draft/sent, so the value is the share sent (0-100). Renamed in docs and
    comments; DB column kept unchanged.
11. **Overview panel amber text contrast.** Going Silent count used
    `text-yellow-600` on yellow-50; changed to `text-amber-ink`.
12. **Fixed 300 ms sleep per client removed** from the batch loop (LLM calls
    are already sequential; the sleep added 30 s per 100 clients for nothing).

Files changed: `server/pulseEngine.ts`, `server/pulse.test.ts`,
`server/routers.ts`, `drizzle/schema.ts`,
`drizzle/0097_clientpulse_unique_client.sql`, `drizzle/meta/_journal.json`,
`client/src/pages/ClientPulse.tsx`,
`client/src/pages/dashboard/ClientsPanel.tsx`,
`client/src/pages/dashboard/OverviewPanel.tsx`.

## 3. Pulse accuracy tests (`server/pulse.test.ts`)

The test file now imports the real engine and mocks only the database and LLM.

- `daysSince`: 0/23h59m/24h/30d/365d, future, null, invalid date, ISO strings.
- `computeMomentumAdjustment`: all 6 branches plus exact 0.8× and 1.2× edges.
- `computeHealthScore`: every threshold boundary for contact (7/8, 14/15,
  30/31, 60/61, 90/91), booking, invoice, paid-invoice rewards (1/3/5),
  no-booking rule, momentum values, clamps, negative/future inputs.
- `classifyRisks`: 24/25, 49/50, 74/75, stale-contact rule (60/61 with and
  without payment history), stale-pair rule (30/30 vs 31/31), upsell
  requirements, flag exclusivity, NaN input.
- `buildFallbackInsight` / `generatePulseInsight`: fallback copy accuracy,
  valid LLM JSON, blank fields, malformed JSON, non-string content, LLM error.
- `collectSignals`: DB unavailable, missing client, full row mapping with all
  9 queries consumed, missing-data fallbacks, future timestamps, string counts,
  garbage totals.
- `computeClientPulse`: null on no DB / missing client (0 writes), exact
  stored payload, concurrent call coalescing (1 LLM call, 1 write), batch
  coalescing.
- Contract guards: userId filters on all 4 tables, `paidAt <= now` in both
  revenue windows, atomic upsert + unique index present, UI thresholds match
  server bands.
- Seeded stress: 100,000 random clients, checking bounds, integer output,
  determinism, flag exclusivity, band consistency, stale rules, and
  monotonicity of the score when only contact age grows; no violations.

## 4. HTTP stress test (local dev server, port 3000)

Script: `stress/http-stress.mjs` (chat folder, not in the repo). The server
rate-limits each IP per minute: 600 general `/api/*`, 120 for AI/pulse routes,
and auto-blocks an IP after 15 rate-limit rejections. Load scenarios therefore
use distinct `X-Forwarded-For` client IPs, which is the same value Express
reads behind the Cloudflare Tunnel (`trust proxy 1`). Limiter accuracy is
checked separately.

| Scenario | Result |
|---|---|
| General limiter: 640 `GET /api/health` from one IP | 600×200 + 40×429 (exact), p95 186 ms |
| Pulse limiter: 130 `GET /api/trpc/pulse.getAll` from one IP | 120×401 + 10×429 (exact), p95 173 ms |
| Root page 600 @ 25 | 600×200, p95 705 ms (Vite dev transform), 47 req/s |
| Distributed load 6,000 @ 80 across 1,200 IPs | health 2,572/2,572 200, ready 857/857 503, root 857/857 200, `pulse.getAll` 857/857 401, `pulse.computeAll` POST 857/857 401; p95 583 ms, p99 682 ms, 483 req/s |
| Burst 2,000 @ 200 (one IP each) | 2,000×200, p95 180 ms, p99 187 ms, 1,920 req/s |

Total 9,370 requests, 0 network errors, 0 unexpected statuses. The server
answered `/api/health` with 200 after the run. Node RSS rose from ~338 MB to
~846 MB during the dev-server run (tsx + Vite transform cache); this was the
dev server, not the production `dist` build.

A finding for the tunnel: `trust proxy` is 1 and the limiter keys on `req.ip`,
so the rate limiter works per client only if Cloudflare sends the client IP in
`X-Forwarded-For`, which cloudflared does by default. Verify on the VM that
the `/api/health` log and limiter show real client IPs, not the tunnel
container IP.

## 5. Not verified here

- No MySQL and no Docker in this sandbox. The 0097 migration and the real
  database queries were not executed against MySQL. They are covered by the
  fake-database tests, contract guards, and the migration ledger test only.
- No live AI provider responses were tested (LLM path mocked).
- The UI changes were not viewed in a browser (the Pulse page needs a signed-in
  account and a database).
- The stress test ran against the development server on localhost, not through
  Cloudflare or on the Oracle VM.
