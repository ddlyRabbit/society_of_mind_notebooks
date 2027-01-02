// AI that runs on this device. Transcription is always on and downloads by itself.
// Everything else (the model that writes summaries, and handwriting to text) is this
// person's choice, for this device alone: the choice is kept here and never synced.
import {stayAwake} from './stay-awake.js';
import {keepGoing} from './keep-going.js';
import {tooSmall} from './text-models.js';
import {speedLines} from './speed-log.js';
const KEY='som.localAI.v1',MB=1e6;
/** The one place that says whether this app has AI models at all. A browser has none. */
export const hasLocalAI=(cap=globalThis.Capacitor)=>cap?.isNativePlatform?.()===true&&['android','ios','macos','windows','linux'].includes(cap.getPlatform?.());
export const LOCAL_AI_OFF='Local AI is off on this device.';
export const localAIOn=(store=globalThis.localStorage)=>{try{return store?.getItem(KEY)!=='off';}catch{return true;}};
export const sizeText=bytes=>bytes>=1e9?(bytes/1e9).toFixed(1)+' GB':Math.round(bytes/MB)+' MB';
const modelName=()=>'Gemma 4';
const native=()=>globalThis.Capacitor?.Plugins,desktop=()=>globalThis.somDesktop?.native===true;
/** {online, metered}. A computer's connection counts as one that costs nothing extra. */
async function readNetwork(){
 if(navigator.onLine===false)return {online:false,metered:false};
 const api=native()?.GemmaNative;if(!api?.network)return {online:true,metered:false};
 try{const n=await api.network();return {online:n?.online===true,metered:n?.metered!==false};}catch{return {online:true,metered:true};}
}
// Where Gemma reads handwriting itself, its reader is one more file of Gemma.
const loadReader=async()=>desktop()?import('./gemma-reader.js'):null;
async function erase(){const api=desktop()?native()?.MeetingInferenceNative:native()?.GemmaNative,call=api?.removeModels||api?.remove;return call?call.call(api,{}):{freed:0,left:0};}
export function createLocalAI({getText,getSpeech,installSpeech,reader=loadReader,removeAll=erase,network=readNetwork,store=globalThis.localStorage,wake=stayAwake,going=keepGoing,wait=(ms,fn)=>setTimeout(fn,ms)}){
 const listeners=new Set(),stops=new Set();
 let checked=false,busy=null,controller=null,timer=null,tries=0,forced=false,again=false,speechJob=null;
 const state={on:localAIOn(store),possible:false,reason:'',name:'',bytes:0,ready:false,progress:null,removing:false,problem:'',speech:{known:false,possible:false,reason:'',bytes:0,ready:false,progress:null,waiting:'',problem:''}};
 const tell=()=>{for(const f of listeners)try{f(state);}catch{/* one closed panel must not stop the others */}};
 const text=async()=>{const p=await getText({});return p?.available===true&&typeof p.create==='function'?p:Object.assign({missing:true},p);};
 async function look(){
  const p=await text(),m=p.missing?null:await reader().catch(()=>null);
  state.possible=!p.missing;state.reason=p.missing?p.reason||'':'';state.name=modelName(p.modelId);
  let ready=!p.missing;if(ready&&state.on){const model=p.create({});try{const s=await model.status();ready=s?.installed===true&&s.verified===true;}catch{ready=false;}finally{model.stop();}}
  const readerBytes=m?.DOWNLOAD_SIZE||0,readerReady=!m||await m.modelReady().catch(()=>false);
  state.textReady=ready&&state.on;state.reader=Boolean(m);state.readerReady=Boolean(m)&&readerReady;state.bytes=(p.missing?0:p.bytes||0)+readerBytes;state.remaining=(ready?0:p.bytes||0)+(readerReady?0:readerBytes);state.ready=state.on&&!p.missing&&ready&&readerReady;
 }
 async function lookSpeech(){const s=await getSpeech();Object.assign(state.speech,{known:true,possible:s.possible===true,reason:s.reason||'',bytes:s.bytes||0,...(s.possible===true&&s.ready===undefined?{}:{ready:s.ready===true})});}
 async function refresh(){await Promise.all([look().catch(()=>{}),speechJob?null:lookSpeech().catch(()=>{})]);checked=true;tell();return state;}
 /** Downloads what this device needs for summaries and handwriting, after the person asked for it. */
 function download(){
  if(busy)return busy;if(!state.on)return Promise.reject(Error(LOCAL_AI_OFF));
  controller=new AbortController();const signal=controller.signal;let told=()=>{};state.problem='';
  busy=(async()=>{
   await look();if(!state.possible)throw Error(state.reason);if(state.ready)return;const total=state.bytes;let done=total-state.remaining;state.progress={loaded:done,total};tell();
   const move=n=>{state.progress={loaded:Math.min(total,done+n),total};tell();told(state.progress.loaded,total);};
   const p=await text();if(!state.textReady){const model=p.create({signal});try{await model.install(x=>move(x.loaded||0));}finally{model.stop();}done+=p.bytes;move(0);}
   if(signal.aborted)throw new DOMException('Stopped','AbortError');
   const m=await reader().catch(()=>null);if(m&&!await m.modelReady()){await m.downloadReader({signal,progress:n=>move(n)});done+=m.DOWNLOAD_SIZE;}
  })().catch(e=>{if(!signal.aborted)state.problem=String(e?.message||e);if(!signal.aborted)throw e;}).finally(async()=>{busy=null;controller=null;state.progress=null;await refresh();});
  void wake(()=>busy.catch(()=>{}));void going('Downloading Gemma 4',far=>{told=far;return busy.catch(()=>{});});return busy;
 }
 const stop=()=>controller?.abort();
 async function turnOn(){try{store.setItem(KEY,'on');}catch{/* on is also what an unreadable store means */}state.on=true;state.problem='';await refresh();}
 /** Off first, so nothing new starts; then stop what runs, delete, and look that it is gone. */
 async function turnOff(){
  store.setItem(KEY,'off');if(store.getItem(KEY)!=='off')throw Error('The choice could not be saved on this device.');
  state.on=false;state.removing=true;state.problem='';tell();stop();for(const f of stops)try{f();}catch{/* deletion below stops it as well */}
  try{await busy?.catch(()=>{});const r=await removeAll();if(r?.left>0)throw Error('left');return r;}
  catch{state.problem='Some files could not be deleted. Close the app, open it again and try once more.';throw Error(state.problem);}
  finally{state.removing=false;await refresh();}
 }
 const later=ms=>{clearTimeout(timer);timer=wait(ms,()=>{void speech();});};
 /** Transcription comes by itself: at once on Wi-Fi, otherwise when there is Wi-Fi or the person asks. */
 async function speech({now=false}={}){
  if(now)forced=true;if(speechJob){/* it may be just ending: look again right after */again=!state.speech.progress;return speechJob;}
  speechJob=(async()=>{
   await lookSpeech();const s=state.speech;s.waiting='';if(!s.possible||s.ready)return;
   const net=await network();if(!net.online||net.metered&&!forced){s.waiting=net.online?'wifi':'offline';later(60000);return;}
   s.problem='';s.progress={loaded:0,total:s.bytes};tell();
   try{await going('Downloading transcription',far=>installSpeech({onProgress:p=>{s.progress={loaded:p.loaded||0,total:p.total||s.bytes};tell();far(s.progress.loaded,s.progress.total);}}));s.ready=true;tries=0;}
   catch(e){const offline=!(await network()).online;s.waiting=offline?'offline':'';s.problem=offline?'':String(e?.message||e);later(offline?60000:Math.min(30000*2**tries++,600000));}
  })().catch(()=>later(60000)).finally(async()=>{state.speech.progress=null;await lookSpeech().catch(()=>{});speechJob=null;tell();if(again){again=false;if(!state.speech.ready)later(0);}});
  return speechJob;
 }
 /** Once per start of the app. If the app closed while deleting, this finishes it. */
 async function begin(){
  if(!state.on)await removeAll().catch(()=>{});void refresh();
  const wake=()=>{if(!state.speech.ready&&state.speech.possible)void speech();};
  globalThis.addEventListener?.('online',wake);globalThis.document?.addEventListener?.('visibilitychange',()=>{if(!document.hidden)wake();});
  await speech();
  // A device that was too busy to answer at start-up is asked once more before "cannot" is taken as the answer.
  if(!state.speech.possible||!state.possible)wait(30000,()=>{void refresh().then(()=>speech());});
 }
 return {state,begin,refresh,network,download,stop,turnOn,turnOff,speech,get checked(){return checked;},get speechBusy(){return Boolean(speechJob&&state.speech.progress);},
  onChange:f=>{listeners.add(f);return ()=>listeners.delete(f);},whenOff:f=>{stops.add(f);return ()=>stops.delete(f);}};
}
let shared;
export async function localAI(){
 if(!hasLocalAI())return null;
 return shared??=(async()=>{const m=await import('./meeting-ai-pack.js');return createLocalAI({getText:m.probeText,getSpeech:m.speechState,installSpeech:m.installSpeech});})();
}
/** What is happening with transcription, in words. */
export function speechText(s){
 if(!s.known)return s.progress?'Getting transcription ready…':'Checking transcription…';if(!s.possible)return s.reason;if(s.ready)return 'Transcription is ready.';
 // All of it is here: what still takes a moment is trying it out on this device.
 if(s.progress)return s.progress.loaded>=s.progress.total?'Trying transcription out on this device…':'Getting transcription ready · '+Math.floor(s.progress.loaded/Math.max(1,s.progress.total)*100)+'%';
 if(s.waiting==='wifi')return 'Transcription downloads on Wi-Fi ('+sizeText(s.bytes)+').';if(s.waiting==='offline')return 'Transcription downloads when you are online ('+sizeText(s.bytes)+').';
 if(s.problem)return 'The transcription download stopped. It tries again by itself.';return 'Getting transcription ready…';
}
export const speechCanStart=s=>s.possible&&!s.ready&&!s.progress&&(s.waiting==='wifi'||Boolean(s.problem));
/** The switch and its lines, beside sign-in. ui: {el,button,toast}. */
export function mountLocalAIPanel(host,ai,ui){
 const {el,button,toast}=ui,quiet=p=>p.catch(()=>{});
 // Both can be undone, so neither asks first. A connection that costs money waits for the button.
 const turnedOff=async()=>{try{const r=await ai.turnOff();toast('Local AI is off.'+(r?.freed>MB?' '+sizeText(r.freed)+' freed.':''));}catch(e){toast(e.message);}};
 const turnedOn=async()=>{await ai.turnOn();if(!(await ai.network()).metered)void quiet(ai.download());};
 let opened=false,making=0;
 function draw(){
  const s=ai.state,speech=s.speech,label=el('strong','Local AI on this device'),row=el('div',undefined,{class:'local-ai-row'}),lines=[];
  if(s.possible){const box=el('input',undefined,{type:'checkbox',role:'switch','aria-label':'Local AI on this device'});box.checked=s.on;box.disabled=s.removing||!ai.checked;box.onchange=()=>{const on=box.checked;box.checked=s.on;void (on?turnedOn:turnedOff)();};const wrap=el('label',undefined,{class:'switch'});wrap.append(label,box);row.append(wrap);}else row.append(label);
  const line=(text,...more)=>{const p=el('p',text,{class:'muted small'});p.append(...more);lines.push(p);};
  if(!ai.checked)line('Checking…');
  else if(!s.possible)line((s.reason||tooSmall())+' Copy the transcript into ChatGPT or Claude instead.');
  else if(s.removing)line('Deleting the downloaded models…');
  else if(!s.on)line('Off. Meetings still record and transcribe.');
  else if(s.progress)line('Downloading '+s.name+' · '+Math.floor(s.progress.loaded/Math.max(1,s.progress.total)*100)+'% ',button('Stop',()=>ai.stop(),'link'));
  else if(s.ready)line('Gemma 4 writes summaries and turns handwriting into text ('+sizeText(s.bytes)+').');
  else line('Summaries and handwriting to text. ',button('Download · '+sizeText(s.remaining||s.bytes),()=>quiet(ai.download()),'primary'));
  if(s.problem)line(s.problem+' ',...(!s.on?[button('Delete again',async()=>{try{await ai.turnOff();}catch(e){toast(e.message);}},'link')]:[]));
  if(ai.checked)line(speechText(speech)+' ',...(speechCanStart(speech)?[button(speech.waiting?'Download now':'Try now',()=>{void ai.speech({now:true});},'link')]:[]));
  if(making)line('Making notes'+(making>1?' for '+making+' meetings':'')+'. ',button('Stop',()=>quiet((async()=>{await globalThis.notebooksMeetingProcessing?.stopAll?.();toast('Stopped. The recording and what was written are kept.');})()),'link'));
  const speed=speedLines();if(ai.checked&&speed.length){const more=el('details',undefined,{class:'muted small'});more.open=opened;more.ontoggle=()=>{opened=more.open;};more.append(el('summary','How fast it runs here'),...speed.map(x=>el('p',x)));lines.push(more);}
  host.replaceChildren(row,...lines);
 }
 // Notes that are being made here, also for a meeting that is not open.
 globalThis.addEventListener?.('som-meeting-processing',e=>{const n=(e.detail?.active?1:0)+(e.detail?.queued||0);if(n!==making){making=n;draw();}});
 draw();return ai.onChange(draw);
}
