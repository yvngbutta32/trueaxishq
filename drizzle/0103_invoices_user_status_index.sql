-- Composite index for the common owner + status filter on invoices.
CREATE INDEX `invoices_userId_status_idx` ON `invoices` (`userId`, `status`);
