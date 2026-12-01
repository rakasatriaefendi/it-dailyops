# Deployment

The checked-in Wrangler configuration is for loopback development. The production example uses the Access-only entry point and requires genuine account identifiers. Follow [Cloudflare setup](CLOUDFLARE_SETUP.md) and obtain explicit deployment approval before running the cloud commands below.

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

For a code rollback, first check database compatibility with the selected Worker version. Worker rollback changes deployed code and static assets. D1 and R2 recovery uses separate procedures.

```powershell
npx.cmd wrangler deployments list --config wrangler.production.jsonc
npx.cmd wrangler rollback <VERSION-ID> --config wrangler.production.jsonc
```

[Worker rollbacks](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/).
