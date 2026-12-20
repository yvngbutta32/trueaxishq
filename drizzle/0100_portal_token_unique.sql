-- One portal token row per owner/client pair so concurrent link generation
-- cannot create two active tokens (and leave one returned link invalid).
DELETE t1 FROM `clientPortalTokens` t1
  INNER JOIN `clientPortalTokens` t2
    ON t1.`userId` = t2.`userId`
   AND t1.`clientId` = t2.`clientId`
  WHERE t1.`id` < t2.`id`;
--> statement-breakpoint
ALTER TABLE `clientPortalTokens`
  ADD UNIQUE KEY `clientPortalTokens_userId_clientId_unique` (`userId`, `clientId`);
