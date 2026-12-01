# Configure Cloudflare after organizational approval

The existing ignored `wrangler.production.jsonc` connects Worker `it-dailyops` to D1 binding `DB`, database `it-dailyops-db` (`2a0ad2e0-9648-4e8f-a2ee-5f18f32edc83`), and private Backblaze B2 bucket `it-dailyops-bhcc-photos`. The production endpoint is `https://s3.us-east-005.backblazeb2.com` in region `us-east-005`. Local Wrangler uses emulated R2. Keep the existing production config when working on this checkout.

```powershell
npm.cmd ci
npx.cmd wrangler login
```

In Backblaze, use an application key restricted to the existing bucket. An object-only key with `listFiles`, `readFiles`, and `writeFiles` covers this application's operations. For the standard bucket-restricted Read and Write key, leave **Allow List All Bucket Names** unchecked. Keep the bucket private, SSE-B2 enabled, and the existing retention policy. The Worker sends named-bucket requests and adds delete markers only for unfinished evidence. [Backblaze key permissions](https://www.backblaze.com/docs/cloud-storage-s3-compatible-app-keys) · [Backblaze delete semantics](https://www.backblaze.com/apidocs/s3-delete-object).

### Cloudflare Access

In Cloudflare Zero Trust, go to **Access controls → Applications → Add an application → Self-hosted** and protect the approved Worker hostname on all paths. Add an Allow policy for designated staff using the organization’s identity provider. For a Worker-level Access application, use the Worker destination and obtain its AUD in Zero Trust. For a custom BHCC domain, add the Workers Custom Domain, protect it with Access and set `workers_dev` to false. Keep preview URLs disabled. [Cloudflare Worker Access setup](https://developers.cloudflare.com/workers/configuration/cloudflare-access/).

In the existing production config, set or verify these three fields in `vars`.

| Variable | Value |
|---|---|
| `APP_ORIGIN` | Exact approved HTTPS origin with no path or trailing slash |
| `ACCESS_ISSUER` | `https://<team-name>.cloudflareaccess.com` with no trailing slash |
| `ACCESS_AUDIENCE` | AUD of the Access application protecting the hostname |

### Worker secrets

Set secrets in Cloudflare with the exact names below. For a first deployment, enter them locally in the ignored `.env.production` on protected storage and upload them directly to Worker Secrets with the deployment command. For an existing Worker, the dashboard's **Settings → Variables and Secrets** can also manage encrypted values. [Cloudflare Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

| Secret | Value |
|---|---|
| `S3_ACCESS_KEY_ID` | Backblaze application key ID |
| `S3_SECRET_ACCESS_KEY` | Backblaze application key |
| `ACCESS_EMAILS` | Comma-separated list matching the Access Allow policy |
| `ADMIN_EMAILS` | Comma-separated subset authorized for application administration |

### Migrate D1 and deploy

Run these only from the approved account after production change approval. The D1 migration command uses the existing database.

```powershell
npx.cmd wrangler d1 migrations apply DB --remote --config wrangler.production.jsonc
npm.cmd run build
npx.cmd wrangler deploy --dry-run --config wrangler.production.jsonc
npx.cmd wrangler deploy --config wrangler.production.jsonc --secrets-file .env.production
```

- Workers Free provides 100,000 requests per day and 10 ms CPU per HTTP invocation. Measure under representative load, particularly JWT checks and image digest requests. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/).
- D1 Free provides 5 million rows read and 100,000 rows written per day, with 500 MB per database and 5 GB across the account. [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/).
- Backblaze meters retained versions as well as current objects. The default 8 GB app budget tracks bytes reserved in D1, and the storage check shows retained bytes separately. Review provider usage before importing records. [Backblaze versioning](https://www.backblaze.com/docs/cloud-storage-s3-compatible-api-bucket-versions).

[Access on workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/) · [D1 CLI](https://developers.cloudflare.com/workers/wrangler/commands/d1/).
