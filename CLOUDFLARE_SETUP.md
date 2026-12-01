# Configure Cloudflare after organizational approval

Use a BHCC-approved account. Review R2 activation and usage terms before enabling it. Use the free Worker plan and R2 Standard.

```powershell
npm.cmd ci
npx.cmd wrangler login
npx.cmd wrangler d1 create it-dailyops-db
npx.cmd wrangler r2 bucket create it-dailyops-photos --storage-class Standard
Copy-Item wrangler.production.example.jsonc wrangler.production.jsonc
```

Edit the ignored production config. Set `database_id` to the ID printed by D1 create. Set `APP_ORIGIN` to the exact HTTPS origin for the approved hostname without a trailing slash. Set `ACCESS_ISSUER` to the Cloudflare Access team domain and `ACCESS_AUDIENCE` to the application’s AUD. Leave preview URLs disabled. Keep public R2 access and R2 public development URLs disabled.

Choose a rate-limit namespace ID unique within the approved account. The example uses `1001`.

Configure a Cloudflare Access application to cover every path on that hostname. Add an Allow policy for designated staff using the organization’s identity provider. Scope administration explicitly. For a custom BHCC hostname, add a Workers Custom Domain, turn off `workers_dev` and protect the custom domain in Access. An approved prototype can use the account’s workers.dev subdomain and its Worker Access configuration.

```powershell
npx.cmd wrangler d1 migrations apply DB --remote --config wrangler.production.jsonc
npm.cmd run build
npx.cmd wrangler deploy --dry-run --config wrangler.production.jsonc
```

Populate a protected, Git-ignored `.env.production` with `ACCESS_EMAILS` and `ADMIN_EMAILS`, each a comma-separated list. Align the allowlist with the Access policy. The approved first deployment uploads these as Worker secrets alongside the code. [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

- Workers Free provides 100,000 requests per day and 10 ms CPU per HTTP invocation. Measure under representative load, particularly JWT checks and image digest requests. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/).
- D1 Free provides 5 million rows read and 100,000 rows written per day, with 500 MB per database and 5 GB across the account. [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/).
- R2 Standard includes 10 GB-month, 1 million Class A operations, and 10 million Class B operations per month. The default 8 GB application budget covers managed bytes. Account-wide storage and R2 operations can still incur charges. [R2 pricing](https://developers.cloudflare.com/r2/pricing/).

[Access on workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/) · [D1 CLI](https://developers.cloudflare.com/workers/wrangler/commands/d1/) · [R2 CLI](https://developers.cloudflare.com/r2/reference/wrangler-commands/).
