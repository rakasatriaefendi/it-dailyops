# V1 to V2 migration

The V1 project remains in place. Use the private, verified `backups/v1-before-v2-*.zip` beside the project. The preparation copied the application source, used SQLite’s online backup API to include committed WAL data, mapped the documentation photo, and verified ZIP contents, SHA-256, integrity, and table counts. Keep that archive and any manifests on protected local media.

The audit found seven templates, one report, seven items, five activities and one photo. The importer keeps all five activity records and uses the four V1 entries already present for the historical dates from the brief. An empty V2 database contains the template defaults and gains historical records on import.

To capture newer V1 work, run `python.exe scripts/snapshot_v1.py` before selecting the archive below. Use `--data <PATH>` for a V1 data directory outside the workspace or `--dest <PATH>` for approved backup media.

```powershell
$archive = Get-ChildItem backups -Filter 'v1-before-v2-*.zip' | Sort-Object Name -Descending | Select-Object -First 1
python.exe scripts/migrate_legacy.py --archive $archive.FullName --dry-run
npm.cmd run db:migrate
python.exe scripts/migrate_legacy.py --archive $archive.FullName --apply-local
```

The manifest goes to the ignored `migration-output` directory. The default destination owner matches the local account `operator@example.test`. For an isolated destination, apply migrations with `--persist-to .wrangler-migration-check` and add `--state .wrangler-migration-check` to the importer. For a remote import after separate BHCC approval, use the authorized email and configure a bucket-restricted B2 read/write key for the local CLI process as described in [Backup and restore](BACKUP_RESTORE.md). Substitute the import command below for the backup command and let the same cleanup step clear the credentials.

```powershell
python.exe scripts/migrate_legacy.py --archive $archive.FullName --owner <AUTHORIZED-EMAIL> --approve-remote
```

The importer checks existing report dates for conflicts, assigns deterministic IDs, verifies checksums before reusing any current object, and verifies target row counts and associations. A hidden or retained version at the intended key requires operator review before import. Run it during a maintenance window with a single importer. If interrupted after the photo copy, retry the same archive and owner. The next run checks and reuses the verified object. Preserve the manifest for reconciliation.

V1 recorded report creation and a possible report-level submission time. It lacked per-routine inspection and submission timestamps, report update and finalization times, and activity creation timestamps. V2 retains values the source actually recorded and displays the others as **Tidak tercatat**. The known activity completion at 22.48 WIB comes from the original description and has minute precision. Imported objects retain the legacy upload date in their filenames and carry a separate `stored_at` migration time.

For rollback, leave V2 data in its separate stores and run `START-LOCAL.bat` against the existing V1 directory. V1 cannot read V2-only entries. Export them before changing operational workflows. Restore the V1 archive to a separate directory for a recovery check.
