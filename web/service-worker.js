// serve.py embeds file sizes and digests at packaging time.
const files=__ASSET_MAP__
const prefix='avatar-web:'+self.registration.scope+':'
const version='__REVISION__', current=prefix+version
const total=Object.values(files).reduce((s,[n])=>s+n,0)
const asset=key=>new URL(key,self.registration.scope).href
let bytes=0
const progress=async(error='')=>{
 for(const page of await self.clients.matchAll({type:'window',includeUncontrolled:true}))
  page.postMessage({type:'install',version,bytes,total,error})
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(current)
 try{
  const queue=Object.entries(files)
  async function load(){
   while(queue.length){
    const [file,[size,hash]]=queue.shift(),url=asset(file)
    let response=await cache.match(url)
    if(!response){
     response=await fetch(url,{cache:'no-store',credentials:'omit',redirect:'error'})
     if(!response.ok)throw Error('Missing '+file)
     const buf=await response.arrayBuffer()
     const digest=await crypto.subtle.digest('SHA-256',buf)
     const hex=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
     if(size!==buf.byteLength||hash!==hex)throw Error('File verification failed for '+file)
     const headers=new Headers(response.headers)
     headers.delete('content-encoding');headers.set('content-length',String(size))
     await cache.put(url,new Response(buf,{headers}))
    }
    bytes+=size
    await progress()
   }
  }
  await Promise.all([load(),load()])
  await self.skipWaiting()
 }catch(err){await progress(err.message);throw err}
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==current)await caches.delete(key)
 await self.clients.claim()
})()))
self.addEventListener('message',event=>{
 if(event.data!=='status')return
 event.waitUntil((async()=>{
  const cache=await caches.open(current)
  const hits=new Set((await cache.keys()).map(r=>r.url))
  event.ports[0]?.postMessage({version,total,missing:Object.keys(files).filter(k=>!hits.has(asset(k)))})
 })())
})
self.addEventListener('fetch',event=>{
 const r=event.request,u=new URL(r.url)
 // This is the only opt-in online tool. An ordinary question never reaches it.
 if(r.method==='POST'&&u.href===asset('_capture')&&r.headers.get('X-Avatar-Import')==='website'&&['localhost','127.0.0.1'].includes(u.hostname))return
 event.respondWith((async()=>{
  if(r.method!=='GET'||u.origin!==location.origin)return Response.error()
  const key=r.mode==='navigate'?asset('index.html'):u.href
  const stored=await (await caches.open(current)).match(key)
  if(stored)return stored
  return new Response('This file is not installed. Open offline settings to repair.',{status:503})
 })())
})
