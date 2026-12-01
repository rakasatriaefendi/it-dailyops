const encoder = new TextEncoder()
const hex = (value: ArrayBuffer) => Array.from(new Uint8Array(value), byte => byte.toString(16).padStart(2, '0')).join('')
export const hash = async (bytes: Uint8Array<ArrayBuffer>) => hex(await crypto.subtle.digest('SHA-256', bytes))
const emptyHash = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'

export const s3Encode = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase())

export function canonicalQuery(params: Record<string, string>) {
  return Object.entries(params).map(([key, value]) => [s3Encode(key), s3Encode(value)] as const)
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([key, value]) => key + '=' + value).join('&')
}

async function hmac(key: BufferSource, value: string) {
  const signingKey = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return crypto.subtle.sign('HMAC', signingKey, encoder.encode(value))
}

export async function signS3(input: {
  method: string; host: string; path: string; query: string; headers?: Record<string, string>;
  accessKey: string; secretKey: string; region: string; date: Date; payloadHash?: string;
}) {
  const dateTime = input.date.toISOString().replace(/[-:]|\.\d{3}/g, '')
  const day = dateTime.slice(0, 8)
  const payloadHash = input.payloadHash ?? emptyHash
  const headers: Record<string, string> = {
    ...input.headers,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': dateTime,
  }
  const canonical = { ...headers, host: input.host } as Record<string, string>
  const names = Object.keys(canonical).sort()
  const signed = names.join(';')
  const canonicalRequest = [input.method, input.path, input.query,
    names.map(name => name + ':' + canonical[name].trim().replace(/\s+/g, ' ') + '\n').join(''),
    signed, payloadHash].join('\n')
  const scope = day + '/' + input.region + '/s3/aws4_request'
  const toSign = ['AWS4-HMAC-SHA256', dateTime, scope, await hash(encoder.encode(canonicalRequest))].join('\n')
  const dateKey = await hmac(encoder.encode('AWS4' + input.secretKey), day)
  const regionKey = await hmac(dateKey, input.region)
  const serviceKey = await hmac(regionKey, 's3')
  const key = await hmac(serviceKey, 'aws4_request')
  return {
    ...headers,
    Authorization: 'AWS4-HMAC-SHA256 Credential=' + input.accessKey + '/' + scope +
      ', SignedHeaders=' + signed + ', Signature=' + hex(await hmac(key, toSign)),
  }
}
