// AI that runs on this device. Transcription is always on and downloads by itself.
// Everything else (the model that writes summaries, and handwriting to text) is this
// person's choice, for this device alone: the choice is kept here and never synced.
import {stayAwake} from './stay-awake.js';
import {TEXT_MODELS,isTextModel,GEMMA_PICTURES} from './text-models.js';
import {speedLines} from './speed-log.js';
const KEY='som.localAI.v1',MB=1e6;
/** The one place that says whether this app has AI models at all. A browser has none. */
export const hasLocalAI=(cap=globalThis.Capacitor)=>cap?.isNativePlatform?.()===true&&['android','ios','macos','windows','linux'].includes(cap.getPlatform?.());
export const LOCAL_AI_OFF='Local AI is off on this device.';
export const localAIOn=(store=globalThis.localStorage)=>{try{return store?.getItem(KEY)!=='off';}catch{return true;}};
export const sizeText=bytes=>bytes>=1e9?(bytes/1e9).toFixed(1)+' GB':Math.round(bytes/MB)+' MB';
const modelName=id=>id?.startsWith('gemma')?'Gemma 4':isTextModel(id)?TEXT_MODELS[id].name:'the summary model';
const native=()=>globalThis.Capacitor?.Plugins,desktop=()=>globalThis.somDesktop?.native===true;
/** {online, metered}. A computer's connection counts as one that costs nothing extra. */
async function readNetwork(){
 if(navigator.onLine===false)return {online:false,metered:false};
 const api=native()?.GemmaNative;if(!api?.network)return {online:true,metered:false};
 try{const n=await api.network();return {online:n?.online===true,metered:n?.metered!==false};}catch{return {online:true,metered:true};}
}
// Where Gemma reads handwriting itself, its reader is one more file of Gemma.
const loadReader=async()=>{if(globalThis.somDesktop?.handwriting==='gemma'){const {modelReady,downloadReader}=await import('../trocr-assets.mjs');return {DOWNLOAD_SIZE:GEMMA_PICTURES,modelReady,downloadReader};}const m=await import('../trocr.mjs');return desktop()&&m.canLocalOCR()?m:null;};
async function erase(){const api=desktop()?native()?.MeetingInferenceNative:native()?.GemmaNative,call=api?.removeModels||api?.remove;return call?call.call(api,{}):{freed:0,left:0};}
export function createLocalAI({getText,getSpeech,installSpeech,reader=loadReader,removeAll=erase,network=readNetwork,store=globalThis.localStorage,wake=stayAwake,wait=(ms,fn)=>setTimeout(fn,ms)}){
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
  controller=new AbortController();const signal=controller.signal;state.problem='';
  busy=(async()=>{
   await look();if(!state.possible)throw Error(state.reason);if(state.ready)return;const total=state.bytes;let done=total-state.remaining;state.progress={loaded:done,total};tell();
   const move=n=>{state.progress={loaded:Math.min(total,done+n),total};tell();};
   const p=await text();if(!state.textReady){const model=p.create({signal});try{await model.install(x=>move(x.loaded||0));}finally{model.stop();}done+=p.bytes;move(0);}
   if(signal.aborted)throw new DOMException('Stopped','AbortError');
   const m=await reader().catch(()=>null);if(m&&!await m.modelReady()){await m.downloadReader({signal,progress:n=>move(n)});done+=m.DOWNLOAD_SIZE;}
  })().catch(e=>{if(!signal.aborted)state.problem=String(e?.message||e);if(!signal.aborted)throw e;}).finally(async()=>{busy=null;controller=null;state.progress=null;await refresh();});
  void wake(()=>busy.catch(()=>{}));return busy;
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
   try{await installSpeech({onProgress:p=>{s.progress={loaded:p.loaded||0,total:p.total||s.bytes};tell();}});s.ready=true;tries=0;}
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
 return {state,begin,refresh,download,stop,turnOn,turnOff,speech,get checked(){return checked;},get speechBusy(){return Boolean(speechJob&&state.speech.progress);},
  onChange:f=>{listeners.add(f);return ()=>listeners.delete(f);},whenOff:f=>{stops.add(f);return ()=>stops.delete(f);}};
}
let shared;
export async function localAI(){
 if(!hasLocalAI())return null;
 return shared??=(async()=>{const m=await import('./meeting-ai-pack.js');return createLocalAI({getText:m.probeText,getSpeech:m.speechState,installSpeech:m.installSpeech});})();
}
/** What the person can do when this device does not do it. */
export const elsewhere={summary:'Press Copy transcript and paste it into ChatGPT or Claude, or press Create notes on another device with the same Google Drive.'};
/** What is happening with transcription, in words. */
export function speechText(s){
 if(!s.known)return s.progress?'Getting transcription ready…':'Checking transcription…';if(!s.possible)return s.reason;if(s.ready)return 'Transcription is ready on this device.';
 if(s.progress)return 'Getting transcription ready · '+Math.floor(s.progress.loaded/Math.max(1,s.progress.total)*100)+'%';
 if(s.waiting==='wifi')return 'Transcription downloads on Wi-Fi ('+sizeText(s.bytes)+').';if(s.waiting==='offline')return 'Transcription downloads when you are online ('+sizeText(s.bytes)+').';
 if(s.problem)return 'The transcription download stopped. It tries again by itself.';return 'Getting transcription ready…';
}
export const speechCanStart=s=>s.possible&&!s.ready&&!s.progress&&(s.waiting==='wifi'||Boolean(s.problem));
/** The switch and its lines, beside sign-in. ui: {el,button,modal,actions,close,toast}. */
export function mountLocalAIPanel(host,ai,ui){
 const {el,button,modal,actions,close,toast}=ui,quiet=p=>p.catch(()=>{});
 const askOff=()=>{const s=ai.state,ways=el('ul');
  const stored=Math.max(0,s.bytes-(s.remaining??s.bytes)),names=[s.textReady?s.name:'',s.readerReady?'the handwriting reader':''].filter(Boolean).join(' and ');
  ways.append(el('li',s.progress?'The download stops, and what has arrived is deleted.':stored?'This deletes '+(names||'the downloaded models')+' and frees about '+sizeText(stored)+'.':'Nothing is downloaded yet, so there is nothing to delete.'),
   el('li','Handwriting to text and summaries stop on this device. A summary being written now stops too.'),el('li','Your notes, transcripts and recordings stay. Meetings still record and transcribe.'),el('li','For a summary: '+elsewhere.summary));
  modal('Turn off local AI on this device?',ways,actions(button('Cancel',()=>{close();draw();}),button('Turn off and delete',async()=>{close();try{const r=await ai.turnOff();toast('Local AI is off.'+(r?.freed>MB?' '+sizeText(r.freed)+' freed.':''));}catch(e){toast(e.message);}},'primary')));};
 const askOn=()=>{const s=ai.state;modal('Turn on local AI on this device?',el('p','This downloads '+(s.name||'the models')+(s.reader?' and the handwriting reader':'')+', '+sizeText(s.bytes)+', once. It writes summaries and turns handwriting into text here. Nothing you write or record is sent anywhere for it.'),el('p','Use Wi-Fi if mobile data costs you money.',{class:'muted'}),
  actions(button('Cancel',()=>{close();draw();}),button('Turn on and download',async()=>{close();await ai.turnOn();void quiet(ai.download());},'primary')));};
 let opened=false;
 function draw(){
  const s=ai.state,speech=s.speech,label=el('strong','Local AI on this device'),row=el('div',undefined,{class:'local-ai-row'}),lines=[];
  if(s.possible){const box=el('input',undefined,{type:'checkbox',role:'switch','aria-label':'Local AI on this device'});box.checked=s.on;box.disabled=s.removing||!ai.checked;box.onchange=()=>{const on=box.checked;box.checked=s.on;(on?askOn:askOff)();};const wrap=el('label',undefined,{class:'switch'});wrap.append(label,box);row.append(wrap);}else row.append(label);
  const line=(text,...more)=>{const p=el('p',text,{class:'muted small'});p.append(...more);lines.push(p);};
  if(!ai.checked)line('Checking…');
  else if(!s.possible)line('Summaries and handwriting to text do not run on this device. '+s.reason);
  else if(s.removing)line('Deleting the downloaded models…');
  else if(!s.on)line('Off. Meetings still record and transcribe. For a summary, copy the transcript into ChatGPT or Claude.');
  else if(s.progress)line('Downloading '+s.name+' · '+Math.floor(s.progress.loaded/Math.max(1,s.progress.total)*100)+'% ',button('Stop',()=>ai.stop(),'link'));
  else if(s.ready)line(s.name+' writes summaries and turns handwriting into text here ('+sizeText(s.bytes)+').');
  else line('Writes summaries and turns handwriting into text here. ',button('Download · '+sizeText(s.remaining||s.bytes),()=>quiet(ai.download()),'primary'));
  if(s.problem)line(s.problem+' ',...(!s.on?[button('Delete again',async()=>{try{await ai.turnOff();}catch(e){toast(e.message);}},'link')]:[]));
  if(ai.checked)line(speechText(speech)+' ',...(speechCanStart(speech)?[button(speech.waiting?'Download now':'Try now',()=>{void ai.speech({now:true});},'link')]:[]));
  const speed=speedLines();if(ai.checked&&speed.length){const more=el('details',undefined,{class:'muted small'});more.open=opened;more.ontoggle=()=>{opened=more.open;};more.append(el('summary','How fast it runs here'),...speed.map(x=>el('p',x)));lines.push(more);}
  host.replaceChildren(row,...lines);
 }
 draw();return ai.onChange(draw);
}
