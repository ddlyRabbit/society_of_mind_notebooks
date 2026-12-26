// One explicitly installed device-scoped Meeting AI pack. Capability is not
// readiness: selected speech AND exact Qwen3.5 2B must both be verified.
// A digest-only or untested native Qwen candidate is never treated as ready.
import {stayAwake} from './stay-awake.js';
import {hasLocalAI,localAIOn,LOCAL_AI_OFF} from './local-ai.js';
import {meetingSpeechSelector,SELECTED_TRANSCRIPTION_FAMILY} from './meeting-speech-selector.js';
import {TEXT_MODELS,isTextModel} from './text-models.js';
import {selectQwenEvidence} from './meeting-qwen-grounding.js';
import {GGML_WEBGPU_RELEASE_VERIFIED,GGML_WEBGPU_RUNTIME_FILES} from './meeting-ggml-model.js';
export const REQUIRED_QWEN_MODEL='qwen3.5-2b';
export const textModelId=p=>isTextModel(p?.modelId)?p.modelId:REQUIRED_QWEN_MODEL;
// Upper bound for all exact staged standalone browser runtime/helper bytes
// (ASR runtime, VAD, both compatible Qwen WASM paths). Cached bytes may be reused.
export const MEETING_WEB_RUNTIME_BYTES=28498204+(GGML_WEBGPU_RELEASE_VERIFIED?Object.values(GGML_WEBGPU_RUNTIME_FILES).reduce((n,x)=>n+x.bytes,0):0);
const providerBuildQualified=p=>p?.runtimeVerified===true||(p?.runtimeCandidate===true&&p?.runtimeBuildVerified===true);
const unsupportedQwen=reason=>({available:false,modelId:REQUIRED_QWEN_MODEL,reason,bytes:null});
function cancelled(signal){if(signal?.aborted)throw new DOMException('Meeting AI setup cancelled','AbortError');}
function reportProgress(onProgress,progress){if(typeof onProgress==='function')onProgress(progress);}
/** The notes model this device could run, whatever the person chose. */
export async function probeText({signal}={}){
 cancelled(signal);const platform=globalThis.Capacitor?.getPlatform?.();
 // Phones use Gemma 4 for notes and handwriting alike.
 if(platform==='android'||platform==='ios'){const p=await (await import('./phone-gemma.js')).probePhoneGemma();cancelled(signal);return p;}
 if(['macos','windows','linux'].includes(platform)){try{const adapter=await import('./meeting-native-inference.js');const p=await adapter.probeAppleQwenSummary?.();cancelled(signal);if(p?.available===true&&providerBuildQualified(p)&&isTextModel(p.modelId))return p;return {...unsupportedQwen('Qwen3.5 2B native inference is not yet verified on this device.'),bytes:p?.bytes||null};}catch(e){cancelled(signal);return unsupportedQwen('Qwen3.5 2B native inference is not yet verified on this device.');}}
 const provider=await import('./meeting-web-qwen.js');cancelled(signal);return provider.probeWebQwen({signal});
}
const chosenText=options=>hasLocalAI()&&!localAIOn()?{...unsupportedQwen(LOCAL_AI_OFF),off:true}:probeText(options);
async function defaultStorageEstimate(){return navigator.storage?.estimate?.().catch(()=>null)||null;}
const safeBytes=n=>Number.isSafeInteger(n)&&n>=0?n:0;
export function createMeetingAIManager({getSpeech=meetingSpeechSelector,getQwen=chosenText,estimate=defaultStorageEstimate,split=hasLocalAI}={}){
 let installing=false,speechTask=null,looking=null;
 async function inspect({signal,verify=true}={}){
  cancelled(signal);const speech=await getSpeech({enabled:true});cancelled(signal);const qwen=await getQwen({signal});cancelled(signal);
  const asrId=speech.preferred,asr=['native-thewhisper-turbo-q5_0','web-thewhisper-turbo-q5_0'].includes(asrId)&&speech.packs[asrId],asrBytes=safeBytes(asr?.bytes),qwenBytes=safeBytes(qwen?.bytes),textId=textModelId(qwen),modelIds=[...(asrId?[asrId]:[]),textId];
  const qwenAvailable=qwen?.available===true&&isTextModel(qwen.modelId)&&providerBuildQualified(qwen)&&qwenBytes>0&&typeof qwen.create==='function';
  // A device that cannot run the notes model still records and transcribes. The
  // transcript is then summarised on a computer, or in ChatGPT or Claude.
  if(asr&&asrBytes&&!qwenAvailable){
   const state=await speechStatus(speech,asrId,{signal,verify}),asrReady=state?.installed===true&&state?.verified===true;
   return {ready:asrReady,available:true,textAvailable:false,textState:qwen?.off?'off':'unsupported',textReason:qwen?.off||/^That /.test(qwen?.reason||'')?qwen.reason:'That needs a computer with 5 GB of memory.',requiredBytes:asrBytes,installedBytes:asrReady?asrBytes:0,reason:asrReady?'The local speech model is verified.':'Download the speech model before recording.',modelIds:[asrId],verifiedModelIds:asrReady?[asrId]:[],backend:asr.backend,downloadRequired:!asrReady,speech,qwen,asrId,asrReady,qwenReady:false,asrBytes,qwenBytes:0};
  }
  if(!asr||!qwenAvailable)return {ready:false,available:false,requiredBytes:asrBytes&&qwenBytes?asrBytes+qwenBytes:null,installedBytes:0,reason:!asr?(speech?.reason||'This device cannot record meetings. That needs '+(['android','ios'].includes(globalThis.Capacitor?.getPlatform?.())?'6':'5')+' GB of memory.'):qwen?.reason||'Qwen3.5 2B local inference is not verified on this device.',modelIds,verifiedModelIds:[],backend:asr?.backend||null,downloadRequired:false,speech,qwen,asrId};
  let q,asrStatus,qwenStatus;
  try{asrStatus=await speechStatus(speech,asrId,{signal,verify});q=qwen.create({signal});qwenStatus=await q.status();cancelled(signal);}
  finally{q?.stop();}
  const asrReady=asrStatus?.installed===true&&asrStatus?.verified===true,qwenReady=qwenStatus?.installed===true&&qwenStatus?.verified===true&&qwenStatus?.modelId===textId;
  const installedBytes=(asrReady?asrBytes:0)+(qwenReady?qwenBytes:0),requiredBytes=asrBytes+qwenBytes;
  // In an installed app transcription comes by itself and is enough to record with.
  // The notes model is a download of its own, made when the person asks for it.
  const apart=split()===true,ready=asrReady&&(qwenReady||apart);
  return {ready,available:true,textAvailable:qwenReady||!apart,...(apart&&!qwenReady?{textState:'download',textReason:''}:{}),requiredBytes,installedBytes,reason:ready?'Both required local models are verified.':'Download the complete Meeting AI pack before recording.',modelIds,verifiedModelIds:[...(asrReady?[asrId]:[]),...(qwenReady?[textId]:[])],backend:asr.backend+' + '+qwen.backend,downloadRequired:!ready,speech,qwen,asrId,asrReady,qwenReady,asrBytes,qwenBytes};
 }
 function publicStatus(s){const {speech,qwen,asrId,asrReady,qwenReady,asrBytes,qwenBytes,...p}=s;return {...p,runtimeBytes:p.available&&(p.backend||'').includes('web')?MEETING_WEB_RUNTIME_BYTES:0,requiredModelIds:[SELECTED_TRANSCRIPTION_FAMILY,...(p.textAvailable===false?[]:[textModelId(qwen)])]};}
 async function status(options){try{return publicStatus(await inspect(options));}catch(e){if(options?.signal?.aborted)throw e;return {ready:false,available:false,requiredBytes:0,installedBytes:0,reason:'Local Meeting AI status could not be verified: '+String(e.message||e).slice(0,140),modelIds:[REQUIRED_QWEN_MODEL],requiredModelIds:[SELECTED_TRANSCRIPTION_FAMILY,REQUIRED_QWEN_MODEL],verifiedModelIds:[],backend:null,downloadRequired:false};}}
 async function install({signal,onProgress}={}){
  if(installing)throw Error('Meeting AI setup already in progress');installing=true;
  try{
   const s=await inspect({signal,verify:true});cancelled(signal);if(s.ready&&s.textState!=='download')return publicStatus(s);if(!s.available)throw Error(s.reason);
   const remaining=s.requiredBytes-s.installedBytes;
   if(s.speech.packs[s.asrId].backend==='web'&&s.qwen.backend==='web'){
    const quota=await estimate();cancelled(signal);
    if(Number.isFinite(quota?.quota)&&Number.isFinite(quota?.usage)&&quota.quota-quota.usage<remaining+64*1024*1024)throw Error('Not enough local browser storage for both verified Meeting AI models.');
   }
   let completed=s.installedBytes;reportProgress(onProgress,{loaded:completed,total:s.requiredBytes,stage:'Checking local models'});
   if(!s.asrReady){const a=s.speech.create(s.asrId,{signal});try{await a.install(s.asrId,p=>reportProgress(onProgress,{loaded:completed+Math.min(s.asrBytes,safeBytes(p.loaded)),total:s.requiredBytes,stage:'Downloading transcription model'}));cancelled(signal);const v=await a.status(s.asrId,{verify:true});if(v?.installed!==true||v.verified!==true)throw Error('Transcription model verification failed.');completed+=s.asrBytes;}finally{a.stop();}}
   if((s.textAvailable!==false||s.textState==='download')&&!s.qwenReady){const q=s.qwen.create({signal});try{await q.install(p=>reportProgress(onProgress,{loaded:completed+Math.min(s.qwenBytes,safeBytes(p.loaded)),total:s.requiredBytes,stage:'Downloading '+TEXT_MODELS[s.qwen.modelId].name}));cancelled(signal);const v=await q.status();if(!v?.installed||v.verified!==true||v.modelId!==s.qwen.modelId)throw Error(TEXT_MODELS[s.qwen.modelId].name+' local inference verification failed.');}finally{q.stop();}}
   cancelled(signal);const final=await inspect({signal,verify:true});if(!final.ready)throw Error('The meeting models must be verified before use.');reportProgress(onProgress,{loaded:final.requiredBytes,total:final.requiredBytes,stage:'Required local models verified'});return publicStatus(final);
  }finally{installing=false;}
 }
 async function summarize({rows,signal,check=()=>true,progress=()=>{},checkpoint=()=>{}}={}){
  const s=await inspect({signal,verify:true});cancelled(signal);if(!s.ready||s.textAvailable===false)throw Error(s.textReason||s.reason||'Meeting AI is not verified on this device.');
  const q=s.qwen.create({signal});try{
   if(typeof q.selectSources!=='function')throw Error('Verified Qwen3.5 2B selection interface unavailable');
   return await selectQwenEvidence({rows,check:async()=>{cancelled(signal);return check();},progress,checkpoint,selectBatch:async entries=>{const r=await q.selectSources(entries);cancelled(signal);return r;}});
  }finally{q.stop();}
 }
 /** Open the verified text model once for a whole transcript + summary run. */
 async function withText({signal}={},work){
  const s=await inspect({signal,verify:true});cancelled(signal);if(!s.ready||s.textAvailable===false)throw Error(s.textReason||s.reason||'Meeting AI is not ready on this device.');
  let q=s.qwen.create({signal});if(typeof q.generate!=='function'){q.stop();throw Error('This device cannot write meeting notes yet.');}
  try{return await work(async request=>{cancelled(signal);const text=await q.generate(request);cancelled(signal);return text;});}finally{q.stop();}
 }
 /** One look at a time: while the model is being downloaded the engine is not asked. */
 async function speechStatus(speech,id,{signal,verify=true}={}){if(speechTask)return {installed:false,verified:false};
  // The first look after a download or an update runs the model once, which can take a minute. Everyone waits for the same one.
  if(split()===true){looking??=(async()=>{const e=speech.create(id,{});try{return await e.status(id,{verify});}finally{e.stop();}})().finally(()=>{looking=null;});const s=await looking;cancelled(signal);return s;}
  let e;try{e=speech.create(id,{signal});const s=await e.status(id,{verify});cancelled(signal);return s;}finally{e?.stop();}}
 async function speechState(){
  const speech=await getSpeech({enabled:true}),id=speech.preferred,pack=['native-thewhisper-turbo-q5_0','web-thewhisper-turbo-q5_0'].includes(id)&&speech.packs[id];
  if(!pack)return {possible:false,reason:'This device cannot record meetings. That needs '+(['android','ios'].includes(globalThis.Capacitor?.getPlatform?.())?'6':'5')+' GB of memory.'};
  const s=await speechStatus(speech,id).catch(()=>null);/* null: the engine is at work and could not say */return {possible:true,bytes:safeBytes(pack.bytes),...(s?{ready:s.installed===true&&s.verified===true}:{})};
 }
 function installSpeech({signal,onProgress}={}){
  return speechTask??=(async()=>{const speech=await getSpeech({enabled:true}),id=speech.preferred;if(!speech.packs[id])throw Error('Transcription is not available on this device.');const e=speech.create(id,{signal});
   try{await e.install(id,p=>reportProgress(onProgress,p));cancelled(signal);const v=await e.status(id,{verify:true});if(v?.installed!==true||v.verified!==true)throw Error('The transcription model did not pass its check.');}finally{e.stop();}})().finally(()=>{speechTask=null;});
 }
 return {status,install,summarize,withText,speechState,installSpeech};
}
const manager=createMeetingAIManager();
export const getMeetingAIStatus=options=>manager.status(options);
export const speechState=()=>manager.speechState();
export const installSpeech=options=>manager.installSpeech(options);
export const installMeetingAI=options=>stayAwake(()=>manager.install(options));
export const withMeetingText=(options,work)=>manager.withText(options,work);
export const summarizeMeetingAI=options=>manager.summarize(options);
