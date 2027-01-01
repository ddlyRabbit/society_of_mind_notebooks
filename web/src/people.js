// The people who sync. After the yes to the terms and the privacy policy the app puts the person on
// our list (functions/api/people.js), once, and then says once a day that this device is still in
// use. One person can sync on ten devices; an installed app is one, and so is a browser.
// No name or address is sent from here: the app hands over its pass for Drive and Google tells our
// server whose it is. Notes never go along. Without an answer everything works on, and it asks again later.
// Each installed app also says "one more" when it starts for the first time, with the name of the system and nothing else.
const SITE='https://notebooks.societyofmind.co/api/',WAIT=8000,KEY='som-people',DEVICE='som-device',COUNTED='som-install-counted';
const read=store=>{try{const v=JSON.parse(store.getItem(KEY)||'{}');return v&&typeof v==='object'?v:{};}catch{return {};}},write=(store,v)=>{try{store.setItem(KEY,JSON.stringify(v));}catch{/* then it asks again */}};
/** The name of an account in this list: scrambled, as it stays when someone signs out of a browser. */
const nameOf=async account=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('people:'+account))).slice(0,12)].map(x=>x.toString(16).padStart(2,'0')).join('');
const put=async(store,account,change)=>{const k=await nameOf(account),all=read(store);if(change)all[k]={...all[k],...change};else delete all[k];write(store,all);};
/** What someone ticked about product news. It waits here until our server has it. */
export const want=(account,news,store=globalThis.localStorage)=>put(store,account,{want:news===true});
export function deviceId(store=globalThis.localStorage){let id=null;try{id=store.getItem(DEVICE);if(!/^[0-9a-f-]{36}$/.test(id||'')){id=crypto.randomUUID();store.setItem(DEVICE,id);}}catch{id??=crypto.randomUUID();}return id;}
const system=()=>globalThis.somDesktop?.native===true?(/Mac OS X/.test(navigator.userAgent)?'mac':/Windows/.test(navigator.userAgent)?'windows':'ubuntu'):globalThis.Capacitor?.isNativePlatform?.()?globalThis.Capacitor.getPlatform():null;
export function deviceKind(){
 const s=system(),large=Math.min(globalThis.screen?.width||0,globalThis.screen?.height||0)>=600;
 return {mac:'Mac',windows:'Windows',ubuntu:'Ubuntu',android:large?'Android tablet':'Android phone',ios:large?'iPad':'iPhone'}[s]||'Browser';
}
async function send(path,data){
 const desktop=globalThis.somDesktop?.native===true,plugins=globalThis.Capacitor?.Plugins;
 if(desktop)return plugins.WorkspaceNative.siteServer({path,data});
 const headers={'Content-Type':'application/json'};let status,body;
 if(globalThis.Capacitor?.isNativePlatform?.()){const r=await plugins.CapacitorHttp.request({url:SITE+path,method:'POST',headers,data,connectTimeout:WAIT,readTimeout:WAIT});status=r.status;body=typeof r.data==='string'?JSON.parse(r.data):r.data;}
 else{const r=await fetch('/api/'+path,{method:'POST',credentials:'omit',cache:'no-store',headers,body:JSON.stringify(data)});status=r.status;body=await r.json();}
 return {status,body};
}
async function post(path,data,go=send){
 let t;const late=new Promise((_,no)=>{t=setTimeout(()=>no(Error('No answer')),WAIT);});
 try{const r=await Promise.race([go(path,data),late]);if(r?.status!==200||!r.body||typeof r.body!=='object')throw Object.assign(Error('No answer'),{status:r?.status});return r.body;}finally{clearTimeout(t);}
}
/** withPass runs something with the pass of the signed-in account, and once more with a fresh one after a 401. choose: which of ten devices makes room? null for none. */
export function createPeople({withPass,choose,store=globalThis.localStorage,now=()=>new Date(),go=send}){
 const ask=(account,data)=>withPass(pass=>post('people',{pass,...data},go),account),device=()=>({id:deviceId(store),kind:deviceKind()}),today=()=>now().toISOString().slice(0,10),of=async account=>read(store)[await nameOf(account)]||{};
 /** 'ok': this device syncs. 'later': no answer, which changes nothing. 'ask': the yes was taken back elsewhere. 'full': ten devices, and none made room. */
 async function visit(account,{agreed,fresh=false}={}){
  const had=await of(account);if(had.in&&had.day===today()&&had.want===undefined&&!fresh)return 'ok';
  const data={device:device(),...(had.in?{}:{agreed}),...(had.want===undefined?{}:{news:had.want})};
  for(;;){
   let r;try{r=await ask(account,data);}catch{return 'later';}
   if(r.known===false){await put(store,account,null);return 'ask';}
   if(r.ok===true||r.full===true){const at=await of(account);await put(store,account,{in:true,news:r.news===true,...(at.want===had.want?{want:undefined}:{}),...(r.ok?{day:today()}:{})});}
   if(r.ok===true)return 'ok';if(r.full!==true||!Array.isArray(r.devices))return 'later';
   const gone=await choose(r.devices);if(!gone)return 'full';data.remove=gone;delete data.agreed;delete data.news;
  }
 }
 /** Product news on or off. */
 async function setNews(account,news){const r=await ask(account,{news}).catch(()=>null);if(r?.ok!==true)throw Error('That didn’t work. Try again when you’re online.');await put(store,account,{news:r.news===true,want:undefined});return r.news===true;}
 /** Logging out gives this device's place back. */
 async function bye(account){if((await of(account)).in)try{await ask(account,{device:device(),gone:true});await put(store,account,{day:undefined});}catch{/* it gives way by itself after 90 days */}}
 /** Everything about the person goes from our list. */
 async function leave(account){const r=await ask(account,{leave:true}).catch(()=>null);if(r?.ok!==true)throw Error('That didn’t work. Try again when you’re online.');await put(store,account,null);}
 return {visit,setNews,bye,leave,news:async account=>{const v=await of(account);return v.in?v.news===true:null;}};
}
const ago=(t,now)=>{const d=Math.floor((now-t)/864e5);return d<1?'today':d<2?'yesterday':d+' days ago';};
/** The ten devices, the longest unused first. One tap takes one out and lets this one in. */
export function chooseDevice({el,modal,close,dialog},devices,now=Date.now()){
 return new Promise(done=>{
  let answered=false;const finish=v=>{if(answered)return;answered=true;done(v);},list=el('div',undefined,{class:'devices'});
  for(const d of devices){const row=el('div'),b=el('button','Remove',{type:'button','aria-label':'Remove '+d.kind+', last used '+ago(d.seen,now)});b.onclick=()=>{finish(d.id);close();};row.append(el('span',d.kind+' · '+ago(d.seen,now)),b);list.append(row);}
  modal('You sync on '+devices.length+' devices',el('p','That’s the most. Remove one to sync here. Its notes stay on it.'),list);dialog.addEventListener('close',()=>finish(null),{once:true});
 });
}
/** Once for each installed app, never for a browser. */
export async function countInstall({store=globalThis.localStorage,kind=system(),go=send}={}){
 if(!kind)return;try{if(store.getItem(COUNTED))return;if((await post('installs',{kind},go)).ok===true)store.setItem(COUNTED,'1');}catch{/* the next start tries again */}
}
