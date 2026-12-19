const PREFIX="lung-navigator-v4:"+self.registration.scope+":", CACHE=PREFIX+"f1ad55b0079d0d39", SHELL=["guidelines/SKH-LUNGCA-2026.04-DRAFT.pdf","guidelines/catalog.json","icon-192.png","icon-512.png","index.html","manifest.webmanifest","mark.svg"];
// The packager supplies a content-specific CACHE and the relative SHELL paths.
const base = self.registration.scope
const key = path=>new URL(path,base).href
const allowed = new Set(SHELL.map(key))
self.addEventListener('install', event => event.waitUntil((async()=>{
  const cache = await caches.open(CACHE)
  await Promise.all(SHELL.map(async path=>{
    const url=key(path)
    const response=await fetch(url,{cache:'reload'})
    if(!response.ok || response.redirected || (!path.endsWith('.html') && response.headers.get('content-type')?.includes('text/html'))) throw Error('Incomplete shell')
    await cache.put(url,response)
  }))
  await cache.put(key('cache-time'),new Response(String(Date.now())))
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const old=(await caches.keys()).filter(n=>n.startsWith(PREFIX)&&n!==CACHE)
  await Promise.all(old.map(n=>caches.delete(n)))
  await self.clients.claim()
})()))
self.addEventListener('message',event=>{
  if(event.data==='activate')event.waitUntil(self.skipWaiting())
  if(event.data==='status')event.waitUntil((async()=>{
    const cache=await caches.open(CACHE)
    const time=await cache.match(key('cache-time'))
    if(time)event.source?.postMessage({cached:Number(await time.text())})
  })())
})
self.addEventListener('fetch',event=>{
  const req=event.request
  if(req.method!=='GET'||!req.url.startsWith(base))return
  const url=new URL(req.url)
  url.search=''
  url.hash=''
  const path=url.href===base?key('index.html'):url.href
  if(allowed.has(path)){
    event.respondWith((async()=>{
      const response=await (await caches.open(CACHE)).match(path,{ignoreVary:true})
      return response || fetch(req)
    })())
  }else if(req.mode==='navigate'){
    event.respondWith(fetch(req).catch(()=>new Response('未快取此文件。請恢復連線後重試。',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}})))
  }
})
