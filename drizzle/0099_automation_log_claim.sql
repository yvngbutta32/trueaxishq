-- Automation runs claim each target by inserting its log row under a unique key
-- before any external side effect. Collapse any legacy duplicate rows first.
DELETE l1 FROM `automationLogs` l1
  INNER JOIN `automationLogs` l2
    ON l1.`automationId` = l2.`automationId`
   AND l1.`entityType` = l2.`entityType`
   AND l1.`entityId` = l2.`entityId`
  WHERE l1.`id` > l2.`id`
    AND l1.`entityType` IS NOT NULL
    AND l1.`entityId` IS NOT NULL;
--> statement-breakpoint
ALTER TABLE `automationLogs`
  MODIFY COLUMN `status` ENUM('success', 'failed', 'skipped', 'running') NOT NULL DEFAULT 'success';
--> statement-breakpoint
ALTER TABLE `automationLogs`
  ADD UNIQUE KEY `automationLogs_target_unique` (`automationId`, `entityType`, `entityId`);
