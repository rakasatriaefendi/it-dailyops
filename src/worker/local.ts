import { makeApp } from './app'
import { fail } from './support'
import { ObjectStoreError, r2Storage } from './object-store'
import type { PhotoStorage } from './photos'

export const localPhotoStorage: PhotoStorage = env => {
  if (!env.PHOTOS) throw new ObjectStoreError('Local R2 storage is not configured')
  return r2Storage(env.PHOTOS)
}

export default makeApp(async c => {
  const url = new URL(c.req.url)
  if (url.protocol !== 'http:' || !['127.0.0.1','localhost','[::1]'].includes(url.hostname) || c.req.header('CF-Ray')?.includes('-'))
    fail(403,'Mode lokal memerlukan alamat loopback.')
  return {actor:c.env.LOCAL_EMAIL ?? 'operator@example.test',admin:true,defaultName:'Raka Satria Efendi'}
},localPhotoStorage)
