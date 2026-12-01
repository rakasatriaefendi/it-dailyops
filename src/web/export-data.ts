import { complete, type Activity, type Audit, type Item, type Photo, type Profile, type Report, type Revision } from '../shared/domain'
import { api, photoUrl, rangeQuery } from './client'

export type Range={from:string;to:string}
export type Scope='daily'|'events'|'all'
export type ExportData={
  profile:Profile;range:Range;reports:Report[];items:(Item&{report_id:string})[];activities:Activity[]
  photos:(Photo&{item_id:string|null;event_id:string|null})[];revisions:Revision[];audit:Audit[];auditLimit:number
}
export async function exportData(range:Range,scope:Scope,audit:boolean,eventId?:string) {
  const data=await api<ExportData>('/export'+rangeQuery(range.from,range.to)+(audit?'&audit=1':''))
  if(scope==='events'){data.reports=[];data.items=[]}
  if(scope==='daily')data.activities=[]
  if(eventId)data.activities=data.activities.filter(row=>row.id===eventId)
  const itemIds=new Set(data.items.map(row=>row.id)),eventIds=new Set(data.activities.map(row=>row.id)),reportIds=new Set(data.reports.map(row=>row.id))
  data.photos=data.photos.filter(row=>row.item_id?itemIds.has(row.item_id):eventIds.has(row.event_id??''))
  data.revisions=data.revisions.filter(row=>row.entity_type==='item'?itemIds.has(row.entity_id):eventIds.has(row.entity_id))
  const photoIds=new Set(data.photos.map(row=>row.id))
  data.audit=data.audit.filter(row=>reportIds.has(row.entity_id)||itemIds.has(row.entity_id)||eventIds.has(row.entity_id)||photoIds.has(row.entity_id))
  return data
}
export const summary=(data:ExportData)=>({
  reports:data.reports.length, items:data.items.length, submitted:data.items.filter(row=>complete(row.submission)).length,
  issues:data.items.filter(row=>row.inspection==='issue').length, events:data.activities.length, photos:data.photos.length,
})
export type Thumbnails=Map<string,{jpeg:string;width:number;height:number}>
export async function thumbnails(data:ExportData) {
  if(data.photos.length>60)throw new Error('Maksimal 60 foto per berkas. Persempit rentang atau pilih metadata foto saja.')
  const result:Thumbnails=new Map()
  for(const photo of data.photos){
    const response=await fetch(photoUrl(photo.id),{cache:'no-store'})
    if (!response.ok) throw new Error('Dokumentasi '+photo.filename+' tidak dapat diunduh. Coba kembali atau pilih metadata saja.')
    const image=await createImageBitmap(await response.blob())
    try {
      const ratio=Math.min(1,480/Math.max(image.width,image.height))
      const canvas=document.createElement('canvas')
      canvas.width=Math.max(1,Math.round(image.width*ratio));canvas.height=Math.max(1,Math.round(image.height*ratio))
      const cx=canvas.getContext('2d')
      if(!cx)throw new Error('Thumbnail tidak dapat dibuat.')
      cx.fillStyle='white';cx.fillRect(0,0,canvas.width,canvas.height)
      cx.drawImage(image,0,0,canvas.width,canvas.height)
      result.set(photo.id,{jpeg:canvas.toDataURL('image/jpeg',.76),width:canvas.width,height:canvas.height})
    }finally{image.close()}
  }
  return result
}
export function photoRelationships(data:ExportData) {
  const items=new Map(data.items.map(item=>[item.id,item]))
  const reports=new Map(data.reports.map(report=>[report.id,report]))
  const events=new Map(data.activities.map(event=>[event.id,event]))
  return data.photos.map(photo=>{
    const item=photo.item_id?items.get(photo.item_id):undefined
    const report=item?reports.get(item.report_id):undefined
    const event=photo.event_id?events.get(photo.event_id):undefined
    return {photo,date:report?.report_date??event?.activity_date??'',title:item?.title??event?.title??'',id:item?.id??event?.id??''}
  })
}
