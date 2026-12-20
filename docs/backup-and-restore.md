# TrueAxis HQ — Database Backup and Restore

## Scope

This document covers backup and restore for the MySQL database used by TrueAxis HQ.

## Backup

1. Run `mysqldump` against the production database:

```
mysqldump --single-transaction --routines --triggers \
  --host=$DB_HOST --user=$DB_USER --password=$DB_PASSWORD \
  $DB_NAME > backup_$(date +%Y%m%d_%H%M%S).sql
```

2. Store the file in encrypted object storage (S3, GCS, or similar).
3. Keep daily backups for 30 days and weekly backups for 90 days.
4. Verify the backup by restoring it to a test database at least once per month.

## Restore

1. Create a new empty database.
2. Apply all migrations from `drizzle/meta/_journal.json` in order.
3. Restore the data:

```
mysql --host=$DB_HOST --user=$DB_USER --password=$DB_PASSWORD \
  $DB_NAME < backup_file.sql
```

4. Verify row counts on key tables: `users`, `invoices`, `invoicePayments`, `timeEntries`.
5. Restart the application server.

## Disaster Recovery

- Recovery time objective (RTO): 4 hours.
- Recovery point objective (RPO): 24 hours (daily backups).
- For shorter RPO, enable MySQL binary logging and point-in-time recovery.

## Notes

- Never store backup files in the application repository.
- Keep backup credentials separate from application credentials.
- Test restore procedures quarterly.
