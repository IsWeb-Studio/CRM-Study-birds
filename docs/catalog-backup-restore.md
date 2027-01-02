# CRM catalog reset and recovery

The website catalog is authoritative. Study-field names are taken from the
website's existing StudyField records and program references. No generated
top-level grouping is used, and no website database records are rewritten.

The CRM uses the same fields and programs in its catalog, comparison screen,
dashboard management, selection basket and PDF quotations. Legacy user-facing
bulk catalog editing is replaced by links to the existing website-backed
editors when the integration is enabled.

## Backup before cleanup

Set `CRM_CATALOG_MAINTENANCE_RUN_ID` on the CRM service to a unique run ID.
After startup and a 90-second rolling-deploy drain interval, the job:

1. Reads all business collections in one MongoDB snapshot session.
2. Copies each collection on the MongoDB server into a separate
   `maintenance_snapshot_...` collection, using the same snapshot timestamp.
3. Compares counts, BSON sizes and SHA-256 fingerprints of sorted native
   document hashes. Index definitions and snapshot time are saved in
   `maintenance_backup_runs`. Large BSON values stay inside MongoDB.
4. Only after the complete backup is verified, clears the independent legacy
   universities, programs, studyFields and specialties arrays from the active
   CRM catalog and its legacy archive. The archive retains its identity and
   the backup run ID. Existing immutable catalog versions remain recoverable.

The maintenance never connects to the website database. Website mirrors and
record links remain. Scholarships, countries, users, employees, students,
applications, invoices and other non-target business data are not cleared.

`catalog_maintenance_runs` records status, backup ID, removed legacy counts and
protected business counts. A failed/unverified backup prevents cleanup.
Repeating a completed run is a no-op.

## Recovery

Do not overwrite a live database with a complete old snapshot: it would undo
new user transactions. Use `restoreBackupToIsolatedDatabase` from
   `server/src/catalogMaintenance.js` to restore a verified run into an **empty,
separate** database named `restore_...`. It restores BSON types and indexes,
and refuses the source database or a non-empty destination.

After reviewing the restored catalog, recover only the required legacy catalog
branches through the CRM's serialized writer. Historical catalog-state files
referenced by the backed-up app_state are included in the backup. Do not
replace users, employees, students, applications, invoices or their read models.

The integration test exercises a real snapshot backup, full isolated restore,
BSON dates/ObjectIds, failed-backup refusal, idempotence and preservation of
business records and website mirrors.
