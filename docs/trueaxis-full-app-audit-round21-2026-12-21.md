# TrueAxis HQ full-app audit — round 21 (2026-12-21)

## Scope

Continued the full-app audit on remaining routers. This round focused on purchase orders, voice settings, and customer asset label minting.

## Confirmed defects fixed

1. **Receive purchase order read the order outside the transaction**
   - `inventory.receivePurchaseOrder` read the order (including status and locationId) before the transaction, so a concurrent receive could use stale data.
   - Fix: the order row is now locked with `.for("update")` and read inside the transaction.

2. **Voice settings used read-then-insert/update**
   - `voice.updateSettings` could race and crash on `ER_DUP_ENTRY` when two saves ran at once.
   - Fix: replaced with an upsert backed by the unique index on `userId`.

3. **Customer asset label minting ignored a concurrent winner**
   - `customerAssets.labelQr` threw when a concurrent request minted the token first.
   - Fix: the losing request now re-reads the row and returns the winner's token.

## Verification

- Added `server/fullAppAuditRound21.test.ts` with source-contract checks for all three fixes.
- Checks: `tsc --noEmit` passed; focused Vitest run passed.

## Not verified live

- No live MySQL, Stripe, SMTP, webhook endpoint, or browser run in this environment.
