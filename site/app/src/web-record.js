// What the web app adds around recording, and what it says instead of using AI.
// There is no AI here: a meeting is recorded, kept as it goes and copied to the
// person's own Drive, and an installed app writes the transcript and summary.
import {watchClosed,isClosed} from './idb.js';
import {activeCapture} from './meeting-capture.js';
import {chunkRecord,sha256,scopeHash,RECORDINGS,DELETED} from './meeting-model.js';
import {MeetingStorage,MeetingCloud} from './meeting-storage.js';
import {createRecordingJournal} from './meeting-recording-journal.js';
import {sectionsFor} from './section-model.js';
import {isAudioBytes} from './audio.js';
import {webApps} from './web-cloud-config.js';

const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const clock=ms=>{const s=Math.max(0,Math.floor(ms/1000));return (s>=3600?Math.floor(s/3600)+':'+String(Math.floor(s/60)%60).padStart(2,'0'):Math.floor(s/60))+':'+String(s%60).padStart(2,'0');};
const handheld=()=>navigator.userAgentData?.mobile===true||/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||navigator.maxTouchPoints>1&&/Macintosh/.test(navigator.userAgent);

// ---- Which app to point to, for the device this page is open on.
function here(){const u=navigator.userAgent;return /Android/i.test(u)?'android':/iPhone|iPad|iPod/i.test(u)||navigator.maxTouchPoints>1&&/Macintosh/.test(u)?'ios':/Macintosh/.test(u)?'mac':/Windows/.test(u)?'windows':/Linux|X11/.test(u)&&!/CrOS/.test(u)?'ubuntu':'';}
// 'out': that app can open notebooks from Drive. 'next': it is out, but only its
// next update signs in to Drive. 'soon': not out yet.
const anyOpens=()=>Object.values(webApps).includes('out'),NEXT=Object.keys(webApps).filter(k=>webApps[k]==='next');
const NAMES={ubuntu:'Ubuntu',android:'Android',ios:'iPhone and iPad',mac:'Mac',windows:'Windows'};
/** In place of a transcript or summary this browser never makes. */
const WHERE=anyOpens()?'in the Notebooks app':'in the '+(NEXT.length?NEXT.map(k=>NAMES[k]).join(' and '):'Notebooks')+' app, from its next update';
export function whatNext(downloads,{recorded,transcript}){
 const box=el('div',null,'meeting-help muted');if(!recorded)return box;
 const p=el('p',(transcript?'Summary: ':'Transcript and summary: ')+WHERE+'. '),a=el('a','Get the app');a.href=downloads+(webApps[here()]==='out'?'#'+here():'');a.target='_blank';a.rel='noopener';p.append(a);box.append(p);return box;
}
export const noInkText='Handwriting to text is '+WHERE+'.';

/** A browser's own error, in words that say what to do. */
export function plain(e){const n=e?.name;return n==='NotAllowedError'?'Allow the microphone for this site, then try again.':n==='NotFoundError'?'No microphone found.':n==='NotReadableError'?'Another app is using the microphone.':n==='AbortError'?'Nothing was recorded.':n==='QuotaExceededError'?'This browser is out of space.':String(e?.message||e);}

// ---- Every second of sound is written down at once, so a closed tab, a crash or
// a flat battery costs a second or two and not the piece being recorded.
let opened;const store=()=>opened??=new Promise((ok,no)=>{const r=indexedDB.open('som-web-recording-v1',1);r.onupgradeneeded=()=>{r.result.createObjectStore('parts',{keyPath:['id','index','n']});r.result.createObjectStore('sent');};r.onsuccess=()=>ok(watchClosed(r.result,()=>{opened=null;}));r.onerror=()=>{opened=null;no(r.error);};});
const inStore=async(mode,fn,name='parts')=>{let t;try{t=(await store()).transaction(name,mode);}catch(e){if(!isClosed(e))throw e;opened=null;t=(await store()).transaction(name,mode);}const done=new Promise((ok,no)=>{t.oncomplete=ok;t.onabort=t.onerror=()=>no(t.error);}),r=fn(t.objectStore(name));await done;return r?.result;};
const range=(id,index)=>index===undefined?IDBKeyRange.bound([id],[id,[]]):IDBKeyRange.bound([id,index],[id,index,[]]);
let lastPart=0,count=0;
/** One second of sound from piece {id,index,startMs,mime,source}. */
export function part(piece,blob){
 lastPart=performance.now();const row={...piece,n:++count};
 void blob.arrayBuffer().then(bytes=>inStore('readwrite',s=>s.put({...row,bytes}))).catch(()=>{/* the finished piece is still saved as before */});
}
export const partDone=(id,index)=>void inStore('readwrite',s=>s.delete(range(id,index))).catch(()=>{}).then(()=>setTimeout(()=>void send(),300));
/** Turns what a closed tab left behind into a normal piece of the recording. */
export async function rescue(storage,scope,id){
 const rows=await inStore('readonly',s=>s.getAll(range(id))).catch(()=>[]),have=new Set((await storage.list(scope,id)).map(c=>c.index)),groups=new Map();
 for(const r of rows)if(!have.has(r.index))(groups.get(r.index)||groups.set(r.index,[]).get(r.index)).push(r);
 for(const [index,list] of groups)try{
  const bytes=new Uint8Array(await new Blob(list.sort((a,b)=>a.n-b.n).map(r=>r.bytes)).arrayBuffer()),{startMs,mime,source}=list[0];if(!isAudioBytes(bytes,mime))continue;
  let durationMs=0;const C=globalThis.AudioContext||globalThis.webkitAudioContext,c=C&&new C();try{durationMs=Math.round((await c.decodeAudioData(bytes.buffer.slice(0))).duration*1000);}catch{/* too short to hear */}finally{await c?.close().catch(()=>{});}
  if(durationMs>0)await storage.put(scope,id,chunkRecord({recordingId:id,index,startMs,durationMs,mime,size:bytes.length,sha256:await sha256(bytes),...(source?{source}:{})}),bytes);
 }catch{/* leave the rest of the recording as it is */}
 await inStore('readwrite',s=>s.delete(range(id))).catch(()=>{});
}

// ---- Sending. Each piece goes to the person's Drive as soon as it is finished,
// whichever notebook is open, and what a closed tab or a lost connection left
// behind goes the next time they are signed in. One tab does it at a time.
let books=null,again=false,sending=null;const audio=new MeetingStorage(),ACTIVE=['starting','recording','paused'];
export function attach(app){books=app;addEventListener('online',()=>void send());setInterval(()=>void send(),20000);void send();}
const exclusive=(name,fn)=>navigator.locks?navigator.locks.request(name,{ifAvailable:true},lock=>lock?fn():undefined):fn();
/** Held by the tab that is recording, so another tab never calls it unfinished. */
export const holdRecording=(id,done)=>void navigator.locks?.request('som-recording-'+id,()=>done).catch(()=>{});
export const recordingElsewhere=async id=>!!navigator.locks&&!(activeCapture()?.id===id)&&(await navigator.locks.query()).held.some(l=>l.name==='som-recording-'+id);
const device=()=>{try{return localStorage.getItem('som-meeting-device');}catch{return null;}};
export function send(){if(sending){again=true;return sending;}
 return sending=(async()=>{do{again=false;if(books&&navigator.onLine)await exclusive('som-web-send',sendAll).catch(()=>{});}while(again);})().finally(()=>{sending=null;});}
async function sendAll(){
 for(const doc of await books.library.list())for(const section of sectionsFor(doc))for(const [id,rec] of Object.entries(section.records?.[RECORDINGS]||{})){
  if(rec.deviceKey!==device()||section.records[DELETED]?.[id]||rec.audioOmitted)continue;
  try{
   const live=activeCapture(),mine=live?.id===id&&!live.capture.closed,authority=async()=>{const a=await books.authority(doc.id);return {...a,docId:doc.id,sectionId:section.id,scope};};
   let scope;scope=await scopeHash(await authority());
   if(ACTIVE.includes(rec.state)&&!mine&&!await recordingElsewhere(id)&&Date.now()-rec.startedAt>5000&&live?.id!==id){
    await rescue(audio,scope,id);const journal=createRecordingJournal({library:books.library,docId:doc.id,sectionId:section.id,recordingId:id,authorize:authority}),kept=await audio.list(scope,id);
    for(const c of kept)await journal.putChunk(c);
    await journal.putState({state:'interrupted',elapsedMs:Math.max(rec.elapsedMs||0,...kept.map(c=>c.startMs+c.durationMs)),reason:CLOSED});books.changed(doc.id);
   }
   if(!rec.syncAudio)continue;
   const cloud=new MeetingCloud({cloud:books.cloud,authority,scope,storage:audio});
   for(const c of await audio.list(scope,id)){
    const key=scope+'/'+id+'/'+c.index;if(await inStore('readonly',s=>s.get(key),'sent'))continue;
    const bytes=await audio.read(scope,id,c.index);if(!bytes||!(await authority()).binding)break;
    if(!await cloud.upload(id,c,bytes))break;await inStore('readwrite',s=>s.put(Date.now(),key),'sent');
   }
  }catch{/* locked, signed out or offline: it stays here and goes later */}
 }
}
export const CLOSED='The page closed while recording. Everything up to then is saved.';
/** How much of one recording is in Drive. */
export async function sentSoFar(scope,id){await send();const all=await audio.list(scope,id);let ms=0,left=0;for(const c of all)if(await inStore('readonly',s=>s.get(scope+'/'+id+'/'+c.index),'sent'))ms=Math.max(ms,c.startMs+c.durationMs);else left++;return {ms,left,all:all.length};}

// ---- While it records: a level, the screen kept on, and a plain word when the
// browser takes the microphone away.
const live=()=>{const a=activeCapture();return a&&!a.invalidated&&!a.capture.closed?a.capture:null;};
let sound=null,wake=null,quietSince=0,notice='';
function level(stream){
 if(sound?.stream!==stream){const C=globalThis.AudioContext||globalThis.webkitAudioContext;
  // After a pause it goes on with what it had: opening the sound anew costs Firefox a second of the recording.
  if(!C||!stream||sound&&sound.context.state!=='running'){void sound?.context.close().catch(()=>{});sound=null;}if(!C||!stream)return 0;
  const context=sound?.context||new C(),analyser=context.createAnalyser(),source=context.createMediaStreamSource(stream);sound?.source.disconnect();analyser.fftSize=1024;source.connect(analyser);void context.resume().catch(()=>{});sound={stream,context,source,analyser,data:new Uint8Array(1024)};}
 if(!sound)return 0;sound.analyser.getByteTimeDomainData(sound.data);let top=0;for(const v of sound.data)top=Math.max(top,Math.abs(v-128));return Math.min(1,Math.sqrt(top/90));
}
export function meter(){const box=el('span',null,'web-meter'),bar=el('i');box.setAttribute('role','img');box.setAttribute('aria-label','Microphone level');box.append(bar);const note=el('p',notice||(handheld()?'Keep the screen on. Locking it can stop the recording.':''),'web-note muted');note.setAttribute('role','status');const wrap=el('div',null,'web-live');wrap.append(box,note);start();return wrap;}
/** Firefox takes a second or more to get its sound going, and what is recorded until then is lost while the timer runs.
 * There the level is opened first, and recording starts once sound comes in. A muted microphone waits no longer than this. */
export async function ready(stream){
 if(!/Firefox\//.test(navigator.userAgent))return;level(stream);start();const s=sound,heard=new Float32Array(1024);
 for(const end=performance.now()+2500;s&&performance.now()<end;await new Promise(r=>setTimeout(r,20))){s.analyser.getFloatTimeDomainData(heard);if(heard.some(v=>v))return;}
}
const say=text=>{notice=text;for(const n of document.querySelectorAll('.web-note'))if(n.textContent!==text)n.textContent=text;};
let running=false;
function start(){if(running)return;running=true;const draw=()=>{const c=live();if(!c){running=false;void sound?.context.close().catch(()=>{});sound=null;notice='';void wake?.release().catch(()=>{});wake=null;return;}
  const on=c.status().state==='recording',v=on?level(c.stream||c.prepared?.microphone):0;for(const i of document.querySelectorAll('.web-meter i'))i.style.transform='scaleX('+v.toFixed(3)+')';
  if(!on||v>.06)quietSince=0;else quietSince||=performance.now();
  if(on&&quietSince&&performance.now()-quietSince>8000&&!notice)say('No sound is reaching the microphone.');else if(notice.startsWith('No sound')&&!quietSince)say('');
  setTimeout(()=>requestAnimationFrame(draw),60);};draw();void stayOn();}
async function stayOn(){if(wake&&!wake.released||!live()||document.hidden)return;try{wake=await navigator.wakeLock?.request('screen');}catch{/* the note above still says what to do */}}
async function lookBack(){
 if(document.hidden)return;void stayOn();const c=live();if(!c||c.status().state!=='recording'||!c.stream)return;
 const track=c.stream.getAudioTracks()[0];await new Promise(r=>setTimeout(r,1500));
 if(!c.closed&&c.status().state==='recording'&&(track?.muted||performance.now()-lastPart>4000)){const at=clock(c.elapsed()-(performance.now()-lastPart));try{await c.pause();say('Your browser stopped recording at '+at+' while hidden.');}catch{/* the recorder reports its own end */}}
}
export function watch(){document.addEventListener('visibilitychange',()=>void lookBack());addEventListener('beforeunload',e=>{if(live())e.preventDefault();});}
