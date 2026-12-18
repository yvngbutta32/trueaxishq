-- Customer-funded communication wallet. Existing smsSends rows remain valid.
ALTER TABLE `smsSends`
  ADD COLUMN `fundingMode` varchar(20) NOT NULL DEFAULT 'included',
  ADD COLUMN `chargeCents` int NOT NULL DEFAULT 0;
--> statement-breakpoint

CREATE TABLE `communicationWallets` (
  `id` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `userId` int NOT NULL UNIQUE,
  `fundingMode` varchar(20) NOT NULL DEFAULT 'included',
  `balanceCents` int NOT NULL DEFAULT 0,
  `monthlyCapCents` int NOT NULL DEFAULT 2500,
  `monthToDateCents` int NOT NULL DEFAULT 0,
  `paidUsageEnabled` boolean NOT NULL DEFAULT false,
  `twilioAccountSid` varchar(64),
  `twilioAuthTokenCiphertext` text,
  `twilioFromNumber` varchar(32),
  `twilioConnectedAt` timestamp NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY `communicationWallets_mode_idx` (`fundingMode`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
--> statement-breakpoint

CREATE TABLE `communicationWalletTransactions` (
  `id` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `userId` int NOT NULL,
  `stripeSessionId` varchar(128) NOT NULL UNIQUE,
  `amountCents` int NOT NULL,
  `status` varchar(20) NOT NULL DEFAULT 'credited',
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY `communicationWalletTransactions_user_idx` (`userId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
