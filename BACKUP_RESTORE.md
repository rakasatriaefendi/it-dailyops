# Backup and restore

V2 has two independent stores. A D1 export includes metadata and audit history. R2 contains the photo bytes. Pause writes during a full backup, including uploads, migration, and cleanup. Choose a new directory on approved protected media and stop the local Worker if backing up local state.

```powershell
python.exe scripts/backup_v2.py create backups/v2-snapshot
python.exe scripts/backup_v2.py verify backups/v2-snapshot
python.exe scripts/backup_v2.py restore-local backups/v2-snapshot --state .wrangler-restore-check
npx.cmd wrangler dev --ip 127.0.0.1 --port 8788 --persist-to .wrangler-restore-check
```

The CLI exports D1, downloads mapped objects, verifies file length and SHA-256, checks metadata stability, and records a manifest. Restore requires a new local state directory and rechecks restored photo metadata and bytes. An account operator can also download a 30-day JSON backup in the UI. Full recovery uses the CLI snapshot.

For an approved full remote backup, authenticate Wrangler with read access and pass `--remote` to the `create` command. For remote recovery, provision a fresh approved D1 and R2 pair, restore the SQL and verified private objects there, and check row counts, checksums, application history, and access controls before redirecting the Worker. Obtain explicit approval before overwriting any live data or changing bindings. Cloudflare D1 Time Travel can restore recent database state, with R2 restored from a matching snapshot.

Use **Pengaturan dan Backup → Periksa R2 dan D1** to identify missing, unmapped, or mismatched objects and pending operations. The recovery button retries stalled reservations and confirmed deletions older than one hour. Preserve orphaned objects for investigation before cleanup.

Protect all snapshots and transfer files with the organization’s storage and retention controls. Exclude `data/`, `backups/`, `migration-output/` and local Wrangler state from Git and any site asset directory.
