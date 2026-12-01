import { AlertCircle, CalendarDays, Check, Download, LoaderCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { dateText, reportLabels, reportTitle, timeText, type Audit, type Photo, type Report, type Revision } from '../shared/domain'
import { photoUrl } from './client'

export function PageHeader({title,description,children}:{title:string;description?:string;children?:ReactNode}) {
  return <header className="page-head"><div><h1>{title}</h1>{description&&<p>{description}</p>}</div>{children&&<div className="actions">{children}</div>}</header>
}
export function Feedback({error,success,loading}:{error?:string;success?:string;loading?:boolean}) {
  return <>{error&&<div className="notice error" role="alert"><AlertCircle/>{error}</div>}{success&&<div className="notice success" role="status"><Check/>{success}</div>}
    {loading&&<div className="notice" role="status"><LoaderCircle className="spin"/> Memuat data…</div>}</>
}
export const Empty = ({children}:{children:ReactNode})=><p className="empty">{children}</p>
export const Status = ({value}:{value:Report['state']})=><span className={'badge '+value}>{reportLabels[value]}</span>
export function ReportCard({report}:{report:Report}) {
  return <Link className="report-card" to={'/laporan/'+report.report_date}><span className="icon-box"><CalendarDays/></span><span className="grow"><strong>{reportTitle(report)}</strong><small>{dateText(report.report_date)} · v{report.version}</small></span><Status value={report.state}/></Link>
}
export function PhotoList({photos,remove}:{photos:Photo[];remove?:(id:string)=>void}) {
  if (!photos.length) return null
  return <ul className="photo-list">{photos.map(photo=><li key={photo.id}>
    <a href={photoUrl(photo.id)} target="_blank" rel="noreferrer"><img loading="lazy" src={photoUrl(photo.id)} alt={'Dokumentasi '+photo.filename}/></a>
    <div><a className="button compact" href={photoUrl(photo.id,true)} aria-label={'Unduh '+photo.filename}><Download/> Unduh</a>
    {remove&&photo.state==='staged'&&<button className="button compact danger" onClick={()=>remove(photo.id)} type="button">Hapus</button>}</div>
    <small title={photo.filename}>{timeText(photo.uploaded_at)}</small>
  </li>)}</ul>
}
export const actionLabel:Record<string,string> = {
  login:'Sesi dibuka', report_created:'Laporan dibuat', draft_saved:'Draf disimpan', routine_submitted:'Rutinitas dikirim',
  batch_submitted:'Pengiriman sekaligus',submission_recorded:'Pengiriman tercatat', photo_uploaded:'Dokumentasi diunggah',
  report_finalized:'Laporan difinalisasi', revision_requested:'Revisi diminta', revision_completed:'Revisi disimpan',
  template_created:'Master dibuat', template_updated:'Master diperbarui', template_deactivated:'Master dinonaktifkan',
  activity_created:'Kegiatan khusus dicatat', export_generated:'Laporan diekspor', backup_generated:'Backup dibuat',
  one_time_created:'Rutinitas tambahan dicatat', profile_updated:'Profil diperbarui', settings_updated:'Pengaturan diperbarui',
  holiday_updated:'Hari libur diatur',holiday_removed:'Hari libur dihapus',legacy_imported:'Data V1 dimigrasikan',
}
export function Timeline({rows}:{rows:Audit[]}) {
  return rows.length ? <ol className="timeline">{rows.map(row=><li key={row.id}><strong>{actionLabel[row.action]||row.action}</strong><small>{timeText(row.created_at)} · {row.actor}</small>{row.reason&&<span>{row.reason}</span>}</li>)}</ol> : <Empty>Belum ada aktivitas tercatat.</Empty>
}
const revisionFields:Record<string,string>={inspection:'Hasil',checked_at:'Diperiksa',notes:'Catatan',evidence_note:'Alasan foto',title:'Judul',description:'Uraian',activity_date:'Tanggal',partners:'Mitra',status:'Status',completed_at:'Selesai'}
export function Revisions({rows}:{rows:Revision[]}) {
  return rows.length ? <div className="stack">{rows.map(row=>{
    const before = JSON.parse(row.before_json) as Record<string,unknown>, after = JSON.parse(row.after_json) as Record<string,unknown>
    const changed = Object.keys(revisionFields).filter(key=>JSON.stringify(before[key])!==JSON.stringify(after[key]))
    const shown = (key:string,value:unknown)=>value == null || value === '' ? 'Tidak tercatat' : key.endsWith('_at')&&typeof value==='string' ? timeText(value) : String(value)
    return <details className="revision" key={row.id}><summary>Revisi {row.version} · {timeText(row.revised_at)}</summary>
      <p>{row.reason} <small>· {row.owner}</small></p><div className="table-wrap"><table><thead><tr><th>Kolom</th><th>Sebelumnya</th><th>Perubahan</th></tr></thead><tbody>{changed.map(key=><tr key={key}><th>{revisionFields[key]}</th><td>{shown(key,before[key])}</td><td>{shown(key,after[key])}</td></tr>)}</tbody></table></div>
    </details>
  })}</div> : <Empty>Belum ada revisi.</Empty>
}
