# Repository conventions

V2 source is in `src/web`, `src/worker`, and `src/shared`. The browser is React, strict TypeScript and Vite. APIs use Hono with runtime validation and parameterized SQL. D1 holds records. Private Backblaze B2 holds production photos and emulated R2 holds local photos. Run `npm.cmd ci` on Windows.

Use `npm.cmd run check`, `npm.cmd run lint`, `npm.cmd test`, and `npm.cmd run build`. Run `npm.cmd run test:browser` after the build. Tests use synthetic data and separate Wrangler state. Keep access, authorization and idempotency behavior covered when changing write paths.

Use the local wrapper solely with loopback Wrangler development. Production configuration points to the Access-only Worker. Obtain explicit approval before live deployment, paid activation, destructive operations or sending actual records externally. Prevent accidental inclusion of runtime data, photos, credentials, private backups, migration outputs and the data-bearing V1 `app.py` in source control.

Keep V1 scripts and data usable. Take consistent snapshots with the SQLite backup API. Test imports against local state and verify both table counts and object checksums. Add new Wrangler migrations for schema changes and preserve imported timestamps and report snapshots. Do not regenerate real record timestamps or add historical sample results.
