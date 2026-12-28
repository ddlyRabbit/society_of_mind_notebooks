/* Notebooks' standalone public shell only. Private notebook data remains
 * in the existing local IndexedDB and user-authorized storage paths. */
importScripts('./notebooks-sw-assets.js');
const base=new URL(self.registration.scope),prefix='som-notebooks-shell-'+encodeURIComponent(base.pathname)+'-';
const cacheName=prefix+SHELL_VERSION,heldName='som-notebooks-held-'+encodeURIComponent(base.pathname),heldKey=new URL('held',base).href;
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
  // A new version takes over at once. Otherwise one forgotten tab keeps every other one on the old version.
  await self.skipWaiting();
})()));
// Pages that are open now keep the files they started with until they are reloaded, so no page mixes two versions.
let held=null;
const holding=async()=>held??=await (async()=>{const r=await (await caches.open(heldName)).match(heldKey);return r?await r.json():{ids:[],cache:''};})();
const openPages=async()=>(await self.clients.matchAll({type:'window',includeUncontrolled:true})).map(c=>c.id);
const older=async()=>(await caches.keys()).filter(k=>k.startsWith(prefix)&&k!==cacheName);
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const old=await older(),keep=old.at(-1)||'',ids=keep?await openPages():[];
  held={ids,cache:ids.length?keep:''};
  await (await caches.open(heldName)).put(heldKey,new Response(JSON.stringify(held)));
  for(const key of old)if(key!==held.cache)await caches.delete(key);
  await self.clients.claim();
})()));
async function letGo(){
  const h=await holding();if(!h.cache)return;const open=await openPages();if(h.ids.some(id=>open.includes(id)))return;
  held={ids:[],cache:''};await (await caches.open(heldName)).put(heldKey,new Response(JSON.stringify(held)));for(const key of await older())await caches.delete(key);
}
self.addEventListener('fetch',event=>{
  const request=event.request,url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==base.origin||url.search||url.hash||request.headers.has('authorization')||request.headers.has('range'))return;
  if(request.mode==='navigate')event.waitUntil(letGo().catch(()=>{}));
  const key=request.mode==='navigate'&&(url.href===base.href||url.href===entry)?entry:url.href;
  const listed=shellPaths.has(key)||lazyPaths.has(key);if(!listed&&(!key.startsWith(base.href)||held&&!held.cache))return;
  event.respondWith((async()=>{
    if(request.mode!=='navigate'){const h=await holding();if(h.cache&&h.ids.includes(event.clientId)){const own=await (await caches.open(h.cache)).match(key);if(own)return own;}}
    if(!listed)return fetch(request);
    const cache=await caches.open(cacheName),hit=await cache.match(key);
    // The entry is a public app shell with no account-specific response.
    if(hit)return hit;
    const response=await fresh(key);
    if(lazyPaths.has(key))await cache.put(key,response.clone());
    return response;
  })());
});
