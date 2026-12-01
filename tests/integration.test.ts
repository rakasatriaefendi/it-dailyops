import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Miniflare } from 'miniflare'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { makeApp } from '../src/worker/app'
import { localPhotoStorage } from '../src/worker/local'
import { b2Storage } from '../src/worker/b2'
import { accessIdentity, fail, type Bindings } from '../src/worker/support'
import { photoName, todayWib, asWibInput, type Detail } from '../src/shared/domain'

const miniflare=new Miniflare({modules:true,script:'export default { fetch() { return new Response() } }',d1Databases:['DB'],r2Buckets:['PHOTOS']})
let env:Bindings & {PHOTOS:R2Bucket}
const origin='http://127.0.0.1:8787'
const day='2025-12-01'
const endpoint='/reports/'+day
const checkTime='2025-12-01T08:01:00+07:00'
const alice='operator@example.test'
const png=await readFile('public/icon-192.png')
const testIdentity: import('../src/worker/support').Authenticate = async c=>{
  const actor=c.req.header('Test-Identity')
  if(!actor)fail(401,'Akses ditolak.')
  return {actor,admin:actor===alice}
}
const app=makeApp(testIdentity,localPhotoStorage)
async function migrate(contents:string){
  const statements:string[]=[]
  let trigger=false,pending=''
  for(const line of contents.split(/\r?\n/)){
    if(/^--/.test(line)||!line.trim())continue
    if(/^CREATE TRIGGER/.test(line))trigger=true
    pending+=line+'\n'
    if((trigger&&line==='END;')||(!trigger&&line.endsWith(';'))){
      statements.push(pending);pending='';trigger=false
    }
  }
  assert.equal(pending,'')
  await env.DB.batch(statements.map(sql=>env.DB.prepare(sql)))
}
async function call(path:string,method='GET',payload?:unknown,key?:string,identity=alice,bindings:Bindings=env,handler=app) {
  const headers:Record<string,string>={Origin:origin,'X-DailyOps':'1'}
  if(identity)headers['Test-Identity']=identity
  if(key)headers['Idempotency-Key']=key
  if(payload!==undefined)headers['Content-Type']=Buffer.isBuffer(payload)?'image/png':'application/json'
  const body=Buffer.isBuffer(payload)?Uint8Array.from(payload as Buffer):payload===undefined?undefined:JSON.stringify(payload)
  return handler.request(origin+'/api'+path,{method,headers,body},bindings)
}
async function expectJson<T>(response:Response,status=200):Promise<T>{
  const raw=await response.text()
  assert.equal(response.status,status,raw)
  return JSON.parse(raw) as T
}
const get=()=>call(endpoint).then(res=>expectJson<Detail>(res))
const input=(id:string,version:number,inspection='normal',notes='')=>({id,version,inspection,notes,checked_at:checkTime,evidence_note:'Kamera tidak tersedia.'})
const uploadPath=(id:string)=>'/photos/item/'+encodeURIComponent(id)+'?filename=pengujian.png'

before(async()=>{
  env={DB:await miniflare.getD1Database('DB'),PHOTOS:await miniflare.getR2Bucket('PHOTOS') as unknown as R2Bucket}
  for(const file of ['0001_schema.sql','0002_seed.sql','0003_legacy_submitted.sql'])await migrate(await readFile('migrations/'+file,'utf8'))
})
after(async()=>{await miniflare.dispose()})

test('WIB uses the operational date and photo names identify the true upload moment',()=>{
  assert.equal(todayWib(new Date('2026-11-30T17:02:12Z')),'2026-12-01')
  assert.equal(asWibInput('2026-11-30T17:02:12Z'),'2026-12-01T00:02')
  assert.equal(photoName(new Date('2026-12-01T01:05:32Z'),'Monitoring Server',1,'a91fffffffffffe','jpg'),'01-12-2026_08-05-32_monitoring-server_01_a91fffffffff.jpg')
})
test('Cloudflare JWT enforces origin, issuer, signature, audience, expiration, and identity allowlist',async t=>{
  const issuer='https://team-test.cloudflareaccess.com', audience='app-audience'
  const prodOrigin='https://ops.example.test'
  const {privateKey,publicKey}=await generateKeyPair('RS256',{extractable:true})
  const key={...await exportJWK(publicKey),kid:'test-key',alg:'RS256'}
  t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({keys:[key]}),{headers:{'Content-Type':'application/json'}}))
  const prod=makeApp(accessIdentity,b2Storage)
  const bindings={...env,APP_ORIGIN:prodOrigin,ACCESS_AUDIENCE:audience,ACCESS_ISSUER:issuer,ACCESS_EMAILS:alice}
  const token=(email:string, aud=audience, iss=issuer, expiry='10m')=>new SignJWT({email}).setProtectedHeader({alg:'RS256',kid:'test-key'})
    .setSubject('known-user').setIssuer(iss).setAudience(aud).setIssuedAt().setExpirationTime(expiry).sign(privateKey)
  const access=(jwt?:string,host=prodOrigin)=>prod.request(host+'/api/profile',{headers:jwt?{'Cf-Access-Jwt-Assertion':jwt}:{}},bindings)
  assert.equal((await access()).status,401)
  assert.equal((await access(await token(alice),'https://preview.example.test')).status,403)
  assert.equal((await access(await token(alice,'wrong-audience'))).status,401)
  assert.equal((await access(await token(alice,audience,'https://wrong.cloudflareaccess.com'))).status,401)
  assert.equal((await access(await token(alice,audience,issuer,'-5m'))).status,401)
  assert.equal((await access(await token('unknown@example.test'))).status,403)
  const valid=await token(alice)
  const [header,payload,signature]=valid.split('.')
  assert.equal((await access(header+'.'+payload+'.'+(signature[0]==='A'?'B':'A')+signature.slice(1))).status,401)
  const result=await expectJson<{id:string;admin:boolean}>(await access(valid))
  assert.deepEqual([result.id,result.admin],[alice,false])
})
test('create checklist once and seed master twice without duplication',async()=>{
  assert.equal((await call('/profile','GET',undefined,undefined,'')).status,401)
  assert.equal((await app.request(origin+'/api/profile',{method:'PUT',headers:{'Test-Identity':alice}},env)).status,403)
  await migrate(await readFile('migrations/0002_seed.sql','utf8'))
  await expectJson(await call(endpoint,'POST'),201)
  await expectJson(await call(endpoint,'POST'))
  const detail=await get()
  assert.equal(detail.items.length,7)
  assert.equal(detail.report?.state,'draft')
  assert.equal((await expectJson<Detail>(await call(endpoint,'GET',undefined,undefined,'other@example.test'))).report,null)
})
test('versioned master edits and closures leave original snapshots intact',async()=>{
  const fields={title:'Pemeriksaan uji',location:'Lokasi QA',description:'Skenario sintetis',planned_time:'08:05',duration:10,
    photo_policy:'optional',weekdays:127,display_order:5,active:true,effective_date:todayWib()}
  assert.equal((await call('/templates','POST',fields,undefined,'other@example.test')).status,403)
  const added=await expectJson<{id:string}>(await call('/templates','POST',fields),201)
  await expectJson(await call('/templates/server','PUT',{...fields,title:'Judul baru'}))
  await expectJson(await call('/templates/'+added.id,'PUT',{...fields,active:false}))
  assert.equal((await get()).items.length,7)
  assert.match((await get()).items[0].title,/Monitoring server/)
  await expectJson(await call('/holidays/2025-12-02','PUT',{label:'Uji libur'}))
  const dash=await expectJson<{plannedDays:string[];reports:{state:string}[]}>(await call('/dashboard?from=2025-11-29&to=2025-12-03'))
  assert.deepEqual(dash.plannedDays,['2025-12-01','2025-12-03'])
  assert.equal(dash.reports[0].state,'draft')
})
test('draft, failed uploads, recovery, private photos, atomic individual and batch submission, finalization and revisions',async()=>{
  let {items}=await get()
  const first=items[0]
  await expectJson(await call(endpoint+'/items/'+encodeURIComponent(first.id),'PATCH',input(first.id,first.version)))
  ;({items}=await get())
  const version=items[0].version
  const id1=crypto.randomUUID(),id2=crypto.randomUUID()
  assert.equal((await call(uploadPath(first.id),'POST',Buffer.from('fake'),id1)).status,422)
  const broken=Object.create(env.PHOTOS) as R2Bucket
  Object.defineProperties(broken,{put:{value:async()=>{throw new Error('R2 error')}},delete:{value:env.PHOTOS.delete.bind(env.PHOTOS)}})
  assert.equal((await call(uploadPath(first.id),'POST',png,id1,alice,{...env,PHOTOS:broken})).status,503)
  assert.equal(await env.DB.prepare('SELECT id FROM photos WHERE id=?').bind(id1).first(),null)

  await env.DB.prepare(`CREATE TRIGGER test_photo_write_failure BEFORE UPDATE OF uploaded_at ON photos BEGIN
    SELECT RAISE(ABORT,'simulated'); END;`).run()
  assert.equal((await call(uploadPath(first.id),'POST',png,id1)).status,503)
  assert.equal((await env.PHOTOS.list()).objects.length,0)
  await env.DB.prepare('DROP TRIGGER test_photo_write_failure').run()
  const saved1=await expectJson<{filename:string}>(await call(uploadPath(first.id),'POST',png,id1),201)
  const saved2=await expectJson<{filename:string}>(await call(uploadPath(first.id),'POST',png,id2),201)
  assert.notEqual(saved1.filename,saved2.filename)
  assert.match(saved1.filename,/\d{2}-\d{2}-\d{4}_\d{2}-\d{2}-\d{2}_.*_01_[a-f0-9]{12}\.png/)
  await expectJson(await call(uploadPath(first.id),'POST',png,id1))
  assert.equal((await call('/photos/'+id1,'GET',undefined,undefined,'')).status,401)
  assert.equal((await call('/photos/'+id1,'GET',undefined,undefined,'other@example.test')).status,404)
  const streamed=await call('/photos/'+id1+'?download=1')
  assert.equal(streamed.headers.get('cache-control'),'private, no-store, max-age=0')
  assert.deepEqual(Buffer.from(await streamed.arrayBuffer()),png)

  const one={items:[input(first.id,version)]}, idem=crypto.randomUUID()
  const racing=await Promise.all([call(endpoint+'/submit','POST',one,idem),call(endpoint+'/submit','POST',one,idem)])
  for(const res of racing)assert.equal((await expectJson<Detail>(res)).report?.state,'partial')
  assert.equal((await call(endpoint+'/submit','POST',one,crypto.randomUUID())).status,409)
  assert.equal((await call('/photos/'+id2,'DELETE')).status,409)
  assert.equal((await call(endpoint+'/finalize','POST')).status,422)
  const rest=items.slice(1).map(item=>input(item.id,item.version))
  const invalid={items:[...rest.slice(0,-1),{...rest.at(-1)!,inspection:'issue'}]}
  assert.equal((await call(endpoint+'/submit','POST',invalid,crypto.randomUUID())).status,422)
  assert.equal((await get()).items.filter(item=>item.submission==='submitted').length,1)
  const staleKey=crypto.randomUUID()
  await env.DB.prepare(`CREATE TRIGGER test_d1_submit BEFORE UPDATE OF submitted_at ON daily_report_items
    WHEN NEW.id LIKE '%:tps' BEGIN SELECT RAISE(ABORT,'simulated'); END;`).run()
  assert.equal((await call(endpoint+'/submit','POST',{items:rest},staleKey)).status,500)
  assert.equal((await get()).items.filter(item=>item.submission==='submitted').length,1)
  await env.DB.prepare('DROP TRIGGER test_d1_submit').run()
  const submitted=await expectJson<Detail>(await call(endpoint+'/submit','POST',{items:rest},staleKey))
  assert.equal(submitted.report?.state,'submitted')
  assert.equal(new Set(submitted.items.slice(1).map(item=>item.submitted_at)).size,1)
  const finished=await expectJson<Detail>(await call(endpoint+'/finalize','POST'))
  assert.equal(finished.report?.state,'finalized')
  assert.equal(finished.report?.final_version,1)
  const revised=await expectJson<Detail>(await call(endpoint+'/items/'+encodeURIComponent(first.id)+'/revise','POST',{
    ...input(first.id,finished.items[0].version,'issue','Kendala sintetis tercatat.'),reason:'Memperbaiki status hasil uji.',
  }))
  assert.equal(revised.items[0].submitted_at,finished.items[0].submitted_at)
  assert.equal(revised.items[0].checked_at,'2025-12-01T01:01:00.000Z')
  assert.equal(revised.report?.finalized_at,finished.report?.finalized_at)
  assert.equal(revised.report?.version,2)
  assert.equal(revised.revisions.length,1)
  assert.equal(JSON.parse(revised.revisions[0].before_json).inspection,'normal')
})
test('special activities keep their original values through revisions and stay separate from completion',async()=>{
  const event={activity_date:day,title:'Kegiatan sintetis',description:'Keterangan sebelumnya',partners:'Tim uji',status:'Selesai',completed_at:null}
  const created=await expectJson<{id:string;version:number}>(await call('/events','POST',event),201)
  await expectJson(await call('/events/'+created.id,'PUT',{...event,description:'Keterangan berikutnya',reason:'Koreksi keterangan uji.',version:created.version}))
  const detail=await get()
  assert.equal(detail.items.length,7)
  assert.equal(detail.activities[0].completed_at,null)
  assert.equal(detail.revisions.length,2)
  assert.equal((await call('/events/'+created.id,'GET',undefined,undefined,'other@example.test')).status,404)
  const exports=await expectJson<{items:unknown[];activities:unknown[];photos:unknown[];revisions:unknown[]}>(
    await call('/export?from='+day+'&to='+day+'&audit=1'))
  assert.deepEqual([exports.items.length,exports.activities.length,exports.photos.length,exports.revisions.length],[7,1,2,2])
})

test('B2 photo workflow preserves submitted evidence and reconciles retained versions without purging',async()=>{
  const settings={STORAGE_PROVIDER:'b2',S3_ENDPOINT:'https://s3.us-east-005.backblazeb2.com',S3_REGION:'us-east-005',
    S3_BUCKET:'test-private-bucket',S3_ACCESS_KEY_ID:'testKeyId',S3_SECRET_ACCESS_KEY:'test-only-secret'}
  const directory='/test-private-bucket/'
  const stored=new Map<string,{body:ArrayBuffer;sha:string;hidden:boolean}>()
  const deleted:string[]=[]
  let ambiguity=false,requests=0
  const store=b2Storage(settings,async request=>{
    requests++
    const url=new URL(request.url)
    assert.ok(url.pathname.startsWith(directory))
    assert.match(request.headers.get('Authorization')??'',/^AWS4-HMAC-SHA256 /)
    assert.equal(url.searchParams.has('versionId'),false)
    const key=url.pathname.slice(directory.length)
    if (!key) {
      if (url.searchParams.has('versions')) {
        const versions=Array.from(stored,([name,object])=>'<Version><Key>'+name+'</Key><IsLatest>'+(!object.hidden)+
          '</IsLatest><Size>'+object.body.byteLength+'</Size></Version>'+
          (object.hidden?'<DeleteMarker><Key>'+name+'</Key><IsLatest>true</IsLatest></DeleteMarker>':'')).join('')
        return new Response('<ListVersionsResult><IsTruncated>false</IsTruncated>'+versions+'</ListVersionsResult>')
      }
      const current=Array.from(stored,([name,object])=>object.hidden?'':'<Contents><Key>'+name+
        '</Key><Size>'+object.body.byteLength+'</Size></Contents>').join('')
      return new Response('<ListBucketResult><IsTruncated>false</IsTruncated>'+current+'</ListBucketResult>')
    }
    if (request.method==='PUT') {
      stored.set(key,{body:await request.arrayBuffer(),sha:request.headers.get('x-amz-content-sha256')!,hidden:false})
      if(ambiguity)throw new Error('Request timed out after upload')
      return new Response(null,{status:200})
    }
    const object=stored.get(key)
    if (!object || object.hidden) return new Response(null,{status:404})
    if (request.method==='DELETE') {
      deleted.push(key);object.hidden=true
      return new Response(null,{status:204})
    }
    return new Response(request.method==='GET'?object.body:null,{headers:{
      'Content-Length':String(object.body.byteLength),'x-amz-meta-sha256':object.sha,
    }})
  })
  const b2App=makeApp(testIdentity,()=>store)
  const b2Bindings={DB:env.DB,...settings}
  const send=(path:string,method='GET',payload?:unknown,key?:string,identity=alice)=>call(path,method,payload,key,identity,b2Bindings,b2App)
  const operationalDay='2025-12-04', path='/reports/'+operationalDay
  await expectJson(await send(path,'POST'),201)
  const detail=await expectJson<Detail>(await send(path))
  const item=detail.items[0]
  const latestId=crypto.randomUUID(), pendingId=crypto.randomUUID()
  await expectJson(await send(uploadPath(item.id),'POST',png,latestId),201)
  ambiguity=true
  assert.equal((await send(uploadPath(item.id),'POST',png,pendingId)).status,503)
  const pending=await env.DB.prepare('SELECT state,object_key FROM photos WHERE id=?').bind(pendingId).first<{state:string;object_key:string}>()
  assert.equal(pending?.state,'deleting')
  assert.deepEqual(deleted,[])
  const recent=await expectJson<{processed:number}>(await send('/admin/storage/recover','POST'))
  assert.equal(recent.processed,0)
  await env.DB.prepare('UPDATE photos SET stored_at=? WHERE id=?').bind('2025-12-04T08:00:00.000Z',pendingId).run()
  const recovered=await expectJson<{processed:number;failures:string[]}>(await send('/admin/storage/recover','POST'))
  assert.deepEqual(recovered,{processed:1,failures:[]})
  assert.deepEqual(deleted,[pending!.object_key])
  await expectJson(await send(path+'/submit','POST',{items:[input(item.id,item.version)]},crypto.randomUUID()))
  assert.equal((await send('/photos/'+latestId,'DELETE')).status,409)
  const before=requests
  assert.equal((await send('/photos/'+latestId,'GET',undefined,undefined,'other@example.test')).status,404)
  assert.equal((await send('/admin/storage/versions','GET',undefined,undefined,'other@example.test')).status,403)
  assert.equal(requests,before)
  const photo=await send('/photos/'+latestId+'?download=1')
  assert.equal(photo.status,200)
  assert.equal(photo.headers.get('Cache-Control'),'private, no-store, max-age=0')
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()),png)
  const current=await expectJson<{provider:string;objects:unknown[]}>(await send('/admin/storage'))
  assert.equal(current.provider,'b2')
  assert.equal(current.objects.length,1)
  const versions=await expectJson(await send('/admin/storage/versions'))
  assert.deepEqual(versions,{retained:1,retainedBytes:png.length,deleteMarkers:1,hiddenKeys:1,cursor:null})
  assert.deepEqual(deleted,[pending!.object_key])
})
