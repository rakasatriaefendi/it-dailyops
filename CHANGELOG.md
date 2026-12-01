# Changelog

## Unreleased

- Switched production photo storage to private Backblaze B2 with Worker-side SigV4 and bucket-scoped permissions.
- Added version-aware storage reconciliation and preserved local R2 emulation and existing photo keys.

## 2.0.0

- Added a React dashboard, monthly calendar, checklist, history, special activities, versioned master routines, exports, settings and profile.
- Added Cloudflare Workers, D1 and private R2 architecture with a separate local development entry point.
- Added individual and batch submissions, report finalization, explicit revisions, evidence staging and audit history.
- Added browser PDF and XLSX generation, optional documentation thumbnails and an installable app manifest.
- Added an audited V1 import, repeatable migration verification, D1/R2 backup and isolated restore tooling.
- Preserved the V1 Windows launch scripts and their existing data.
