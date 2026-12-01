import { test } from 'node:test'
import assert from 'node:assert/strict'
import { b2Storage } from '../src/worker/b2'
import { ObjectStoreError } from '../src/worker/object-store'
import { canonicalQuery, hash, signS3 } from '../src/worker/s3-signing'

const config = {
  STORAGE_PROVIDER:'b2', S3_REGION:'us-east-005', S3_ENDPOINT:'https://s3.us-east-005.backblazeb2.com',
  S3_BUCKET:'test-private-bucket', S3_ACCESS_KEY_ID:'testKeyId', S3_SECRET_ACCESS_KEY:'test-only-secret',
}
const payload = new Uint8Array([8,13,21])
const objectKey = 'photos/2026/11/30/tes + café.jpg'

test('SigV4 matches the published AWS S3 GET fixture', async () => {
  const result = await signS3({
    method:'GET', host:'examplebucket.s3.amazonaws.com', path:'/test.txt', query:'',
    accessKey:'AKIAIOSFODNN7EXAMPLE', secretKey:'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    region:'us-east-1', date:new Date('2013-05-24T00:00:00Z'), headers:{range:'bytes=0-9'},
  })
  assert.equal(result.Authorization,
    'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, ' +
    'SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41')
  assert.equal(canonicalQuery({z:'token+=/?','encoding-type':'url',versions:''}),'encoding-type=url&versions=&z=token%2B%3D%2F%3F')
})

test('B2 streams signed bucket-only GET/HEAD, writes SHA-256, and hides without purging', async () => {
  let visible = false
  const methods:string[] = []
  const sha = await hash(payload)
  const store = b2Storage(config,async request=>{
    const url = new URL(request.url)
    assert.equal(url.origin,config.S3_ENDPOINT)
    assert.equal(url.pathname,'/test-private-bucket/photos/2026/11/30/tes%20%2B%20caf%C3%A9.jpg')
    assert.equal(url.search,'')
    assert.match(request.headers.get('Authorization')??'',/testKeyId\/\d+\/us-east-005\/s3\/aws4_request/)
    assert.equal(request.headers.has('Cookie'),false)
    assert.equal(request.redirect,'error')
    methods.push(request.method)
    if (request.method==='PUT') {
      assert.equal(request.headers.get('x-amz-content-sha256'),sha)
      assert.equal(request.headers.get('x-amz-meta-sha256'),sha)
      assert.equal(request.headers.get('Content-Type'),'image/jpeg')
      assert.deepEqual(new Uint8Array(await request.arrayBuffer()),payload)
      visible = true
      return new Response(null,{status:200})
    }
    if (request.method==='DELETE') {
      visible = false
      return new Response(null,{status:204})
    }
    if (!visible) return new Response(null,{status:404})
    const headers = {'Content-Length':String(payload.length),'x-amz-meta-sha256':sha}
    return new Response(request.method==='HEAD'?null:payload,{headers})
  })
  assert.equal(await store.head(objectKey),null)
  await store.put(objectKey,payload,'image/jpeg',sha)
  assert.deepEqual(await store.head(objectKey),{size:3,sha256:sha})
  const object = await store.get(objectKey)
  assert.ok(object)
  assert.deepEqual(new Uint8Array(await new Response(object.body).arrayBuffer()),payload)
  await store.remove(objectKey)
  await store.remove(objectKey)
  assert.equal(await store.get(objectKey),null)
  assert.deepEqual(methods,['HEAD','PUT','HEAD','GET','HEAD','DELETE','HEAD','GET'])
})

test('B2 current and version pagination preserve opaque tokens and expose hidden versions', async () => {
  const xml = (root:string, inner:string)=>new Response('<'+root+' xmlns="http://s3.amazonaws.com/doc/2006-03-01/">'+inner+'</'+root+'>')
  const store = b2Storage(config,async request=>{
    const {pathname,searchParams} = new URL(request.url)
    assert.equal(pathname,'/test-private-bucket/')
    assert.equal(request.method,'GET')
    if (!searchParams.has('versions')) {
      assert.equal(searchParams.get('list-type'),'2')
      assert.equal(searchParams.get('max-keys'),'1')
      return searchParams.has('continuation-token')
        ? (assert.equal(searchParams.get('continuation-token'),'opaque+/%=&'),xml('ListBucketResult','<IsTruncated>false</IsTruncated>'))
        : xml('ListBucketResult','<EncodingType>url</EncodingType><IsTruncated>true</IsTruncated><Contents><Key>photos%2Fa%2B%20b.jpg</Key><Size>10</Size></Contents><NextContinuationToken>opaque+/%=&amp;</NextContinuationToken>')
    }
    assert.equal(searchParams.get('prefix'),'photos/')
    if (searchParams.has('key-marker')) {
      assert.equal(searchParams.get('key-marker'),'photos/a+b.jpg')
      assert.equal(searchParams.get('version-id-marker'),'v+/=')
      return xml('ListVersionsResult','<IsTruncated>false</IsTruncated><Version><Key>photos/a+b.jpg</Key><IsLatest>false</IsLatest><Size>10</Size></Version>')
    }
    return xml('ListVersionsResult','<EncodingType>url</EncodingType><IsTruncated>true</IsTruncated><NextKeyMarker>photos%2Fa%2Bb.jpg</NextKeyMarker><NextVersionIdMarker>v+/=</NextVersionIdMarker><DeleteMarker><Key>photos%2Fa%2Bb.jpg</Key><IsLatest>true</IsLatest></DeleteMarker>')
  })
  const current = await store.list(1)
  assert.deepEqual(current,{objects:[{key:'photos/a+ b.jpg',size:10}],cursor:'opaque+/%=&'})
  assert.deepEqual(await store.list(1,current.cursor!),{objects:[],cursor:null})
  const version = await store.listVersions!(1,undefined,'photos/')
  assert.deepEqual(version.objects,[{key:'photos/a+b.jpg',size:0,deleteMarker:true,latest:true}])
  const retained = await store.listVersions!(1,version.cursor!,'photos/')
  assert.deepEqual(retained,{objects:[{key:'photos/a+b.jpg',size:10,deleteMarker:false,latest:false}],cursor:null})
})

test('B2 fails closed on malformed configuration, storage errors, and invalid lists', async () => {
  let calls = 0
  const respond = async () => { calls++;return new Response('denied',{status:403}) }
  assert.throws(()=>b2Storage({...config,S3_ENDPOINT:'https://other.example.test'},respond),ObjectStoreError)
  assert.throws(()=>b2Storage({...config,S3_SECRET_ACCESS_KEY:undefined},respond),ObjectStoreError)
  const store = b2Storage(config,respond)
  await assert.rejects(store.head(objectKey),ObjectStoreError)
  assert.equal(calls,1)
  await assert.rejects(b2Storage(config,async()=>new Response('<Error/>')).list(10),ObjectStoreError)
  const ambiguous = b2Storage(config,async()=>{throw new Error('network')})
  await assert.rejects(ambiguous.put(objectKey,payload,'image/jpeg',await hash(payload)),{mayHaveWritten:true})
})
