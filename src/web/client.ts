import { useCallback, useEffect, useState } from 'react'
import { todayWib } from '../shared/domain'

export async function api<T>(path: string, method = 'GET', payload?: unknown, key?: string): Promise<T> {
  const headers: Record<string,string> = { Accept:'application/json' }
  if (method !== 'GET') headers['X-DailyOps'] = '1'
  if (payload !== undefined) headers['Content-Type'] = 'application/json'
  if (key) headers['Idempotency-Key'] = key
  const res = await fetch('/api'+path,{method,headers,body:payload===undefined?undefined:JSON.stringify(payload),cache:'no-store'})
    .catch(() => { throw new Error('Koneksi terputus. Isian pada halaman ini masih tersedia.') })
  if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) {
    const data = await res.json().catch(()=>null) as {error?:string;requestId?:string} | null
    throw new Error(data?.error || (res.status===401 || res.redirected ? 'Sesi berakhir. Muat ulang untuk masuk kembali.' : 'Permintaan gagal. Coba lagi.'))
  }
  return res.json()
}
export const errorText = (err: unknown) => err instanceof Error ? err.message : 'Terjadi kesalahan.'
export const wibIso = (value: string) => value ? new Date(value + ':00+07:00').toISOString() : null
export const plusDays = (date: string, days: number) => {
  const value = new Date(date+'T12:00:00Z')
  value.setUTCDate(value.getUTCDate()+days)
  return value.toISOString().slice(0,10)
}
export const rangeQuery = (from: string,to: string) => '?'+new URLSearchParams({from,to})
export const last30 = () => ({from:plusDays(todayWib(),-29),to:todayWib()})
export const photoUrl = (id: string, download = false) => '/api/photos/'+encodeURIComponent(id)+(download?'?download=1':'')

export function useResource<T>(path: string) {
  const [data,setData] = useState<T>()
  const [error,setError] = useState('')
  const [loading,setLoading] = useState(true)
  const [generation,setGeneration] = useState(0)
  const reload = useCallback(()=>setGeneration(n=>n+1),[])
  useEffect(()=>{
    let alive = true
    setLoading(true); setError('')
    api<T>(path).then(result=>{if(alive)setData(result)}).catch(err=>{if(alive)setError(errorText(err))}).finally(()=>{if(alive)setLoading(false)})
    return ()=>{alive=false}
  },[path,generation])
  return {data,setData,error,loading,reload}
}
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href=url; link.download=filename
  document.body.appendChild(link); link.click(); link.remove()
  window.setTimeout(()=>URL.revokeObjectURL(url),10000)
}
