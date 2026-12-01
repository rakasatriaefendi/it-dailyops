import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { Download, FileSpreadsheet, FileText } from 'lucide-react'
import { todayWib } from '../shared/domain'
import { api, downloadBlob, errorText, plusDays } from './client'
import { DateRange } from './dashboard'
import { exportData, thumbnails, type Range, type Scope } from './export-data'
import { Feedback, PageHeader } from './ui'

const basename=(range:Range)=>'dailyops-bhcc_'+range.from+(range.to===range.from?'':'_'+range.to)
export async function backupRange(range:Range) {
  const data=await exportData(range,'all',true)
  await api('/backup/audit','POST')
  downloadBlob(new Blob([JSON.stringify({format:'dailyops-account-v2',exported_at:new Date().toISOString(),...data},null,2)],{type:'application/json'}),basename(range)+'_backup.json')
}
export function ExportPage() {
  const [params]=useSearchParams()
  const current=todayWib()
  const [range,setRange]=useState({from:params.get('from')??current,to:params.get('to')??current})
  const [scope,setScope]=useState<Scope>(params.get('scope')==='events'?'events':'all')
  const [eventId,setEventId]=useState(params.get('event')??'')
  const [documents,setDocuments]=useState<'embed'|'metadata'|'none'>('metadata')
  const [audit,setAudit]=useState(false)
  const [loading,setLoading]=useState(false),[error,setError]=useState(''),[done,setDone]=useState('')
  const change=(dates:Range)=>{setRange(dates);setEventId('')}
  const preset=(mode:'day'|'week'|'month')=>{
    const mask=(new Date(current+'T12:00:00Z').getUTCDay()+6)%7
    change({from:mode==='day'?current:mode==='week'?plusDays(current,-mask):current.slice(0,7)+'-01',to:current})
  }
  const generate=async (format:'pdf'|'xlsx')=>{
    if(!range.from||!range.to||range.from>range.to){setError('Pilih rentang tanggal yang valid.');return}
    setError('');setDone('');setLoading(true)
    try{
      const data=await exportData(range,scope,audit,eventId||undefined)
      if(!data.reports.length&&!data.activities.length)throw new Error('Belum ada laporan atau kegiatan untuk pilihan ini.')
      const images=documents==='embed'?await thumbnails(data):new Map()
      const blob=format==='pdf'
        ?(await import('./export-pdf')).makePdf(data,images,documents!=='none',audit)
        :await (await import('./export-xlsx')).makeXlsx(data,images,documents!=='none',audit)
      await api('/export/audit','POST',{...range,format,scope})
      downloadBlob(blob,basename(range)+'.'+format)
      setDone('Berkas '+format.toUpperCase()+' siap diunduh.'+(audit&&data.audit.length===data.auditLimit?' Audit mencapai batas 5.000 baris. Persempit rentang untuk bagian lainnya.':''))
    }catch(err){setError(errorText(err))}
    finally{setLoading(false)}
  }
  return <><PageHeader title="Export Laporan" description="Unduh laporan PDF atau workbook Excel dari data yang tersimpan."/>
    <Feedback error={error} success={done}/>{loading&&<p className="notice" role="status">Menyiapkan dokumen…</p>}
    <section className="panel stack narrow">
      <div className="section-head"><h2>Rentang laporan</h2><Download className="muted"/></div>
      <div className="actions"><button className="button compact" onClick={()=>preset('day')}>Hari ini</button><button className="button compact" onClick={()=>preset('week')}>Minggu ini</button><button className="button compact" onClick={()=>preset('month')}>Bulan ini</button></div>
      <DateRange range={range} onChange={change}/>
      <label>Isi laporan<select value={scope} onChange={event=>{setScope(event.target.value as Scope);setEventId('')}}>
        <option value="all">Rutinitas dan kegiatan khusus</option><option value="daily">Rutinitas harian</option><option value="events">Kegiatan khusus</option>
      </select></label>
      {eventId&&<p className="muted">Hanya kegiatan yang dipilih dari halaman detail.</p>}
      <label>Dokumentasi<select value={documents} onChange={e=>setDocuments(e.target.value as typeof documents)}>
        <option value="metadata">Metadata foto</option><option value="embed">Sertakan thumbnail foto</option><option value="none">Tanpa dokumentasi</option>
      </select></label>
      <label className="check"><input type="checkbox" checked={audit} onChange={event=>setAudit(event.target.checked)}/> Sertakan audit dan revisi</label>
      <p className="muted">Maksimal 93 hari dan 60 thumbnail per berkas. Gunakan rentang lebih pendek untuk dokumentasi yang lebih banyak.</p>
      <div className="actions"><button className="button primary" disabled={loading} onClick={()=>void generate('pdf')}><FileText/> Unduh PDF</button>
        <button className="button" disabled={loading} onClick={()=>void generate('xlsx')}><FileSpreadsheet/> Unduh Excel</button></div>
    </section>
  </>
}
