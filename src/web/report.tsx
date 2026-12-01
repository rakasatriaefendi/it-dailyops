import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { CalendarDays, Check, ClipboardList, Download, MapPin, Plus, Save, Send } from 'lucide-react'
import { asWibInput, complete, dateText, inspectionLabels, policyLabels, reportTitle, submissionLabels, timeText, todayWib, type Detail, type Inspection, type Item, type Photo } from '../shared/domain'
import { api, errorText, useResource, wibIso } from './client'
import { Empty, Feedback, PageHeader, PhotoList, Revisions, Status, Timeline } from './ui'
import { PhotoUpload } from './photo-upload'

type Edit = { inspection:Inspection; checked:string; notes:string; evidence_note:string }
const initialEdit = (item:Item):Edit=>({inspection:item.inspection,checked:asWibInput(item.checked_at),notes:item.notes,evidence_note:item.evidence_note})
const dataFor = (item:Item,edit:Edit)=>({id:item.id,version:item.version,inspection:edit.inspection,
  checked_at:edit.checked===asWibInput(item.checked_at)?item.checked_at:wibIso(edit.checked),notes:edit.notes,evidence_note:edit.evidence_note})
function eligible(item:Item,edit:Edit) {
  if (complete(item.submission)||edit.inspection==='not_checked'||!edit.checked||Date.parse(wibIso(edit.checked)!)>Date.now())return false
  if (['issue','not_applicable'].includes(edit.inspection)&&edit.notes.trim().length<8)return false
  return item.photos.length>0||item.photo_policy==='optional'||(item.photo_policy==='explanation'&&edit.evidence_note.trim().length>=8)
}
export function ReportPage({today=false}:{today?:boolean}) {
  const params=useParams()
  const day=today?todayWib():params.day
  if(!day||!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day)))return <Feedback error="Tanggal laporan tidak valid."/>
  return <ReportEditor key={day} day={day} today={today}/>
}
function ReportEditor({day,today}:{day:string;today:boolean}) {
  const base='/reports/'+day
  const resource=useResource<Detail>(base)
  const {data,setData}=resource
  const [edits,setEdits]=useState<Record<string,Edit>>({})
  const [selected,setSelected]=useState<string[]>([])
  const [revision,setRevision]=useState('')
  const [why,setWhy]=useState('')
  const [error,setError]=useState('')
  const [success,setSuccess]=useState('')
  const [busy,setBusy]=useState(false)
  const executing=useRef(false)
  const request=useRef<{body:string;key:string}|null>(null)
  const [oneTime,setOneTime]=useState(false)
  const report=data?.report
  const items=data?.items??[]
  const getEdit=(item:Item)=>edits[item.id]??initialEdit(item)
  const ready=items.filter(item=>eligible(item,getEdit(item)))
  const editable=items.filter(item=>!complete(item.submission))
  const count=items.length-editable.length

  const run=async (job:()=>Promise<void>)=>{
    if(executing.current)return
    executing.current=true;setBusy(true);setError('');setSuccess('')
    try{await job()}catch(err){setError(errorText(err))}
    finally{setBusy(false);executing.current=false}
  }
  const clear=(ids:string[])=>setEdits(prev=>Object.fromEntries(Object.entries(prev).filter(([id])=>!ids.includes(id))))
  const performSubmit=(ids:string[])=>void run(async()=>{
    if(!ids.length)throw new Error('Pilih sedikitnya satu rutinitas.')
    const itemsToSend=items.filter(item=>ids.includes(item.id)).map(item=>dataFor(item,getEdit(item)))
    const payload={items:itemsToSend}
    const serialized=JSON.stringify(payload)
    if(request.current?.body!==serialized)request.current={body:serialized,key:crypto.randomUUID()}
    setData(await api<Detail>(base+'/submit','POST',payload,request.current.key))
    request.current=null;clear(ids);setSelected(prev=>prev.filter(id=>!ids.includes(id)))
    setSuccess(ids.length===1?'Rutinitas terkirim.':ids.length+' rutinitas terkirim.')
  })
  const addPhoto=(id:string,photo:Photo)=>setData(prev=>prev&&({...prev,items:prev.items.map(item=>item.id===id&&!item.photos.some(p=>p.id===photo.id)?{...item,photos:[...item.photos,photo]}:item)}))
  const itemTarget=(id:string)=>base+'/items/'+encodeURIComponent(id)
  const removePhoto=(item:Item,id:string)=>void run(async()=>{
    await api('/photos/'+encodeURIComponent(id),'DELETE')
    setData(prev=>prev&&({...prev,items:prev.items.map(row=>row.id===item.id?{...row,photos:row.photos.filter(photo=>photo.id!==id)}:row)}))
    setSuccess('Foto draf dihapus.')
  })
  const save=(item:Item,revising:boolean)=>void run(async()=>{
    const payload=dataFor(item,getEdit(item))
    setData(await api<Detail>(itemTarget(item.id)+(revising?'/revise':''),revising?'POST':'PATCH',revising?{...payload,reason:why}:payload))
    clear([item.id]);setRevision('');setWhy('');setSuccess(revising?'Revisi disimpan.':'Draf disimpan.')
  })
  const addOneTime=(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault()
    const fields=new FormData(event.currentTarget)
    void run(async()=>{
      setData(await api<Detail>(base+'/items','POST',{
        title:fields.get('title'),location:fields.get('location'),description:fields.get('description'),display_order:9999,
        planned_time:fields.get('planned')||null,duration:fields.get('duration')?Number(fields.get('duration')):null,photo_policy:fields.get('policy'),
      }))
      setOneTime(false);setSuccess('Rutinitas untuk tanggal ini ditambahkan.')
    })
  }
  return <>
    <PageHeader title={today?'Rutinitas Harian':'Detail Laporan'} description={dateText(day)}>
      {data&&(report||data.activities.length>0)&&<Link className="button" to={'/export?from='+day+'&to='+day}><Download/> Export tanggal ini</Link>}
      {!today&&<Link className="button" to="/riwayat"><CalendarDays/> Riwayat</Link>}
    </PageHeader>
    <Feedback error={resource.error||error} success={success} loading={resource.loading}/>
    {data&&!report&&<section className="panel stack"><Empty>Belum ada laporan rutinitas pada tanggal ini.</Empty>
      {day<=todayWib()&&<button className="button primary fit" disabled={busy} onClick={()=>void run(async()=>{await api(base,'POST');setData(await api(base));setSuccess('Laporan dibuat.')})}><Plus/> Buat laporan</button>}</section>}
    {report&&<>
      <section className="panel report-summary">
        <div className="section-head"><div><h2>{reportTitle(report)}</h2><p>{report.organization} · Versi {report.version}</p></div><Status value={report.state}/></div>
        <dl className="meta-grid"><div><dt>Dibuat</dt><dd>{timeText(report.created_at)}</dd></div><div><dt>Terakhir diperbarui</dt><dd>{timeText(report.updated_at)}</dd></div>
          <div><dt>Finalisasi</dt><dd>{timeText(report.finalized_at)}</dd></div>
          {report.legacy_submitted_at&&<div><dt>Pengiriman laporan V1</dt><dd>{timeText(report.legacy_submitted_at)}</dd></div>}
          {report.finalized_by&&<div><dt>Difinalisasi oleh</dt><dd>{report.finalized_by} · v{report.final_version}</dd></div>}</dl>
        <div className="report-progress"><progress aria-label="Jumlah rutinitas terkirim" max={items.length||1} value={count}/><span>{count} dari {items.length} terkirim</span></div>
      </section>
      {report.state!=='finalized'&&<section className="panel submit-bar">
        <p className="muted">Unggah hanya foto yang diizinkan dan bebas dari data pasien, kredensial, atau konfigurasi sensitif.</p>
        <div className="actions"><button type="button" className="button" disabled={busy||!ready.length} onClick={()=>setSelected(ready.map(item=>item.id))}><Check/> Pilih semua yang valid</button>
          <button className="button" disabled={busy||!selected.length} onClick={()=>setSelected([])}>Bersihkan pilihan</button>
          <button className="button" disabled={busy||!selected.length} onClick={()=>performSubmit(selected)}><Send/> Kirim pilihan ({selected.length})</button>
          <button className="button primary" disabled={busy||!ready.length} onClick={()=>performSubmit(ready.map(item=>item.id))}>Kirim semua yang valid ({ready.length})</button></div>
        <div className="actions"><button className="button" disabled={busy} onClick={()=>setOneTime(!oneTime)}><Plus/> Rutinitas satu kali</button>
          {report.state==='submitted'&&<button className="button primary" disabled={busy} onClick={()=>void run(async()=>{setData(await api(base+'/finalize','POST'));setSuccess('Laporan difinalisasi.')})}><Check/> Finalisasi laporan</button>}</div>
      </section>}
      {oneTime&&report.state!=='finalized'&&<form className="panel stack" onSubmit={addOneTime}><h2>Tambah rutinitas satu kali</h2><div className="field-row">
        <label>Judul<input name="title" required maxLength={200}/></label><label>Lokasi<input name="location" required maxLength={120}/></label></div>
        <label>Deskripsi<textarea name="description" maxLength={4000}/></label><div className="field-row">
        <label>Jadwal WIB<input name="planned" type="time"/></label><label>Durasi (menit)<input type="number" name="duration" min={1} max={1440}/></label>
        <label>Kebijakan foto<select name="policy">{Object.entries(policyLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label></div>
        <button className="button primary fit" disabled={busy}>Tambahkan</button>
      </form>}
      {!items.length&&<section className="panel"><Empty>Tidak ada rutinitas terjadwal untuk tanggal ini.</Empty></section>}
      <div className="stack report-items">{items.map(item=>{
        const revising=revision===item.id
        const locked=complete(item.submission)||report.state==='finalized'
        const edit=getEdit(item)
        return <section className="panel routine" key={item.id} aria-label={item.title}>
          <div className="routine-head"><span className="icon-box"><ClipboardList/></span><div className="grow"><h2>{item.title}</h2><p><MapPin/>{item.location}{item.planned_time&&' · '+item.planned_time+' WIB'}{item.duration&&' · '+item.duration+' menit'}</p></div>
            <span className={'badge '+item.submission}>{submissionLabels[item.submission]}</span></div>
          {item.description&&<p>{item.description}</p>}
          {locked&&!revising?<><dl className="meta-grid"><div><dt>Hasil</dt><dd>{inspectionLabels[item.inspection]}</dd></div><div><dt>Diperiksa</dt><dd>{timeText(item.checked_at)}</dd></div>
            <div><dt>Dikirim</dt><dd>{timeText(item.submitted_at)}</dd></div>{item.revised_at&&<div><dt>Direvisi</dt><dd>{timeText(item.revised_at)}</dd></div>}</dl>
            {item.notes&&<p className="preserve">{item.notes}</p>}{item.evidence_note&&<p className="muted preserve">{item.evidence_note}</p>}
            <PhotoList photos={item.photos}/>
            {complete(item.submission)&&<button className="button fit" type="button" onClick={()=>{if(revision)clear([revision]);setRevision(item.id);setWhy('')}}>Buat revisi</button>}</>:
            <><div className="field-row"><label>Hasil pemeriksaan<select value={edit.inspection} onChange={e=>setEdits(prev=>({...prev,[item.id]:{...edit,inspection:e.target.value as Inspection}}))}>{Object.entries(inspectionLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
              <label>Waktu pemeriksaan (WIB)<input type="datetime-local" value={edit.checked} onChange={e=>setEdits(prev=>({...prev,[item.id]:{...edit,checked:e.target.value}}))}/></label>
            </div>
            <label>Catatan<textarea value={edit.notes} maxLength={5000} onChange={e=>setEdits(prev=>({...prev,[item.id]:{...edit,notes:e.target.value}}))}/></label>
            <p className="muted">Dokumentasi · {policyLabels[item.photo_policy]}</p>
            <PhotoList photos={item.photos} remove={locked?undefined:id=>removePhoto(item,id)}/>
            {!locked&&<PhotoUpload kind="item" id={item.id} current={item.photos.length} onUploaded={photo=>addPhoto(item.id,photo)}/>}
            <label>Alasan jika foto tidak tersedia<textarea rows={2} value={edit.evidence_note} maxLength={2000} onChange={e=>setEdits(prev=>({...prev,[item.id]:{...edit,evidence_note:e.target.value}}))}/></label>
            {revising&&<label>Alasan revisi<textarea rows={2} value={why} maxLength={2000} onChange={e=>setWhy(e.target.value)}/></label>}
            <div className="actions">{revising?<><button className="button primary" disabled={busy||why.trim().length<10} onClick={()=>save(item,true)}>Simpan revisi</button><button className="button" onClick={()=>{setRevision('');clear([item.id])}}>Batal</button></>:<>
              <label className="check"><input type="checkbox" checked={selected.includes(item.id)} onChange={e=>setSelected(prev=>e.target.checked?[...prev,item.id]:prev.filter(id=>id!==item.id))}/> Pilih</label>
              <button className="button" disabled={busy} onClick={()=>save(item,false)}><Save/> Simpan draf</button>
              <button className="button primary" disabled={busy} onClick={()=>performSubmit([item.id])}><Send/> Kirim Rutinitas</button></>}</div></>}
        </section>
      })}</div>
    </>}
    {data&&<section className="panel stack section-gap"><h2>Kegiatan khusus pada tanggal ini</h2>
      {data.activities.length?data.activities.map(event=><article className="event-inline" key={event.id}><Link to={'/kegiatan/'+event.id}><strong>{event.title}</strong></Link><p className="preserve">{event.description}</p><PhotoList photos={event.photos}/></article>):<Empty>Belum ada kegiatan khusus.</Empty>}
      {report&&<><h2>Riwayat revisi</h2><Revisions rows={data.revisions}/><h2>Jejak audit laporan</h2><Timeline rows={data.audit}/></>}
    </section>}
  </>
}
