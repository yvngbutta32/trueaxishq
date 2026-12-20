-- Record the Stripe Checkout session that produced each Stripe payment.
-- A unique index makes webhook processing idempotent: a replayed or
-- crash-recovered event cannot insert the same payment twice.

ALTER TABLE `invoicePayments` ADD COLUMN `stripeCheckoutSessionId` varchar(128);
--> statement-breakpoint
CREATE UNIQUE INDEX `invoicePayments_stripe_session_unique_idx` ON `invoicePayments` (`stripeCheckoutSessionId`);
