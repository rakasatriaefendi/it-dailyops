import { z } from 'zod'
import type { Hono } from 'hono'
import { complete, todayWib, weekdayMask, type Activity, type Audit, type Dashboard, type Detail, type Item, type Photo, type Report, type Revision, type Template } from '../shared/domain'
import { actor, activityInput, all, allowDate, assertAdmin, assertChanged, assertSql, audit, body, commit, daySchema, digest, fail, fieldChanges, inspectionInput, nowIso, one, periodSchema, profile, reason, stmt, templateInput, text, validate, type Ctx, type Env } from './support'

const projectedPhotos = 'id,item_id,event_id,filename,original_name,mime,bytes,width,height,uploaded_at,stored_at,state'
const templatesSql = `SELECT t.id,v.*,l.name AS location FROM routine_templates t
  JOIN routine_template_versions v ON v.template_id=t.id JOIN locations l ON l.id=v.location_id
  WHERE v.version=(SELECT version FROM routine_template_versions WHERE template_id=t.id AND effective_date<=?
    ORDER BY effective_date DESC,version DESC LIMIT 1)`
const auditColumns = 'id,actor,action,entity_type,entity_id,created_at,reason'
type PhotoLink = Photo & { item_id: string | null; event_id: string | null }
type Input = z.infer<typeof inspectionInput>

export const reportFor = (c: Ctx, day: string) => one<Report>(c, 'SELECT * FROM daily_reports WHERE owner=? AND report_date=?', actor(c), day)
const activityFor = (c: Ctx, id: string) => one<Activity>(c, 'SELECT * FROM special_activities WHERE owner=? AND id=?', actor(c), id)
const publishedPhotos = (photos: PhotoLink[], id: string) => photos.filter(photo => photo.item_id === id || photo.event_id === id)

async function reportDetail(c: Ctx, day: string): Promise<Detail> {
  const report = await reportFor(c, day)
  const [items, activities, photos, revisions, logs] = await Promise.all([
    report ? all<Item>(c, 'SELECT * FROM daily_report_items WHERE report_id=? ORDER BY display_order,id', report.id) : [],
    all<Activity>(c, 'SELECT * FROM special_activities WHERE owner=? AND activity_date=? ORDER BY id', actor(c), day),
    all<PhotoLink>(c, `SELECT ${projectedPhotos} FROM photos WHERE state IN ('ready','staged') AND owner=? AND
      (item_id IN (SELECT id FROM daily_report_items WHERE report_id=?) OR event_id IN (SELECT id FROM special_activities WHERE owner=? AND activity_date=?))
      ORDER BY stored_at,id`, actor(c), report?.id ?? '', actor(c), day),
    all<Revision>(c, `SELECT * FROM report_revisions WHERE owner=? AND (report_id=? OR
      (entity_type='event' AND entity_id IN (SELECT id FROM special_activities WHERE owner=? AND activity_date=?))) ORDER BY revised_at DESC`,
      actor(c), report?.id ?? '', actor(c), day),
    all<Audit>(c, `SELECT ${auditColumns} FROM audit_logs WHERE actor=? AND
      ((entity_type='report' AND entity_id=?) OR (entity_type='item' AND entity_id IN (SELECT id FROM daily_report_items WHERE report_id=?))
      OR (entity_type='event' AND entity_id IN (SELECT id FROM special_activities WHERE owner=? AND activity_date=?))
      OR (entity_type='photo' AND entity_id IN (SELECT p.id FROM photos p LEFT JOIN daily_report_items i ON i.id=p.item_id
      LEFT JOIN special_activities e ON e.id=p.event_id WHERE p.owner=? AND (i.report_id=? OR e.activity_date=?)))) ORDER BY id DESC LIMIT 250`,
      actor(c), report?.id ?? '', report?.id ?? '', actor(c), day, actor(c), report?.id ?? '', day),
  ])
  return { report, items: items.map(item => ({ ...item, photos: publishedPhotos(photos,item.id) })),
    activities: activities.map(event => ({ ...event, photos: publishedPhotos(photos,event.id) })), revisions, audit: logs }
}
async function dashboard(c: Ctx, range: z.infer<typeof periodSchema>): Promise<Dashboard> {
  const day = todayWib()
  const me = await profile(c)
  if (!me) fail(503, 'Profil belum tersedia.')
  const args = [actor(c), range.from, range.to] as const
  const [report, reports, eventDays, holidayDays, templates, recent, history, planned] = await Promise.all([
    reportFor(c, day),
    all<Report>(c, 'SELECT * FROM daily_reports WHERE owner=? AND report_date BETWEEN ? AND ? ORDER BY report_date DESC', ...args),
    all<{day:string;count:number}>(c, 'SELECT activity_date AS day,COUNT(*) AS count FROM special_activities WHERE owner=? AND activity_date BETWEEN ? AND ? GROUP BY activity_date', ...args),
    all<{day:string;label:string}>(c, 'SELECT * FROM holidays WHERE day BETWEEN ? AND ?', range.from, range.to),
    all<Template>(c, templatesSql + ' AND v.active=1', day),
    all<Activity>(c, 'SELECT * FROM special_activities WHERE owner=? ORDER BY activity_date DESC,id LIMIT 5', actor(c)),
    all<Audit>(c, `SELECT ${auditColumns} FROM audit_logs WHERE actor=? ORDER BY id DESC LIMIT 8`, actor(c)),
    all<{day:string}>(c,`WITH RECURSIVE days(day) AS (SELECT ? UNION ALL SELECT date(day,'+1 day') FROM days WHERE day < ?)
      SELECT d.day FROM days d WHERE NOT EXISTS(SELECT 1 FROM holidays h WHERE h.day=d.day) AND EXISTS(
      SELECT 1 FROM routine_templates t JOIN routine_template_versions v ON v.template_id=t.id
      WHERE v.version=(SELECT version FROM routine_template_versions WHERE template_id=t.id AND effective_date<=d.day
        ORDER BY effective_date DESC,version DESC LIMIT 1) AND v.active=1
      AND (v.weekdays & (1 << ((CAST(strftime('%w',d.day) AS INTEGER)+6) % 7)))!=0)`,range.from,range.to),
  ])
  const active = templates.length
  const counts = report ? await one<{total:number;submitted:number;issues:number}>(c, `SELECT count(*) total,
    count(CASE WHEN submission IN ('submitted','revised') THEN 1 END) submitted,
    count(CASE WHEN inspection='issue' THEN 1 END) issues FROM daily_report_items WHERE report_id=?`, report.id) : null
  const total = counts?.total ?? (await one(c,'SELECT 1 FROM holidays WHERE day=?',day) ? 0 : templates.filter(task => task.weekdays & weekdayMask(day)).length)
  return { day, profile: me, active, total, submitted: counts?.submitted ?? 0, issues: counts?.issues ?? 0,
    pending: total - (counts?.submitted ?? 0), reports, eventDays, holidayDays, plannedDays: planned.map(row=>row.day), recent, audit: history }
}

async function createReport(c: Ctx, day: string) {
  allowDate(day)
  const existing = await reportFor(c, day)
  if (existing) return c.json(existing)
  const me = await profile(c)
  if (!me) fail(503, 'Profil belum tersedia.')
  const id = crypto.randomUUID()
  const at = nowIso()
  try {
    await commit(c, [
      stmt(c, 'INSERT INTO daily_reports(id,owner,report_date,name,department,organization,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',
        id, me.id, day, me.name, me.department, me.organization, at, at),
      stmt(c, `INSERT INTO daily_report_items(id,report_id,template_id,template_version,location,title,description,planned_time,duration,display_order,photo_policy,updated_at)
        SELECT ? || ':' || x.id,?,x.id,x.version,x.location,x.title,x.description,x.planned_time,x.duration,x.display_order,x.photo_policy,?
        FROM (${templatesSql}) x WHERE x.active=1 AND (x.weekdays & ?) != 0 AND NOT EXISTS(SELECT 1 FROM holidays WHERE day=?)`,
        id,id,at,day,weekdayMask(day),day),
      audit(c, 'report_created','report',id,at),
    ])
  } catch (error) {
    const saved = await reportFor(c, day)
    if (saved) return c.json(saved)
    throw error
  }
  return c.json(await reportFor(c, day),201)
}

async function reportItem(c: Ctx, day: string, id: string) {
  const report = await reportFor(c, day)
  if (!report) fail(404, 'Laporan tidak ditemukan.')
  const item = await one<Item>(c, 'SELECT * FROM daily_report_items WHERE id=? AND report_id=?', id, report.id)
  if (!item) fail(404, 'Rutinitas tidak ditemukan.')
  return { report, item }
}
function checkInspection(input: Input) {
  if (input.checked_at && new Date(input.checked_at).getTime() > Date.now()) fail(422,'Waktu pemeriksaan belum berlangsung.')
}
function checkCompletion(input: Input, item: Item, count: number, preserveUnknown = false) {
  checkInspection(input)
  const problem = (message: string) => fail(422, item.title + ': ' + message)
  if (input.inspection === 'not_checked') problem('pilih hasil pemeriksaan.')
  if (!input.checked_at && !preserveUnknown) problem('isi waktu pemeriksaan yang sebenarnya.')
  if (['issue','not_applicable'].includes(input.inspection) && input.notes.trim().length < 8) problem('jelaskan hasil pada catatan (minimal 8 karakter).')
  if (count === 0 && item.photo_policy === 'required') problem('foto dokumentasi wajib diunggah.')
  if (count === 0 && item.photo_policy === 'explanation' && input.evidence_note.trim().length < 8) problem('unggah foto atau jelaskan alasannya (minimal 8 karakter).')
}
const refreshReport = (c: Ctx, id: string, at: string) => stmt(c, `UPDATE daily_reports SET updated_at=?,
  state=CASE WHEN NOT EXISTS(SELECT 1 FROM daily_report_items WHERE report_id=? AND submission IN ('submitted','revised')) THEN 'draft'
  WHEN EXISTS(SELECT 1 FROM daily_report_items WHERE report_id=? AND submission IN ('pending','draft')) THEN 'partial'
  ELSE 'submitted' END WHERE id=? AND state!='finalized'`, at,id,id,id)
const photoCountSql = "SELECT count(*) AS count FROM photos WHERE item_id=? AND state IN ('staged','ready')"
const readyPhotoCount = async (c: Ctx, id: string) => (await one<{count:number}>(c, photoCountSql,id))?.count ?? 0

async function saveDraft(c: Ctx, day: string, id: string) {
  const input = await body(c, inspectionInput)
  checkInspection(input)
  const { report, item } = await reportItem(c, day, id)
  if (report.state === 'finalized' || complete(item.submission)) fail(409,'Gunakan revisi untuk mengubah rutinitas terkirim.')
  const at = nowIso()
  await commit(c, [
    stmt(c, `UPDATE daily_report_items SET inspection=?,checked_at=?,notes=?,evidence_note=?,submission='draft',updated_at=?,version=version+1
      WHERE id=? AND version=? AND submission IN ('pending','draft') AND EXISTS(SELECT 1 FROM daily_reports WHERE id=? AND state!='finalized')`,
      input.inspection,input.checked_at,input.notes,input.evidence_note,at,id,input.version,report.id),
    assertChanged(c), refreshReport(c, report.id, at),
    audit(c,'draft_saved','item',id,at,fieldChanges(item),fieldChanges(input)),
  ])
  return c.json(await reportDetail(c,day))
}
const submitInput = z.object({items:z.array(inspectionInput.extend({id:text(100)})).min(1).max(100)})
async function submit(c: Ctx, day: string) {
  const parsed = await body(c, submitInput)
  const key = validate(z.uuid(),c.req.header('Idempotency-Key'))
  const ids = new Set(parsed.items.map(item => item.id))
  if (ids.size !== parsed.items.length) fail(400,'Rutinitas duplikat dalam permintaan.')
  const report = await reportFor(c, day)
  if (!report) fail(404,'Laporan tidak ditemukan.')
  const batch = parsed.items.sort((a,b) => a.id.localeCompare(b.id))
  const fingerprint = await digest(new TextEncoder().encode(JSON.stringify(batch)))
  const prior = () => one<{report_id:string;fingerprint:string}>(c, 'SELECT report_id,fingerprint FROM submissions WHERE id=? AND owner=?', key,actor(c))
  const previous = await prior()
  if (previous) {
    if (previous.report_id !== report.id || previous.fingerprint !== fingerprint) fail(409,'Kunci pengiriman sudah digunakan.')
    return c.json(await reportDetail(c,day))
  }
  if (report.state === 'finalized') fail(409,'Laporan sudah difinalisasi.')
  const items = await all<Item & {photo_count:number;busy_count:number}>(c, `SELECT i.*,
    (SELECT count(*) FROM photos WHERE item_id=i.id AND state IN ('staged','ready')) AS photo_count,
    (SELECT count(*) FROM photos WHERE item_id=i.id AND state IN ('writing','deleting')) AS busy_count FROM daily_report_items i WHERE report_id=?`, report.id)
  const lookup = new Map(items.map(item => [item.id,item]))
  for (const entry of batch) {
    const item = lookup.get(entry.id)
    if (!item) fail(404,'Rutinitas pilihan tidak ditemukan.')
    if (complete(item.submission) || item.version !== entry.version || item.busy_count) {
      const saved = await prior()
      if (saved?.report_id === report.id && saved.fingerprint === fingerprint) return c.json(await reportDetail(c,day))
      fail(409, item.title + ': data berubah atau foto masih diproses. Muat ulang dan coba lagi.')
    }
    checkCompletion(entry,item,item.photo_count)
  }
  const at = nowIso()
  const writes = [stmt(c,'INSERT INTO submissions VALUES(?,?,?,?,?)',key,report.id,actor(c),fingerprint,at)]
  for (const entry of batch) {
    const item = lookup.get(entry.id)!
    writes.push(stmt(c, `UPDATE daily_report_items SET inspection=?,checked_at=?,notes=?,evidence_note=?,submission='submitted',
      submitted_at=?,updated_at=?,submission_id=?,version=version+1 WHERE id=? AND version=? AND submission IN ('pending','draft')
      AND EXISTS(SELECT 1 FROM daily_reports WHERE id=? AND state!='finalized')
      AND NOT EXISTS(SELECT 1 FROM photos WHERE item_id=? AND state IN ('writing','deleting')) AND (${photoCountSql.replace(' AS count','')})=?`,
      entry.inspection,entry.checked_at,entry.notes,entry.evidence_note,at,at,key,entry.id,entry.version,report.id,entry.id,entry.id,item.photo_count),
    assertChanged(c),
    stmt(c,"UPDATE photos SET state='ready' WHERE item_id=? AND state='staged'",entry.id),
    audit(c,'routine_submitted','item',entry.id,at,fieldChanges(item),fieldChanges(entry)))
  }
  writes.push(refreshReport(c,report.id,at),audit(c,batch.length>1?'batch_submitted':'submission_recorded','report',report.id,at,undefined,{ submission_id:key, count:batch.length }))
  try { await commit(c,writes) } catch (error) {
    const saved = await prior()
    if (!saved || saved.report_id !== report.id || saved.fingerprint !== fingerprint) throw error
  }
  return c.json(await reportDetail(c,day))
}

async function reviseItem(c: Ctx, day: string, id: string) {
  const input = await body(c, inspectionInput.extend({reason}))
  const { report, item } = await reportItem(c,day,id)
  if (!complete(item.submission)) fail(409,'Kirim rutinitas sebelum membuat revisi.')
  const photos = await readyPhotoCount(c,id)
  checkCompletion(input,item,photos,!item.checked_at)
  const at = nowIso()
  const before = fieldChanges(item), after = fieldChanges(input)
  await commit(c,[
    stmt(c,`UPDATE daily_report_items SET inspection=?,checked_at=?,notes=?,evidence_note=?,submission='revised',revised_at=?,updated_at=?,version=version+1
      WHERE id=? AND version=? AND submission IN ('submitted','revised')`, input.inspection,input.checked_at,input.notes,input.evidence_note,at,at,id,input.version),
    assertChanged(c),
    stmt(c,'UPDATE daily_reports SET updated_at=?,version=version+1 WHERE id=?',at,report.id),
    stmt(c,"INSERT INTO report_revisions VALUES(?,'item',?,?,?,?,?,?,?,?)",
      crypto.randomUUID(),id,report.id,actor(c),input.version+1,JSON.stringify(before),JSON.stringify(after),input.reason,at),
    audit(c,'revision_requested','item',id,at,undefined,undefined,input.reason),
    audit(c,'revision_completed','item',id,at,before,after,input.reason),
  ])
  return c.json(await reportDetail(c,day))
}
const oneTimeInput = templateInput.pick({title:true, location:true, description:true,planned_time:true,duration:true,photo_policy:true,display_order:true})
const lookupId = z.string().min(1).max(100)

export function records(app: Hono<Env>) {
  app.get('/api/dashboard', async c => c.json(await dashboard(c,validate(periodSchema,c.req.query()))))
  app.get('/api/reports/:day',async c => c.json(await reportDetail(c,validate(daySchema,c.req.param('day')))))
  app.post('/api/reports/:day',c => createReport(c,validate(daySchema,c.req.param('day'))))
  app.patch('/api/reports/:day/items/:id',c => saveDraft(c,validate(daySchema,c.req.param('day')), c.req.param('id')))
  app.post('/api/reports/:day/submit',c => submit(c,validate(daySchema,c.req.param('day'))))
  app.post('/api/reports/:day/items/:id/revise',c => reviseItem(c,validate(daySchema,c.req.param('day')),c.req.param('id')))
  app.post('/api/reports/:day/items',async c => {
    const day = validate(daySchema,c.req.param('day'))
    const report = await reportFor(c,day)
    if (!report) fail(404,'Laporan tidak ditemukan.')
    const input = await body(c,oneTimeInput)
    const id = crypto.randomUUID(), at = nowIso()
    await commit(c,[
      assertSql(c,"EXISTS(SELECT 1 FROM daily_reports WHERE id=? AND state!='finalized')",report.id),
      stmt(c,`INSERT INTO daily_report_items(id,report_id,location,title,description,planned_time,duration,display_order,photo_policy,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?)`,id,report.id,input.location,input.title,input.description,input.planned_time,input.duration,input.display_order,input.photo_policy,at),
      refreshReport(c,report.id,at),audit(c,'one_time_created','item',id,at,undefined,input),
    ])
    return c.json(await reportDetail(c,day),201)
  })
  app.post('/api/reports/:day/finalize',async c => {
    const day = validate(daySchema,c.req.param('day'))
    const report = await reportFor(c,day)
    if (!report) fail(404,'Laporan tidak ditemukan.')
    if (report.state === 'finalized') return c.json(await reportDetail(c,day))
    if (report.state !== 'submitted') fail(422,'Kirim semua rutinitas sebelum finalisasi.')
    const at = nowIso()
    await commit(c,[
      stmt(c,"UPDATE daily_reports SET state='finalized',finalized_at=?,finalized_by=?,final_version=version,updated_at=? WHERE id=? AND state='submitted'",at,actor(c),at,report.id),
      assertChanged(c), audit(c,'report_finalized','report',report.id,at,undefined,{ version:report.version }),
    ])
    return c.json(await reportDetail(c,day))
  })
  app.get('/api/templates',async c => {
    const day = validate(daySchema,c.req.query('day') || todayWib())
    const [current, scheduled, locations] = await Promise.all([
      all<Template>(c,templatesSql + ' ORDER BY v.display_order,t.id', day),
      all<Template>(c,`SELECT v.template_id AS id,v.*,l.name AS location FROM routine_template_versions v JOIN locations l ON l.id=v.location_id
        WHERE effective_date>? ORDER BY effective_date,display_order,version`,day),
      all<{name:string}>(c,'SELECT name FROM locations ORDER BY name'),
    ])
    return c.json({current,scheduled,locations})
  })
  app.post('/api/templates',c => saveTemplate(c))
  app.put('/api/templates/:id',c => saveTemplate(c,validate(lookupId,c.req.param('id'))))
  app.get('/api/events', async c => {
    const range = validate(periodSchema,c.req.query())
    return c.json(await all<Activity>(c,'SELECT * FROM special_activities WHERE owner=? AND activity_date BETWEEN ? AND ? ORDER BY activity_date DESC,id',actor(c),range.from,range.to))
  })
  app.get('/api/events/:id', async c => {
    const id = c.req.param('id')
    const event = await activityFor(c,id)
    if (!event) fail(404,'Kegiatan tidak ditemukan.')
    const [photos,revisions] = await Promise.all([
      all<Photo>(c,`SELECT ${projectedPhotos} FROM photos WHERE event_id=? AND owner=? AND state='ready' ORDER BY stored_at,id`,id,actor(c)),
      all<Revision>(c,"SELECT * FROM report_revisions WHERE entity_type='event' AND entity_id=? AND owner=? ORDER BY revised_at DESC",id,actor(c)),
    ])
    return c.json({event:{...event,photos},revisions})
  })
  app.post('/api/events',c => saveActivity(c))
  app.put('/api/events/:id',c => saveActivity(c,c.req.param('id')))
  app.get('/api/history',async c => {
    const range = validate(periodSchema,c.req.query())
    const reports = await all<Report>(c,'SELECT * FROM daily_reports WHERE owner=? AND report_date BETWEEN ? AND ? ORDER BY report_date DESC',actor(c),range.from,range.to)
    const events = await all<Activity>(c,'SELECT * FROM special_activities WHERE owner=? AND activity_date BETWEEN ? AND ? ORDER BY activity_date DESC,id',actor(c),range.from,range.to)
    return c.json({reports,events})
  })
  app.get('/api/export',async c => {
    const range = validate(periodSchema,c.req.query())
    const me = await profile(c)
    const args = [actor(c),range.from,range.to] as const
    const reportIds = 'SELECT id FROM daily_reports WHERE owner=? AND report_date BETWEEN ? AND ?'
    const eventIds = 'SELECT id FROM special_activities WHERE owner=? AND activity_date BETWEEN ? AND ?'
    const include = c.req.query('audit') === '1'
    const [reports, items, activities, photos, revisions, history] = await Promise.all([
      all<Report>(c,'SELECT * FROM daily_reports WHERE owner=? AND report_date BETWEEN ? AND ? ORDER BY report_date',...args),
      all<Item & {report_id:string}>(c,`SELECT * FROM daily_report_items WHERE report_id IN (${reportIds}) ORDER BY report_id,display_order,id`,...args),
      all<Activity>(c,'SELECT * FROM special_activities WHERE owner=? AND activity_date BETWEEN ? AND ? ORDER BY activity_date,id',...args),
      all<PhotoLink>(c,`SELECT ${projectedPhotos} FROM photos WHERE state IN ('ready','staged') AND
        (item_id IN (SELECT id FROM daily_report_items WHERE report_id IN (${reportIds})) OR event_id IN (${eventIds})) ORDER BY stored_at,id`,...args,...args),
      include ? all<Revision>(c,`SELECT * FROM report_revisions WHERE owner=? AND (report_id IN (${reportIds}) OR
        (entity_type='event' AND entity_id IN (${eventIds}))) ORDER BY revised_at`,actor(c),...args,...args) : [],
      include ? all<Audit>(c,`SELECT ${auditColumns} FROM audit_logs WHERE actor=? AND
        ((entity_type='report' AND entity_id IN (${reportIds})) OR (entity_type='item' AND entity_id IN (SELECT id FROM daily_report_items WHERE report_id IN (${reportIds})))
        OR (entity_type='event' AND entity_id IN (${eventIds}))
        OR (entity_type='photo' AND entity_id IN (SELECT id FROM photos WHERE owner=? AND
        (item_id IN (SELECT id FROM daily_report_items WHERE report_id IN (${reportIds})) OR event_id IN (${eventIds})))))
        ORDER BY id LIMIT 5000`,actor(c),...args,...args,...args,actor(c),...args,...args) : [],
    ])
    return c.json({profile:me,range,reports,items,activities,photos,revisions,audit:history,auditLimit:5000})
  })
  app.post('/api/export/audit',async c => {
    const input = await body(c,z.object({ from:daySchema,to:daySchema, format:z.enum(['pdf','xlsx']),scope:z.enum(['all','daily','events']) }))
    validate(periodSchema,input)
    await audit(c,'export_generated','export',input.from+'/'+input.to,nowIso(),undefined,input).run()
    return c.json({ok:true})
  })
}
async function saveTemplate(c: Ctx, existing?: string) {
  assertAdmin(c)
  const input = await body(c,templateInput)
  if (input.effective_date < todayWib()) fail(422,'Gunakan tanggal mulai hari ini atau setelahnya.')
  const id = existing ?? crypto.randomUUID(), at = nowIso()
  const previous = existing ? await one<Template>(c,templatesSql+' AND t.id=?',input.effective_date,id) : null
  if (existing && !await one(c,'SELECT 1 FROM routine_templates WHERE id=?',id)) fail(404,'Master tidak ditemukan.')
  const operations = [
    stmt(c,'INSERT INTO locations(id,name) VALUES(?,?) ON CONFLICT(name) DO NOTHING',crypto.randomUUID(),input.location),
  ]
  if (!existing) operations.push(stmt(c,'INSERT INTO routine_templates VALUES(?,?)',id,at))
  operations.push(stmt(c,`INSERT INTO routine_template_versions(template_id,effective_date,version,location_id,title,description,planned_time,duration,photo_policy,weekdays,display_order,active)
    VALUES(?,?,(SELECT coalesce(max(version),0)+1 FROM routine_template_versions WHERE template_id=?),
      (SELECT id FROM locations WHERE name=? COLLATE NOCASE),?,?,?,?,?,?,?,?)`,
    id,input.effective_date,id,input.location,input.title,input.description,input.planned_time,input.duration,input.photo_policy,input.weekdays,input.display_order,Number(input.active)),
    audit(c,existing ? input.active ? 'template_updated' : 'template_deactivated' : 'template_created','template',id,at,previous,input))
  await commit(c,operations)
  return c.json({id},existing ? 200 : 201)
}
async function saveActivity(c: Ctx, id?: string) {
  const revision = id ? await body(c,activityInput.extend({reason,version:z.number().int().positive()})) : null
  const input = revision ?? await body(c,activityInput)
  allowDate(input.activity_date)
  if (input.completed_at && (todayWib(new Date(input.completed_at)) !== input.activity_date || Date.parse(input.completed_at) > Date.now()))
    fail(422,'Waktu selesai harus sudah terjadi dan sesuai tanggal kegiatan.')
  const at = nowIso()
  const values = [input.activity_date,input.title,input.description,input.partners,input.status,input.completed_at] as const
  if (id && revision) {
    const previous = await activityFor(c,id)
    if (!previous) fail(404,'Kegiatan tidak ditemukan.')
    const {reason: why,version,...next} = revision
    await commit(c,[
      stmt(c,`UPDATE special_activities SET activity_date=?,title=?,description=?,partners=?,status=?,completed_at=?,updated_at=?,revised_at=?,version=version+1
        WHERE id=? AND owner=? AND version=?`,...values,at,at,id,actor(c),version),
      assertChanged(c),
      stmt(c,"INSERT INTO report_revisions VALUES(?,'event',?,NULL,?,?,?,?,?,?)",crypto.randomUUID(),id,actor(c),version+1,JSON.stringify(previous),JSON.stringify(next),why,at),
      audit(c,'revision_requested','event',id,at,undefined,undefined,why),
      audit(c,'revision_completed','event',id,at,previous,next,why),
    ])
    return c.json(await activityFor(c,id))
  }
  const created = crypto.randomUUID()
  await commit(c,[
    stmt(c,`INSERT INTO special_activities(id,owner,activity_date,title,description,partners,status,completed_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,created,actor(c),...values,at,at),
    audit(c,'activity_created','event',created,at,undefined,input),
  ])
  return c.json(await activityFor(c,created),201)
}
