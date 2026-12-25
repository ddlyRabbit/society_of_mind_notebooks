// One explicitly installed device-scoped Meeting AI pack. Capability is not
// readiness: selected speech AND exact Qwen3.5 2B must both be verified.
// A digest-only or untested native Qwen candidate is never treated as ready.
import {meetingSpeechSelector,SELECTED_TRANSCRIPTION_FAMILY} from './meeting-speech-selector.js';
import {selectQwenEvidence} from './meeting-qwen-grounding.js';
import {GGML_WEBGPU_RELEASE_VERIFIED,GGML_WEBGPU_RUNTIME_FILES} from './meeting-ggml-model.js';
import {probeMeetingDiarization,qualifiesDiarizationProvider,verifiedDiarizationStatus} from './meeting-diarization-provider.js';
export const REQUIRED_QWEN_MODEL='qwen3.5-2b';
// Upper bound for all exact staged standalone browser runtime/helper bytes
// (ASR runtime, VAD, both compatible Qwen WASM paths). Cached bytes may be reused.
export const MEETING_WEB_RUNTIME_BYTES=28498204+(GGML_WEBGPU_RELEASE_VERIFIED?Object.values(GGML_WEBGPU_RUNTIME_FILES).reduce((n,x)=>n+x.bytes,0):0);
// Optional verified speaker helper reuses ORT but may require runtime assets
// not otherwise cached. This is an upper bound, never a download claim.
export const MEETING_DIAR_RUNTIME_BYTES=22083558;
const providerBuildQualified=p=>p?.runtimeVerified===true||(p?.runtimeCandidate===true&&p?.runtimeBuildVerified===true);
const unsupportedQwen=reason=>({available:false,modelId:REQUIRED_QWEN_MODEL,reason,bytes:null});
function cancelled(signal){if(signal?.aborted)throw new DOMException('Meeting AI setup cancelled','AbortError');}
function reportProgress(onProgress,progress){if(typeof onProgress==='function')onProgress(progress);}
async function defaultQwen({signal}={}){
 cancelled(signal);const platform=globalThis.Capacitor?.getPlatform?.();
 // The isolated Android candidate still reports gpuVerified:false; do not
 // expose its digest-only status as model readiness. A future verified
 // adapter can implement this exact capability/engine contract.
 if(platform==='android'){try{const adapter=await import('./meeting-native-android-summary.js');const p=await adapter.probeAndroidQwenSummary?.({cap:globalThis.Capacitor});cancelled(signal);if(p?.available===true&&providerBuildQualified(p)&&p.modelId===REQUIRED_QWEN_MODEL)return p;return {...unsupportedQwen('Qwen3.5 2B native inference is not yet verified on this device.'),bytes:p?.bytes||null};}catch(e){cancelled(signal);return unsupportedQwen('Qwen3.5 2B native inference is not yet verified on this device.');}}
 if(['ios','macos'].includes(platform)){try{const adapter=await import('./meeting-native-inference.js');const p=await adapter.probeAppleQwenSummary?.();cancelled(signal);if(p?.available===true&&providerBuildQualified(p)&&p.modelId===REQUIRED_QWEN_MODEL)return p;return {...unsupportedQwen('Qwen3.5 2B native inference is not yet verified on this device.'),bytes:p?.bytes||null};}catch(e){cancelled(signal);return unsupportedQwen('Qwen3.5 2B native inference is not yet verified on this device.');}}
 const provider=await import('./meeting-web-qwen.js');cancelled(signal);return provider.probeWebQwen({signal});
}
async function defaultStorageEstimate(){return navigator.storage?.estimate?.().catch(()=>null)||null;}
const safeBytes=n=>Number.isSafeInteger(n)&&n>=0?n:0;
export function createMeetingAIManager({getSpeech=meetingSpeechSelector,getQwen=defaultQwen,getDiarization=probeMeetingDiarization,estimate=defaultStorageEstimate}={}){
 let installing=false;
 async function inspect({signal,verify=true}={}){
  cancelled(signal);const speech=await getSpeech({enabled:true});cancelled(signal);const qwen=await getQwen({signal});cancelled(signal);const diar=await getDiarization({signal});cancelled(signal);const diarAvailable=qualifiesDiarizationProvider(diar),diarBytes=diarAvailable?safeBytes(diar.bytes):0;
  const asrId=speech.preferred,asr=['native-thewhisper-turbo-q5_0','web-thewhisper-turbo-q5_0'].includes(asrId)&&speech.packs[asrId],asrBytes=safeBytes(asr?.bytes),qwenBytes=safeBytes(qwen?.bytes),modelIds=[...(asrId?[asrId]:[]),REQUIRED_QWEN_MODEL];
  const qwenAvailable=qwen?.available===true&&qwen.modelId===REQUIRED_QWEN_MODEL&&providerBuildQualified(qwen)&&qwenBytes>0&&typeof qwen.create==='function';
  // No independent ASR download once the required Qwen runtime is unavailable.
  if(!asr||!qwenAvailable)return {ready:false,available:false,requiredBytes:asrBytes&&qwenBytes?asrBytes+qwenBytes+diarBytes:null,installedBytes:0,reason:!asr?(speech?.reason||'The selected multilingual transcription model is not available on this device.'):qwen?.reason||'Qwen3.5 2B local inference is not verified on this device.',modelIds,verifiedModelIds:[],backend:asr?.backend||null,downloadRequired:false,speakerAssignment:{available:diarAvailable,verified:false,modelId:diar?.modelId||null,bytes:diarAvailable?diarBytes:0,reason:diar?.reason||'Local automatic speaker assignment is not verified.'},speech,qwen,asrId,diar};
  let a,q,d,asrStatus,qwenStatus,diarStatus;
  try{a=speech.create(asrId,{signal});asrStatus=await a.status(asrId,{verify});cancelled(signal);q=qwen.create({signal});qwenStatus=await q.status();cancelled(signal);}
  finally{a?.stop();q?.stop();}
  if(diarAvailable){try{d=diar.create({signal});diarStatus=await d.status();cancelled(signal);}finally{d?.stop();}}
  const asrReady=asrStatus?.installed===true&&asrStatus?.verified===true,qwenReady=qwenStatus?.installed===true&&qwenStatus?.verified===true&&qwenStatus?.modelId===REQUIRED_QWEN_MODEL;
  const diarReady=diarAvailable&&verifiedDiarizationStatus(diarStatus);
  const installedBytes=(asrReady?asrBytes:0)+(qwenReady?qwenBytes:0)+(diarReady?diarBytes:0),requiredBytes=asrBytes+qwenBytes+diarBytes,ready=asrReady&&qwenReady&&(!diarAvailable||diarReady);
  return {ready,available:true,requiredBytes,installedBytes,reason:ready?(diarReady?'Required local models and partial speaker assignment are verified.':'Both required local models are verified. Use the editable speaker roster when automatic assignment is unavailable.'):'Download the complete Meeting AI pack before recording.',modelIds,verifiedModelIds:[...(asrReady?[asrId]:[]),...(qwenReady?[REQUIRED_QWEN_MODEL]:[])],backend:asr.backend+' + '+qwen.backend,downloadRequired:!ready,speakerAssignment:{available:diarAvailable,verified:diarReady,modelId:diar?.modelId||null,bytes:diarAvailable?diarBytes:0,reason:diarReady?'Only supported single-speaker evidence is assigned; other segments stay Unassigned.':diar?.reason||'Automatic speaker assignment requires the verified local helper.'},speech,qwen,asrId,asrReady,qwenReady,asrBytes,qwenBytes,diar,diarAvailable,diarReady,diarBytes};
 }
 function publicStatus(s){const {speech,qwen,asrId,asrReady,qwenReady,asrBytes,qwenBytes,diar,diarAvailable,diarReady,diarBytes,...p}=s;return {...p,runtimeBytes:p.available&&(p.backend||'').includes('web')?MEETING_WEB_RUNTIME_BYTES+(p.speakerAssignment?.available?MEETING_DIAR_RUNTIME_BYTES:0):0,requiredModelIds:[SELECTED_TRANSCRIPTION_FAMILY,REQUIRED_QWEN_MODEL]};}
 async function status(options){try{return publicStatus(await inspect(options));}catch(e){if(options?.signal?.aborted)throw e;return {ready:false,available:false,requiredBytes:0,installedBytes:0,reason:'Local Meeting AI status could not be verified: '+String(e.message||e).slice(0,140),modelIds:[REQUIRED_QWEN_MODEL],requiredModelIds:[SELECTED_TRANSCRIPTION_FAMILY,REQUIRED_QWEN_MODEL],verifiedModelIds:[],backend:null,downloadRequired:false};}}
 async function install({signal,onProgress}={}){
  if(installing)throw Error('Meeting AI setup already in progress');installing=true;
  try{
   const s=await inspect({signal,verify:true});cancelled(signal);if(s.ready)return publicStatus(s);if(!s.available)throw Error(s.reason);
   const remaining=s.requiredBytes-s.installedBytes;
   if(s.speech.packs[s.asrId].backend==='web'&&s.qwen.backend==='web'){
    const quota=await estimate();cancelled(signal);
    if(Number.isFinite(quota?.quota)&&Number.isFinite(quota?.usage)&&quota.quota-quota.usage<remaining+64*1024*1024)throw Error('Not enough local browser storage for both verified Meeting AI models.');
   }
   let completed=s.installedBytes;reportProgress(onProgress,{loaded:completed,total:s.requiredBytes,stage:'Checking local models'});
   if(!s.asrReady){const a=s.speech.create(s.asrId,{signal});try{await a.install(s.asrId,p=>reportProgress(onProgress,{loaded:completed+Math.min(s.asrBytes,safeBytes(p.loaded)),total:s.requiredBytes,stage:'Downloading transcription model'}));cancelled(signal);const v=await a.status(s.asrId,{verify:true});if(v?.installed!==true||v.verified!==true)throw Error('Transcription model verification failed.');completed+=s.asrBytes;}finally{a.stop();}}
   if(!s.qwenReady){const q=s.qwen.create({signal});try{await q.install(p=>reportProgress(onProgress,{loaded:completed+Math.min(s.qwenBytes,safeBytes(p.loaded)),total:s.requiredBytes,stage:'Downloading Qwen3.5 2B'}));cancelled(signal);const v=await q.status();if(!v?.installed||v.verified!==true||v.modelId!==REQUIRED_QWEN_MODEL)throw Error('Qwen3.5 2B local inference verification failed.');}finally{q.stop();}}
   if(s.diarAvailable&&!s.diarReady){const d=s.diar.create({signal});try{await d.install(p=>reportProgress(onProgress,{loaded:completed+Math.min(s.diarBytes,safeBytes(p.loaded)),total:s.requiredBytes,stage:'Downloading local speaker assignment helper'}));cancelled(signal);const v=await d.status();if(!verifiedDiarizationStatus(v))throw Error('Local speaker assignment model verification failed.');completed+=s.diarBytes;}finally{d.stop();}}
   cancelled(signal);const final=await inspect({signal,verify:true});if(!final.ready)throw Error('Both Meeting AI models must be verified before creation.');reportProgress(onProgress,{loaded:final.requiredBytes,total:final.requiredBytes,stage:'Required local models verified'});return publicStatus(final);
  }finally{installing=false;}
 }
 async function summarize({rows,signal,check=()=>true,progress=()=>{},checkpoint=()=>{}}={}){
  const s=await inspect({signal,verify:true});cancelled(signal);if(!s.ready)throw Error(s.reason||'Meeting AI is not verified on this device.');
  const q=s.qwen.create({signal});try{
   if(typeof q.selectSources!=='function')throw Error('Verified Qwen3.5 2B selection interface unavailable');
   return await selectQwenEvidence({rows,check:async()=>{cancelled(signal);return check();},progress,checkpoint,selectBatch:async entries=>{const r=await q.selectSources(entries);cancelled(signal);return r;}});
  }finally{q.stop();}
 }
 return {status,install,summarize};
}
const manager=createMeetingAIManager();
export const getMeetingAIStatus=options=>manager.status(options);
export const installMeetingAI=options=>manager.install(options);
export const summarizeMeetingAI=options=>manager.summarize(options);
