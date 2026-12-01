# Backup and restore

V2 has two independent stores. D1 holds metadata and audit history. Backblaze B2 holds production photo bytes and emulated R2 holds local bytes. Pause writes during a full backup, including uploads, migration, and cleanup. Choose a new directory on approved protected media and stop the local Worker if backing up local state.

```powershell
python.exe scripts/backup_v2.py create backups/v2-snapshot
python.exe scripts/backup_v2.py verify backups/v2-snapshot
python.exe scripts/backup_v2.py restore-local backups/v2-snapshot --state .wrangler-restore-check
npx.cmd wrangler dev --ip 127.0.0.1 --port 8788 --persist-to .wrangler-restore-check
```

The CLI exports D1, downloads mapped objects, verifies file length and SHA-256, checks metadata stability, and records a manifest. Restore requires a new local state directory and rechecks restored photo metadata and bytes. An account operator can also download a 30-day JSON backup in the UI. Full recovery uses the CLI snapshot.

For an approved remote backup, authenticate Wrangler with D1 read access and make bucket-restricted B2 read credentials available to the CLI process. The CLI exports current D1-mapped photos. B2-retained object versions and delete markers stay in the bucket.

```powershell
$prod = Get-Content -Raw wrangler.production.jsonc | ConvertFrom-Json
foreach ($name in 'STORAGE_PROVIDER','S3_ENDPOINT','S3_REGION','S3_BUCKET') {
    Set-Item -Path "Env:$name" -Value $prod.vars.$name
}
try {
    $env:S3_ACCESS_KEY_ID = [Net.NetworkCredential]::new('', (Read-Host 'B2 key ID' -AsSecureString)).Password
    $env:S3_SECRET_ACCESS_KEY = [Net.NetworkCredential]::new('', (Read-Host 'B2 app key' -AsSecureString)).Password
    python.exe scripts/backup_v2.py create backups/v2-b2-snapshot --remote
} finally {
    Remove-Item Env:S3_ACCESS_KEY_ID,Env:S3_SECRET_ACCESS_KEY -ErrorAction SilentlyContinue
}
```

For remote recovery, provision a fresh approved D1 and B2 pair, restore the SQL and verified private objects there, and verify application history and access before redirecting the Worker. Obtain explicit approval before overwriting live data or changing bindings. Cloudflare D1 Time Travel may also restore recent database state.

Use **Pengaturan dan Backup → Periksa penyimpanan dan D1** to review the current inventory, missing D1 mappings, untracked current objects, mismatched sizes, and pending operations. The B2 section reports retained version counts, bytes, and delete markers. The recovery button retries only D1-tracked unfinished operations older than one hour. B2 adds a delete marker and retains earlier versions. Review unmapped objects in B2 with an approved operator and a verified manifest before any manual action. [List object versions](https://www.backblaze.com/apidocs/s3-list-object-versions) · [B2 delete semantics](https://www.backblaze.com/apidocs/s3-delete-object).

Protect all snapshots and transfer files with the organization’s storage and retention controls. Exclude `data/`, `backups/`, `migration-output/` and local Wrangler state from Git and any site asset directory.
