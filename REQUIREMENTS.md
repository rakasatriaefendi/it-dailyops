# Requirements and acceptance

| Area | Expected outcome | Verification |
|---|---|---|
| Data preservation | Keep the V1 database and photo intact. Import known history and leave unavailable timestamps unknown. | V1 archive checksum, migration counts and duplicate import |
| Planning | Seven initial templates, versioned master and holiday schedule, one-time daily tasks. | Integration suite and browser navigation |
| Checklist | Drafts, individual and batch submission, atomic rejection and idempotent retries. | Integration and browser suites |
| Evidence | Multiple JPEG, PNG or WebP files, private ownership and safe retry. | Signed B2 mock, local D1/R2 integration and browser upload |
| Lifecycle | Draft, partial, submitted, finalized states. Reasoned revisions preserve history. | Integration suite |
| Exports | A4 PDF and native XLSX with optional thumbnails and audit. | Browser downloads and workbook inspection |
| Backup | Separate SQL and object export with checksums and isolated restore. | CLI backup drill |
| Access | Cloudflare Access and strict origin checks. Admin privileges for shared settings. | Local signed JWT tests and authorized Cloudflare smoke test after setup |
| Mobile | Responsive controls, keyboard focus, theme and installable app manifest. | Viewport checks and manifest inspection |

Date ranges are limited to 93 days per export. Thumbnail exports are limited to 60 photos per file, with metadata and shorter ranges available for large exports. The supported V1 source is the repository’s audited SQLite schema.
