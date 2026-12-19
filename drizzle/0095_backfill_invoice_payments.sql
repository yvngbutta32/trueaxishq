-- Backfill the payment ledger for invoices marked paid before the ledger existed.
-- The ledger becomes the single source of truth for invoice balances, so every
-- paid invoice must have a row. Idempotent: only invoices with no ledger rows
-- are touched, and re-running changes nothing. Uses a LEFT JOIN instead of a
-- same-table subquery because MySQL rejects target-table subqueries in INSERT.
INSERT INTO `invoicePayments` (`userId`, `invoiceId`, `amountCents`, `method`, `note`, `receivedAt`)
SELECT `i`.`userId`, `i`.`id`, ROUND(`i`.`amount` * 100), 'other', 'Backfilled from paid invoice status', COALESCE(`i`.`paidAt`, `i`.`updatedAt`, `i`.`createdAt`)
FROM `invoices` `i`
LEFT JOIN `invoicePayments` `p` ON `p`.`invoiceId` = `i`.`id`
WHERE `i`.`status` = 'paid' AND `p`.`id` IS NULL;
