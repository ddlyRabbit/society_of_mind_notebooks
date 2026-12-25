// Signed, public, content-independent compatibility policy. No account IDs,
// credentials, private data or installer URLs are sent or accepted here.
export const POLICY_URL='https://learn.societyofmind.co/release-policy.json';
const MAX_BYTES=16384,MAX_LIFE=31*86400000,SKEW=5*60000;
const channels=Object.freeze({web:['web'],android:['play','direct','development'],ios:['appstore','development'],macos:['appstore','mac-direct','development']});
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const integer=v=>Number.isSafeInteger(v)&&v>0;
const exact=(o,k)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===k.split(',').sort().join(',');
const b64=s=>{if(typeof s!=='string'||!s.length||!/^[A-Za-z0-9_-]+$/.test(s))throw Error('Invalid release policy encoding');return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),x=>x.charCodeAt(0));};
const validIdentity=x=>exact(x,'app,platform,channel,build')&&['learn','notebooks'].includes(x.app)&&Object.hasOwn(channels,x.platform)&&channels[x.platform].includes(x.channel)&&integer(x.build)&&(x.app!=='learn'||x.platform!=='macos');
const scope=x=>[x.app,x.platform,x.channel].join(':');
const unavailable=(reason='unavailable')=>({required:false,reason,confirmed:false,offline:false,minBuild:null,availableBuild:null});
export const isReleasePolicyIdentity=validIdentity;
export async function validateReleasePolicy(envelope,{publicKey,now=Date.now(),cached=false}={}){
 if(!publicKey||!exact(envelope,'payload,signature')||typeof envelope.payload!=='string'||envelope.payload.length>MAX_BYTES*2||typeof envelope.signature!=='string'||envelope.signature.length>128)throw Error('Invalid release policy');
 const raw=b64(envelope.payload),signature=b64(envelope.signature);if(raw.byteLength>MAX_BYTES||signature.byteLength!==64)throw Error('Invalid release policy size');
 const key=await crypto.subtle.importKey('jwk',publicKey,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
 if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,signature,raw))throw Error('Invalid release policy signature');
 const p=JSON.parse(dec.decode(raw));
 if(!exact(p,'schema,sequence,issuedAt,expiresAt,entries')||p.schema!==1||!integer(p.sequence)||!integer(p.issuedAt)||!integer(p.expiresAt)||p.issuedAt>now+SKEW||p.expiresAt<=p.issuedAt||p.expiresAt-p.issuedAt>MAX_LIFE||(!cached&&p.expiresAt<=now)||!Array.isArray(p.entries)||p.entries.length>24)throw Error('Invalid release policy validity');
 const seen=new Set();
 for(const r of p.entries){
  if(!exact(r,'app,platform,channel,minBuild,availableBuild,releaseId,verifiedAt')||!validIdentity({app:r.app,platform:r.platform,channel:r.channel,build:r.minBuild})||r.channel==='development'||!integer(r.availableBuild)||r.availableBuild<r.minBuild||!integer(r.verifiedAt)||r.verifiedAt>p.issuedAt||typeof r.releaseId!=='string'||!/^[A-Za-z0-9._-]{1,120}$/.test(r.releaseId)||seen.has(scope(r)))throw Error('Invalid release policy entry');
  seen.add(scope(r));
 }
 return p;
}
async function readResponse(response){
 if(!response?.ok||response.redirected||response.url&&response.url!==POLICY_URL||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('Content-Type')||''))throw Error('Release policy unavailable');
 const size=Number(response.headers.get('Content-Length'));if(size>MAX_BYTES*2)throw Error('Release policy too large');
 const reader=response.body?.getReader();if(!reader)throw Error('Missing release policy');const pieces=[];let length=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>MAX_BYTES*2)throw Error('Release policy too large');pieces.push(value);}}
 finally{await reader.cancel().catch(()=>{});}
 const bytes=new Uint8Array(length);let offset=0;for(const piece of pieces){bytes.set(piece,offset);offset+=piece.length;}return JSON.parse(dec.decode(bytes));
}
export function createReleasePolicyGate({publicKey=null,identify,fetcher=globalThis.fetch?.bind(globalThis),storage=globalThis.localStorage,now=()=>Date.now(),onState=()=>{}}={}){
 let state=unavailable(publicKey?'not-checked':'disabled'),identity=null,checkpoint=null,job=null,initialDone=!publicKey;
 const listeners=new Set();
 const set=s=>{state=Object.freeze(s);try{onState(state);}catch{}for(const f of listeners)try{f(state);}catch{}return state;};
 const cacheKey=()=>identity?'som-release-policy-v1:'+scope(identity):null;
 const read=()=>{try{return JSON.parse(storage?.getItem(cacheKey())||'null');}catch{return null;}};
 const save=e=>{try{storage?.setItem(cacheKey(),JSON.stringify(e));}catch{/* session retains validated policy */}};
 const evaluate=(policy,offline,reason)=>{const r=policy?.entries.find(x=>scope(x)===scope(identity));if(!r)return set({...unavailable(reason),confirmed:!!policy,offline});return set({required:identity.build<r.minBuild,reason,confirmed:true,offline,minBuild:r.minBuild,availableBuild:r.availableBuild,identity:{...identity},releaseId:r.releaseId,sequence:policy.sequence,expired:policy.expiresAt<=now()});};
 const monotonic=(next,old)=>{if(!old)return true;if(next.sequence<old.sequence)return false;const a=old.entries.find(x=>scope(x)===scope(identity)),b=next.entries.find(x=>scope(x)===scope(identity));return (!a||b&&b.minBuild>=a.minBuild)&&!(next.sequence===old.sequence&&JSON.stringify(next)!==JSON.stringify(old));};
 async function refresh(){
  if(!publicKey)return state;if(job)return job;
  job=(async()=>{let id;try{id=await identify();}catch{}if(!validIdentity(id)||id.channel==='development')return set(unavailable('identity-unavailable'));
   if(identity&&scope(identity)!==scope(id)){checkpoint=null;}identity={...id};
   const stored=read();if(stored)try{const cached=await validateReleasePolicy(stored,{publicKey,now:now(),cached:true});if(monotonic(cached,checkpoint)){checkpoint=cached;evaluate(cached,true,'cached');}}catch{}
   try{const res=await fetcher(POLICY_URL,{method:'GET',cache:'no-store',credentials:'omit',redirect:'error',headers:{Accept:'application/json'},signal:AbortSignal.timeout(8000)});const envelope=await readResponse(res),next=await validateReleasePolicy(envelope,{publicKey,now:now()});if(!monotonic(next,checkpoint))throw Error('Older release policy refused');checkpoint=next;save(envelope);return evaluate(next,false,'verified');}
   catch{return checkpoint?evaluate(checkpoint,true,'cached-unavailable'):set({...unavailable('unavailable'),offline:true});}
  })();try{return await job;}finally{job=null;initialDone=true;}
 }
 return {refresh,get state(){return state;},get required(){return state.required===true;},canStart:()=>!state.required&&(initialDone||state.confirmed),assertNew(){if(state.required||!initialDone&&!state.confirmed)throw Error('Update required. Existing work is retained locally.');},subscribe(f){listeners.add(f);return()=>listeners.delete(f);},start(){if(!publicKey)return Promise.resolve(state);const run=()=>{if(document.visibilityState!=='hidden')void refresh();};globalThis.addEventListener?.('online',run);document.addEventListener('visibilitychange',run);return refresh();}};
}
// Do not activate a waiting worker or reload automatically: first let the
// caller verify unsaved/recording/export work is complete and ask explicitly.
export async function prepareWebRelease({registration,drained=()=>false,confirmReload=()=>false,reload=()=>location.reload(),online=()=>globalThis.navigator?.onLine!==false}={}){
 if(!await drained())return {ready:false,reason:'work-pending'};
 if(!online())return {ready:false,reason:'network'};
 if(!await confirmReload())return {ready:false,reason:'cancelled'};
 try{await registration?.update();}catch{return {ready:false,reason:'network'};}
 if(!await drained())return {ready:false,reason:'work-pending'};
 if(registration?.waiting||registration?.installing)return {ready:false,reason:'waiting-close-other-app-windows'};
 reload();return {ready:true};
}
