-- Public invoice payment-link lifecycle hardening.
-- Forward-only migration; do not rewrite previously applied migrations.
ALTER TABLE `invoices`
  ADD COLUMN `payLinkExpiresAt` TIMESTAMP NULL,
  ADD COLUMN `payLinkRevoked` BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN `paymentAttemptCount` INT NOT NULL DEFAULT 0,
  ADD COLUMN `activeStripeCheckoutSessionId` VARCHAR(128) NULL,
  ADD COLUMN `activeStripeCheckoutUrl` TEXT NULL;
