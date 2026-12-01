import { jsPDF } from 'jspdf'
import { autoTable } from 'jspdf-autotable'
import { inspectionLabels, reportLabels, reportTitle, submissionLabels, timeText } from '../shared/domain'
import { actionLabel } from './ui'
import { photoRelationships, summary, type ExportData, type Thumbnails } from './export-data'

export function makePdf(data:ExportData,thumbs:Thumbnails,documentation:boolean,audit:boolean) {
  const pdf=new jsPDF({unit:'mm',format:'a4'})
  const width=pdf.internal.pageSize.getWidth(),height=pdf.internal.pageSize.getHeight()
  let y=20
  const finish=(needed:number)=>{if(y+needed>height-22){pdf.addPage();y=20}}
  const table=(head:string[],rows:(string|number)[][],widths:number[]=[]):void=>{
    finish(25)
    autoTable(pdf,{head:[head],body:rows,startY:y,margin:{top:20,bottom:20,left:15,right:15},
      styles:{fontSize:8.5,cellPadding:2.2,overflow:'linebreak',valign:'top'},headStyles:{fillColor:[5,101,83]},
      columnStyles:Object.fromEntries(widths.map((cellWidth,index)=>[index,{cellWidth}]))})
    y=(pdf as jsPDF&{lastAutoTable:{finalY:number}}).lastAutoTable.finalY+8
  }
  const paragraph=(text:string,size=10,bold=false)=>{
    pdf.setFont('helvetica',bold?'bold':'normal');pdf.setFontSize(size)
    const lines=pdf.splitTextToSize(text,width-30) as string[]
    for(const line of lines){finish(size/2);pdf.text(line,15,y);y+=size/2}
    y+=3
  }
  const s=summary(data)
  pdf.setTextColor(5,101,83)
  paragraph(data.profile.organization,17,true)
  pdf.setTextColor(34,46,42)
  paragraph(data.profile.department+' | IT DailyOps',11,true)
  paragraph('Laporan operasional  '+data.range.from+' s.d. '+data.range.to,16,true)
  paragraph('Petugas: '+data.profile.name+' | '+data.profile.id)
  table(['Laporan','Rutinitas','Terkirim','Kendala','Kegiatan','Foto'],[[s.reports,s.items,s.submitted,s.issues,s.events,s.photos]])
  for(const report of data.reports){
    finish(45)
    paragraph(reportTitle(report),12,true)
    paragraph(report.name+' | '+report.department+' | '+reportLabels[report.state]+' | Versi '+report.version)
    paragraph('Dibuat: '+timeText(report.created_at)+'\nDiperbarui: '+timeText(report.updated_at)+'\nFinalisasi: '+timeText(report.finalized_at)+(report.finalized_by?' | '+report.finalized_by+' | v'+report.final_version:''))
    table(['Rutinitas / Lokasi','Hasil / Pengiriman','Diperiksa / Dikirim','Catatan'],
      data.items.filter(item=>item.report_id===report.id).map(item=>[
        item.title+'\n'+item.location,inspectionLabels[item.inspection]+'\n'+submissionLabels[item.submission],
        timeText(item.checked_at)+'\n'+timeText(item.submitted_at),[item.notes,item.evidence_note].filter(Boolean).join('\n'),
      ]),[53,30,43,54])
  }
  if(data.activities.length){
    paragraph('Kegiatan khusus',13,true)
    table(['Tanggal','Kegiatan / Mitra','Status / Selesai','Uraian'],
      data.activities.map(event=>[event.activity_date,event.title+'\n'+event.partners,event.status+'\n'+timeText(event.completed_at),event.description]),[24,47,33,76])
  }
  if(documentation&&data.photos.length){
    paragraph('Dokumentasi',13,true)
    table(['Tanggal','Rutinitas atau kegiatan','File / Waktu unggah'],photoRelationships(data).map(row=>[
      row.date,row.title,row.photo.filename+'\n'+timeText(row.photo.uploaded_at),
    ]),[25,65,90])
    for(const {photo,date,title} of photoRelationships(data)){
      const image=thumbs.get(photo.id)
      if(!image)continue
      const scale=Math.min(120/image.width,78/image.height)
      const w=image.width*scale,h=image.height*scale
      finish(h+36);paragraph(date+' | '+title,10,true)
      pdf.addImage(image.jpeg,'JPEG',15,y,w,h);y+=h+6
      paragraph(photo.filename+' | '+timeText(photo.uploaded_at),8)
    }
  }
  if(audit&&(data.audit.length||data.revisions.length)){
    paragraph('Audit dan revisi',13,true)
    table(['Waktu','Tindakan','Pelaku','Alasan'],
      data.audit.map(row=>[timeText(row.created_at),actionLabel[row.action]||row.action,row.actor,row.reason??'']))
    if(data.revisions.length)table(['Waktu','Entitas','Versi','Alasan'],data.revisions.map(row=>[timeText(row.revised_at),row.entity_type,row.version,row.reason]))
  }
  finish(42)
  paragraph('Tanda tangan',12,true)
  pdf.text('Petugas IT',15,y)
  pdf.text('Pemeriksa',115,y)
  pdf.setDrawColor(130,150,143);pdf.line(15,y+22,82,y+22);pdf.line(115,y+22,182,y+22)
  const count=pdf.getNumberOfPages()
  for(let page=1;page<=count;page++){
    pdf.setPage(page);pdf.setTextColor(92,110,103);pdf.setFontSize(8);pdf.setFont('helvetica','normal')
    pdf.text('Penggunaan internal | IT DailyOps',15,height-10)
    pdf.text(page+' / '+count,width-15,height-10,{align:'right'})
  }
  return pdf.output('blob')
}
