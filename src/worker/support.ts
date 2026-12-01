import { createRemoteJWKSet, jwtVerify } from 'jose'
import { z } from 'zod'
import { HTTPException } from 'hono/http-exception'
import type { Context } from 'hono'
import { todayWib } from '../shared/domain'
import type { B2Settings } from './b2'

export interface Bindings extends B2Settings {
  DB: D1Database
  PHOTOS?: R2Bucket
  ASSETS?: Fetcher
  APP_ORIGIN?: string
  ACCESS_ISSUER?: string
  ACCESS_AUDIENCE?: string
  ACCESS_EMAILS?: string
  ADMIN_EMAILS?: string
  LOCAL_EMAIL?: string
  WRITE_LIMITER?: { limit(input: { key: string }): Promise<{ success: boolean }> }
}
export type Env = { Bindings: Bindings; Variables: { actor: string; requestId: string; admin: boolean } }
export type Ctx = Context<Env>
export type Authenticate = (c: Ctx) => Promise<{ actor: string; admin: boolean; defaultName?: string }>

export function fail(status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 503, message: string): never {
  throw new HTTPException(status, { message })
}
const allowed = (list: string | undefined, email: string) => !!list?.split(',').some(value => value.trim().toLowerCase() === email)
const jwks = new Map<string, ReturnType<typeof createRemoteJWKSet>>()

export const accessIdentity: Authenticate = async c => {
  const { ACCESS_ISSUER: issuer, ACCESS_AUDIENCE: audience, ACCESS_EMAILS, ADMIN_EMAILS, APP_ORIGIN } = c.env
  if (!issuer || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) || !audience || !ACCESS_EMAILS || !APP_ORIGIN)
    fail(503, 'Akses aplikasi belum dikonfigurasi.')
  const url = new URL(c.req.url)
  if (url.origin !== APP_ORIGIN || url.protocol !== 'https:') fail(403, 'Alamat aplikasi tidak diizinkan.')
  const jwt = c.req.header('Cf-Access-Jwt-Assertion')
  if (!jwt) fail(401, 'Masuk melalui Cloudflare Access.')
  let keys = jwks.get(issuer)
  if (!keys) {
    keys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer), { timeoutDuration: 4000 })
    jwks.set(issuer, keys)
  }
  let email: string
  try {
    const { payload } = await jwtVerify(jwt, keys, { issuer, audience, algorithms: ['RS256'], requiredClaims: ['sub', 'exp', 'iat'] })
    if (typeof payload.email !== 'string') fail(401, 'Identitas Access tidak valid.')
    email = payload.email.toLowerCase()
  } catch {
    fail(401, 'Sesi Cloudflare Access tidak valid atau telah kedaluwarsa.')
  }
  if (!allowed(ACCESS_EMAILS, email)) fail(403, 'Identitas ini tidak diizinkan.')
  return { actor: email, admin: allowed(ADMIN_EMAILS, email) }
}

export const nowIso = () => new Date().toISOString()
export const daySchema = z.iso.date()
export const periodSchema = z.object({ from: daySchema, to: daySchema }).refine(value => {
  const difference = new Date(value.to).getTime() - new Date(value.from).getTime()
  return difference >= 0 && difference <= 92 * 86400000
}, 'Pilih rentang maksimal 93 hari.')
export const timestamp = z.iso.datetime({ offset: true }).transform(s => new Date(s).toISOString())
export const inspectionInput = z.object({
  inspection: z.enum(['not_checked','normal','issue','not_applicable']),
  checked_at: timestamp.nullable(),
  notes: z.string().trim().max(5000),
  evidence_note: z.string().trim().max(2000),
  version: z.number().int().positive(),
})
export const text = (maximum: number) => z.string().trim().min(1).max(maximum)
export const reason = z.string().trim().min(10).max(2000)
export const activityInput = z.object({
  activity_date: daySchema, title: text(200), description: text(8000),
  partners: z.string().trim().max(300), status: text(80), completed_at: timestamp.nullable(),
})
export const templateInput = z.object({
  title: text(200), location: text(120), description: z.string().trim().max(4000),
  planned_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
  duration: z.number().int().min(1).max(1440).nullable(),
  photo_policy: z.enum(['optional','explanation','required']),
  weekdays: z.number().int().min(1).max(127), display_order: z.number().int().min(0).max(9999),
  active: z.boolean(), effective_date: daySchema,
})

export function validate<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input)
  if (!result.success) fail(400, result.error.issues.map(issue => issue.path.join('.') + ' — ' + issue.message).join('; '))
  return result.data
}
export async function body<T>(c: Ctx, schema: z.ZodType<T>): Promise<T> {
  const bytes = await limitedBytes(c, 270000)
  let input: unknown
  try { input = JSON.parse(new TextDecoder().decode(bytes)) } catch { fail(400, 'Data JSON tidak valid.') }
  return validate(schema, input)
}
export async function limitedBytes(c: Ctx, max: number): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(c.req.header('content-length')) > max) fail(413, 'Ukuran unggahan melebihi batas.')
  const reader = c.req.raw.body?.getReader()
  if (!reader) fail(400, 'Permintaan kosong.')
  const chunks: Uint8Array[] = []
  let length = 0
  for (;;) {
    const part = await reader.read()
    if (part.done) break
    length += part.value.byteLength
    if (length > max) {
      await reader.cancel()
      fail(413, 'Ukuran unggahan melebihi batas.')
    }
    chunks.push(part.value)
  }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const part of chunks) { bytes.set(part, offset); offset += part.byteLength }
  return bytes
}

export type Value = string | number | null
export const stmt = (c: Ctx, sql: string, ...args: Value[]) => c.env.DB.prepare(sql).bind(...args)
export const one = <T>(c: Ctx, sql: string, ...args: Value[]) => stmt(c, sql, ...args).first<T>()
export const all = async <T>(c: Ctx, sql: string, ...args: Value[]) => (await stmt(c, sql, ...args).all<T>()).results
export const actor = (c: Ctx) => c.get('actor')
export const assertChanged = (c: Ctx) => stmt(c, 'INSERT INTO operation_assertions SELECT changes()=1')
export const assertSql = (c: Ctx, condition: string, ...args: Value[]) => stmt(c, 'INSERT INTO operation_assertions SELECT ' + condition, ...args)
export const profile = (c: Ctx) => one<import('../shared/domain').Profile>(c, 'SELECT id,name,department,organization FROM users WHERE id=?', actor(c))
export const settings = (c: Ctx) => one<import('../shared/domain').Settings>(c, 'SELECT budget,warn_percent,max_image_bytes,max_photos,used_bytes FROM app_settings WHERE id=1')
export const assertAdmin = (c: Ctx) => { if (!c.get('admin')) fail(403, 'Tindakan ini memerlukan pengelola aplikasi.') }
export const allowDate = (day: string) => { if (day > todayWib()) fail(422, 'Tanggal belum berlangsung.') }
export async function digest(bytes: Uint8Array<ArrayBuffer>) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), value => value.toString(16).padStart(2, '0')).join('')
}
export function audit(c: Ctx, action: string, type: string, id: string, when: string, before?: unknown, after?: unknown, why?: string) {
  return stmt(c, 'INSERT INTO audit_logs(actor,action,entity_type,entity_id,created_at,request_id,before_json,after_json,reason) VALUES(?,?,?,?,?,?,?,?,?)',
    actor(c), action, type, id, when, c.get('requestId'), before == null ? null : JSON.stringify(before),
    after == null ? null : JSON.stringify(after), why ?? null)
}
export async function commit(c: Ctx, writes: D1PreparedStatement[]) {
  try { await c.env.DB.batch(writes) } catch (error) {
    if (String(error).includes('ok=1') || String(error).includes('ok = 1')) fail(409, 'Data sudah berubah. Muat ulang sebelum mencoba lagi.')
    throw error
  }
}
export const fieldChanges = (value: z.infer<typeof inspectionInput>) => ({
  inspection: value.inspection, checked_at: value.checked_at, notes: value.notes, evidence_note: value.evidence_note,
})
