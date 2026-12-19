-- Invoice payment ledger: partial payments, deposits, and remaining balances.
-- Every recorded payment (manual or Stripe) is one row. Forward-only migration.
CREATE TABLE `invoicePayments` (
  `id` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `userId` int NOT NULL,
  `invoiceId` int NOT NULL,
  `amountCents` int NOT NULL,
  `method` enum('cash','check','bank_transfer','card','stripe','other') NOT NULL DEFAULT 'other',
  `note` varchar(500),
  `receivedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY `invoicePayments_userId_idx` (`userId`),
  KEY `invoicePayments_invoiceId_idx` (`invoiceId`)
);
