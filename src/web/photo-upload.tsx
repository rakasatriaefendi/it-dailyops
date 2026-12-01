import { useEffect, useRef, useState } from 'react'
import { Camera, ImagePlus } from 'lucide-react'
import { api, errorText } from './client'
import { Feedback } from './ui'
import type { Photo, Settings } from '../shared/domain'

type Pending = { id:string; original:string; blob:Blob; url:string; progress:number; error:string; sending:boolean }
async function compress(file:File) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name))
    throw new Error('Gunakan JPG, PNG atau WebP. Untuk HEIC, pilih format kamera kompatibel atau konversi ke JPEG.')
  let image:ImageBitmap
  try { image=await createImageBitmap(file) } catch { throw new Error('Foto tidak dapat dibuka.') }
  try {
    const scale = Math.min(1,1600/Math.max(image.width,image.height))
    const canvas = document.createElement('canvas')
    canvas.width=Math.max(1,Math.round(image.width*scale))
    canvas.height=Math.max(1,Math.round(image.height*scale))
    const context = canvas.getContext('2d')
    if(!context) throw new Error('Browser tidak dapat memproses foto.')
    context.fillStyle='#fff'; context.fillRect(0,0,canvas.width,canvas.height)
    context.drawImage(image,0,0,canvas.width,canvas.height)
    const encode = (quality:number)=>new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Kompresi foto gagal.')),'image/jpeg',quality))
    let blob = await encode(.84)
    for (const quality of [.73,.62,.52]) {
      if (blob.size<=350000) break
      blob=await encode(quality)
    }
    return blob
  } finally {image.close()}
}
function send(kind:string,target:string,pending:Pending,onProgress:(p:number)=>void) {
  return new Promise<Photo>((resolve,reject)=>{
    const request=new XMLHttpRequest()
    request.open('POST','/api/photos/'+kind+'/'+encodeURIComponent(target)+'?'+new URLSearchParams({filename:pending.original}))
    request.timeout=65000
    request.setRequestHeader('Content-Type',pending.blob.type)
    request.setRequestHeader('X-DailyOps','1')
    request.setRequestHeader('Idempotency-Key',pending.id)
    request.upload.onprogress=event=>{if(event.lengthComputable)onProgress(Math.round(event.loaded/event.total*100))}
    request.onerror=request.ontimeout=()=>reject(new Error('Koneksi terputus. Coba unggah kembali.'))
    request.onload=()=>{
      let result
      try {result=JSON.parse(request.responseText)} catch {reject(new Error('Sesi atau koneksi tidak tersedia.'));return}
      if(request.status>=200&&request.status<300)resolve(result as Photo)
      else reject(new Error(result.error||'Unggahan gagal.'))
    }
    request.send(pending.blob)
  })
}
export function PhotoUpload({kind,id,current,onUploaded}:{kind:'item'|'event';id:string;current:number;onUploaded:(photo:Photo)=>void}) {
  const [pending,setPending]=useState<Pending[]>([])
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const urls=useRef(new Set<string>())
  useEffect(()=>{const active=urls.current;return()=>{for(const url of active)URL.revokeObjectURL(url)}},[])
  const update=(id:string,changes:Partial<Pending>)=>setPending(rows=>rows.map(row=>row.id===id?{...row,...changes}:row))
  const remove=(row:Pending)=>{URL.revokeObjectURL(row.url);urls.current.delete(row.url);setPending(rows=>rows.filter(p=>p.id!==row.id))}
  const upload=async (row:Pending)=>{
    update(row.id,{sending:true,error:'',progress:0})
    try {onUploaded(await send(kind,id,row,progress=>update(row.id,{progress})));remove(row)}
    catch(err){update(row.id,{sending:false,error:errorText(err)})}
  }
  const choose=async (files:File[])=>{
    if(!files.length)return
    setBusy(true);setError('')
    try {
      const {storage}=await api<{storage:Settings}>('/settings')
      const allowed=Math.max(0,storage.max_photos-current-pending.length)
      if(files.length>allowed)setError('Batas dokumentasi '+storage.max_photos+' foto. Foto di luar batas dilewati.')
      for(const file of files.slice(0,allowed)){
        try{
          if(file.size>storage.max_image_bytes)throw new Error('Ukuran foto asli melebihi batas.')
          const blob=await compress(file)
          const url=URL.createObjectURL(blob);urls.current.add(url)
          const row={id:crypto.randomUUID(),original:file.name,blob,url,progress:0,error:'',sending:true}
          setPending(list=>[...list,row])
          await upload(row)
        }catch(err){setError(errorText(err))}
      }
    }catch(err){setError(errorText(err))}
    finally{setBusy(false)}
  }
  return <div className="upload">
    <div className="actions"><label className="button file-button"><Camera/> Kamera<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={busy} onChange={event=>{void choose(Array.from(event.target.files??[]));event.target.value=''}}/></label>
      <label className="button file-button"><ImagePlus/> Galeri<input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={event=>{void choose(Array.from(event.target.files??[]));event.target.value=''}}/></label></div>
    <Feedback error={error}/>{busy&&<small role="status">Memproses dokumentasi…</small>}
    {!!pending.length&&<ul className="photo-list">{pending.map(row=><li key={row.id}><img src={row.url} alt={'Pratinjau '+row.original}/>
      {row.sending?<><progress max="100" value={row.progress}/><small>{row.progress===100?'Menunggu konfirmasi…':row.progress+'%'}</small></>:<>
        <small role="alert">{row.error}</small><div className="actions"><button type="button" className="button compact" onClick={()=>void upload(row)}>Coba lagi</button><button type="button" className="button compact" onClick={()=>remove(row)}>Buang</button></div></>}
    </li>)}</ul>}
  </div>
}
