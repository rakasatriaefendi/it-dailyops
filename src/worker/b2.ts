import { ObjectStoreError, type ObjectInfo, type ObjectStore } from './object-store'
import { canonicalQuery, s3Encode, signS3 } from './s3-signing'

export interface B2Settings {
  STORAGE_PROVIDER?: string
  S3_ENDPOINT?: string
  S3_REGION?: string
  S3_BUCKET?: string
  S3_ACCESS_KEY_ID?: string
  S3_SECRET_ACCESS_KEY?: string
}

function invalidResponse(): never { throw new ObjectStoreError('Unexpected B2 object response') }
function xmlValue(xml: string, tag: string) {
  const value = new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>').exec(xml)?.[1]
  return value?.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi, (entity, code: string) => {
    if (code[0] !== '#') return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[code] ?? entity
    const point = code[1] === 'x' ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1))
    return point <= 0x10ffff ? String.fromCodePoint(point) : invalidResponse()
  })
}
function required(xml: string, tag: string) {
  return xmlValue(xml, tag) || invalidResponse()
}
function xmlParts(xml: string, tag: string) {
  return Array.from(xml.matchAll(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>', 'g')), match => match[1])
}
function checkList(xml: string, root: string) {
  if (!new RegExp('<' + root + '(?: |>)').test(xml) || !xml.includes('</' + root + '>')) invalidResponse()
  const truncated = required(xml, 'IsTruncated')
  if (truncated !== 'true' && truncated !== 'false') invalidResponse()
  return truncated === 'true'
}
function sizeOf(raw: string | null) {
  if (raw === null || !/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) invalidResponse()
  return Number(raw)
}
function meta(response: Response): ObjectInfo {
  return { size: sizeOf(response.headers.get('Content-Length')), sha256: response.headers.get('x-amz-meta-sha256') ?? undefined }
}
function decoded(value: string, xml: string) {
  if (xmlValue(xml, 'EncodingType') !== 'url') return value
  try { return decodeURIComponent(value) } catch { return invalidResponse() }
}
function versionCursor(cursor: string | undefined): { 'key-marker'?: string; 'version-id-marker'?: string } {
  if (cursor === undefined) return {}
  let values: unknown
  try { values = JSON.parse(cursor) } catch { return invalidResponse() }
  if (!Array.isArray(values) || values.length !== 2 || typeof values[0] !== 'string' || !values[0]
    || (values[1] !== null && (typeof values[1] !== 'string' || !values[1]))) invalidResponse()
  return { 'key-marker': values[0], ...(values[1] === null ? {} : { 'version-id-marker': values[1] }) }
}

export function b2Storage(settings: B2Settings, transport: (request: Request) => Promise<Response> = request => fetch(request)): ObjectStore {
  const { STORAGE_PROVIDER, S3_ENDPOINT, S3_REGION: region, S3_BUCKET: bucket,
    S3_ACCESS_KEY_ID: accessKey, S3_SECRET_ACCESS_KEY: secretKey } = settings
  const host = 's3.' + region + '.backblazeb2.com'
  if (STORAGE_PROVIDER !== 'b2' || !region || !/^[a-z0-9-]+$/.test(region) ||
    (S3_ENDPOINT !== 'https://' + host && S3_ENDPOINT !== 'https://' + host + '/') ||
    !bucket || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) ||
    !accessKey || !/^[a-zA-Z0-9]+$/.test(accessKey) || !secretKey || /\s/.test(secretKey)) {
    throw new ObjectStoreError('B2 storage is not configured')
  }
  const scope = { host, region, accessKey, secretKey }
  async function send(method: string, key?: string, parameters: Record<string, string> = {},
    upload?: { bytes: Uint8Array<ArrayBuffer>; mime: string; sha256: string }) {
    const segments = key?.split('/')
    if (segments?.some(segment => !segment || segment === '.' || segment === '..')) throw new ObjectStoreError('Invalid object key')
    const path = '/' + bucket + '/' + (segments?.map(s3Encode).join('/') ?? '')
    const query = canonicalQuery(parameters)
    const headers = await signS3({
      method, path, query, ...scope, date: new Date(), payloadHash: upload?.sha256,
      headers: upload && { 'content-type': upload.mime, 'x-amz-meta-sha256': upload.sha256 },
    })
    let response: Response
    try {
      response = await transport(new Request('https://' + host + path + (query ? '?' + query : ''), {
        method, headers, body: upload?.bytes, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000),
      }))
    } catch { throw new ObjectStoreError('B2 storage request failed', method === 'PUT') }
    if (response.ok) return response
    if (response.status === 404 && (method === 'GET' || method === 'HEAD') && key !== undefined) {
      await response.body?.cancel()
      return null
    }
    await response.body?.cancel()
    throw new ObjectStoreError('B2 storage rejected the request', method === 'PUT' && (response.status >= 500 || response.status === 408))
  }

  return {
    provider: 'b2',
    async put(key, bytes, mime, sha256) {
      const response = await send('PUT', key, {}, { bytes, mime, sha256 })
      await response?.body?.cancel()
    },
    async get(key) {
      const response = await send('GET', key)
      if (!response) return null
      if (!response.body) invalidResponse()
      return { ...meta(response), body: response.body }
    },
    async head(key) {
      const response = await send('HEAD', key)
      return response && meta(response)
    },
    async remove(key) {
      // An unversioned DELETE adds a marker. Check visibility first so retries don't add extra markers.
      if (await this.head(key)) {
        const response = await send('DELETE', key)
        await response?.body?.cancel()
      }
    },
    async list(limit, cursor) {
      const response = await send('GET', undefined, {
        'list-type': '2', 'max-keys': String(limit), 'encoding-type': 'url',
        ...(cursor === undefined ? {} : { 'continuation-token': cursor }),
      })
      const xml = await response!.text()
      const truncated = checkList(xml, 'ListBucketResult')
      const next = truncated ? required(xml, 'NextContinuationToken') : null
      if (next !== null && next === cursor) invalidResponse()
      return {
        objects: xmlParts(xml, 'Contents').map(entry => ({
          key: decoded(required(entry, 'Key'), xml), size: sizeOf(required(entry, 'Size')),
        })),
        cursor: next,
      }
    },
    async listVersions(limit, cursor, prefix) {
      const markers = versionCursor(cursor)
      const response = await send('GET', undefined, {
        versions: '', 'max-keys': String(limit), 'encoding-type': 'url',
        ...(prefix === undefined ? {} : { prefix }),
        ...(markers['key-marker'] === undefined ? {} : { 'key-marker': markers['key-marker'] }),
        ...(markers['version-id-marker'] === undefined ? {} : { 'version-id-marker': markers['version-id-marker'] }),
      })
      const xml = await response!.text()
      const truncated = checkList(xml, 'ListVersionsResult')
      const next = truncated
        ? JSON.stringify([decoded(required(xml, 'NextKeyMarker'), xml), xmlValue(xml, 'NextVersionIdMarker') || null])
        : null
      if (next !== null && next === cursor) invalidResponse()
      const entries = (tag: string, deleteMarker: boolean) => xmlParts(xml, tag).map(entry => {
        const latest = required(entry, 'IsLatest')
        if (latest !== 'true' && latest !== 'false') invalidResponse()
        return { key: decoded(required(entry, 'Key'), xml), latest: latest === 'true', deleteMarker,
          size: deleteMarker ? 0 : sizeOf(required(entry, 'Size')) }
      })
      return { objects: [...entries('Version', false), ...entries('DeleteMarker', true)], cursor: next }
    },
  }
}
