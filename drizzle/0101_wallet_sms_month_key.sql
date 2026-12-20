-- Track which UTC month the wallet's prepaid SMS counter belongs to so it
-- resets cleanly and concurrent sends enforce the monthly cap serially.
ALTER TABLE `communicationWallets` ADD COLUMN `smsMonthKey` varchar(7);
