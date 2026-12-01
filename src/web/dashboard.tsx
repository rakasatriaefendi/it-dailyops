import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, ClipboardList, Clock3, Download, ListChecks } from 'lucide-react'
import { dateText, reportLabels, timezone, todayWib, type Activity, type Dashboard, type Report } from '../shared/domain'
import { last30, plusDays, rangeQuery, useResource } from './client'
import { Empty, Feedback, PageHeader, ReportCard, Timeline } from './ui'

function shiftMonth(month:string, increment:number) {
  const d = new Date(month+'-01T12:00:00Z')
  d.setUTCMonth(d.getUTCMonth()+increment)
  return d.toISOString().slice(0,7)
}
function Clock() {
  const [clock,setClock] = useState(new Date())
  useEffect(()=>{const timer=setInterval(()=>setClock(new Date()),1000);return()=>clearInterval(timer)},[])
  return <span><Clock3/>{new Intl.DateTimeFormat('id-ID',{timeZone:timezone,timeStyle:'medium'}).format(clock)} WIB</span>
}
export function DashboardPage() {
  const today = todayWib()
  const [month,setMonth] = useState(today.slice(0,7))
  const [selected,setSelected] = useState(today)
  const first = month+'-01', last = plusDays(shiftMonth(month,1)+'-01',-1)
  const {data,error,loading} = useResource<Dashboard>('/dashboard'+rangeQuery(first,last))
  const title = new Intl.DateTimeFormat('id-ID',{month:'long',year:'numeric',timeZone:timezone}).format(new Date(first+'T12:00:00Z'))
  const offset = (new Date(first+'T12:00:00Z').getUTCDay()+6)%7
  const days = Array.from({length:Number(last.slice(8))+offset},(_,i)=>i<offset?null:plusDays(first,i-offset))
  const roll = (dir:number)=>{const next=shiftMonth(month,dir);setMonth(next);setSelected(next+'-01')}
  const progress = data?.total ? Math.round(100*data.submitted/data.total) : 0
  const selectedReport = data?.reports.find(r=>r.report_date===selected)
  const selectedEvents = data?.eventDays.find(r=>r.day===selected)
  return <>
    <PageHeader title="Dashboard" description="Ringkasan operasional harian Divisi IT."><Link className="button" to="/export"><Download/> Export laporan</Link><Link className="button primary" to="/harian"><ClipboardList/> Checklist hari ini</Link></PageHeader>
    <section className="welcome"><div><p>{dateText(today)}</p><h2>{data ? 'Halo, '+data.profile.name.split(' ')[0] : 'Operasional hari ini'}</h2><Clock/></div>
      <div className="welcome-progress"><div><strong>Progres hari ini</strong><b>{progress}%</b></div><progress aria-label="Progres hari ini" max="100" value={progress}/><small>{data?.submitted??0} dari {data?.total??0} rutinitas terkirim</small></div>
    </section>
    <Feedback error={error} loading={loading&&!data}/>
    {data&&<div className="stat-grid">{[
      ['Rutinitas aktif',data.active,ListChecks,'teal'],['Terkirim hari ini',data.submitted,CheckCircle2,'green'],
      ['Menunggu hari ini',data.pending,Clock3,'amber'],['Ada kendala hari ini',data.issues,CircleAlert,'rose'],
    ].map(([label,num,Icon,color])=>{const Glyph=Icon as typeof ListChecks;return <div className="stat panel" key={String(label)}><span className={'icon-box '+color}><Glyph/></span><div><small>{String(label)}</small><strong>{Number(num)}</strong></div></div>})}</div>}
    <div className="dashboard-grid">
      <section className="panel calendar"><div className="section-head"><div><h2>Kalender operasional</h2><p>Pilih tanggal untuk membuka laporan dan kegiatan.</p></div><CalendarDays className="muted"/></div>
        <div className="calendar-nav"><button className="icon-button" aria-label="Bulan sebelumnya" onClick={()=>roll(-1)}><ChevronLeft/></button><strong>{title}</strong><button className="icon-button" aria-label="Bulan berikutnya" onClick={()=>roll(1)}><ChevronRight/></button><button className="button compact" onClick={()=>{setMonth(today.slice(0,7));setSelected(today)}}>Hari ini</button></div>
        <div className="calendar-grid">{['Sen','Sel','Rab','Kam','Jum','Sab','Min'].map(day=><span className="weekday" key={day}>{day}</span>)}
          {days.map((day,i)=>{
            if (!day) return <span key={'blank'+i}/>
            const report = data?.reports.find(r=>r.report_date===day)
            const event = data?.eventDays.some(r=>r.day===day)
            const holiday = data?.holidayDays.find(r=>r.day===day)
            const planned = data?.plannedDays.includes(day) && day<=today
            const label = [dateText(day), report?reportLabels[report.state]:planned?'Tanpa laporan':holiday?.label||'',' Kegiatan khusus'].filter((_,j)=>j!==2||event).filter(Boolean).join(', ')
            return <button className={'calendar-cell '+(day===selected?'selected ':'')+(day===today?'today':'')} key={day} aria-label={label} aria-pressed={day===selected} onClick={()=>setSelected(day)}>
              <span>{Number(day.slice(8))}</span><span className="dots">{(report||planned)&&<i className={report?.state||'missing'}/ >}{event&&<i className="event"/>}</span>
            </button>
          })}
        </div>
        <div className="legend">{[['missing','Tanpa laporan'],...Object.entries(reportLabels),['event','Kegiatan khusus']].map(([id,label])=><span key={id}><i className={id}/>{label}</span>)}</div>
        <div className="calendar-detail"><h3>{dateText(selected)}</h3>
          {selectedReport?<ReportCard report={selectedReport}/>:<Empty>Belum ada laporan pada tanggal ini.</Empty>}
          {!!selectedEvents&&<Link className="button compact" to={'/laporan/'+selected}>{selectedEvents.count} kegiatan khusus</Link>}
          {!selectedReport&&selected<=today&&!selectedEvents&&<Link className="button compact" to={'/laporan/'+selected}>Buka tanggal</Link>}
        </div>
      </section>
      <div className="stack">
        <section className="panel"><div className="section-head"><h2>Aktivitas terbaru</h2><Link to="/riwayat?audit=1">Lihat audit</Link></div><Timeline rows={data?.audit??[]}/></section>
        <section className="panel"><div className="section-head"><h2>Kegiatan khusus</h2><Link to="/kegiatan">Lihat semua</Link></div>
          {data?.recent.length ? <ul className="list">{data.recent.map(event=><li key={event.id}><Link to={'/kegiatan/'+event.id}><strong>{event.title}</strong><small>{dateText(event.activity_date)}</small></Link></li>)}</ul>:<Empty>Belum ada kegiatan khusus.</Empty>}
        </section>
      </div>
    </div>
  </>
}
export function DateRange({range,onChange}:{range:{from:string;to:string};onChange:(range:{from:string;to:string})=>void}) {
  return <div className="field-row"><label>Mulai<input type="date" required value={range.from} onChange={event=>onChange({...range,from:event.target.value})}/></label><label>Sampai<input type="date" required value={range.to} onChange={event=>onChange({...range,to:event.target.value})}/></label></div>
}
export function HistoryPage() {
  const [range,setRange] = useState(last30)
  const [active,setActive] = useState(range)
  const [showAudit,setShowAudit] = useState(new URLSearchParams(location.search).get('audit')==='1')
  const history=useResource<{reports:Report[];events:Activity[]}>('/history'+rangeQuery(active.from,active.to))
  return <>
    <PageHeader title="Riwayat Laporan" description="Buka laporan terdahulu dan telusuri jejak perubahan."><Link className="button" to="/export"><Download/> Export laporan</Link></PageHeader>
    <section className="panel stack"><form className="actions align-end" onSubmit={event=>{event.preventDefault();setActive(range);setShowAudit(false)}}>
      <DateRange range={range} onChange={setRange}/><button className="button primary">Tampilkan</button><button type="button" className="button" onClick={()=>setShowAudit(!showAudit)}>{showAudit?'Sembunyikan audit':'Lihat audit'}</button>
    </form><Feedback loading={history.loading} error={history.error}/>{!showAudit&&history.data&&(history.data.reports.length ?
      history.data.reports.map(report=><ReportCard key={report.id} report={report}/>):<Empty>Belum ada laporan dalam rentang ini.</Empty>)}</section>
    {showAudit&&<AuditHistory/>}
  </>
}
function AuditHistory() {
  const [before,setBefore] = useState(Number.MAX_SAFE_INTEGER)
  const portion = useResource<import('../shared/domain').Audit[]>('/audit?before='+before)
  return <section className="panel section-gap"><h2>Jejak audit akun</h2><Feedback loading={portion.loading} error={portion.error}/><Timeline rows={portion.data??[]}/>
    <div className="actions">{before!==Number.MAX_SAFE_INTEGER&&<button className="button" onClick={()=>setBefore(Number.MAX_SAFE_INTEGER)}>Terbaru</button>}
    {portion.data?.length===100&&<button className="button" onClick={()=>setBefore(portion.data!.at(-1)!.id)}>Lihat lebih lama</button>}</div></section>
}
