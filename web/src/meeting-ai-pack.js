// What this device can do with a meeting: transcription, which is always on, and Gemma 4
// for the summary, where there is room for it.
import {stayAwake} from './stay-awake.js';
import {hasLocalAI,localAIOn,LOCAL_AI_OFF} from './local-ai.js';
import {meetingSpeechSelector,SELECTED_TRANSCRIPTION_FAMILY} from './meeting-speech-selector.js';
import {TEXT_MODEL,TEXT_MODELS,isTextModel,tooSmall} from './text-models.js';
import {GGML_WEBGPU_RELEASE_VERIFIED,GGML_WEBGPU_RUNTIME_FILES} from './meeting-ggml-model.js';
export const textModelId=p=>isTextModel(p?.modelId)?p.modelId:TEXT_MODEL;
// Upper bound for all exact staged standalone browser runtime/helper bytes
// (ASR runtime and VAD). Cached bytes may be reused.
export const MEETING_WEB_RUNTIME_BYTES=28498204+(GGML_WEBGPU_RELEASE_VERIFIED?Object.values(GGML_WEBGPU_RUNTIME_FILES).reduce((n,x)=>n+x.bytes,0):0);
const providerBuildQualified=p=>p?.runtimeVerified===true||(p?.runtimeCandidate===true&&p?.runtimeBuildVerified===true);
const unsupported=reason=>({available:false,modelId:TEXT_MODEL,reason,bytes:null});
function cancelled(signal){if(signal?.aborted)throw new DOMException('Meeting AI setup cancelled','AbortError');}
function reportProgress(onProgress,progress){if(typeof onProgress==='function')onProgress(progress);}
/** The notes model this device could run, whatever the person chose. */
export async function probeText({signal}={}){
 cancelled(signal);const platform=globalThis.Capacitor?.getPlatform?.();
 // Phones use Gemma 4 for notes and handwriting alike.
 if(platform==='android'||platform==='ios'){const p=await (await import('./phone-gemma.js')).probePhoneGemma();cancelled(signal);return p;}
 if(['macos','windows','linux'].includes(platform)){try{const adapter=await import('./meeting-native-inference.js');const p=await adapter.probeComputerGemma?.();cancelled(signal);if(p?.available===true&&providerBuildQualified(p)&&isTextModel(p.modelId))return p;return unsupported(p?.reason==='memory'?tooSmall():'Gemma 4 could not start on this computer.');}catch(e){cancelled(signal);return unsupported('Gemma 4 could not start on this computer.');}}
 return unsupported('Summaries are written in the installed apps.');
}
const chosenText=options=>hasLocalAI()&&!localAIOn()?{...unsupported(LOCAL_AI_OFF),off:true}:probeText(options);
async function defaultStorageEstimate(){return navigator.storage?.estimate?.().catch(()=>null)||null;}
const safeBytes=n=>Number.isSafeInteger(n)&&n>=0?n:0;
export function createMeetingAIManager({getSpeech=meetingSpeechSelector,getText=chosenText,estimate=defaultStorageEstimate,split=hasLocalAI}={}){
 let installing=false,speechTask=null,looking=null;
 async function inspect({signal,verify=true}={}){
  cancelled(signal);const speech=await getSpeech({enabled:true});cancelled(signal);const text=await getText({signal});cancelled(signal);
  const asrId=speech.preferred,asr=['native-thewhisper-turbo-q5_0','web-thewhisper-turbo-q5_0'].includes(asrId)&&speech.packs[asrId],asrBytes=safeBytes(asr?.bytes),textBytes=safeBytes(text?.bytes),textId=textModelId(text),modelIds=[...(asrId?[asrId]:[]),textId];
  const textCanRun=text?.available===true&&isTextModel(text.modelId)&&providerBuildQualified(text)&&textBytes>0&&typeof text.create==='function';
  // A device that cannot run the notes model still records and transcribes. The
  // transcript is then summarised on a computer, or in ChatGPT or Claude.
  if(asr&&asrBytes&&!textCanRun){
   const state=await speechStatus(speech,asrId,{signal,verify}),asrReady=state?.installed===true&&state?.verified===true;
   return {ready:asrReady,available:true,textAvailable:false,textState:text?.off?'off':'unsupported',textReason:text?.reason||tooSmall(),requiredBytes:asrBytes,installedBytes:asrReady?asrBytes:0,reason:asrReady?'The local speech model is verified.':'Download the speech model before recording.',modelIds:[asrId],verifiedModelIds:asrReady?[asrId]:[],backend:asr.backend,downloadRequired:!asrReady,speech,text,asrId,asrReady,textReady:false,asrBytes,textBytes:0};
  }
  if(!asr||!textCanRun)return {ready:false,available:false,requiredBytes:asrBytes&&textBytes?asrBytes+textBytes:null,installedBytes:0,reason:!asr?(speech?.reason||'This device cannot transcribe. That needs '+(['android','ios'].includes(globalThis.Capacitor?.getPlatform?.())?'6':'5')+' GB of memory.'):text?.reason||tooSmall(),modelIds,verifiedModelIds:[],backend:asr?.backend||null,downloadRequired:false,speech,text,asrId};
  let q,asrStatus,textStatus;
  try{asrStatus=await speechStatus(speech,asrId,{signal,verify});q=text.create({signal});textStatus=await q.status();cancelled(signal);}
  finally{q?.stop();}
  const asrReady=asrStatus?.installed===true&&asrStatus?.verified===true,textReady=textStatus?.installed===true&&textStatus?.verified===true&&textStatus?.modelId===textId;
  const installedBytes=(asrReady?asrBytes:0)+(textReady?textBytes:0),requiredBytes=asrBytes+textBytes;
  // In an installed app transcription comes by itself and is enough to record with.
  // The notes model is a download of its own, made when the person asks for it.
  const apart=split()===true,ready=asrReady&&(textReady||apart);
  return {ready,available:true,textAvailable:textReady||!apart,...(apart&&!textReady?{textState:'download',textReason:''}:{}),requiredBytes,installedBytes,reason:ready?'Both required local models are verified.':'Download the complete Meeting AI pack before recording.',modelIds,verifiedModelIds:[...(asrReady?[asrId]:[]),...(textReady?[textId]:[])],backend:asr.backend+' + '+text.backend,downloadRequired:!ready,speech,text,asrId,asrReady,textReady,asrBytes,textBytes};
 }
 function publicStatus(s){const {speech,text,asrId,asrReady,textReady,asrBytes,textBytes,...p}=s;return {...p,runtimeBytes:p.available&&(p.backend||'').includes('web')?MEETING_WEB_RUNTIME_BYTES:0,requiredModelIds:[SELECTED_TRANSCRIPTION_FAMILY,...(p.textAvailable===false?[]:[textModelId(text)])]};}
 async function status(options){try{return publicStatus(await inspect(options));}catch(e){if(options?.signal?.aborted)throw e;/* The engine gave no answer. That says nothing about what is installed, so it is asked again. */return {ready:false,available:false,unsure:true,requiredBytes:0,installedBytes:0,reason:'Transcription did not answer: '+String(e.message||e).slice(0,140),modelIds:[TEXT_MODEL],requiredModelIds:[SELECTED_TRANSCRIPTION_FAMILY,TEXT_MODEL],verifiedModelIds:[],backend:null,downloadRequired:false};}}
 async function install({signal,onProgress}={}){
  if(installing)throw Error('Meeting AI setup already in progress');installing=true;
  try{
   const s=await inspect({signal,verify:true});cancelled(signal);if(s.ready&&s.textState!=='download')return publicStatus(s);if(!s.available)throw Error(s.reason);
   const remaining=s.requiredBytes-s.installedBytes;
   if(s.speech.packs[s.asrId].backend==='web'&&s.text.backend==='web'){
    const quota=await estimate();cancelled(signal);
    if(Number.isFinite(quota?.quota)&&Number.isFinite(quota?.usage)&&quota.quota-quota.usage<remaining+64*1024*1024)throw Error('Not enough local browser storage for both verified Meeting AI models.');
   }
   let completed=s.installedBytes;reportProgress(onProgress,{loaded:completed,total:s.requiredBytes,stage:'Checking local models'});
   if(!s.asrReady){const a=s.speech.create(s.asrId,{signal});try{await a.install(s.asrId,p=>reportProgress(onProgress,{loaded:completed+Math.min(s.asrBytes,safeBytes(p.loaded)),total:s.requiredBytes,stage:'Downloading transcription model'}));cancelled(signal);const v=await a.status(s.asrId,{verify:true});if(v?.installed!==true||v.verified!==true)throw Error('Transcription model verification failed.');completed+=s.asrBytes;}finally{a.stop();}}
   if((s.textAvailable!==false||s.textState==='download')&&!s.textReady){const q=s.text.create({signal});try{await q.install(p=>reportProgress(onProgress,{loaded:completed+Math.min(s.textBytes,safeBytes(p.loaded)),total:s.requiredBytes,stage:'Downloading '+TEXT_MODELS[s.text.modelId].name}));cancelled(signal);const v=await q.status();if(!v?.installed||v.verified!==true||v.modelId!==s.text.modelId)throw Error(TEXT_MODELS[s.text.modelId].name+' local inference verification failed.');}finally{q.stop();}}
   cancelled(signal);const final=await inspect({signal,verify:true});if(!final.ready)throw Error('The meeting models must be verified before use.');reportProgress(onProgress,{loaded:final.requiredBytes,total:final.requiredBytes,stage:'Required local models verified'});return publicStatus(final);
  }finally{installing=false;}
 }
 /** Open the verified text model once for a whole transcript + summary run. */
 async function withText({signal}={},work){
  const s=await inspect({signal,verify:true});cancelled(signal);if(!s.ready||s.textAvailable===false)throw Error(s.textReason||s.reason||'Meeting AI is not ready on this device.');
  let q=s.text.create({signal});if(typeof q.generate!=='function'){q.stop();throw Error('This device cannot write meeting notes yet.');}
  try{return await work(async request=>{cancelled(signal);const text=await q.generate(request);cancelled(signal);return text;});}finally{q.stop();}
 }
 /** One look at a time: while the model is being downloaded the engine is not asked. */
 async function speechStatus(speech,id,{signal,verify=true}={}){if(speechTask)return {installed:false,verified:false};
  // The first look after a download or an update runs the model once, which can take a minute. Everyone waits for the same one.
  if(split()===true){looking??=(async()=>{const e=speech.create(id,{});try{return await e.status(id,{verify});}finally{e.stop();}})().finally(()=>{looking=null;});const s=await looking;cancelled(signal);return s;}
  let e;try{e=speech.create(id,{signal});const s=await e.status(id,{verify});cancelled(signal);return s;}finally{e?.stop();}}
 async function speechState(){
  const speech=await getSpeech({enabled:true}),id=speech.preferred,pack=['native-thewhisper-turbo-q5_0','web-thewhisper-turbo-q5_0'].includes(id)&&speech.packs[id];
  if(!pack)return {possible:false,reason:'This device cannot transcribe. That needs '+(['android','ios'].includes(globalThis.Capacitor?.getPlatform?.())?'6':'5')+' GB of memory.'};
  const s=await speechStatus(speech,id).catch(()=>null);/* null: the engine is at work and could not say */return {possible:true,bytes:safeBytes(pack.bytes),...(s?{ready:s.installed===true&&s.verified===true}:{})};
 }
 function installSpeech({signal,onProgress}={}){
  return speechTask??=(async()=>{const speech=await getSpeech({enabled:true}),id=speech.preferred;if(!speech.packs[id])throw Error('Transcription is not available on this device.');const e=speech.create(id,{signal});
   try{await e.install(id,p=>reportProgress(onProgress,p));cancelled(signal);const v=await e.status(id,{verify:true});if(v?.installed!==true||v.verified!==true)throw Error('The transcription model did not pass its check.');}finally{e.stop();}})().finally(()=>{speechTask=null;});
 }
 return {status,install,withText,speechState,installSpeech};
}
const manager=createMeetingAIManager();
export const getMeetingAIStatus=options=>manager.status(options);
export const speechState=()=>manager.speechState();
export const installSpeech=options=>manager.installSpeech(options);
export const installMeetingAI=options=>stayAwake(()=>manager.install(options));
export const withMeetingText=(options,work)=>manager.withText(options,work);

