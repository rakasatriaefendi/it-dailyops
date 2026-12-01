import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Download, MapPin, Plus, Save } from 'lucide-react'
import { asWibInput, dateText, policyLabels, timeText, todayWib, type Activity, type Profile, type Revision, type Settings, type Template } from '../shared/domain'
import { api, errorText, last30, rangeQuery, useResource, wibIso } from './client'
import { DateRange } from './dashboard'
import { Empty, Feedback, PageHeader, PhotoList, Revisions } from './ui'
import { PhotoUpload } from './photo-upload'
import { backupRange } from './export-page'

function useSave() {
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('')
  async function run(task:()=>Promise<void>,message='Perubahan disimpan.') {
    setBusy(true);setError('');setSuccess('')
    try{await task();setSuccess(message)}catch(err){setError(errorText(err))}
    finally{setBusy(false)}
  }
  return {run,busy,feedback:<Feedback error={error} success={success}/>}
}

type Templates = {current:Template[];scheduled:Template[];locations:{name:string}[]}
export function MasterPage({admin}:{admin:boolean}) {
  const masters=useResource<Templates>('/templates')
  const [editing,setEditing]=useState<Template|'new'|null>(null)
  const save=useSave()
  const records=masters.data
  const rows=(list:Template[])=>list.map(t=><li className="template-row" key={t.id+'-'+t.version}>
    <span className="icon-box"><MapPin/></span><div className="grow"><strong>{t.title}</strong><small>{t.location} · {policyLabels[t.photo_policy]} · {dateText(t.effective_date)} · v{t.version}</small></div>
    <span className={'badge '+(t.active?'submitted':'draft')}>{t.active?'Aktif':'Nonaktif'}</span>{admin&&<button className="button compact" onClick={()=>setEditing(t)}>Ubah</button>}
  </li>)
  return <>
    <PageHeader title="Master Rutinitas" description="Atur lokasi, jadwal, kebijakan dokumentasi, dan tanggal berlaku.">
      {admin&&<button className="button primary" onClick={()=>setEditing('new')}><Plus/> Tambah rutinitas</button>}</PageHeader>
    {save.feedback}<Feedback loading={masters.loading} error={masters.error}/>
    {editing&&<TemplateEditor key={editing==='new'?editing:editing.id+editing.version} template={editing==='new'?null:editing}
      locations={records?.locations??[]} busy={save.busy} onCancel={()=>setEditing(null)} onSave={payload=>void save.run(async()=>{
        await api(editing==='new'?'/templates':'/templates/'+editing.id,editing==='new'?'POST':'PUT',payload)
        setEditing(null);masters.reload()
      })}/>}
    {records&&<><section className="panel"><h2>Rutinitas berlaku</h2>{records.current.length?<ul className="list">{rows(records.current)}</ul>:<Empty>Belum ada master.</Empty>}</section>
    {records.scheduled.length>0&&<section className="panel section-gap"><h2>Perubahan terjadwal</h2><ul className="list">{rows(records.scheduled)}</ul></section>}</>}
  </>
}

function TemplateEditor({template,locations,busy,onCancel,onSave}:{template:Template|null;locations:{name:string}[];busy:boolean;onCancel:()=>void;onSave:(data:unknown)=>void}) {
  const [mask,setMask]=useState(template?.weekdays??31)
  const submit=(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault()
    const f=new FormData(event.currentTarget)
    onSave({title:f.get('title'),location:f.get('location'),description:f.get('description'),planned_time:f.get('planned')||null,
      duration:f.get('duration')?Number(f.get('duration')):null,photo_policy:f.get('policy'),weekdays:mask,
      display_order:Number(f.get('order')),active:f.get('active')==='on',effective_date:f.get('date')})
  }
  return <form onSubmit={submit} className="panel stack section-bottom">
    <h2>{template?'Ubah rutinitas':'Tambah rutinitas'}</h2>
    <div className="field-row"><label>Judul<input name="title" defaultValue={template?.title} required maxLength={200}/></label>
      <label>Lokasi<input name="location" list="locations" defaultValue={template?.location} required maxLength={120}/><datalist id="locations">{locations.map(l=><option key={l.name} value={l.name}/>)}</datalist></label></div>
    <label>Deskripsi<textarea name="description" defaultValue={template?.description} maxLength={4000}/></label>
    <div className="field-row"><label>Jadwal WIB<input name="planned" type="time" defaultValue={template?.planned_time??''}/></label>
      <label>Durasi (menit)<input type="number" name="duration" min={1} max={1440} defaultValue={template?.duration??''}/></label>
      <label>Kebijakan foto<select name="policy" defaultValue={template?.photo_policy??'explanation'}>{Object.entries(policyLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label></div>
    <fieldset><legend>Hari kerja</legend><div className="actions">{['Senin','Selasa','Rabu','Kamis','Jumat','Sabtu','Minggu'].map((day,i)=><label className="check" key={day}><input type="checkbox" checked={!!(mask&(1<<i))} onChange={()=>setMask(mask^(1<<i))}/>{day}</label>)}</div></fieldset>
    <div className="field-row"><label>Urutan tampilan<input type="number" name="order" defaultValue={template?.display_order??100} required min={0} max={9999}/></label>
      <label>Mulai berlaku<input name="date" type="date" defaultValue={template?.effective_date&&template.effective_date>todayWib()?template.effective_date:todayWib()} min={todayWib()} required/></label>
      <label className="check align-end"><input type="checkbox" name="active" defaultChecked={template?!!template.active:true}/> Aktif</label></div>
    <div className="actions"><button className="button primary" disabled={busy||mask===0}><Save/> Simpan</button><button className="button" type="button" onClick={onCancel}>Batal</button></div>
  </form>
}

export function EventsPage() {
  const [range,setRange]=useState(last30),[filter,setFilter]=useState(range),[create,setCreate]=useState(false)
  const results=useResource<Activity[]>('/events'+rangeQuery(filter.from,filter.to))
  const navigate=useNavigate()
  const save=useSave()
  return <><PageHeader title="Kegiatan Khusus" description="Dokumentasikan kegiatan di luar checklist rutin.">
    <Link className="button" to="/export?scope=events"><Download/> Export kegiatan</Link><button className="button primary" onClick={()=>setCreate(!create)}><Plus/> Tambah kegiatan</button></PageHeader>
    {save.feedback}
    {create&&<ActivityForm busy={save.busy} onCancel={()=>setCreate(false)} onSave={input=>void save.run(async()=>{const record=await api<Activity>('/events','POST',input);navigate('/kegiatan/'+record.id)})}/>}
    <section className="panel stack"><form className="actions align-end" onSubmit={event=>{event.preventDefault();setFilter(range)}}>
      <DateRange range={range} onChange={setRange}/><button className="button primary">Tampilkan</button>
    </form><Feedback loading={results.loading} error={results.error}/>
    {results.data&&(results.data.length?<ul className="list">{results.data.map(event=><li key={event.id}>
      <Link to={'/kegiatan/'+event.id}><strong>{event.title}</strong><small>{dateText(event.activity_date)} · {event.status}</small></Link>
    </li>)}</ul>:<Empty>Belum ada kegiatan dalam rentang ini.</Empty>)}</section>
  </>
}
export function EventPage() {
  const {id}=useParams()
  return <EventDetail key={id} id={id??''}/>
}
function EventDetail({id}:{id:string}) {
  const path='/events/'+encodeURIComponent(id)
  const records=useResource<{event:Activity;revisions:Revision[]}>(path)
  const [edit,setEdit]=useState(false)
  const save=useSave()
  const activity=records.data?.event
  return <><PageHeader title="Detail kegiatan" description={activity&&dateText(activity.activity_date)}><Link className="button" to="/kegiatan">Semua kegiatan</Link>
    {activity&&<Link className="button" to={'/export?scope=events&from='+activity.activity_date+'&to='+activity.activity_date+'&event='+encodeURIComponent(id)}><Download/> Export kegiatan</Link>}</PageHeader>
    {save.feedback}<Feedback loading={records.loading} error={records.error}/>
    {activity&&<>
      <section className="panel stack"><div className="section-head"><h2>{activity.title}</h2><span className="badge submitted">{activity.status}</span></div>
        <p className="preserve">{activity.description}</p><dl className="meta-grid"><div><dt>Mitra</dt><dd>{activity.partners||'Tidak tercatat'}</dd></div>
        <div><dt>Selesai</dt><dd>{timeText(activity.completed_at)}</dd></div><div><dt>Dicatat</dt><dd>{timeText(activity.created_at)}</dd></div>
        <div><dt>Diperbarui</dt><dd>{timeText(activity.updated_at)}</dd></div></dl>
        <button className="button fit" onClick={()=>setEdit(!edit)}>Buat revisi</button></section>
      {edit&&<ActivityForm activity={activity} busy={save.busy} onCancel={()=>setEdit(false)} onSave={input=>void save.run(async()=>{
        await api(path,'PUT',input);setEdit(false);records.reload()
      })}/>}
      <section className="panel stack section-gap"><h2>Dokumentasi</h2><PhotoList photos={activity.photos}/>
        <p className="muted">Unggah hanya foto yang diizinkan dan bebas dari data pasien, kredensial, atau konfigurasi sensitif.</p>
        <PhotoUpload kind="event" id={activity.id} current={activity.photos.length} onUploaded={photo=>records.setData(prev=>prev&&!prev.event.photos.some(p=>p.id===photo.id)?{...prev,event:{...prev.event,photos:[...prev.event.photos,photo]}}:prev)}/></section>
      <section className="panel section-gap"><h2>Riwayat revisi</h2><Revisions rows={records.data?.revisions??[]}/></section>
    </>}
  </>
}
function ActivityForm({activity,busy,onCancel,onSave}:{activity?:Activity;busy:boolean;onCancel:()=>void;onSave:(input:unknown)=>void}) {
  const submit=(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault()
    const values=new FormData(event.currentTarget)
    const checked=String(values.get('completed')??'')
    onSave({activity_date:values.get('date'),title:values.get('title'),description:values.get('description'),
      partners:values.get('partners'),status:values.get('status'),
      completed_at:activity&&checked===asWibInput(activity.completed_at)?activity.completed_at:wibIso(checked),
      ...(activity?{reason:values.get('reason'),version:activity.version}:{})})
  }
  return <form className="panel stack section-bottom section-gap" onSubmit={submit}><h2>{activity?'Revisi kegiatan':'Tambah kegiatan'}</h2>
    <label>Judul<input name="title" required maxLength={200} defaultValue={activity?.title}/></label>
    <div className="field-row"><label>Tanggal kegiatan<input type="date" name="date" required max={todayWib()} defaultValue={activity?.activity_date??todayWib()}/></label>
      <label>Waktu selesai (WIB)<input type="datetime-local" name="completed" defaultValue={asWibInput(activity?.completed_at??null)}/></label></div>
    <label>Uraian<textarea name="description" rows={5} required maxLength={8000} defaultValue={activity?.description}/></label>
    <div className="field-row"><label>Mitra<input name="partners" maxLength={300} defaultValue={activity?.partners}/></label>
      <label>Status<input name="status" required maxLength={80} defaultValue={activity?.status??'Dicatat'}/></label></div>
    {activity&&<label>Alasan revisi<textarea name="reason" required minLength={10} maxLength={2000}/></label>}
    <div className="actions"><button className="button primary" disabled={busy}><Save/> Simpan kegiatan</button><button type="button" className="button" onClick={onCancel}>Batal</button></div>
  </form>
}

export function ProfilePage({profile,onChange}:{profile:Profile;onChange:(profile:Profile)=>void}) {
  const save=useSave()
  return <><PageHeader title="Profil" description="Identitas ini dicantumkan pada laporan baru."/>
    {save.feedback}<form className="panel stack narrow" onSubmit={event=>{
      event.preventDefault()
      const data=Object.fromEntries(new FormData(event.currentTarget))
      void save.run(async()=>onChange(await api<Profile>('/profile','PUT',data)))
    }}><label>Akun<input readOnly value={profile.id}/></label>
      <label>Nama lengkap<input name="name" defaultValue={profile.name} required maxLength={120}/></label>
      <label>Divisi<input name="department" defaultValue={profile.department} required maxLength={120}/></label>
      <label>Instansi<input name="organization" defaultValue={profile.organization} required maxLength={180}/></label>
      <button className="button primary fit" disabled={save.busy}><Save/> Simpan profil</button></form>
  </>
}
const bytesText=(value:number)=>new Intl.NumberFormat('id-ID',{maximumFractionDigits:2}).format(value/1e9)+' GB'
export function SettingsPage({admin}:{admin:boolean}) {
  const resource=useResource<{storage:Settings;holidays:{day:string;label:string}[]}>('/settings')
  const save=useSave()
  const [storageResult,setStorageResult]=useState<string>('')
  const data=resource.data
  const config=data?.storage
  const auditBackup=()=>void save.run(async()=>{
    await backupRange(last30())
  },'Backup akun 30 hari diunduh.')
  const section=(heading:string,children:ReactNode)=><section className="panel stack section-gap"><h2>{heading}</h2>{children}</section>
  return <><PageHeader title="Pengaturan dan Backup" description="Kelola ruang penyimpanan, hari libur, dan unduhan cadangan."/>
    {save.feedback}<Feedback loading={resource.loading} error={resource.error}/>
    {config&&section('Penyimpanan dokumentasi',<>
      <strong>{bytesText(config.used_bytes)} dari {bytesText(config.budget)}</strong><progress value={config.used_bytes} max={config.budget}/>
      {config.used_bytes/config.budget*100>=config.warn_percent&&<Feedback error="Penggunaan mencapai ambang peringatan."/>}
      <p className="muted">Anggaran aplikasi mencakup foto terkelola. Versi lama yang disimpan penyedia penyimpanan memakai kuota tersendiri.</p>
      {admin&&<form className="stack" key={JSON.stringify(config)} onSubmit={event=>{
        event.preventDefault()
        const body=Object.fromEntries([...new FormData(event.currentTarget)].map(([key,value])=>[key,Number(value)]))
        void save.run(async()=>{await api('/settings','PUT',body);resource.reload()})
      }}><div className="field-row">
        <label>Anggaran (byte)<input name="budget" type="number" defaultValue={config.budget} min={1} max={100000000000} required/></label>
        <label>Peringatan (%)<input name="warn_percent" type="number" defaultValue={config.warn_percent} min={1} max={100} required/></label></div>
        <div className="field-row"><label>Ukuran foto maksimum (byte)<input name="max_image_bytes" type="number" defaultValue={config.max_image_bytes} min={1} max={10485760} required/></label>
        <label>Foto per rutinitas atau kegiatan<input name="max_photos" type="number" defaultValue={config.max_photos} min={1} max={20} required/></label></div>
        <button className="button primary fit" disabled={save.busy}><Save/> Simpan batas</button></form>}
      {admin&&<div className="actions"><button className="button" disabled={save.busy} onClick={()=>void save.run(async()=>{
        let cursor:string|null=null,bytes=0,count=0,pending=0,tracked=0,matched=0,unmapped=0,sizeMismatch=0,provider:'b2'|'r2'='r2'
        do {
          const page:{objects:{bytes:number;tracked:boolean;unmapped:boolean;sizeMismatch:boolean}[];cursor:string|null;pending:number;tracked:number;provider:'b2'|'r2'}
            =await api('/admin/storage'+(cursor?'?'+new URLSearchParams({cursor}):''))
          bytes+=page.objects.reduce((n,o)=>n+o.bytes,0);count+=page.objects.length;cursor=page.cursor;pending=page.pending;tracked=page.tracked;provider=page.provider
          matched+=page.objects.filter(object=>object.tracked).length
          unmapped+=page.objects.filter(object=>object.unmapped).length
          sizeMismatch+=page.objects.filter(object=>object.sizeMismatch).length
        }while(cursor)
        let versions = ''
        if (provider==='b2') {
          let retained=0,retainedBytes=0,hiddenKeys=0,deleteMarkers=0
          do {
            const page:{retained:number;retainedBytes:number;hiddenKeys:number;deleteMarkers:number;cursor:string|null}
              =await api('/admin/storage/versions'+(cursor?'?'+new URLSearchParams({cursor}):''))
            retained+=page.retained;retainedBytes+=page.retainedBytes;hiddenKeys+=page.hiddenKeys;deleteMarkers+=page.deleteMarkers;cursor=page.cursor
          }while(cursor)
          versions=' B2 menyimpan '+retained+' versi lama ('+retainedBytes+' byte), '+hiddenKeys+' nama tersembunyi, dan '+deleteMarkers+' penanda penghapusan.'
        }
        setStorageResult(count+' objek aktif, '+bytes+' byte. '+Math.max(0,tracked-matched)+' objek aktif tidak ditemukan, '+unmapped+' tanpa metadata, '+sizeMismatch+' berbeda ukuran, dan '+pending+' operasi tertunda.'+versions)
      },'Pemeriksaan selesai.')}>Periksa penyimpanan dan D1</button>
      <button className="button" disabled={save.busy} onClick={()=>void save.run(async()=>{
        const result=await api<{processed:number;failures:string[]}>('/admin/storage/recover','POST')
        setStorageResult(result.processed+' operasi lama diperiksa, '+result.failures.length+' belum dapat dipulihkan.')
        resource.reload()
      },'Pemeriksaan operasi tertunda selesai.')}>Pulihkan unggahan tertunda</button></div>}
      {storageResult&&<p role="status">{storageResult}</p>}
    </>)}
    {data&&section('Hari libur',<>
      {admin&&<form className="actions align-end" onSubmit={event=>{
        event.preventDefault()
        const f=new FormData(event.currentTarget), day=f.get('day')
        void save.run(async()=>{await api('/holidays/'+day,'PUT',{label:f.get('label')});resource.reload()})
      }}><label>Tanggal<input type="date" name="day" required/></label><label>Keterangan<input name="label" required maxLength={150}/></label>
      <button className="button primary" disabled={save.busy}>Simpan hari libur</button></form>}
      {data.holidays.length?<ul className="list">{data.holidays.map(holiday=><li className="template-row" key={holiday.day}><div className="grow"><strong>{holiday.label}</strong><small>{dateText(holiday.day)}</small></div>
        {admin&&<button className="button compact" disabled={save.busy} onClick={()=>void save.run(async()=>{await api('/holidays/'+holiday.day,'DELETE');resource.reload()})}>Hapus</button>}</li>)}</ul>:<Empty>Belum ada hari libur yang ditetapkan.</Empty>}
    </>)}
    {section('Backup akun',<><p>Unduh data laporan, kegiatan, audit, dan manifest dokumentasi selama 30 hari terakhir. Unduh berkas foto dari detail laporan atau ikuti prosedur backup D1 dan penyimpanan foto untuk pemulihan penuh.</p>
      <button className="button fit" disabled={save.busy} onClick={auditBackup}><Download/> Unduh backup 30 hari</button></>)}
  </>
}
