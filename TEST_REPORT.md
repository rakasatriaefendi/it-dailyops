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
| Cloudflare bundle | The production example compiled in a Wrangler dry run with the expected D1, R2, Static Assets and rate-limit bindings. |
| Dependency audit | The production dependency tree reported zero npm advisories after updating ExcelJS’s UUID dependency. ExcelJS ships a prebundled browser build and its UUID call sites use v4 without an output buffer. |

Live Cloudflare Access policy, production free-tier load, a custom domain, physical mobile camera and home-screen installation remain unverified. The repository contains the commands for authorized post-setup smoke tests. No production deployment or remote data migration was performed.
