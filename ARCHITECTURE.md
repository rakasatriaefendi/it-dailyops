# Architecture

The React and TypeScript application is built by Vite and served through Workers Static Assets. React Router maps the eight operator views. Styles use Tailwind CSS and a shared theme. Lucide supplies interface icons.

```mermaid
flowchart LR
  Staff[Authorized staff] --> Access[Cloudflare Access]
  Access --> Assets[Workers Static Assets]
  Access --> Worker[Hono Worker /api]
  Worker --> D1[(D1)]
  Worker --> R2[(Private R2 Standard)]
  Assets --> Browser[Browser PDF and Excel]
  Browser --> Worker
```

- **Identity.** The production entry point verifies Access RS256 signatures, issuer, audience, expiration, an exact HTTPS origin, and the email allowlist. The verified email owns reports and activities. Administrators manage shared routines, holidays, limits, and recovery.
- **Reports.** The operational date selects effective template versions. Report creation snapshots routine text, location, schedule, duration, order, and evidence policy. APIs reject stale edits using item versions.
- **Submissions.** Individual and group submissions use the same validated endpoint. A unique key binds to the report, owner, and payload digest. A D1 batch publishes all selected rows and staged evidence, updates progress, and writes audit entries. Database assertions abort stale or racing mutations.
- **Photos.** The browser re-encodes images and shows per-file progress. D1 reserves storage in a `writing` state before R2 writes. A confirmed item image becomes `staged`, then `ready` with a submission. Activity evidence becomes `ready` after storage. Failed writes use a `deleting` state and compensation. Admin recovery covers stalled operations and authenticated downloads are streamed through the Worker.
- **Revisions.** Corrections retain before and after fields, actor, reason, UTC timestamps, and versions. A finalized report retains its original finalization metadata. Saved task and activity photo evidence stays attached.
- **Exports.** D1 reads are date-bounded. PDF and XLSX libraries load on demand and produce files in the browser. Downloaded files are subject to BHCC handling rules.
- **Local development.** A separate loopback-only Worker entry uses a synthetic identity and managed local D1/R2 state. Automated tests use isolated bindings.
