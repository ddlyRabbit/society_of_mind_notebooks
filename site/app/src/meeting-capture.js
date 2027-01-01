import {CHUNK_MS,MAX_CHUNK_BYTES,MAX_RECORD_MS,audioMime,sha256,chunkRecord} from './meeting-model.js';
import {isAudioBytes} from './audio.js';
import {runningPieces} from './meeting-running.js';
const nativeBridge=()=>globalThis.Capacitor?.isNativePlatform?.()?globalThis.Capacitor?.Plugins?.MeetingNative:null;
export function captureCapability(){const native=nativeBridge();return {native:!!native,available:!!native||!!(navigator.mediaDevices?.getUserMedia&&globalThis.MediaRecorder),background:native?'Native microphone capture with visible operating-system controls.':'Browser control is limited: minimized/hidden pages may be throttled; closing the browser or suspending the device stops recording.'};}
// Android has no permission question for showing a recording at the top of the screen, only a setting, and a phone
// maker's own switch may be off while Android says yes. So the app asks, once, whatever Android reports.
const LIVE_KEY='som-live-updates-asked';
export async function askAboutLiveUpdates(ask){
 const native=nativeBridge();if(!native?.liveUpdates||localStorage.getItem(LIVE_KEY)||(await native.liveUpdates())?.supported!==true)return;
 localStorage.setItem(LIVE_KEY,'1');if(await ask()===true)await native.openLiveUpdates();
}
function args(scope,id){return {scope,id};}
function decodeBase64(value){if(typeof value!=='string'||value.length>Math.ceil(MAX_CHUNK_BYTES/3)*4+8)throw Error('Oversized native audio');return Uint8Array.from(atob(value),x=>x.charCodeAt(0));}
export async function readNativeStatus(scope,id){const native=nativeBridge();return native?native.status(args(scope,id)):null;}
export async function recoverNativeChunks(scope,id,store,{signal,onChunk}={}){
 const native=nativeBridge();if(!native)return null;
 const status=await native.status(args(scope,id));if(status.state==='missing'||status.state==='deleted')return status;
 const known=new Map((await store.list(scope,id)).map(c=>[c.index,c]));for(const raw of status.chunks||[]){
  if(signal?.aborted)break;if(raw.recordingId!==id)throw Error('Recording journal identity mismatch');
  let rec=known.get(raw.index);if(rec&&raw.sha256!=null&&(rec.sha256!==raw.sha256||rec.size!==raw.size||rec.source!==raw.source||rec.startMs!==raw.startMs||rec.durationMs!==raw.durationMs))throw Error('Native audio identity changed');if(!rec){const bytes=decodeBase64((await native.readChunk({...args(scope,id),index:raw.index})).base64);
   if(!isAudioBytes(bytes,raw.mime)||bytes.length!==raw.size)throw Error('Private native recording failed integrity validation');
   const digest=await sha256(bytes);if(raw.sha256!=null&&raw.sha256!==digest)throw Error('Private native audio digest mismatch');rec=chunkRecord({...raw,sha256:digest});if(signal?.aborted)break;await store.put(scope,id,rec,bytes);
  }await onChunk?.(rec);
 }return status;
}
export async function nativeCommand(scope,id,method){const b=nativeBridge();if(!b||!['pause','resume','stop'].includes(method))throw Error('Native audio control unavailable');return b[method](args(scope,id));}
export async function purgeNative(scope,id){const native=nativeBridge();if(native)await native.purge({...args(scope,id),confirmed:true});}
function recorderSettings(){const choices=['audio/mp4;codecs=mp4a.40.2','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus','audio/mp4'];const mimeType=choices.find(x=>MediaRecorder.isTypeSupported?.(x));if(!mimeType)throw Error('No supported local recording format');return {mimeType,audioBitsPerSecond:48000};}
function monotonic(){return performance.now();}
// A piece is a little shorter than CHUNK_MS, so that two of them with what they share fit into the 30 seconds that are
// heard in one go. A recorder drops its last unfinished bit of up to 60 ms, so it goes on for a moment beside the next one.
const PIECE_MS=CHUNK_MS-250,SHARED_MS=110;
// The time of a recording, as on Android: it stands still from a pause, or the end, until sound is recorded again. So the
// timer, the pieces, the notes and the longest length all leave a pause out. Two sources share one clock, and it stands
// still when the last of them has stopped.
class RecordingClock{
 constructor(){this.base=monotonic();this.held=0;this.on=new Set();}
 now(){return this.held??Math.max(0,Math.min(MAX_RECORD_MS,Math.round(monotonic()-this.base)));}
 run(source){this.on.add(source);if(this.held!==null){this.base=monotonic()-this.held;this.held=null;}}
 hold(source){this.on.delete(source);if(!this.on.size)this.held=this.now();}
}
class WebCapture{
 constructor({stream,scope,id,store,onChunk,onState,authorize,source,clock,indexStart=0,indexStride=1,keepTracksOnPause=false}){this.authorize=authorize;this.stream=stream;this.scope=scope;this.id=id;this.store=store;this.onChunk=onChunk;this.onState=onState;this.clock=clock??new RecordingClock();this.startedAt=Date.now();this.state='starting';this.rec=null;this.index=indexStart;this.indexStride=indexStride;this.source=source;this.keepTracksOnPause=keepTracksOnPause;this.reason='';this.pending=Promise.resolve();this.parts=[];this.bytes=0;this.timer=null;this.endReason=null;this.closed=false;this.restartEpoch=0;for(const t of stream.getAudioTracks())t.addEventListener('ended',()=>this.stop('interrupted',(this.source==='remote'?'Shared audio access ended':'Microphone access ended')).catch(()=>{}),{once:true});}
 elapsed(){return this.clock.now();}
 status(){return {state:this.state,startedAt:this.startedAt,elapsedMs:this.elapsed(),reason:this.reason,background:false,mime:this.mime,bitrate:48000};}
 emit(){this.onState?.(this.status());}
 async start(){if(this.closed)throw Error('Recording closed');await globalThis.somWeb?.ready(this.stream);if(!this.closed)this.begin();}
 begin(){
  if(this.closed||this.elapsed()>=MAX_RECORD_MS||this.index>4095)throw Error('Recording duration or chunk limit');
  const settings=recorderSettings(),rec=new MediaRecorder(this.stream,settings),mime=audioMime(rec.mimeType||settings.mimeType),index=this.index,start=this.elapsed(),parts=[],before=this.pending;
  let drafts=globalThis.somWeb?null:Promise.resolve(),bytesSoFar=0,handed=false,turning=false,timer=0,settle;
  rec.start(1000);this.clock.run(this);this.pending=new Promise(ok=>settle=ok);this.index+=this.indexStride;this.rec=rec;this.mime=mime;this.chunkStart=start;this.state='recording';this.endReason=null;
  // Hand over to the next recorder first, then finish this one.
  const turn=()=>{if(turning||rec.state!=='recording')return;if(this.elapsed()>=MAX_RECORD_MS){this.endReason=['stopped','Maximum recording duration reached'];rec.stop();return;}
   turning=true;const epoch=this.restartEpoch;void Promise.resolve().then(()=>this.authorize?.()).then(()=>{if(this.closed||this.restartEpoch!==epoch||rec.state!=='recording')return;try{this.begin();handed=true;}catch{/* a browser that allows one recorder at a time: start again after this one */}if(handed)setTimeout(()=>{if(rec.state!=='inactive')rec.stop();},SHARED_MS);else rec.stop();},e=>{if(this.restartEpoch===epoch&&!this.closed&&rec.state==='recording'){this.endReason=['interrupted',e.message];rec.stop();}});};
  rec.ondataavailable=event=>{if(!event.data?.size)return;bytesSoFar+=event.data.size;parts.push(event.data);globalThis.somWeb?.part({id:this.id,index,startMs:start,mime,...(this.source?{source:this.source}:{})},event.data);const part=parts.length-1;if(drafts)drafts=drafts.then(()=>runningPieces.keep(this.scope,this.id,{index,part,startMs:start,mime,source:this.source},event.data)).catch(()=>{/* the finished piece is still saved as before */});
   if(bytesSoFar>MAX_CHUNK_BYTES&&!handed){this.endReason=['interrupted','Browser audio buffering exceeded the safe chunk limit'];if(rec.state!=='inactive')rec.stop();}
   else if(this.elapsed()-start>=PIECE_MS)turn();};
  rec.onerror=()=>{if(!handed)this.endReason=['interrupted','Browser microphone interrupted'];if(rec.state!=='inactive')rec.stop();else{settle();if(!handed)this.finishStopped();}};
  rec.onstop=()=>{clearTimeout(timer);const end=this.elapsed(),reason=handed?null:this.endReason;if(this.rec===rec)this.rec=null;if(reason)this.clock.hold(this);
   if(!handed&&!reason&&!this.closed){const epoch=this.restartEpoch;void Promise.resolve().then(()=>this.authorize?.()).then(()=>{if(!this.closed&&this.restartEpoch===epoch&&this.state==='recording')this.begin();}).catch(e=>{if(this.restartEpoch===epoch&&!this.closed){this.clock.hold(this);this.closed=true;this.state='interrupted';this.reason=e.message;this.stopTracks();this.emit();}});}
   before.then(async()=>{
    if(!parts.length)return;const blob=new Blob(parts,{type:mime}),bytes=new Uint8Array(await blob.arrayBuffer());
    if(bytes.length>MAX_CHUNK_BYTES||!isAudioBytes(bytes,mime))throw Error('Invalid or oversized local audio chunk');
    let durationMs=Math.max(1,end-start);const C=globalThis.AudioContext||globalThis.webkitAudioContext;if(C){const context=new C();try{const decoded=await context.decodeAudioData(bytes.buffer.slice(0));if(decoded.duration>0)durationMs=Math.round(decoded.duration*1000);}catch{}finally{await context.close().catch(()=>{});}}
    const row=chunkRecord({recordingId:this.id,index,startMs:start,durationMs,mime,size:bytes.length,sha256:await sha256(bytes),...(this.source?{source:this.source}:{})});
    await this.store.put(this.scope,this.id,row,bytes);await this.onChunk?.(row);globalThis.somWeb?.partDone(this.id,index);if(drafts)void drafts.then(()=>runningPieces.drop(this.scope,this.id,index)).catch(()=>{});
   }).catch(error=>{this.reason=error.message||'Audio storage failed';this.state='interrupted';this.closed=true;this.storageFailed=true;this.clock.hold(this);this.endReason=['interrupted',this.reason];if(this.rec&&this.rec.state!=='inactive')try{this.rec.stop();}catch{}this.stopTracks();}).then(()=>{if(reason&&!this.storageFailed){this.state=reason[0];this.reason=reason[1];if(reason[0]!=='paused'){this.closed=true;this.stopTracks();}}this.emit();settle();});
  };
  this.emit();timer=setTimeout(turn,Math.min(PIECE_MS,MAX_RECORD_MS-this.elapsed()));
 }
 stopTracks(){for(const t of this.stream.getTracks())t.stop();}
 finishStopped(){this.clock.hold(this);this.closed=true;this.state='interrupted';this.reason=this.endReason?.[1]||'Microphone capture ended';this.stopTracks();this.emit();}
 async end(state,reason=''){if(this.closed){await this.pending;return;}this.restartEpoch++;this.endReason=[state,reason];if(this.rec&&this.rec.state!=='inactive'){const prior=this.rec;const done=new Promise(ok=>prior.addEventListener('stop',ok,{once:true}));prior.stop();await done;await this.pending;}else{this.clock.hold(this);this.state=state;this.reason=reason;if(state!=='paused'){this.closed=true;this.stopTracks();}this.emit();await this.pending;}}
 async pause(){if(this.state==='recording'){await this.end('paused');if(this.keepTracksOnPause){for(const t of this.stream.getAudioTracks())t.enabled=false;}else this.stopTracks();}} // paused microphone is released, never hidden capture
 async resume(){if(this.state!=='paused'||this.closed)return;if(this.keepTracksOnPause){await this.authorize?.();if(this.closed||this.stream.getAudioTracks().some(t=>t.readyState!=='live'))throw Error('Selected recording source ended');for(const t of this.stream.getAudioTracks())t.enabled=true;this.begin();return;}this.stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,sampleRate:{ideal:16000}},video:false});try{await this.authorize?.();}catch(e){this.stopTracks();throw e;}if(this.closed){this.stopTracks();throw Error('Recording authorization changed');}for(const t of this.stream.getAudioTracks())t.addEventListener('ended',()=>this.stop('interrupted',(this.source==='remote'?'Shared audio access ended':'Microphone access ended')).catch(()=>{}),{once:true});await globalThis.somWeb?.ready(this.stream);if(!this.closed)this.begin();}
 async stop(state='stopped',reason=''){return this.end(state,reason);}
}
// Separate real audio tracks, shared monotonic timeline, never mix or replay
// either source in the app. Source failure stops both and preserves chunks.
class OnlineWebCapture {
 constructor(opt){this.scope=opt.scope;this.id=opt.id;this.authorize=opt.authorize;this.onChunk=opt.onChunk;this.onState=opt.onState;this.prepared=opt.preparedOnline;this.clock=new RecordingClock();this.startedAt=Date.now();this.state='starting';this.closed=false;this.stopping=false;this.reason='';this.silenceSince=null;this.children=[['microphone',this.prepared.microphone,0],['remote',this.prepared.remote,1]].map(([source,stream,indexStart])=>new WebCapture({...opt,source,stream,indexStart,indexStride:2,clock:this.clock,keepTracksOnPause:true,onChunk:rec=>this.onChunk?.(rec),onState:s=>{if(s.state==='interrupted'&&!this.stopping)void this.stop('interrupted',source+' source interrupted: '+(s.reason||'source ended'));else if(s.state==='stopped'&&!this.stopping)void this.stop('stopped',s.reason);}}));for(const t of this.prepared.display.getVideoTracks())t.addEventListener('ended',()=>void this.stop('interrupted','Shared online source ended'),{once:true});}
 status(){const levels=this.prepared.levels?.()||{remote:null,microphone:null},now=monotonic();if(this.state==='recording'&&levels.remote!==null&&levels.remote<.0006){this.silenceSince??=now;}else this.silenceSince=null;return {state:this.state,startedAt:this.startedAt,elapsedMs:this.clock.now(),reason:this.reason,mode:'online',sourceLevels:levels,remoteSilent:this.silenceSince!==null&&now-this.silenceSince>4000,background:false};}
 emit(){this.onState?.(this.status());}
 async start(){try{await this.authorize?.();if(this.children.some(c=>c.stream.getAudioTracks().some(t=>t.readyState!=='live')))throw Error('Selected recording source ended');await Promise.all(this.children.map(c=>c.start()));this.state='recording';this.emit();}catch(e){await this.stop('interrupted','Online source did not start');throw e;}}
 async pause(){if(this.closed||this.state!=='recording')return;try{await Promise.all(this.children.map(c=>c.pause()));this.state='paused';this.emit();}catch(e){await this.stop('interrupted','Online pause failed');throw e;}}
 async resume(){if(this.closed||this.state!=='paused')return;try{await this.authorize?.();await Promise.all(this.children.map(c=>c.resume()));this.state='recording';this.emit();}catch(e){await this.stop('interrupted','Online source unavailable on resume');throw e;}}
 async stop(state='stopped',reason=''){if(this.stopping)return this.stopTask;if(this.closed)return;this.stopping=true;this.reason=reason;this.stopTask=(async()=>{const results=await Promise.allSettled(this.children.map(c=>c.stop(state,reason)));this.prepared.stop();const failed=results.some(x=>x.status==='rejected')||this.children.some(c=>c.storageFailed);this.state=failed?'interrupted':state;if(failed)this.reason='Audio finalization failed; retained completed chunks';this.closed=true;this.emit();})();return this.stopTask;}
}
class NativeCapture{
 constructor(opt){Object.assign(this,opt);this.native=nativeBridge();this.startedAt=Date.now();this.state='starting';this.current={state:'starting',elapsedMs:0};this.closed=false;this.polling=false;this.timer=null;}
 status(){
  if(this.current.state!=='recording')return this.current;
  const elapsedMs=Math.min(MAX_RECORD_MS,(this.current.elapsedMs||0)+Math.max(0,Math.floor(monotonic()-this.sampledAt)));
  return {...this.current,elapsedMs};
 }
 async start(){await this.native.start({...args(this.scope,this.id),consent:true,...(this.mode==='online'?{mode:'online',sourceToken:this.preparedOnline?.sourceToken,microphone:this.preparedOnline?.microphoneEnabled!==false}:{mode:'in-person'})});await this.tick();if(!this.closed)this.timer=setInterval(()=>this.tick().catch(()=>{}),1800);}
 async tick(){if(this.polling||this.closed)return;this.polling=true;
  try{const sampledAt=monotonic(),status=await recoverNativeChunks(this.scope,this.id,this.store,{onChunk:this.onChunk});this.sampledAt=sampledAt;this.current=status;this.state=status.state;this.onState?.(status);if(['stopped','interrupted','deleted','missing'].includes(status.state)){this.closed=true;clearInterval(this.timer);}}
  catch(error){this.onState?.({...this.current,reason:error.message||'Retry to retrieve finalized chunks'});}finally{this.polling=false;}
 }
 async pause(){await this.native.pause(args(this.scope,this.id));await this.tick();}
 async resume(){await this.native.resume(args(this.scope,this.id));await this.tick();}
 async stop(){if(this.closed)return;try{await this.native.stop(args(this.scope,this.id));}catch(e){if(!['stopped','interrupted'].includes((await this.native.status(args(this.scope,this.id))).state))throw e;}
  for(let i=0;i<20&&!this.closed;i++){await new Promise(r=>setTimeout(r,150));await this.tick();}if(!this.closed)throw Error('Waiting for native audio finalization; retry status');
 }
}
let active=null;
export function activeCapture(){return active;}
export async function beginCapture(options){const hooks=options;
 if(active&&!active.capture.closed){options.preparedOnline?.stop?.();throw Error('A recording is already active. Stop it before starting another.');}
 const {scope,id,consent,docId,sectionId,journal}=options;let over;globalThis.somWeb?.holdRecording(id,new Promise(r=>over=r));options={...options,onState:s=>{if(!["starting","recording","paused"].includes(s.state))over();return hooks.onState?.(s);},onChunk:c=>hooks.onChunk?.(c)};if(consent!==true)throw Error('Explicit consent is required');
 const capability=captureCapability();if(!capability.available)throw Error('Microphone recording unavailable in this browser');
 let capture;
 try{await options.authorize?.();}catch(e){options.preparedOnline?.stop?.();throw e;}if(capability.native)capture=new NativeCapture(options);
 else if(options.mode==='online'){if(!options.preparedOnline?.remote||!options.preparedOnline?.microphone)throw Error('Both online audio and microphone sources are required');capture=new OnlineWebCapture(options);}
 else{if(!globalThis.isSecureContext)throw Error('Microphone recording requires a secure app connection');const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,sampleRate:{ideal:16000}},video:false});try{await options.authorize?.();}catch(e){for(const track of stream.getTracks())track.stop();throw e;}capture=new WebCapture({...options,stream});}
 active={scope,id,docId,sectionId,journal,capture};try{await capture.start();return capture;}catch(e){active=null;capture.stopTracks?.();options.preparedOnline?.stop?.();throw e;}
}
export async function stopActive(scope,id){if(active&&active.scope===scope&&active.id===id){await active.capture.stop();return;}const native=nativeBridge();if(native){const status=await native.status(args(scope,id));if(['recording','paused','starting'].includes(status.state))await native.stop(args(scope,id));}}
export function installMeetingLifecycle(){
 if(globalThis.notebooksMeetingLifecycle)return;
 Object.defineProperty(globalThis,'notebooksMeetingLifecycle',{value:Object.freeze({
  invalidate({docId,reason}={}){const current=active;if(current&&(!docId||current.docId===docId)){current.invalidated=true;void current.capture.stop('interrupted','Notebook access changed; recording stopped').catch(()=>{});}
   // Also stop a native service recovered after a WebView reload. No data is returned.
   if(!docId||!current||current.docId===docId){void nativeBridge()?.invalidate?.({reason:'private-context-changed'}).catch(()=>{});}
  }
 }),writable:false,configurable:false});
}

// A small in-app control only; never request OS overlay permission or display
// notebook titles. Native background notification/microphone indicator is the
// platform's own control. Browsers may still suspend or terminate capture.
export function mountRecordingIndicator(root,{open,report=()=>{},canResume=()=>true}={}){
 if(!root)return ()=>{};
 const native=nativeBridge();
 if(native&&globalThis.Capacitor.getPlatform?.()==='android'){
  // The foreground service owns controls, including while a permission dialog is open.
  root.hidden=true;
  const listener=Promise.resolve(native.addListener?.('openRecording',async event=>{
   const current=activeCapture();
   if(!current?.capture.native||current.capture.closed||event?.id!==current.id)return;
   try{await open?.(current);}catch(e){report(e);}
  })).catch(report);
  return ()=>{void listener.then(handle=>handle?.remove()).catch(report);};
 }
 let busy=false,pip=null,pipCapture=null,pipNodes=null,pipTimer=null;
 const label=document.createElement('span'),go=document.createElement('button'),pause=document.createElement('button'),stop=document.createElement('button'),float=document.createElement('button');go.textContent='Open';stop.textContent='Stop';float.textContent='Float';go.setAttribute('aria-label','Open recording notebook');stop.setAttribute('aria-label','Stop active recording');pause.setAttribute('aria-label','Pause active recording');float.setAttribute('aria-label','Open floating recording controls over other apps');for(const b of [go,pause,stop,float])b.type='button';root.replaceChildren(label,go,pause,stop,float);
 const pipAPI=globalThis.documentPictureInPicture,pipSupported=!globalThis.Capacitor?.isNativePlatform?.()&&typeof pipAPI?.requestWindow==='function';if(!pipSupported)root.title='Floating status is not supported here. Use the in-app controls or system microphone indicator.';float.hidden=!pipSupported;
 const fmt=ms=>{const n=Math.max(0,Math.floor((Number(ms)||0)/1000));return [String(Math.floor(n/3600)).padStart(2,'0'),String(Math.floor(n%3600/60)).padStart(2,'0'),String(n%60).padStart(2,'0')].join(':');};
 function releasePip(closeWindow=false){const window=pip,timer=pipTimer;pip=null;pipCapture=null;pipNodes=null;pipTimer=null;if(timer!=null)try{window?.clearInterval(timer);}catch{}if(closeWindow)try{window?.close();}catch{}}
 function refresh(){const current=activeCapture(),status=current?.capture.status(),show=current&&!current.invalidated&&!current.capture.closed&&(!current.capture.native||status.state!=='starting')&&['starting','recording','paused'].includes(status?.state);root.hidden=!show;document.body.classList.toggle('recording-visible',!!show);if(pip&&(!show||pipCapture!==current))releasePip(true);if(!show)return;label.dataset.state=status.state;label.textContent=(status.state==='paused'?'Ⅱ Paused ':status.state==='starting'?'Starting ':'● REC ')+fmt(status.elapsedMs);pause.textContent=status.state==='paused'?'Resume':'Pause';pause.setAttribute('aria-label',pause.textContent+' active recording');pause.disabled=busy||status.state==='starting'||status.state==='paused'&&!canResume();go.disabled=busy||!current.sectionId;stop.disabled=busy;float.disabled=busy||Boolean(pip);if(pipNodes){pipNodes.label.textContent=label.textContent;pipNodes.pause.textContent=pause.textContent;pipNodes.pause.disabled=pause.disabled;pipNodes.stop.disabled=stop.disabled;}}
 const action=fn=>async()=>{if(busy)return;const current=activeCapture();if(!current||current.capture.closed||current.invalidated)return;busy=true;refresh();try{await fn(current);}catch(e){report(e);}finally{busy=false;refresh();}};
 go.onclick=action(a=>open?.(a));pause.onclick=action(async a=>{if(a.capture.status().state==='paused'&&!canResume())throw Error('Update required before resuming. Stop to save the recording.');try{await a.capture.authorize?.();if(a!==activeCapture()||a.invalidated)throw Error('Recording changed');if(a.capture.status().state==='paused')await a.capture.resume();else await a.capture.pause();}catch(e){if(a===activeCapture()&&!a.capture.closed)await a.capture.stop('interrupted','Recording authorization changed').catch(()=>{});throw e;}});stop.onclick=action(a=>stopActive(a.scope,a.id));
 // requestWindow must occur within this explicit click's user activation.
 // It creates a blank window first; only populate after exact capture authority
 // is rechecked, and never expose names, transcript, notes, account or IDs.
 float.onclick=async()=>{const a=activeCapture();if(!pipSupported||pip||busy||!a||a.invalidated||a.capture.closed)return;busy=true;refresh();let win;try{win=await pipAPI.requestWindow({width:300,height:92});await a.capture.authorize?.();if(a!==activeCapture()||a.invalidated||a.capture.closed||win.closed)throw Error('Recording changed');pip=win;pipCapture=a;const d=win.document,style=d.createElement('style');style.textContent=':root{color-scheme:light dark;font:14px system-ui,sans-serif}body{margin:0;display:flex;align-items:center;justify-content:center;gap:6px;min-height:100vh}span{font-weight:700}button{font:inherit;padding:8px;border-radius:8px;cursor:pointer}';d.head.append(style);d.title='Recording controls';const status=d.createElement('span'),p=d.createElement('button'),s=d.createElement('button');p.type=s.type='button';s.textContent='Stop';p.onclick=()=>{if(pipCapture===activeCapture())void pause.onclick();};s.onclick=()=>{if(pipCapture===activeCapture())void stop.onclick();};d.body.replaceChildren(status,p,s);pipNodes={label:status,pause:p,stop:s};win.addEventListener('pagehide',()=>{if(pip===win){releasePip();refresh();}},{once:true});pipTimer=win.setInterval(refresh,400);}catch(e){try{win?.close();}catch{}report(e);}finally{busy=false;refresh();}};
 const timer=setInterval(refresh,400);refresh();return ()=>{clearInterval(timer);releasePip(true);root.hidden=true;document.body.classList.remove('recording-visible');root.replaceChildren();};
}

const captureJournalWrites=new Set();
export function trackCaptureJournalWrite(work){const p=Promise.resolve(work);captureJournalWrites.add(p);return p.finally(()=>captureJournalWrites.delete(p));}
export const captureJournalBusy=()=>captureJournalWrites.size>0;
