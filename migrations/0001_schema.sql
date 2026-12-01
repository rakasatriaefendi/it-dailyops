CREATE TABLE users (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, department TEXT NOT NULL,
  organization TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE locations (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE);
CREATE TABLE routine_templates (id TEXT PRIMARY KEY, created_at TEXT);
CREATE TABLE routine_template_versions (
  template_id TEXT NOT NULL REFERENCES routine_templates(id),
  effective_date TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>0),
  location_id TEXT NOT NULL REFERENCES locations(id), title TEXT NOT NULL, description TEXT NOT NULL,
  planned_time TEXT, duration INTEGER CHECK(duration BETWEEN 1 AND 1440),
  photo_policy TEXT NOT NULL CHECK(photo_policy IN ('optional','explanation','required')),
  weekdays INTEGER NOT NULL CHECK(weekdays BETWEEN 1 AND 127),
  display_order INTEGER NOT NULL, active INTEGER NOT NULL CHECK(active IN (0,1)),
  PRIMARY KEY(template_id, version)
);
CREATE INDEX routine_effective ON routine_template_versions(template_id,effective_date DESC,version DESC);
CREATE TABLE daily_reports (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), report_date TEXT NOT NULL,
  name TEXT NOT NULL, department TEXT NOT NULL, organization TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','partial','submitted','finalized')),
  created_at TEXT, updated_at TEXT, finalized_at TEXT, finalized_by TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>0), final_version INTEGER,
  UNIQUE(owner,report_date)
);
CREATE TABLE submissions (
  id TEXT PRIMARY KEY, report_id TEXT NOT NULL REFERENCES daily_reports(id),
  owner TEXT NOT NULL REFERENCES users(id), fingerprint TEXT NOT NULL, submitted_at TEXT NOT NULL
);
CREATE INDEX submissions_report ON submissions(report_id,submitted_at);
CREATE TABLE daily_report_items (
  id TEXT PRIMARY KEY, report_id TEXT NOT NULL REFERENCES daily_reports(id),
  template_id TEXT REFERENCES routine_templates(id), template_version INTEGER,
  location TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL,
  planned_time TEXT, duration INTEGER, display_order INTEGER NOT NULL,
  photo_policy TEXT NOT NULL CHECK(photo_policy IN ('optional','explanation','required')),
  inspection TEXT NOT NULL DEFAULT 'not_checked' CHECK(inspection IN ('not_checked','normal','issue','not_applicable')),
  submission TEXT NOT NULL DEFAULT 'pending' CHECK(submission IN ('pending','draft','submitted','revised')),
  checked_at TEXT, notes TEXT NOT NULL DEFAULT '', evidence_note TEXT NOT NULL DEFAULT '',
  submitted_at TEXT, updated_at TEXT, revised_at TEXT,
  submission_id TEXT REFERENCES submissions(id), version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
  UNIQUE(report_id,template_id)
);
CREATE INDEX items_report ON daily_report_items(report_id,display_order,id);
CREATE INDEX item_submitted ON daily_report_items(submitted_at);
CREATE TABLE special_activities (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), activity_date TEXT NOT NULL,
  title TEXT NOT NULL, description TEXT NOT NULL, partners TEXT NOT NULL, status TEXT NOT NULL,
  completed_at TEXT, created_at TEXT, updated_at TEXT, revised_at TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>0)
);
CREATE INDEX events_owner_date ON special_activities(owner,activity_date DESC,id);
CREATE TABLE photos (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id),
  item_id TEXT REFERENCES daily_report_items(id), event_id TEXT REFERENCES special_activities(id),
  original_name TEXT NOT NULL, filename TEXT NOT NULL, object_key TEXT NOT NULL UNIQUE,
  mime TEXT NOT NULL CHECK(mime IN ('image/jpeg','image/png','image/webp')),
  bytes INTEGER NOT NULL CHECK(bytes>0), width INTEGER, height INTEGER, checksum TEXT,
  uploaded_at TEXT, stored_at TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('writing','staged','ready','deleting')),
  CHECK((item_id IS NULL) != (event_id IS NULL))
);
CREATE INDEX photos_item ON photos(item_id,state);
CREATE INDEX photos_event ON photos(event_id,state);
CREATE INDEX photos_owner ON photos(owner,id);
CREATE INDEX photos_state ON photos(state,stored_at);
CREATE TABLE report_revisions (
  id TEXT PRIMARY KEY, entity_type TEXT NOT NULL CHECK(entity_type IN ('item','event')),
  entity_id TEXT NOT NULL, report_id TEXT REFERENCES daily_reports(id), owner TEXT NOT NULL REFERENCES users(id),
  version INTEGER NOT NULL CHECK(version>1), before_json TEXT NOT NULL, after_json TEXT NOT NULL,
  reason TEXT NOT NULL, revised_at TEXT NOT NULL, UNIQUE(entity_type,entity_id,version)
);
CREATE INDEX revisions_report ON report_revisions(report_id,revised_at);
CREATE INDEX revisions_event ON report_revisions(entity_type,entity_id,revised_at);
CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY, actor TEXT NOT NULL REFERENCES users(id), action TEXT NOT NULL,
  entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, created_at TEXT NOT NULL, request_id TEXT NOT NULL,
  before_json TEXT, after_json TEXT, reason TEXT
);
CREATE INDEX audit_actor ON audit_logs(actor,id DESC);
CREATE INDEX audit_entity ON audit_logs(entity_type,entity_id,id DESC);
CREATE TABLE app_settings (
  id INTEGER PRIMARY KEY CHECK(id=1), budget INTEGER NOT NULL CHECK(budget>0),
  warn_percent INTEGER NOT NULL CHECK(warn_percent BETWEEN 1 AND 100),
  max_image_bytes INTEGER NOT NULL CHECK(max_image_bytes BETWEEN 1 AND 10485760),
  max_photos INTEGER NOT NULL CHECK(max_photos BETWEEN 1 AND 20),
  used_bytes INTEGER NOT NULL DEFAULT 0 CHECK(used_bytes>=0)
);
INSERT INTO app_settings VALUES(1,8000000000,80,10485760,5,0);
CREATE TABLE holidays (day TEXT PRIMARY KEY, label TEXT NOT NULL);
CREATE TABLE migration_history (
  source TEXT NOT NULL, legacy_id TEXT NOT NULL, target_id TEXT NOT NULL,
  migrated_at TEXT NOT NULL, PRIMARY KEY(source,legacy_id)
);

CREATE TRIGGER reserve_photo BEFORE INSERT ON photos BEGIN
  SELECT CASE WHEN (SELECT used_bytes + NEW.bytes > budget FROM app_settings WHERE id=1)
    THEN RAISE(ABORT,'storage_budget') END;
  SELECT CASE WHEN NEW.state='writing' AND (
      SELECT count(*) FROM photos WHERE
      (NEW.item_id IS NOT NULL AND item_id=NEW.item_id) OR (NEW.event_id IS NOT NULL AND event_id=NEW.event_id)
    ) >= (SELECT max_photos FROM app_settings WHERE id=1) THEN RAISE(ABORT,'photo_limit') END;
  SELECT CASE WHEN NEW.state='writing' AND NEW.item_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM daily_report_items i JOIN daily_reports r ON r.id=i.report_id
    WHERE i.id=NEW.item_id AND r.owner=NEW.owner AND r.state!='finalized' AND i.submission IN ('pending','draft')
  ) THEN RAISE(ABORT,'photo_locked') END;
END;
CREATE TRIGGER store_photo AFTER INSERT ON photos BEGIN
  UPDATE app_settings SET used_bytes=used_bytes+NEW.bytes WHERE id=1;
END;
CREATE TRIGGER release_photo AFTER DELETE ON photos BEGIN
  UPDATE app_settings SET used_bytes=used_bytes-OLD.bytes WHERE id=1;
END;
-- A false assertion rolls back the entire D1 batch, including any preceding writes.
CREATE TABLE operation_assertions (ok INTEGER NOT NULL CHECK(ok=1));
CREATE TRIGGER discard_assertion AFTER INSERT ON operation_assertions BEGIN
  DELETE FROM operation_assertions WHERE rowid=NEW.rowid;
END;
