-- Link existing invoices to their client record so they show in the Client Portal.
-- Matches on the owning user and the client email (case-insensitive). The pair
-- (userId, email) is unique on clients, so each invoice links to at most one row.
-- Safe to re-run: only invoices with a NULL clientId and a non-empty clientEmail
-- are touched. No data is deleted.
UPDATE `invoices` `i`
INNER JOIN `clients` `c`
  ON `c`.`userId` = `i`.`userId`
 AND LOWER(`c`.`email`) = LOWER(`i`.`clientEmail`)
SET `i`.`clientId` = `c`.`id`
WHERE `i`.`clientId` IS NULL
  AND `i`.`clientEmail` IS NOT NULL
  AND `i`.`clientEmail` <> '';
