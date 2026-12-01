# V2 acceptance test report

Acceptance environment on 1 December 2026 WIB used Windows, Node.js 24, Wrangler 4.169.1, local D1 and R2 emulation, and installed Chromium.

| Check | Evidence |
|---|---|
| Source safety | Read-only SQLite online backup of the V1 data, ZIP integrity and per-file SHA-256, restored SQLite integrity and row counts, one mapped photo verified |
| Migration | Dry run and two local applies verified 7 master routines, 1 report, 7 items, 5 activities, and 1 photo. The repeat import did not create duplicate identifiers or objects. |
| TypeScript, ESLint and Vite | Strict type check, lint and production asset build passed. The lazy Excel bundle produced a size warning. |
| API integration | 6 tests covered signed Access JWT verification, identity scope and photo access, template seeds and versioned snapshots, holiday handling, drafts, idempotent individual and batch submission, finalization and revisions, special activities, and WIB. |
| Failure injection | Forced R2 and D1 errors to verify upload compensation and prevented a partially committed batch. An expected simulated 500 produced a correlation-ID log line. |
| Browser | 2 Chromium tests passed at 1440 × 1000 and 390 × 844. Desktop tested photo gallery upload, calendar history and export downloads. Mobile tested navigation, calendar width and dark mode. Both dashboard screenshots were inspected. |
| Export file verification | Playwright checked the PDF header, checklist text and embedded image. It reopened the XLSX, verified the six sheets and embedded thumbnail, and confirmed formula-like notes remained strings. |
| Backup and recovery | D1 SQL exported and R2 downloaded with SHA-256 validation. The snapshot restored into independent local Wrangler state and the restored photo bytes matched. |
| Migrated API smoke test | The loopback Worker returned the migrated report, its seven items, all five activities and the private photo. The D1/R2 inventory check matched. |
| Historical Cloudflare bundle check | The original R2 version compiled before the production B2 change below. |
| Dependency audit | The production dependency tree reported zero npm advisories after updating ExcelJS’s UUID dependency. ExcelJS ships a prebundled browser build and its UUID call sites use v4 without an output buffer. |

Live Cloudflare Access policy, production free-tier load, a custom domain, physical mobile camera and home-screen installation remain unverified. The repository contains the commands for authorized post-setup smoke tests. No production deployment or remote data migration was performed.

## Backblaze B2 storage change

The signer matched the published AWS S3 SigV4 fixture. Local tests exercised signed, bucket-scoped put, get, head, delete, current and version pagination. A mocked B2 integration test verified private streaming, blocked access for another user, simulated a timeout after an upload reached the provider, and recovered it with a delete marker while preserving submitted evidence.

The strict TypeScript check, ESLint, 11 automated tests, Vite build, and 2 Chromium workflows passed. The initial browser run hit a sandbox permission error opening Wrangler's local registry. The rerun passed with local filesystem access. A protected backup also restored successfully into separate local Wrangler state. A dry run using the existing production config confirmed the D1, Static Assets, and rate-limit bindings and the absence of an R2 binding.

Live B2 credentials, bucket access, and provider response behavior require an authorized synthetic smoke test after setup.
