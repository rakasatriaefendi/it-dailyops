import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { actor, all, assertAdmin, audit, body, commit, daySchema, fail, nowIso, profile, settings, stmt, text, validate, type Authenticate, type Env } from './support'
import { records } from './records'
import { photos, type PhotoStorage } from './photos'
import { ObjectStoreError } from './object-store'

const securityHeaders = {
  'X-Content-Type-Options':'nosniff',
  'X-Frame-Options':'DENY',
  'Referrer-Policy':'no-referrer',
  'Permissions-Policy':'camera=(self), microphone=(), geolocation=()',
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
}
export function makeApp(authenticate: Authenticate, photoStorage: PhotoStorage) {
  const app = new Hono<Env>()
  app.use('*',async (c,next) => {
    c.set('requestId',crypto.randomUUID())
    await next()
    for (const [name,value] of Object.entries(securityHeaders)) c.header(name,value)
    if (c.req.path === '/api' || c.req.path.startsWith('/api/')) {
      c.header('Cache-Control','private, no-store, max-age=0')
      c.header('X-Request-ID',c.get('requestId'))
    }
  })
  app.onError((error,c) => {
    if (error instanceof HTTPException) return c.json({error:error.message,requestId:c.get('requestId')},error.status)
    if (error instanceof ObjectStoreError) return c.json({error:'Penyimpanan dokumentasi tidak tersedia. Coba lagi.',requestId:c.get('requestId')},503)
    console.error('DailyOps request failed',c.get('requestId'),error.name)
    return c.json({error:'Permintaan tidak dapat diproses. Coba lagi.',requestId:c.get('requestId')},500)
  })
  app.use('/api/*',async (c,next) => {
    const identity = await authenticate(c)
    c.set('actor',identity.actor)
    c.set('admin',identity.admin)
    if (!['GET','HEAD'].includes(c.req.method)) {
      const origin = new URL(c.req.url).origin
      if (c.req.header('Origin') !== origin || c.req.header('X-DailyOps') !== '1')
        fail(403,'Permintaan lintas situs ditolak.')
      if (c.env.WRITE_LIMITER && !(await c.env.WRITE_LIMITER.limit({key:identity.actor})).success)
        fail(429,'Terlalu banyak permintaan. Coba kembali sebentar lagi.')
    }
    if (!await profile(c)) {
      await stmt(c,`INSERT INTO users VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING`,identity.actor,
        identity.defaultName ?? identity.actor.split('@')[0], 'Divisi IT','Bogor Heart and Cancer Center',nowIso()).run()
    }
    await next()
  })
  app.get('/api/profile',async c => c.json({...await profile(c),admin:c.get('admin')}))
  app.post('/api/session',async c => {
    const now = nowIso()
    await stmt(c,`INSERT INTO audit_logs(actor,action,entity_type,entity_id,created_at,request_id)
      SELECT ?,'login','profile',?,?,? WHERE NOT EXISTS(SELECT 1 FROM audit_logs WHERE actor=? AND action='login' AND created_at>=?)
      `,actor(c),actor(c),now,c.get('requestId'),actor(c),new Date(Date.now()-30*60000).toISOString()).run()
    return c.json({ok:true})
  })
  app.put('/api/profile',async c => {
    const input = await body(c,z.object({name:text(120),department:text(120),organization:text(180)}))
    const previous = await profile(c)
    await commit(c,[
      stmt(c,'UPDATE users SET name=?,department=?,organization=? WHERE id=?',input.name,input.department,input.organization,actor(c)),
      audit(c,'profile_updated','profile',actor(c),nowIso(),previous,input),
    ])
    return c.json({...await profile(c),admin:c.get('admin')})
  })
  app.get('/api/settings',async c => c.json({storage:await settings(c), holidays:await all(c,'SELECT * FROM holidays ORDER BY day DESC LIMIT 400')}))
  app.put('/api/settings',async c => {
    assertAdmin(c)
    const input = await body(c,z.object({
      budget:z.number().int().min(1).max(100000000000),warn_percent:z.number().int().min(1).max(100),
      max_image_bytes:z.number().int().min(1).max(10485760),max_photos:z.number().int().min(1).max(20),
    }))
    const previous = await settings(c)
    await commit(c,[
      stmt(c,'UPDATE app_settings SET budget=?,warn_percent=?,max_image_bytes=?,max_photos=? WHERE id=1',
        input.budget,input.warn_percent,input.max_image_bytes,input.max_photos),
      audit(c,'settings_updated','settings','1',nowIso(),previous,input),
    ])
    return c.json(await settings(c))
  })
  app.put('/api/holidays/:day',async c => {
    assertAdmin(c)
    const day = validate(daySchema,c.req.param('day'))
    const {label} = await body(c,z.object({label:text(150)}))
    await commit(c,[stmt(c,'INSERT INTO holidays VALUES(?,?) ON CONFLICT(day) DO UPDATE SET label=excluded.label',day,label),
      audit(c,'holiday_updated','holiday',day,nowIso(),undefined,{label})])
    return c.json({ok:true})
  })
  app.delete('/api/holidays/:day',async c => {
    assertAdmin(c)
    const day = validate(daySchema,c.req.param('day'))
    await commit(c,[stmt(c,'DELETE FROM holidays WHERE day=?',day),audit(c,'holiday_removed','holiday',day,nowIso())])
    return c.json({ok:true})
  })
  app.get('/api/audit',async c => {
    const before = validate(z.coerce.number().int().positive(),c.req.query('before') ?? Number.MAX_SAFE_INTEGER)
    return c.json(await all(c,'SELECT * FROM audit_logs WHERE actor=? AND id<? ORDER BY id DESC LIMIT 100',actor(c),before))
  })
  app.post('/api/backup/audit',async c => {
    await audit(c,'backup_generated','backup',actor(c),nowIso()).run()
    return c.json({ok:true})
  })
  records(app)
  photos(app,photoStorage)
  app.all('/api/*',c=>c.json({error:'Rute tidak ditemukan.'},404))
  app.all('/api',c=>c.json({error:'Rute tidak ditemukan.'},404))
  app.get('*',c=>c.env.ASSETS?.fetch(c.req.raw) ?? c.text('Aset frontend belum dibangun.',404))
  return app
}
