export type ObjectPage<T> = { objects: T[]; cursor: string | null }
export type ObjectInfo = { size: number; sha256?: string }
export type ObjectVersion = { key: string; size: number; latest: boolean; deleteMarker: boolean }
export interface ObjectStore {
  readonly provider: 'b2' | 'r2'
  put(key: string, bytes: Uint8Array<ArrayBuffer>, mime: string, sha256: string): Promise<void>
  get(key: string): Promise<(ObjectInfo & { body: ReadableStream }) | null>
  head(key: string): Promise<ObjectInfo | null>
  remove(key: string): Promise<void>
  list(limit: number, cursor?: string): Promise<ObjectPage<{ key: string; size: number }>>
  listVersions?(limit: number, cursor?: string, prefix?: string): Promise<ObjectPage<ObjectVersion>>
}

export class ObjectStoreError extends Error {
  constructor(message: string, readonly mayHaveWritten = false) { super(message); this.name = 'ObjectStoreError' }
}

export function r2Storage(bucket: R2Bucket): ObjectStore {
  return {
    provider: 'r2',
    async put(key, bytes, mime, sha256) {
      await bucket.put(key, bytes, { httpMetadata: { contentType: mime }, customMetadata: { sha256 } })
    },
    async get(key) {
      const object = await bucket.get(key)
      return object && { body: object.body, size: object.size, sha256: object.customMetadata?.sha256 }
    },
    async head(key) {
      const object = await bucket.head(key)
      return object && { size: object.size, sha256: object.customMetadata?.sha256 }
    },
    async remove(key) { await bucket.delete(key) },
    async list(limit, cursor) {
      const page = await bucket.list({ limit, cursor })
      return { objects: page.objects.map(({ key, size }) => ({ key, size })), cursor: page.truncated ? page.cursor : null }
    },
  }
}
