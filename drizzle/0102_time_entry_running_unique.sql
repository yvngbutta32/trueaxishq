-- Guarantee at most one running timer per user. MySQL has no partial unique
-- index, so use a generated column that holds userId only while the timer is
-- open (endedAt IS NULL). NULLs are not considered equal by unique indexes,
-- so stopped timers do not conflict.
ALTER TABLE `timeEntries`
  ADD COLUMN `runningUserId` INT GENERATED ALWAYS AS (CASE WHEN `endedAt` IS NULL THEN `userId` ELSE NULL END) STORED,
  ADD UNIQUE INDEX `timeEntries_one_running_per_user` (`runningUserId`);
