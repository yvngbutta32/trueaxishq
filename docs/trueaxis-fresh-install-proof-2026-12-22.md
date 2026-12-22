# Fresh-install proof re-run — Dec 22, 2026

## What was checked

The launch-readiness register noted that the fresh-install proof had not been
re-run after migrations 0095 and 0096 were added (and later 0097–0103). This
pass re-ran the migration chain against a truly empty database.

## Result

- Empty database `trueaxis_fresh_proof` created on local MySQL 8.0.40.
- `drizzle-kit migrate` applied **103 of 103** journal entries with no errors.
- Production build booted against that database on port 3999.
- `GET /api/health` returned `200`.
- `GET /api/ready` returned `{"status":"ready"}`.
- Temporary proof database was dropped after the check.

## Also completed

- `.env.example` now documents `LOG_LEVEL`, `SENTRY_DSN`, and the optional
  preview-alignment variables (`PREVIEW_ORIGIN`, `PREVIEW_HOST`, `PREVIEW_URL`).
  These were read in code but missing from the template.

## Not covered

- The full `scripts/fresh-install-proof.sh` smoke suite was not run (it expects
  the repository's `trueaxis` MySQL user and root socket access). Only the
  migration chain, production boot, health, and ready checks were verified.
