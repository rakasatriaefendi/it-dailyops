# Deployment

The checked-in Wrangler configuration is for loopback development. Use the existing production file for the Access-only Worker and Backblaze B2. Follow [Cloudflare setup](CLOUDFLARE_SETUP.md) and obtain explicit deployment approval before running the cloud commands below.

```powershell
npm.cmd run check
npm.cmd run lint
npm.cmd test
npm.cmd run build
npx.cmd wrangler deploy --dry-run --config wrangler.production.jsonc
npx.cmd wrangler deploy --config wrangler.production.jsonc --secrets-file .env.production
npx.cmd wrangler tail --config wrangler.production.jsonc
```

Open the exact deployed URL in a private browser window and check for the Access challenge. With approved synthetic data, verify the authorized and denied sign-in paths, direct API and photo requests, checklist submission, downloads, and the disabled preview endpoint. Record the tested URL and Worker version after the checks pass. Obtain separate authorization before migrating private V1 records or photos.

The storage switch requires no D1 schema change. If a D1 photo row points to an object held outside the production B2 bucket, verify its checksum and use its existing object key in an approved copy before relying on that photo in production.

For a code rollback, select a version compatible with D1 and B2. Worker rollback changes deployed code and static assets. D1 and B2 recovery follows the [backup and restore procedure](BACKUP_RESTORE.md).

```powershell
npx.cmd wrangler deployments list --config wrangler.production.jsonc
npx.cmd wrangler rollback <VERSION-ID> --config wrangler.production.jsonc
```

[Worker rollbacks](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/).
