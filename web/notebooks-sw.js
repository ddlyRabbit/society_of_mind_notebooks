/* Notebooks' standalone public shell only. Private notebook data remains
 * in the existing local IndexedDB and user-authorized storage paths. */
importScripts('./notebooks-sw-assets.js');
const base=new URL(self.registration.scope),prefix='som-notebooks-shell-'+encodeURIComponent(base.pathname)+'-';
const cacheName=prefix+SHELL_VERSION;
const shellPaths=new Set(SHELL_FILES.map(p=>new URL(p,base).href));
const entry=new URL('index.html',base).href;
const lazyPaths=new Set(LAZY_SHELL_FILES.map(p=>new URL(p,base).href));
async function fresh(url){
  const response=await fetch(url,{credentials:'omit',redirect:'error',cache:'no-cache'});
  if(!response.ok||response.redirected||/private|no-store/i.test(response.headers.get('cache-control')||''))throw Error('Unavailable public shell asset');
  return response;
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(cacheName);await Promise.all([...shellPaths].map(async p=>cache.put(p,await fresh(p))));
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cacheName)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const request=event.request,url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==base.origin||url.search||url.hash||request.headers.has('authorization')||request.headers.has('range'))return;
  const key=request.mode==='navigate'&&(url.href===base.href||url.href===entry)?entry:url.href;
  if(!shellPaths.has(key)&&!lazyPaths.has(key))return;
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName),hit=await cache.match(key);
    // The entry is a public app shell with no account-specific response.
    if(hit)return hit;
    const response=await fresh(key);
    if(lazyPaths.has(key))await cache.put(key,response.clone());
    return response;
  })());
});
