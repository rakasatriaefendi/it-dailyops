# Database schema

| Table | Purpose and key |
|---|---|
| users | Authorized email primary key and editable profile |
| locations | Unique case-insensitive location names |
| routine_templates | Stable identity across master routine editions |
| routine_template_versions | Composite template and version key, effective date, weekday mask, location, policy, schedule and order |
| daily_reports | Unique owner and operational date with staff snapshot, lifecycle, finalization version and optional V1 report-level send time |
| daily_report_items | Immutable schedule snapshot with separately recorded inspection and submission, item version and optional source master |
| submissions | Unique request ID, report and actor, payload checksum and server timestamp |
| special_activities | Owner, activity date, title, description, participants, status and recorded completion |
| photos | One item or activity parent, private object key, sizes, MIME, checksum, owner and timestamps |
| report_revisions | Unique entity and version with before and after JSON, actor and reason |
| audit_logs | Actor, action, entity, request ID, UTC time and applicable changes |
| app_settings | Singleton limits, warning threshold and transactionally maintained object byte counter |
| holidays | Explicit non-working dates and display labels |
| migration_history | Unique source and original ID mapping with migration time |
| operation_assertions | Constraint assertion used inside transactions, immediately cleared by a trigger |

Report lookup uses the owner and date uniqueness index. Activities use owner and date. Items use the report and display order. Photos index both parent types and status. Audit indexes actor and entity. Template versions are selected by effective date then version.

Operational dates use `YYYY-MM-DD`. Server timestamps use ISO 8601 UTC. A null legacy field denotes an unknown value. The application displays and exports Asia/Jakarta time. A weekday mask uses bit 0 for Monday through bit 6 for Sunday.

The first migration creates the schema, the second seeds seven templates idempotently, and the third introduces the distinct V1 report-level send time. Existing databases must advance through Wrangler migrations in order.
