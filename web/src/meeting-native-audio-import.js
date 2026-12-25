// Android selected local content URI import only. Native retains URI/token;
// the web editor sees scoped, independently decodable verified audio chunks.
import {chunkRecord,sha256,MAX_CHUNK_BYTES} from './meeting-model.js';
import {isAudioBytes} from './audio.js';
const validScope=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const validId=id=>typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id);
const apiFor=cap=>cap?.isNativePlatform?.()===true&&cap?.getPlatform?.()==='android'?cap.Plugins?.MeetingNative:null;
const aborted=()=>new DOMException('Recording import cancelled','AbortError');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function nativeMeetingImportCapability({cap=globalThis.Capacitor}={}){
 const api=apiFor(cap);
 if(!api?.importAudioCapability||!api.pickImportAudio||!api.startImportAudio||!api.cancelImportAudio||!api.status||!api.readChunk)return {available:false};
 try{const result=await api.importAudioCapability();if(result?.available!==true||result.maxDurationMs!==5400000||result.maxBytes!==1073741824)return {available:false};
  return {available:true,maxDurationMs:result.maxDurationMs,maxBytes:result.maxBytes};
 }catch{return {available:false};}
}
function decode(value){
 if(typeof value!=='string'||value.length>Math.ceil(MAX_CHUNK_BYTES/3)*4+8)throw Error('Oversize native audio chunk');
 return Uint8Array.from(atob(value),x=>x.charCodeAt(0));
}
// Pick first, then allow the host to re-authorize and save metadata before start.
// On navigation/lock/logout, cancel the token or active decode, never silently
// switch to another account/provider/file or use a browser whole-file fallback.
export async function chooseNativeMeetingImport({scope,id,signal,authorize,cap=globalThis.Capacitor}={}){
 const api=apiFor(cap);
 if(!api||!validScope(scope)||!validId(id)||typeof authorize!=='function')throw Error('Invalid native recording import scope');
 const args={scope,id};let closed=false,running=false,stopRequested=false,abortReject;
 const cancel=()=>{if(closed)return;closed=true;signal?.removeEventListener('abort',cancel);abortReject?.(aborted());Promise.resolve().then(()=>api.cancelImportAudio(args)).catch(()=>{});};
 const check=async()=>{if(closed||signal?.aborted)throw aborted();await authorize();if(closed||signal?.aborted)throw aborted();};
 if(signal?.aborted)throw aborted();signal?.addEventListener('abort',cancel,{once:true});
 let token;
 try{
  await check();
  const result=await Promise.race([api.pickImportAudio({...args,confirmed:true}),new Promise((_,reject)=>abortReject=reject)]);
  abortReject=null;await check();
  if(result?.selected!==true){cancel();return {selected:false,cancel};}
  if(!validId(result.token))throw Error('Invalid selected recording token');token=result.token;
 }catch(e){cancel();throw e;}
 // Explicit user Stop drains already committed chunks under unchanged authority.
 // Authority abort instead calls cancel() and leaves native journal for later recovery.
 async function stop(){if(closed)return;if(!running){cancel();return;}stopRequested=true;await api.cancelImportAudio(args);}
 async function run({store,onChunk,onProgress}={}){
  if(running||!store?.list||!store?.put)throw Error('Invalid native audio import destination');
  running=true;
  try{
   await check();await api.startImportAudio({...args,token,confirmed:true});token=null;await check();
   const known=new Map((await store.list(scope,id)).map(c=>[c.index,c]));
   const reported=new Set();let progressAt=performance.now(),lastElapsed=-1,lastSize=-1;
   for(;;){
    await check();const status=await api.status(args);await check();
    if(status?.scope!==scope||status.id!==id||status.mode!=='imported'||!Array.isArray(status.chunks)||status.chunks.length>4096)throw Error('Invalid private native import journal');
    for(const [position,raw] of status.chunks.entries()){
     await check();
     if(raw.index!==position||raw.recordingId!==id||raw.source!=='imported-recording'||raw.mime!=='audio/wav'||typeof raw.sha256!=='string')throw Error('Invalid native recording provenance');
     const rec=chunkRecord(raw);const prior=known.get(rec.index);
     if(prior){if(prior.sha256!==rec.sha256||prior.size!==rec.size||prior.source!==rec.source||prior.startMs!==rec.startMs||prior.durationMs!==rec.durationMs)throw Error('Native import identity changed');}
     else{
      const bytes=decode((await api.readChunk({...args,index:rec.index})).base64);await check();
      if(bytes.length!==rec.size||!isAudioBytes(bytes,rec.mime)||await sha256(bytes)!==rec.sha256)throw Error('Native import chunk failed integrity validation');
      await check();await store.put(scope,id,rec,bytes);known.set(rec.index,rec);
     }
     if(!reported.has(rec.index)){await check();await onChunk?.(rec);reported.add(rec.index);}
    }
    const duration=Number(status.durationMs)||0;const elapsed=Number(status.elapsedMs)||0;
    if(elapsed!==lastElapsed||status.chunks.length!==lastSize){progressAt=performance.now();lastElapsed=elapsed;lastSize=status.chunks.length;}
    if(status.state==='starting'&&performance.now()-progressAt>120000)throw Error('Native import stalled; committed chunks retained for recovery');
    onProgress?.({elapsedMs:elapsed,durationMs:duration,fraction:duration>0?Math.min(1,elapsed/duration):0});
    if(status.state==='stopped'||status.state==='interrupted'){closed=true;signal?.removeEventListener('abort',cancel);return status;}
    if(status.state!=='starting')throw Error('Native import stopped unexpectedly');
    // A cancellation request may have raced the native start; repeat while
    // the worker is still active, without abandoning already finalized bytes.
    if(stopRequested)await api.cancelImportAudio(args);
    await pause(400);
   }
  }catch(e){cancel();throw e;}finally{running=false;}
 }
 return {selected:true,run,cancel,stop};
}

export async function stopNativeMeetingImport(scope,id,{cap=globalThis.Capacitor}={}){
 const api=apiFor(cap);if(!api||!validScope(scope)||!validId(id))throw Error('Invalid native import scope');
 return api.cancelImportAudio({scope,id});
}
