import { makeApp } from './app'
import { fail } from './support'

export default makeApp(async c => {
  const url = new URL(c.req.url)
  if (url.protocol !== 'http:' || !['127.0.0.1','localhost','[::1]'].includes(url.hostname) || c.req.header('CF-Ray')?.includes('-'))
    fail(403,'Mode lokal memerlukan alamat loopback.')
  return {actor:c.env.LOCAL_EMAIL ?? 'operator@example.test',admin:true,defaultName:'Raka Satria Efendi'}
})
