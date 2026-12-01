import { readFile, writeFile } from 'node:fs/promises'
import { b2Storage } from '../src/worker/b2'
import { hash } from '../src/worker/s3-signing'

async function main() {
  const [operation,key,file,mime] = process.argv.slice(2)
  if (!['get','put-new'].includes(operation) || !key || !file) throw new Error('Invalid photo operation.')
  const {STORAGE_PROVIDER,S3_ENDPOINT,S3_REGION,S3_BUCKET,S3_ACCESS_KEY_ID,S3_SECRET_ACCESS_KEY} = process.env
  const store = b2Storage({STORAGE_PROVIDER,S3_ENDPOINT,S3_REGION,S3_BUCKET,S3_ACCESS_KEY_ID,S3_SECRET_ACCESS_KEY})
  if (operation === 'get') {
    const object = await store.get(key)
    if (!object) { process.exitCode = 3; return }
    await writeFile(file,new Uint8Array(await new Response(object.body).arrayBuffer()))
    return
  }
  if (!mime || !store.listVersions) throw new Error('Missing photo type or version support.')
  if (await store.head(key)) throw new Error('A current object already exists. Verify its checksum before reuse.')
  let cursor: string | null = null
  do {
    const page = await store.listVersions(200,cursor ?? undefined,key)
    if (page.objects.some(version=>version.key===key)) throw new Error('This name has retained B2 versions. Review them before uploading.')
    cursor = page.cursor
  } while (cursor)
  const bytes = await readFile(file)
  await store.put(key,bytes,mime,await hash(bytes))
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'B2 photo operation failed.')
  process.exitCode = 1
})
