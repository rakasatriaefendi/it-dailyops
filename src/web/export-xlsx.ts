import ExcelJS from 'exceljs'
import { inspectionLabels, reportLabels, submissionLabels, timeText } from '../shared/domain'
import { actionLabel } from './ui'
import { photoRelationships, summary, type ExportData, type Thumbnails } from './export-data'

export async function makeXlsx(data:ExportData,thumbs:Thumbnails,documentation:boolean,audit:boolean) {
  const workbook=new ExcelJS.Workbook()
  workbook.creator=data.profile.organization
  const sheet=(name:string,headers:string[],widths:number[],rows:(string|number)[][])=>{
    const ws=workbook.addWorksheet(name,{views:[{state:'frozen',ySplit:1}]})
    ws.columns=headers.map((header,i)=>({header,width:widths[i]}))
    // ExcelJS writes typed strings, including leading formula characters, as text cells.
    ws.addRows(rows)
    ws.autoFilter={from:{row:1,column:1},to:{row:Math.max(1,ws.rowCount),column:headers.length}}
    ws.getRow(1).height=27
    ws.getRow(1).eachCell(cell=>{cell.font={bold:true,color:{argb:'FFFFFFFF'}};cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF086853'}}})
    for(let i=2;i<=ws.rowCount;i++){
      const row=ws.getRow(i)
      for(let j=1;j<=headers.length;j++){
        const cell=row.getCell(j); cell.alignment={vertical:'top',wrapText:true}
        if(i%2===0)cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFEEF6F2'}}
      }
    }
    return ws
  }
  const s=summary(data)
  const reports=new Map(data.reports.map(row=>[row.id,row]))
  const sums=sheet('Summary',['Indikator','Nilai'],[30,40],[['Dari',data.range.from],['Sampai',data.range.to],['Laporan',s.reports],['Rutinitas',s.items],['Terkirim',s.submitted],['Kendala',s.issues],['Kegiatan',s.events],['Foto',s.photos],['Persentase terkirim',s.items?s.submitted/s.items:0]])
  sums.getCell('B10').value={formula:'IFERROR(B6/B5,0)',result:s.items?s.submitted/s.items:0}
  sums.getCell('B10').numFmt='0.0%'
  sheet('Daily Routine',['Tanggal','ID laporan','ID rutinitas','Petugas','Rutinitas','Lokasi','Hasil','Status pengiriman','Diperiksa WIB','Dikirim WIB','Catatan','Alasan foto','Status laporan','Dibuat WIB','Diperbarui WIB','Finalisasi WIB','Versi'],
    [14,35,42,24,45,24,20,19,29,29,47,41,20,29,29,29,10],data.items.map(item=>{
      const report=reports.get(item.report_id)
      return [report?.report_date??'',item.report_id,item.id,report?.name??'',item.title,item.location,inspectionLabels[item.inspection],submissionLabels[item.submission],
        timeText(item.checked_at),timeText(item.submitted_at),item.notes,item.evidence_note,report?reportLabels[report.state]:'',timeText(report?.created_at),timeText(report?.updated_at),timeText(report?.finalized_at),report?.version??1]
    }))
  const relationships=documentation?photoRelationships(data):[]
  const images=sheet('Documentation',['Tanggal','ID terkait','Rutinitas atau kegiatan','Nama berkas','Waktu unggah WIB','Ukuran (byte)','Pratinjau'],
    [14,42,46,70,30,15,24],relationships.map(row=>[row.date,row.id,row.title,row.photo.filename,timeText(row.photo.uploaded_at),row.photo.bytes,'']))
  relationships.forEach((row,i)=>{
    const thumbnail=thumbs.get(row.photo.id)
    if(!thumbnail)return
    const ratio=Math.min(135/thumbnail.width,95/thumbnail.height)
    const id=workbook.addImage({base64:thumbnail.jpeg,extension:'jpeg'})
    images.getRow(i+2).height=78
    images.addImage(id,{tl:{col:6,row:i+1},ext:{width:thumbnail.width*ratio,height:thumbnail.height*ratio}})
  })
  sheet('Special Activities',['Tanggal','Judul','Mitra','Uraian','Status','Selesai WIB','Dicatat WIB','ID'],[14,46,26,85,23,29,29,38],
    data.activities.map(event=>[event.activity_date,event.title,event.partners,event.description,event.status,timeText(event.completed_at),timeText(event.created_at),event.id]))
  sheet('Audit History',['Waktu WIB','Tindakan','Pelaku','Entitas','ID','Alasan','Sebelum','Sesudah'],[29,25,32,15,41,52,60,60],audit?[
    ...data.audit.map(row=>[timeText(row.created_at),actionLabel[row.action]||row.action,row.actor,row.entity_type,row.entity_id,row.reason??'','','']),
    ...data.revisions.map(row=>[timeText(row.revised_at),'Revisi v'+row.version,row.owner,row.entity_type,row.entity_id,row.reason,row.before_json,row.after_json]),
  ]:[])
  sheet('Profile',['Kolom','Nilai'],[20,50],[['Nama',data.profile.name],['Divisi',data.profile.department],['Instansi',data.profile.organization],['Akun',data.profile.id],['Zona waktu','Asia/Jakarta']])
  const buffer=await workbook.xlsx.writeBuffer()
  return new Blob([new Uint8Array(buffer as ArrayBuffer)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
}
