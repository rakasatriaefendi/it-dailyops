"""Import a verified V1 backup, without opening or modifying the live V1 database."""
from argparse import ArgumentParser
from contextlib import closing
from datetime import datetime, timezone, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib
import json
import re
import sqlite3
import uuid
import zipfile

from ops import checksum, get_object, insert, literal, put_object, query, run

TABLES = ("tasks", "reports", "items", "events", "photos")
TEMPLATE_IDS = ("server", "wifi", "elekta-bunker", "elekta-operator", "tps", "ge-operator", "ct-alat")
WIB = timezone(timedelta(hours=7))
SOURCE = "dailyops-bhcc-v1"


def iso(value):
    if not value:
        return None
    dt = datetime.fromisoformat(value)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=WIB)
    return dt.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def slug(value):
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")[:70] or "dokumentasi"


def review(archive, scratch, owner):
    with zipfile.ZipFile(archive) as source:
        manifest = json.loads(source.read("manifest.json"))
        for name, sha in manifest["sha256"].items():
            if hashlib.sha256(source.read(name)).hexdigest() != sha:
                raise ValueError("V1 archive failed checksum verification.")
        db_path = scratch / "source.sqlite3"
        db_path.write_bytes(source.read("data/dailyops.sqlite3"))
        with closing(sqlite3.connect(db_path.as_uri()+"?mode=ro", uri=True)) as db:
            db.row_factory = sqlite3.Row
            if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok" or db.execute("PRAGMA foreign_key_check").fetchone():
                raise ValueError("V1 database failed integrity or foreign key verification.")
            tables = {table: [dict(row) for row in db.execute(f"SELECT * FROM {table}")] for table in TABLES}
            profile = dict(db.execute("SELECT key,value FROM settings WHERE key IN ('name','department','site')"))
        counts = {table: len(tables[table]) for table in TABLES}
        if counts != manifest["counts"]:
            raise ValueError("V1 archive count mismatch.")

        rows = []
        mappings = []
        objects = []
        at = iso(datetime.now(timezone.utc).isoformat())
        prefix = "v1-" + hashlib.sha256(owner.encode()).hexdigest()[:12] + "-"
        id_maps = {table: {} for table in TABLES}
        photos_by_parent = {}
        tasks = {row["id"]: row for row in tables["tasks"]}
        name = profile.get("name") or "Raka Satria Efendi"
        department = profile.get("department") or "Divisi IT"
        organization = profile.get("site") or "Bogor Heart and Cancer Center"
        if organization.lower() == "bhcc":
            organization = "Bogor Heart and Cancer Center"
        rows.append(insert("users", dict(id=owner, name=name, department=department, organization=organization, created_at=at), "id"))

        def remember(table, key, target):
            id_maps[table][key] = target
            mappings.append(dict(source=SOURCE + ":" + owner, legacy_id=f"{table}:{key}", target_id=target, migrated_at=at))

        for task in tasks.values():
            tid = task["id"]
            if 1 <= tid <= 7:
                target = TEMPLATE_IDS[tid - 1]
                if not task["active"]:
                    rows.append(insert("routine_template_versions", dict(
                        template_id=target, effective_date="1970-01-01", version=2,
                        location_id="office-lt-3" if tid < 3 else "basement", title=task["title"],
                        description=task["hint"], planned_time="08:00" if tid == 1 else None,
                        duration=10 if tid == 1 else None, photo_policy="explanation", weekdays=31,
                        display_order=tid * 10, active=0), "template_id,version"))
            else:
                target = prefix + "task-" + str(tid)
                lid = prefix + "location-" + str(tid)
                rows.append(insert("locations", dict(id=lid, name=task["area"]), "name"))
                rows.append(insert("routine_templates", dict(id=target, created_at=None), "id"))
                rows.append("INSERT INTO routine_template_versions VALUES(" + ",".join((
                    literal(target), literal("1970-01-01"), "1",
                    "(SELECT id FROM locations WHERE name=" + literal(task["area"]) + " COLLATE NOCASE)",
                    literal(task["title"]), literal(task["hint"]), "NULL", "NULL", literal("explanation"),
                    "31", str(tid * 10), str(task["active"]),
                )) + ") ON CONFLICT(template_id,version) DO NOTHING;")
            remember("tasks", tid, target)

        reports = {row["day"]: row for row in tables["reports"]}
        for day, row in reports.items():
            if row["state"] not in ("submitted", "draft"):
                raise ValueError("Unsupported legacy report state.")
            rid = prefix + "report-" + day
            remember("reports", day, rid)
            rows.append(insert("daily_reports", dict(id=rid,owner=owner,report_date=day,name=row["name"],department=row["department"],
                               organization=organization,state=row["state"],created_at=iso(row["created"]),legacy_submitted_at=iso(row["submitted"])), "id"))

        item_rows = {row["id"]: row for row in tables["items"]}
        for iid,row in item_rows.items():
            iid_new = prefix + "item-" + str(iid)
            remember("items", iid, iid_new)
            inspection = {"":"not_checked","normal":"normal","issue":"issue","na":"not_applicable"}[row["status"]]
            submission = "submitted" if reports[row["day"]]["state"] == "submitted" else "draft" if row["status"] or row["note"] else "pending"
            rows.append(insert("daily_report_items", dict(id=iid_new,report_id=id_maps["reports"][row["day"]],
                               template_id=id_maps["tasks"].get(row["task_id"]),location=row["area"],title=row["title"],description=row["hint"],
                               display_order=iid,photo_policy="optional",inspection=inspection,submission=submission,notes=row["note"]), "id"))

        event_rows = {row["id"]: row for row in tables["events"]}
        for eid,row in event_rows.items():
            eid_new = prefix + "event-" + str(eid)
            remember("events", eid, eid_new)
            match = re.search(r"selesai pukul (\d{2})[.:](\d{2}) WIB", row["description"], re.I)
            completed = iso(f"{row['day']}T{match[1]}:{match[2]}+07:00") if match else None
            rows.append(insert("special_activities", dict(id=eid_new,owner=owner,activity_date=row["day"],title=row["title"],
                               description=row["description"],partners=row["partners"],status=row["status"],completed_at=completed), "id"))

        verified = {entry["id"]: entry for entry in manifest["photo_mappings"]}
        for row in tables["photos"]:
            pid = row["id"]
            check = verified.get(pid)
            filename = row["filename"]
            if (not check or (check.get("item"), check.get("event"), check.get("filename")) != (row["item_id"], row["event_id"], filename)
                    or not re.fullmatch(r"[a-f0-9]{32}\.jpg", filename)):
                raise ValueError("V1 photo is missing, unmapped, or unsupported.")
            raw = source.read("data/photos/" + filename)
            if hashlib.sha256(raw).hexdigest() != check["sha256"] or not (raw.startswith(b"\xff\xd8") and raw.endswith(b"\xff\xd9")):
                raise ValueError("V1 photo failed checksum or JPEG signature verification.")
            uploaded = iso(row["created"])
            rng = (row["item_id"], row["event_id"])
            photos_by_parent[rng] = 1 + photos_by_parent.get(rng, 0)
            item = item_rows.get(row["item_id"])
            parent = item or event_rows[row["event_id"]]
            pid_new = str(uuid.uuid5(uuid.NAMESPACE_URL, prefix+"photo-"+str(pid)))
            stamp = datetime.fromisoformat(uploaded).astimezone(WIB).strftime("%d-%m-%Y_%H-%M-%S") if uploaded else "waktu-tidak-tercatat"
            generated = f"{stamp}_{slug(parent['title'])}_{photos_by_parent[rng]:02}_{pid_new.replace('-', '')[:12]}.jpg"
            day = parent["day"].replace("-", "/")
            key = f"photos/{day}/{slug(parent['area'])}/{slug(parent['title'])}/{generated}" if item else f"events/{day}/{slug(parent['title'])}/{generated}"
            path = scratch / generated
            path.write_bytes(raw)
            id_map_item = id_maps["items"].get(row["item_id"])
            state = "staged" if item and reports[item["day"]]["state"] == "draft" else "ready"
            rows.append(insert("photos", dict(id=pid_new,owner=owner,item_id=id_map_item,event_id=id_maps["events"].get(row["event_id"]),
                               original_name=filename,filename=generated,object_key=key,mime="image/jpeg",bytes=len(raw),
                               checksum=check["sha256"],uploaded_at=uploaded,stored_at=at,state=state), "id"))
            remember("photos", pid, pid_new)
            objects.append(dict(id=pid_new,key=key,path=path,checksum=check["sha256"]))

    rows += [insert("migration_history", entry, "source,legacy_id") for entry in mappings]
    audit_guard = " WHERE NOT EXISTS(SELECT 1 FROM audit_logs WHERE actor=" + literal(owner) + " AND action='legacy_imported')"
    rows.append("INSERT INTO audit_logs(actor,action,entity_type,entity_id,created_at,request_id) SELECT "
                + literal(owner) + ",'legacy_imported','migration'," + literal(SOURCE) + "," + literal(at)
                + "," + literal(prefix) + audit_guard + ";")
    return counts, mappings, objects, rows


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--archive", required=True, type=Path)
    parser.add_argument("--owner", default="operator@example.test")
    parser.add_argument("--output", type=Path, default=Path("migration-output/legacy-manifest.json"))
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="Validate and write a manifest (default).")
    mode.add_argument("--apply-local", action="store_true")
    mode.add_argument("--approve-remote", action="store_true", help="Apply only after documented hospital authorization.")
    parser.add_argument("--state", type=Path, help="Optional Wrangler local --persist-to directory.")
    args = parser.parse_args()
    owner = args.owner.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", owner):
        parser.error("Set the destination Cloudflare Access email with --owner.")
    remote = args.approve_remote
    if remote and (args.state or owner.endswith(".test")):
        parser.error("Remote import requires an approved real identity and no local state flag.")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=args.output.parent) as scratch:
        scratch = Path(scratch).resolve()
        counts, mappings, objects, rows = review(args.archive.resolve(), scratch, owner)
        applied = args.apply_local or remote
        if applied:
            existing = query("SELECT id,report_date FROM daily_reports WHERE owner="+literal(owner), remote=remote,state=args.state)
            intended = {entry["legacy_id"].split(":",1)[1]:entry["target_id"] for entry in mappings if entry["legacy_id"].startswith("reports:")}
            if any(row["report_date"] in intended and intended[row["report_date"]]!=row["id"] for row in existing):
                raise ValueError("Destination has a conflicting report date. No objects uploaded.")
            for entry in objects:
                dest = scratch / ("verify-" + entry["path"].name)
                if not get_object(entry["key"], dest, remote=remote, state=args.state):
                    put_object(entry["key"], entry["path"], "image/jpeg", remote=remote, state=args.state)
                    if not get_object(entry["key"], dest, remote=remote, state=args.state):
                        raise ValueError("Uploaded photo object could not be verified.")
                if checksum(dest) != entry["checksum"]:
                    raise ValueError("Destination photo object checksum differs. No overwrite attempted.")
            sql = scratch / "import.sql"
            sql.write_text("\n".join(rows), encoding="utf-8")
            run("d1", "execute", "DB", "--file", sql, remote=remote, state=args.state, capture=True)
            imported = query("SELECT legacy_id,target_id FROM migration_history WHERE source="+literal(SOURCE+":"+owner),
                             remote=remote,state=args.state)
            targets = (
                ("tasks","routine_templates"),("reports","daily_reports"),("items","daily_report_items"),("events","special_activities"),("photos","photos")
            )
            for legacy, table in targets:
                ids = [entry["target_id"] for entry in mappings if entry["legacy_id"].startswith(legacy+":")]
                if not ids:
                    continue
                for offset in range(0,len(ids),100):
                    group = ids[offset:offset+100]
                    found = query(f"SELECT count(*) AS total FROM {table} WHERE id IN ("+",".join(map(literal,group))+")",
                                  remote=remote,state=args.state)
                    if found[0]["total"]!=len(group):
                        raise ValueError("Destination record count mismatch: "+table)
            expected = {(row["legacy_id"],row["target_id"]) for row in mappings}
            if not expected.issubset({(row["legacy_id"],row["target_id"]) for row in imported}):
                raise ValueError("Destination migration ID verification failed.")

        result = dict(mode="remote" if remote else "local" if applied else "dry-run", counts=counts, mappings=mappings,
                      photos=[{k:v for k,v in entry.items() if k!="path"} for entry in objects], verified_target=bool(applied))
        args.output.write_text(json.dumps(result,indent=2), encoding="utf-8")
        print("Verified source counts:", counts)
        print("Verified destination:", applied, "| Manifest:", args.output)


if __name__ == "__main__":
    main()
