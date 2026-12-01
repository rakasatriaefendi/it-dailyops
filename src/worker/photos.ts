import { z } from 'zod'
import type { Hono } from 'hono'
import { photoName, slug } from '../shared/domain'
import { actor, all, assertAdmin, assertChanged, audit, commit, digest, fail, limitedBytes, nowIso, one, settings, stmt, validate, type Bindings, type Ctx, type Env } from './support'
import { ObjectStoreError, type ObjectStore } from './object-store'

export type PhotoStorage = (env: Bindings) => ObjectStore

type PhotoRecord = {
  id: string; owner: string; item_id: string | null; event_id: string | null; object_key: string
  filename: string; mime: string; state: string; bytes: number; checksum: string | null
}
type Target = { day: string; location: string; title: string; locked: number; owner: string }

export function inspectImage(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const stringAt = (offset: number, size: number) => String.fromCharCode(...bytes.subarray(offset,offset+size))
  if (bytes.length >= 33 && view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a
      && view.getUint32(8) === 13 && stringAt(12,4) === 'IHDR' && stringAt(bytes.length-8,4) === 'IEND') {
    let data = false
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const length = view.getUint32(offset)
      const kind = stringAt(offset+4,4)
      offset += length + 12
      if (offset > bytes.length || ['eXIf','iTXt','tEXt','zTXt','acTL'].includes(kind)) return null
      if (kind === 'IDAT') data = true
      if (kind === 'IEND' && length === 0 && data && offset === bytes.length) {
        return { mime:'image/png', extension:'png', width:view.getUint32(16), height:view.getUint32(20) }
      }
    }
    return null
  }
  if (bytes.length >= 30 && stringAt(0,4)==='RIFF' && stringAt(8,4)==='WEBP' && view.getUint32(4,true)+8===bytes.length) {
    for (let offset = 12; offset < bytes.length;) {
      if (offset+8 > bytes.length || ['EXIF','XMP ','ANIM'].includes(stringAt(offset,4))) return null
      const length = view.getUint32(offset+4,true)
      offset += 8 + length + (length % 2)
      if (offset > bytes.length) return null
    }
    const kind = stringAt(12,4)
    if (kind==='VP8X') {
      if (bytes[20] & 0x0e) return null
      return {mime:'image/webp',extension:'webp',width:1+bytes[24]+(bytes[25]<<8)+(bytes[26]<<16),height:1+bytes[27]+(bytes[28]<<8)+(bytes[29]<<16)}
    }
    if (kind==='VP8L' && bytes[20]===0x2f) {
      const bits = view.getUint32(21,true)
      return {mime:'image/webp',extension:'webp',width:1+(bits & 0x3fff),height:1+((bits>>>14)&0x3fff)}
    }
    if (kind==='VP8 ' && bytes[23]===0x9d && bytes[24]===1 && bytes[25]===0x2a)
      return {mime:'image/webp',extension:'webp',width:view.getUint16(26,true)&0x3fff,height:view.getUint16(28,true)&0x3fff}
  }
  if (bytes.length >= 20 && view.getUint16(0)===0xffd8 && view.getUint16(bytes.length-2)===0xffd9) {
    let dimensions: {width:number;height:number} | undefined
    let offset = 2
    while (offset+4 < bytes.length && bytes[offset++]===0xff) {
      while (bytes[offset]===0xff) offset++
      const marker = bytes[offset++]
      if (marker===0xda) return dimensions && { mime:'image/jpeg',extension:'jpg',...dimensions }
      if ([0xe1,0xed,0xfe].includes(marker) || offset+2>bytes.length) return null
      const length = view.getUint16(offset)
      if (length<2 || offset+length>bytes.length) break
      if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker) && length>=8)
        dimensions = { width:view.getUint16(offset+5),height:view.getUint16(offset+3) }
      offset += length
    }
  }
  return null
}

const photoFor = (c: Ctx,id: string) => one<PhotoRecord>(c,'SELECT * FROM photos WHERE id=? AND owner=?',id,actor(c))
const publicPhoto = (c: Ctx,id: string) => one(c,`SELECT id,filename,original_name,mime,bytes,width,height,uploaded_at,stored_at,state
  FROM photos WHERE owner=? AND id=?`,actor(c),id)
const uploadType = z.enum(['item','event'])

async function upload(c: Ctx, resolve: PhotoStorage) {
  const id = validate(z.uuid(),c.req.header('Idempotency-Key'))
  const type = validate(uploadType,c.req.param('type'))
  const targetId = validate(z.string().min(1).max(100),c.req.param('id'))
  const rawName = c.req.query('filename') ?? 'foto'
  const filenamePart = rawName.split(/[\\/]/).at(-1) ?? ''
  const originalName = Array.from(filenamePart).filter(char => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127).join('').slice(0,250) || 'foto'
  const config = await settings(c)
  if (!config) fail(503,'Konfigurasi penyimpanan belum tersedia.')
  const bytes = await limitedBytes(c,config.max_image_bytes)
  const photo = inspectImage(bytes)
  if (!photo || photo.width < 1 || photo.height < 1 || photo.width*photo.height > 16000000 || Math.max(photo.width,photo.height)>4096
    || c.req.header('content-type') !== photo.mime) fail(422,'Foto tidak sesuai format. Gunakan JPG, PNG, atau WebP yang valid. Konversi HEIC sebelum memilih foto.')
  const checksum = await digest(bytes)
  const prior = await photoFor(c,id)
  if (prior) {
    if (prior[type === 'item' ? 'item_id' : 'event_id'] !== targetId || prior.checksum !== checksum) fail(409,'Kunci unggahan sudah digunakan.')
    if (['writing','deleting'].includes(prior.state)) fail(409,'Foto masih diproses. Coba lagi setelah unggahan selesai.')
    return c.json(await publicPhoto(c,id))
  }
  const target = type === 'item'
    ? await one<Target>(c,`SELECT r.report_date AS day,i.location,i.title,r.owner,
      (r.state='finalized' OR i.submission IN ('submitted','revised')) locked FROM daily_report_items i
      JOIN daily_reports r ON r.id=i.report_id WHERE i.id=? AND r.owner=?`,targetId,actor(c))
    : await one<Target>(c,"SELECT activity_date AS day,'' AS location,title,owner,0 AS locked FROM special_activities WHERE id=? AND owner=?",targetId,actor(c))
  if (!target) fail(404,'Tujuan foto tidak ditemukan.')
  if (target.locked) fail(409,'Dokumentasi rutinitas terkirim dikunci.')
  const storage = resolve(c.env)
  const link = type === 'item' ? 'item_id' : 'event_id'
  const count = await one<{total:number}>(c,`SELECT count(*) total FROM photos WHERE ${link}=?`,targetId)
  const at = nowIso()
  const filename = photoName(new Date(at),target.title,(count?.total ?? 0)+1,id,photo.extension)
  const date = target.day.replaceAll('-','/')
  const key = type === 'item' ? ['photos',date,slug(target.location),slug(target.title),filename].join('/')
    : ['events',date,slug(target.title),filename].join('/')
  try {
    await stmt(c,`INSERT INTO photos(id,owner,${link},original_name,filename,object_key,mime,bytes,width,height,checksum,uploaded_at,stored_at,state)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'writing')`,id,actor(c),targetId,originalName,filename,key,photo.mime,bytes.length,
      photo.width,photo.height,checksum,null,at).run()
  } catch (error) {
    const detail = String(error)
    if (detail.includes('storage_budget')) fail(409,'Anggaran kapasitas foto sudah tercapai.')
    if (detail.includes('photo_limit')) fail(422,'Jumlah foto sudah mencapai batas.')
    if (detail.includes('photo_locked')) fail(409,'Dokumentasi rutinitas terkirim dikunci.')
    if (detail.includes('photos.id')) fail(409,'Kunci unggahan sedang digunakan. Coba lagi.')
    throw error
  }
  try {
    await storage.put(key,bytes,photo.mime,checksum)
    const uploaded = nowIso()
    await commit(c,[
      stmt(c,"UPDATE photos SET state=?,uploaded_at=? WHERE id=? AND state='writing'",type==='item'?'staged':'ready',at,id),
      assertChanged(c),
      audit(c,'photo_uploaded','photo',id,uploaded,undefined,{target_id:targetId,target_type:type,bytes:bytes.length}),
    ])
  } catch (error) {
    const current = await photoFor(c,id).catch(() => null)
    if (current && ['ready','staged'].includes(current.state)) return c.json(await publicPhoto(c,id))
    try {
      const claim = await stmt(c,"UPDATE photos SET state='deleting' WHERE id=? AND state='writing'",id).run()
      // A timed-out PUT can still arrive in B2. Keep the reservation for the age-gated recovery pass.
      if (claim.meta.changes === 1 && !(error instanceof ObjectStoreError && error.mayHaveWritten))
        await deleteObject(c,storage,{id,object_key:key})
    } catch {
      // A pending reservation tracks possibly persisted bytes for operator reconciliation.
    }
    fail(503,'Unggahan belum berhasil dikonfirmasi. Coba unggah kembali.')
  }
  return c.json(await publicPhoto(c,id),201)
}
async function deleteObject(c: Ctx, storage: ObjectStore, photo: Pick<PhotoRecord,'id'|'object_key'>) {
  await storage.remove(photo.object_key)
  await stmt(c,"DELETE FROM photos WHERE id=? AND state='deleting'",photo.id).run()
}

export function photos(app: Hono<Env>, resolve: PhotoStorage) {
  app.post('/api/photos/:type/:id',c=>upload(c,resolve))
  app.get('/api/photos/:id',async c => {
    const photo = await photoFor(c,c.req.param('id'))
    if (!photo || !['ready','staged'].includes(photo.state)) fail(404,'Foto tidak ditemukan.')
    const object = await resolve(c.env).get(photo.object_key)
    if (!object) fail(404,'Berkas foto tidak tersedia.')
    if (object.size !== photo.bytes || (object.sha256 && photo.checksum && object.sha256 !== photo.checksum)) {
      await object.body.cancel()
      fail(503,'Berkas foto tidak sesuai dengan metadata.')
    }
    const disposition = c.req.query('download') === '1' ? 'attachment' : 'inline'
    return new Response(object.body,{headers:{
      'Content-Type':photo.mime,'Content-Length':String(object.size),
      'Content-Disposition':disposition+'; filename="'+photo.filename.replace(/[^a-zA-Z0-9_.-]/g,'_')+'"',
    }})
  })
  app.delete('/api/photos/:id',async c => {
    const photo = await photoFor(c,c.req.param('id'))
    if (!photo) return c.json({ok:true})
    if (!['staged','deleting'].includes(photo.state)) fail(409,'Foto yang sudah dikirim tidak dapat dihapus.')
    const storage = resolve(c.env)
    const removed = await stmt(c,"UPDATE photos SET state='deleting' WHERE id=? AND owner=? AND state IN ('staged','deleting')",photo.id,actor(c)).run()
    if (removed.meta.changes !== 1) fail(409,'Foto sudah digunakan oleh pengiriman.')
    try {
      await deleteObject(c,storage,photo)
    } catch {
      fail(503,'Penghapusan belum selesai. Coba lagi.')
    }
    return c.json({ok:true})
  })
  app.get('/api/admin/storage',async c => {
    assertAdmin(c)
    const storage = resolve(c.env)
    const cursor = validate(z.string().max(4096).optional(),c.req.query('cursor'))
    const page = await storage.list(200,cursor)
    const keys = page.objects.map(o=>o.key)
    const groups = [keys.slice(0,100),keys.slice(100)]
    const [db, tracked, pending, ...matches] = await Promise.all([
      settings(c),
      one<{n:number}>(c,"SELECT count(*) n FROM photos WHERE state IN ('staged','ready')"),
      one<{n:number}>(c,"SELECT count(*) n FROM photos WHERE state IN ('writing','deleting')"),
      ...groups.filter(group=>group.length).map(group=>all<Pick<PhotoRecord,'object_key'|'bytes'|'state'>>(c,
        'SELECT object_key,bytes,state FROM photos WHERE object_key IN ('+group.map(()=>'?').join(',')+')',...group)),
    ])
    const known = new Map(matches.flat().map(photo=>[photo.object_key,photo]))
    const objects = page.objects.map(object=>{
      const record = known.get(object.key)
      return {bytes:object.size,tracked:record?.state==='ready'||record?.state==='staged',unmapped:!record,
        sizeMismatch:!!record&&record.bytes!==object.size}
    })
    return c.json({db,objects,tracked:tracked?.n??0,pending:pending?.n??0,cursor:page.cursor,provider:storage.provider})
  })
  app.get('/api/admin/storage/versions',async c => {
    assertAdmin(c)
    const storage = resolve(c.env)
    if (!storage.listVersions) fail(404,'Penyimpanan ini tidak memakai versi objek.')
    const cursor = validate(z.string().max(4096).optional(),c.req.query('cursor'))
    const page = await storage.listVersions(200,cursor)
    const retained = page.objects.filter(version=>!version.latest && !version.deleteMarker)
    return c.json({
      retained: retained.length, retainedBytes: retained.reduce((sum,version)=>sum+version.size,0),
      deleteMarkers: page.objects.filter(version=>version.deleteMarker).length,
      hiddenKeys: page.objects.filter(version=>version.deleteMarker && version.latest).length,
      cursor: page.cursor,
    })
  })
  app.post('/api/admin/storage/recover',async c => {
    assertAdmin(c)
    const storage = resolve(c.env)
    const cutoff = new Date(Date.now()-3600000).toISOString()
    const rows = await all<PhotoRecord>(c,`SELECT id,object_key FROM photos WHERE
      state IN ('writing','deleting') AND stored_at<? ORDER BY stored_at LIMIT 20`,cutoff)
    const failures: string[] = []
    for (const row of rows) {
      try {
        const changed = await stmt(c,"UPDATE photos SET state='deleting' WHERE id=? AND state IN ('writing','deleting') AND stored_at<?",row.id,cutoff).run()
        if (changed.meta.changes === 1) await deleteObject(c,storage,row)
      } catch { failures.push(row.id) }
    }
    return c.json({ processed:rows.length, failures })
  })
}
