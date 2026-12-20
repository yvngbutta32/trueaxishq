-- Client Pulse: one row per (userId, clientId).
-- The engine's upsert (INSERT ... ON DUPLICATE KEY UPDATE) needs a unique key.
-- First keep only the newest row per client if old select-then-insert runs left
-- duplicates, then add the unique index.

DELETE `p1` FROM `clientPulse` `p1`
INNER JOIN `clientPulse` `p2`
  ON `p1`.`userId` = `p2`.`userId`
 AND `p1`.`clientId` = `p2`.`clientId`
 AND `p1`.`id` < `p2`.`id`;
--> statement-breakpoint
CREATE UNIQUE INDEX `clientPulse_userId_clientId_unique` ON `clientPulse` (`userId`, `clientId`);
