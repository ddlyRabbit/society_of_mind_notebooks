import {CHUNK_MS,MAX_CHUNK_BYTES,MAX_RECORD_MS,audioMime,sha256,chunkRecord} from './meeting-model.js';
import {isAudioBytes} from './audio.js';
const nativeBridge=()=>globalThis.Capacitor?.isNativePlatform?.()?globalThis.Capacitor?.Plugins?.MeetingNative:null;
export function captureCapability(){const native=nativeBridge();return {native:!!native,available:!!native||!!(navigator.mediaDevices?.getUserMedia&&globalThis.MediaRecorder),background:native?'Native microphone capture with visible operating-system controls.':'Browser control is limited: minimized/hidden pages may be throttled; closing the browser or suspending the device stops recording.'};}
function args(scope,id){return {scope,id};}
function decodeBase64(value){if(typeof value!=='string'||value.length>Math.ceil(MAX_CHUNK_BYTES/3)*4+8)throw Error('Oversized native audio');return Uint8Array.from(atob(value),x=>x.charCodeAt(0));}
export async function readNativeStatus(scope,id){const native=nativeBridge();return native?native.status(args(scope,id)):null;}
export async function recoverNativeChunks(scope,id,store,{signal,onChunk}={}){
 const native=nativeBridge();if(!native)return null;
 const status=await native.status(args(scope,id));if(status.state==='missing'||status.state==='deleted')return status;
 const known=new Map((await store.list(scope,id)).map(c=>[c.index,c]));for(const raw of status.chunks||[]){
  if(signal?.aborted)break;if(raw.recordingId!==id)throw Error('Recording journal identity mismatch');
  let rec=known.get(raw.index);if(!rec){const bytes=decodeBase64((await native.readChunk({...args(scope,id),index:raw.index})).base64);
   if(!isAudioBytes(bytes,raw.mime)||bytes.length!==raw.size)throw Error('Private native recording failed integrity validation');
   rec=chunkRecord({...raw,sha256:await sha256(bytes)});await store.put(scope,id,rec,bytes);
  }await onChunk?.(rec);
 }return status;
}
export async function nativeCommand(scope,id,method){const b=nativeBridge();if(!b||!['pause','resume','stop'].includes(method))throw Error('Native audio control unavailable');return b[method](args(scope,id));}
export async function purgeNative(scope,id){const native=nativeBridge();if(native)await native.purge({...args(scope,id),confirmed:true});}
function recorderSettings(){const choices=['audio/mp4;codecs=mp4a.40.2','audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus'];const mimeType=choices.find(x=>MediaRecorder.isTypeSupported?.(x));if(!mimeType)throw Error('No supported local recording format');return {mimeType,audioBitsPerSecond:48000};}
function monotonic(){return performance.now();}
class WebCapture{
 constructor({stream,scope,id,store,onChunk,onState,authorize}){this.authorize=authorize;this.stream=stream;this.scope=scope;this.id=id;this.store=store;this.onChunk=onChunk;this.onState=onState;this.base=monotonic();this.startedAt=Date.now();this.state='starting';this.rec=null;this.index=0;this.reason='';this.pending=Promise.resolve();this.parts=[];this.bytes=0;this.timer=null;this.endReason=null;this.closed=false;for(const t of stream.getAudioTracks())t.addEventListener('ended',()=>this.stop('interrupted','Microphone access ended').catch(()=>{}),{once:true});}
 elapsed(){return Math.max(0,Math.min(MAX_RECORD_MS,Math.round(monotonic()-this.base)));}
 status(){return {state:this.state,startedAt:this.startedAt,elapsedMs:this.elapsed(),reason:this.reason,background:false,mime:this.mime,bitrate:48000};}
 emit(){this.onState?.(this.status());}
 async start(){if(this.closed)throw Error('Recording closed');this.begin();}
 begin(){
  if(this.closed||this.elapsed()>=MAX_RECORD_MS)throw Error('Recording duration limit');const settings=recorderSettings();const rec=new MediaRecorder(this.stream,settings);this.rec=rec;this.mime=audioMime(rec.mimeType||settings.mimeType);this.parts=[];this.bytes=0;this.chunkStart=this.elapsed();this.state='recording';this.endReason=null;
  rec.ondataavailable=event=>{if(event.data?.size){this.bytes+=event.data.size;this.parts.push(event.data);if(this.bytes>MAX_CHUNK_BYTES){this.endReason=['interrupted','Browser audio buffering exceeded the safe chunk limit'];if(rec.state!=='inactive')rec.stop();}
   else if(this.elapsed()-this.chunkStart>=CHUNK_MS&&rec.state==='recording')rec.stop();}};
  rec.onerror=()=>{this.endReason=['interrupted','Browser microphone interrupted'];if(rec.state!=='inactive')rec.stop();else this.finishStopped();};
  rec.onstop=()=>{clearTimeout(this.timer);const parts=this.parts.slice(),start=this.chunkStart,end=this.elapsed(),mime=this.mime,index=this.index++,reason=this.endReason;this.rec=null;this.parts=[];this.bytes=0;
   // Start the next independent recorder immediately; durable prior chunk writes remain serialized.
   if(!reason&&!this.closed){try{this.begin();}catch(e){this.closed=true;this.state='interrupted';this.reason=e.message;this.stopTracks();}}
   this.pending=this.pending.then(async()=>{
    if(parts.length){const blob=new Blob(parts,{type:mime}),bytes=new Uint8Array(await blob.arrayBuffer());
     if(bytes.length>MAX_CHUNK_BYTES||!isAudioBytes(bytes,mime))throw Error('Invalid or oversized local audio chunk');
     let durationMs=Math.max(1,end-start);const C=globalThis.AudioContext||globalThis.webkitAudioContext;if(C){const context=new C();try{const decoded=await context.decodeAudioData(bytes.buffer.slice(0));if(decoded.duration>0)durationMs=Math.round(decoded.duration*1000);}catch{}finally{await context.close().catch(()=>{});}}const rec=chunkRecord({recordingId:this.id,index,startMs:start,durationMs,mime,size:bytes.length,sha256:await sha256(bytes)});
     await this.store.put(this.scope,this.id,rec,bytes);await this.onChunk?.(rec);
    }
   }).catch(error=>{this.reason=error.message||'Audio storage failed';this.state='interrupted';this.closed=true;this.endReason=['interrupted',this.reason];if(this.rec?.state!=='inactive')try{this.rec?.stop();}catch{}this.stopTracks();}).then(()=>{if(reason){this.state=reason[0];this.reason=reason[1];if(reason[0]!=='paused'){this.closed=true;this.stopTracks();}this.emit();}else this.emit();});
  };
  rec.start(1000);this.emit();this.timer=setTimeout(()=>{if(rec.state==='recording'){if(this.elapsed()>=MAX_RECORD_MS)this.endReason=['stopped','Maximum recording duration reached'];rec.stop();}},Math.min(CHUNK_MS,MAX_RECORD_MS-this.elapsed()));
 }
 stopTracks(){for(const t of this.stream.getTracks())t.stop();}
 finishStopped(){this.closed=true;this.state='interrupted';this.reason=this.endReason?.[1]||'Microphone capture ended';this.stopTracks();this.emit();}
 async end(state,reason=''){if(this.closed)return;this.endReason=[state,reason];if(this.rec&&this.rec.state!=='inactive'){const prior=this.rec;const done=new Promise(ok=>prior.addEventListener('stop',ok,{once:true}));prior.stop();await done;await this.pending;}else{this.state=state;this.reason=reason;if(state!=='paused'){this.closed=true;this.stopTracks();}this.emit();}}
 async pause(){if(this.state==='recording'){await this.end('paused');this.stopTracks();}} // paused microphone is released, never hidden capture
 async resume(){if(this.state!=='paused'||this.closed)return;this.stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,sampleRate:{ideal:16000}},video:false});try{await this.authorize?.();}catch(e){this.stopTracks();throw e;}if(this.closed){this.stopTracks();throw Error('Recording authorization changed');}for(const t of this.stream.getAudioTracks())t.addEventListener('ended',()=>this.stop('interrupted','Microphone access ended').catch(()=>{}),{once:true});this.begin();}
 async stop(state='stopped',reason=''){return this.end(state,reason);}
}
class NativeCapture{
 constructor(opt){Object.assign(this,opt);this.native=nativeBridge();this.startedAt=Date.now();this.state='starting';this.current={state:'starting',elapsedMs:0};this.closed=false;this.polling=false;this.timer=null;}
 status(){return this.current;}
 async start(){await this.native.start({...args(this.scope,this.id),consent:true});await this.tick();this.timer=setInterval(()=>this.tick().catch(()=>{}),1800);}
 async tick(){if(this.polling||this.closed)return;this.polling=true;
  try{const status=await recoverNativeChunks(this.scope,this.id,this.store,{onChunk:this.onChunk});this.current=status;this.state=status.state;this.onState?.(status);if(['stopped','interrupted','deleted','missing'].includes(status.state)){this.closed=true;clearInterval(this.timer);}}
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
export async function beginCapture(options){
 if(active&&!active.capture.closed)throw Error('A recording is already active. Stop it before starting another.');
 const {scope,id,consent,docId}=options;if(consent!==true)throw Error('Explicit consent is required');
 const capability=captureCapability();if(!capability.available)throw Error('Microphone recording unavailable in this browser');
 let capture;
 await options.authorize?.();if(capability.native)capture=new NativeCapture(options);
 else{if(!globalThis.isSecureContext)throw Error('Microphone recording requires a secure app connection');const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,sampleRate:{ideal:16000}},video:false});try{await options.authorize?.();}catch(e){for(const track of stream.getTracks())track.stop();throw e;}capture=new WebCapture({...options,stream});}
 active={scope,id,docId,capture};try{await capture.start();return capture;}catch(e){active=null;capture.stopTracks?.();throw e;}
}
export async function stopActive(scope,id){if(active&&active.scope===scope&&active.id===id){await active.capture.stop();return;}const native=nativeBridge();if(native){const status=await native.status(args(scope,id));if(['recording','paused','starting'].includes(status.state))await native.stop(args(scope,id));}}
export function installMeetingLifecycle(){
 if(globalThis.notebooksMeetingLifecycle)return;
 Object.defineProperty(globalThis,'notebooksMeetingLifecycle',{value:Object.freeze({
  invalidate({docId,reason}={}){const current=active;if(current&&(!docId||current.docId===docId)){void current.capture.stop('interrupted','Notebook access changed; recording stopped').catch(()=>{});}
   // Also stop a native service recovered after a WebView reload. No data is returned.
   if(!docId||!current||current.docId===docId){void nativeBridge()?.invalidate?.({reason:'private-context-changed'}).catch(()=>{});}
  }
 }),writable:false,configurable:false});
}
