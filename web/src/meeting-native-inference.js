// Optional Apple native local inference. Core editor/recording/portable model
// paths remain independent when this platform bridge is absent or unsupported.
import {noteSpeechChip,noteTextBackend} from './speed-log.js';
import {TEXT_MODELS,isTextModel,isTextSize} from './text-models.js';
import {readingRequest,readingText} from './phone-gemma.js';
import {suggestSpeakers} from './meeting-model.js';
import {repeatedTrigramRatio} from './meeting-vad.js';
import {applySustainedSwitch} from './meeting-sustained-switch.js';
// Independent native Apple qualification; no activation from another backend.
import {splitSpeechUtterances,mergeUtteranceSegments,canonicalSpeechWindows} from './meeting-language.js';
export const APPLE_SELECTED_SPEECH='native-thewhisper-turbo-q5_0';
export const NATIVE_APPLE_SPEECH_PACKS=Object.freeze({
 [APPLE_SELECTED_SPEECH]:Object.freeze({label:'TheWhisper Turbo',languages:'Automatic multilingual',model:'TheWhisper Turbo q5_0',modelBytes:574040862,bytes:574925960,sha256:'fee6d43e3197c50f5561dd01fac580cf4636f22da77139cdfdc3abffa27d89d3',vadSHA256:'2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987',notice:'Private local model; original audio retained. Speaker labels are editable.'}),
 'native-whisper-base-q5_1':Object.freeze({label:'Native Whisper Base (local)',languages:'Multilingual; automatic detection per utterance',model:'Whisper Base multilingual q5_1',bytes:59707625,notice:'Native local inference; Metal is attempted only on compatible devices, CPU fallback otherwise. Verify names and timestamps.'}),
 'native-whisper-small-q5_1':Object.freeze({label:'Native Whisper Small (local, higher quality)',languages:'Multilingual; automatic detection per utterance',model:'Whisper Small multilingual q5_1',bytes:190085487,notice:'Larger optional model. Native local inference; Metal selection is reported only by the engine. Verify all draft text.'}),
 'native-whisper-turbo-q5_0':Object.freeze({label:'Native Whisper Large V3 Turbo (local)',languages:'Multilingual; automatic detection per utterance',model:'Whisper Large V3 Turbo multilingual q5_0',bytes:574041195,notice:'Optional 574 MB download; capability requires Metal and at least 6 GB reported RAM. Device throughput and quality vary; verify all draft text.'})
});
const bridge=()=>{const platform=globalThis.Capacitor?.getPlatform?.();return ['ios','macos','windows','linux'].includes(platform)?globalThis.Capacitor?.Plugins?.MeetingInferenceNative:null;};
const timed=async(p,ms)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Native capability check timed out')),ms)})]);}finally{clearTimeout(timer);}};
export async function probeAppleNativeSpeech(){const api=bridge();if(!api?.probe||!api.modelStatus||!api.installModel||!api.transcribePCM||!api.cancel)return {available:false,packs:{}};try{const status=await timed(api.probe(),10000);if(status?.speechAvailable!==true||!Array.isArray(status.packs))return {available:false,packs:{}};const proof=status.runtimeCandidate===true&&status.vadVersion==='6.2.0'&&status.vadModelSHA256===NATIVE_APPLE_SPEECH_PACKS[APPLE_SELECTED_SPEECH].vadSHA256;const packs=Object.fromEntries(status.packs.filter(id=>Object.hasOwn(NATIVE_APPLE_SPEECH_PACKS,id)&&(id!==APPLE_SELECTED_SPEECH||proof)).map(id=>[id,NATIVE_APPLE_SPEECH_PACKS[id]]));return {available:Object.keys(packs).length>0,packs,metalCapable:status.metalCapable===true,runtime:status.runtime,runtimeCandidate:proof,runtimeBuildVerified:proof&&status.runtimeBuildVerified===true,vadVerified:false,vadVersion:status.vadVersion,vadModelSHA256:status.vadModelSHA256};}catch{return {available:false,packs:{}};}}
export async function nativeSpeechPacks(){return (await probeAppleNativeSpeech()).packs;}
export const nativeApplePackSize=id=>NATIVE_APPLE_SPEECH_PACKS[id]?.bytes??0;
const cancelled=()=>new DOMException('Local processing cancelled','AbortError');
function validPack(pack){if(!Object.hasOwn(NATIVE_APPLE_SPEECH_PACKS,pack))throw Error('Unsupported Apple native speech model');return pack;}
const uuid=()=>crypto.randomUUID();
const pcmBase64=samples=>{const bytes=new Uint8Array(samples.length*4),view=new DataView(bytes.buffer);for(let i=0;i<samples.length;i++){/* Decoded loud speech can pass full scale a little; clip it as any player would. */if(!Number.isFinite(samples[i])||Math.abs(samples[i])>8)throw Error('Invalid PCM audio');view.setFloat32(i*4,Math.max(-1,Math.min(1,samples[i])),true);}let binary='';for(let i=0;i<bytes.length;i+=0x4000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x4000));return btoa(binary);};
export class NativeSpeech {
 constructor({signal,decoder}={}){this.api=bridge();if(!this.api)throw Error('Desktop or Apple native local speech unavailable');this.signal=signal;this.decoder=decoder;this.closed=false;this.pending=null;this.installed=new Set();this.tracker={centers:[]};this.abort=()=>this.stop(cancelled());signal?.addEventListener('abort',this.abort,{once:true});if(signal?.aborted)this.abort();}
 call(method,args={},timeout=180000,progress){if(this.closed||this.signal?.aborted)return Promise.reject(cancelled());if(this.pending)return Promise.reject(Error('Native engine busy'));
  const id=uuid();return new Promise((resolve,reject)=>{const task={id,resolve,reject,listener:null,timer:null,completed:false};this.pending=task;
   const finish=(error,value)=>{if(task.completed)return;task.completed=true;clearTimeout(task.timer);task.listener?.remove?.().catch(()=>{});if(this.pending===task)this.pending=null;if(error)reject(error);else resolve(value);};task.finish=finish;
   task.timer=setTimeout(()=>{this.api.cancel({requestId:id}).catch(()=>{});finish(Error('Native local processing timed out. Recording retained.'));},timeout);
   void (async()=>{try{if(progress&&this.api.addListener){const listener=await this.api.addListener('modelProgress',e=>{if(!task.completed&&e?.requestId===id&&Number.isSafeInteger(e.loaded)&&Number.isSafeInteger(e.total)&&e.total>0&&e.loaded>=0&&e.loaded<=e.total)progress({loaded:e.loaded,total:e.total});});if(task.completed){await listener?.remove?.();return;}task.listener=listener;}
    if(task.completed||this.closed)return;const result=await this.api[method]({requestId:id,...args});if(this.closed||this.signal?.aborted)throw cancelled();finish(null,result);
   }catch(e){finish(e);}})();
  });
 }
 async status(pack){pack=validPack(pack);const r=await this.call('modelStatus',{pack});const ok=r?.installed===true&&(pack!==APPLE_SELECTED_SPEECH||r.verified===true&&r.vadVerified===true);noteSpeechChip(r);if(ok)this.installed.add(pack);else this.installed.delete(pack);return {installed:ok,verified:ok&&r.verified===true};}
 async install(pack,progress){pack=validPack(pack);const r=await this.call('installModel',{pack,consent:true},15*60*1000,progress);if(r?.installed!==true||pack===APPLE_SELECTED_SPEECH&&(r.verified!==true||r.vadVerified!==true))throw Error('Verified model was not installed');this.installed.add(pack);return {installed:true,verified:r.verified===true};}
 async transcribe(pack,bytes,_language,options={}){
  pack=validPack(pack);if(!this.installed.has(pack)&&!(await this.status(pack)).installed)throw Error('Download the verified native speech model first.');
  const decode=this.decoder||(await import('./meeting-asr.js')).decodeMono;const samples=await decode(bytes);if(this.closed||this.signal?.aborted)throw cancelled();if(!(samples instanceof Float32Array)||samples.length>301*16000||!samples.length)throw Error('Invalid local audio');
  let segments=[];let silence=true;const backends=new Set();
  // The selected model preserves each full canonical 30s context. Each
  // native call is bounded to 2.56 MB base64 PCM; no full meeting transfer.
  const check=()=>!this.closed&&!this.signal?.aborted;
  const selected=pack===APPLE_SELECTED_SPEECH;
  const decodePart=async part=>{
   if(!check())throw cancelled();const r=await this.call('transcribePCM',{pack,language:'auto',pcmBase64:pcmBase64(part)}),duration=part.length/16000;
   if(r?.modelId!==pack||selected&&r.vadVerified!==true||!['native-metal-selected','native-gpu','native-cpu','native-silence-check'].includes(r.backend)||!Array.isArray(r.segments)||r.segments.length>512||r.backend==='native-metal-selected'&&r.metalBackendSelected!==true)throw Error('Unverified native inference response');
   const clean=r.segments.map(s=>{if(typeof s?.text!=='string'||!s.text.trim()||s.text.length>4000||!Number.isFinite(s.start)||!Number.isFinite(s.end)||s.start<0||s.end<s.start||s.end>duration+.001)throw Error('Invalid native transcript segment');return {text:s.text.trim(),start:s.start,end:s.end,...(selected?{speaker:'Unknown speaker',speakerSuggested:false,languageUncertain:s.languageUncertain===true}:{})};});
   const repetition=selected?repeatedTrigramRatio(clean.map(x=>x.text).join(' ')):null;const repeated=selected&&repetition>.25;
   const probability=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
   const quality=selected&&r.qualityAvailable===true&&/^[a-z]{2,3}$/.test(r.languageCode||'')&&[r.languageConfidence,r.meanTokenPosterior,r.noSpeechProbability].every(probability);
   const decorated=selected?clean.map(x=>({...x,languageUncertain:x.languageUncertain||repeated,...(quality?{languageCode:r.languageCode,languageConfidence:r.languageConfidence}: {})})):suggestSpeakers(part,16000,clean,this.tracker);
   return {segments:decorated,backend:r.backend,silence:r.silence===true,vadProbabilities:r.vadProbabilities,qualityAvailable:quality,...(quality?{languageCode:r.languageCode,languageConfidence:r.languageConfidence,meanTokenPosterior:r.meanTokenPosterior,noSpeechProbability:r.noSpeechProbability,repeatedTrigramRatio:repetition,...(Number.isSafeInteger(r.tokenCount)&&r.tokenCount>0&&r.tokenCount<=100000?{tokenCount:r.tokenCount}:{})}:{})};
  };
  for(const {offsetSamples:offset,samples:part} of (selected?canonicalSpeechWindows(samples):splitSpeechUtterances(samples))){
   const whole=await decodePart(part);silence=silence&&whole.silence;
   let rows=whole.segments,acceptedBackends=[whole.backend];
   if(selected&&!whole.silence&&whole.qualityAvailable&&typeof this.api.probeLanguagePCM==='function'){
    const sideBackends=[];
    const result=await applySustainedSwitch({samples:part,probabilities:whole.vadProbabilities,whole,qualityAvailable:true,check,
     probe:async samples=>{const r=await this.call('probeLanguagePCM',{pack,pcmBase64:pcmBase64(samples)});if(r?.modelId!==pack)throw Error('Native language probe model changed');return {languageCode:r.languageCode,languageConfidence:r.languageConfidence};},
     decode:async samples=>{const r=await decodePart(samples);if(!r.qualityAvailable)throw Error('Native side quality evidence missing');sideBackends.push(r.backend);return r;}});
    if(!check())throw cancelled();
    if(result.accepted){rows=result.segments;acceptedBackends=sideBackends;}
   }
   for(const backend of acceptedBackends)if(backend!=='native-silence-check')backends.add(backend);
   segments=mergeUtteranceSegments(segments,rows,offset/16000,part.length/16000);
  }
  const backend=backends.size>1?'native-mixed':backends.values().next().value||'native-silence-check';
  return {segments,silence,backend,engine:NATIVE_APPLE_SPEECH_PACKS[pack].model+' · '+(backend==='native-metal-selected'?'Metal backend selected (CPU operators possible)':backend==='native-mixed'?'mixed native backends':backend==='native-gpu'?'graphics chip':backend==='native-cpu'?'native CPU':'silence check')};
 }
 resetSpeakers(){this.tracker={centers:[]};return Promise.resolve({ok:true});}
 stop(error=cancelled()){if(this.closed)return;this.closed=true;this.signal?.removeEventListener('abort',this.abort);const pending=this.pending;if(pending){this.api.cancel({requestId:pending.id}).catch(()=>{});pending.finish(error);}this.api.releaseEngine?.().catch(()=>{});this.installed.clear();this.tracker={centers:[]};}
}
export async function nativeSummaryAvailable(){const api=bridge();if(!api?.summaryStatus||!api.selectSummary||!api.cancel)return false;try{const r=await timed(api.summaryStatus(),1400);return r?.available===true&&isTextModel(r.modelId)&&r.verified===true;}catch{return false;}}
/** Model may only select existing evidence IDs, never create transcript text,
 * action owner/date or quotations. Caller supplies separate bounded batches. */
export async function selectNativeSummary({segments,signal}={}){
 if(signal?.aborted)throw cancelled();const api=bridge();if(!api||!await nativeSummaryAvailable())throw Error('Verified local Qwen3.5 2B unavailable; use local extractive summary.');
 if(!Array.isArray(segments)||!segments.length||segments.length>24)throw Error('Bound the local summary evidence to 24 items.');
 const entries=segments.map(row=>{const id=String(row.id||''),text=String(row.text||''),source=String(row.source||'transcript');if(!/^[a-zA-Z0-9_-]{1,80}$/.test(id)||!text.trim()||new TextEncoder().encode(text).length>900||!['transcript','typed-note','handwritten-note'].includes(source))throw Error('Invalid local summary evidence');return{id,text,source};});
 const allowed=new Set(entries.map(r=>r.id)),evidenceJSON=JSON.stringify(entries);if(allowed.size!==entries.length||new TextEncoder().encode(evidenceJSON).length>10000)throw Error('Local summary evidence exceeds source limit.');
 const requestId=uuid();let rejectAbort,aborted=false;const cancelledPromise=new Promise((_,reject)=>rejectAbort=reject);let timer;const abort=()=>{aborted=true;api.cancel({requestId}).catch(()=>{});rejectAbort(cancelled());};signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
 try{if(aborted)throw cancelled();const r=await Promise.race([api.selectSummary({requestId,evidenceJSON}),cancelledPromise,new Promise((_,reject)=>{timer=setTimeout(()=>{api.cancel({requestId}).catch(()=>{});reject(Error('Local summary model timed out.'));},120000)})]);if(aborted||signal?.aborted)throw cancelled();if(!isTextModel(r?.modelId)||r?.verified!==true||!['native-coreml','native-metal-selected','native-gpu','native-cpu'].includes(r?.backend)||!Array.isArray(r.ids)||!r.ids.length||r.ids.length>8||new Set(r.ids).size!==r.ids.length||!r.ids.every(id=>allowed.has(id)))throw Error('Local model did not select valid source evidence.');return {ids:r.ids,engine:'Qwen3.5 2B local',backend:r.backend};}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}

// Single approved Qwen model, Apple representation. Capability and verified
// installation are deliberately distinct; the combined pack may request an
// explicit install, but meeting features become active only after self-test.
export const APPLE_QWEN_2B_BYTES=TEXT_MODELS['qwen3.5-2b'].bytes;
const summaryCategories=['overview','decisions','actions','questions'];
function checkedEvidence(rows){
 if(!Array.isArray(rows)||!rows.length||rows.length>24)throw Error('Bound the local summary evidence to 24 entries.');
 const ids=new Set(),result=rows.map(row=>{const id=String(row?.id||''),text=String(row?.text||''),source=String(row?.source||'transcript');if(!/^[a-zA-Z0-9_-]{1,80}$/.test(id)||ids.has(id)||!text.trim()||new TextEncoder().encode(text).length>900||!['transcript','typed-note','handwritten-note'].includes(source))throw Error('Invalid local summary evidence');ids.add(id);return{id,text,source};});
 const json=JSON.stringify(result);if(new TextEncoder().encode(json).length>10000)throw Error('Local summary evidence exceeds source limit.');return {ids,json};
}
export class AppleQwenSummary extends NativeSpeech{
 constructor({modelId='qwen3.5-2b',bytes=TEXT_MODELS[modelId].bytes,...options}={}){super(options);this.modelId=modelId;this.bytes=bytes;}
 async status(){const r=await this.call('summaryStatus',{},180000);if(r?.modelId!==this.modelId||r.bytes!==this.bytes)throw Error('Unexpected local text model');return {modelId:r.modelId,bytes:r.bytes,installed:r.installed===true&&r.verified===true&&r.runtimeVerified===true,verified:r.verified===true&&r.runtimeVerified===true,runtimeVerified:r.verified===true&&r.runtimeVerified===true,backend:r.backend||null};}
 async install(progress){const r=await this.call('installSummary',{consent:true},3600000,progress);if(r?.modelId!==this.modelId||r.bytes!==this.bytes||r.installed!==true||r.verified!==true||r.runtimeVerified!==true)throw Error('The meeting notes model did not pass its check.');return {modelId:r.modelId,bytes:r.bytes,installed:true,verified:true,runtimeVerified:true,backend:r.backend};}
 async selectSources(entries){const {ids,json}=checkedEvidence(entries),r=await this.call('selectSummary',{evidenceJSON:json});const selection=r?.selection;
  if(r?.modelId!==this.modelId||r.verified!==true||!['native-metal-selected','native-gpu','native-cpu'].includes(r.backend)||!selection||Object.keys(selection).length!==4||!summaryCategories.every(k=>Array.isArray(selection[k])&&selection[k].length<=4&&new Set(selection[k]).size===selection[k].length&&selection[k].every(id=>ids.has(id))))throw Error('Native Qwen did not return valid source-grounded categories.');
  return {modelId:r.modelId,verified:true,backend:r.backend,selection:Object.fromEntries(summaryCategories.map(k=>[k,[...selection[k]]]))};
 }
 async generate({prompt,grammar}){const r=await this.call('generate',{prompt,grammar});if(r?.modelId!==this.modelId||r.verified!==true||typeof r.text!=='string')throw Error('Local text model unavailable.');noteTextBackend(r.backend);return r.text;}
 /** One picture of handwriting, on a Mac. The same questions as on a phone. */
 async readHandwriting(png,language,options){
  const {system,user,regex}=readingRequest(language,options),r=await this.call('readPicture',{system,user,png,grammar:'root ::= '+regex.replace('{1,2000}','+')},180000);
  if(r?.modelId!==this.modelId||r.verified!==true||typeof r.text!=='string')throw Error('Local text model unavailable.');noteTextBackend(r.backend);return readingText(r.text);
 }
 stop(error=cancelled()){if(this.closed)return;super.stop(error);this.api.releaseSummary?.().catch(()=>{});}
}
export async function probeAppleQwenSummary(){
 const api=bridge();if(!api?.summaryCapability||!api.summaryStatus||!api.installSummary||!api.selectSummary||!api.releaseSummary||!api.cancel)return {available:false};
 try{const r=await timed(api.summaryCapability(),10000);if(r?.compiled!==true||!isTextModel(r.modelId)||!isTextSize(r.modelId,r.bytes))return {available:false};
  const candidate=r.runtimeCandidate===true,buildVerified=candidate&&r.runtimeBuildVerified===true&&r.available===true;
  return {available:buildVerified,runtimeCandidate:candidate,runtimeBuildVerified:buildVerified,runtimeVerified:false,modelId:r.modelId,bytes:r.bytes,backend:r.metalCapable?'native-metal-capable':'native-cpu',...(buildVerified?{create:options=>new AppleQwenSummary({...options,modelId:r.modelId,bytes:r.bytes})}:{})};
 }catch{return {available:false};}
}
