import {GGML_BROWSER_ENABLED,GGML_WEBGPU_RELEASE_VERIFIED,GGML_WEBGPU_RUNTIME_FILES,GGML_BROWSER_PACK,GGML_SPEECH_MODEL,GGML_VAD_MODEL,GGML_ASR_BYTES,GGML_RUNTIME_FILES,immutableHFURL,GGML_ENGINE} from './meeting-ggml-model.js';
import {CPU_BACKEND,WEBGPU_BACKEND,physicalWebGPU} from './meeting-ggml-webgpu-gate.js';
import {canonicalSpeechWindows,mergeUtteranceSegments} from './meeting-language.js';
import {decodeMono} from './meeting-asr.js';
export async function probeBrowserGGML({signal,cap=globalThis.Capacitor}={}){
 if(signal?.aborted||cap?.isNativePlatform?.()===true||!immutableHFURL(GGML_SPEECH_MODEL.url)||!immutableHFURL(GGML_VAD_MODEL.url))return {available:false,reason:'Selected browser meeting processing unavailable'};
 // One exact model, automatically select an actually capable released runtime;
 // static GPU proof absent means no device probe/download or fake readiness.
 const fit=await (await import('./web-speech-fit.js')).webSpeechFit();if(!fit.ok)return {available:false,reason:fit.reason};let backend=null;if(GGML_WEBGPU_RELEASE_VERIFIED&&GGML_WEBGPU_RUNTIME_FILES['som-web-speech.mjs']&&GGML_WEBGPU_RUNTIME_FILES['som-web-speech.wasm']&&await physicalWebGPU({signal}))backend=WEBGPU_BACKEND;
 else if(GGML_BROWSER_ENABLED&&GGML_RUNTIME_FILES['som-selected-speech.mjs']&&GGML_RUNTIME_FILES['som-selected-speech.wasm'])backend=CPU_BACKEND;
 if(!backend)return {available:false,reason:'Browser meeting processing is not enabled: verified hardware acceleration is unavailable and ordinary-browser CPU inference remains too slow.'};
 if(!globalThis.Worker||!globalThis.WebAssembly||!globalThis.crypto?.subtle||!navigator.storage?.getDirectory||!navigator.locks)return {available:false,reason:'This browser lacks required private local model storage/runtime.'};
 // Check the actual patched native GPU runtime before offering model download.
 if(backend===WEBGPU_BACKEND){let probe;try{probe=new BrowserGGMLSpeech({signal,backend});const result=await probe.call('capability',GGML_BROWSER_PACK);if(result?.available!==true||result.backend!==backend)return {available:false,reason:'Actual local WebGPU runtime unavailable'};}catch{return {available:false,reason:'Actual local WebGPU runtime unavailable'};}finally{probe?.stop();}}
 return {available:true,runtimeCandidate:true,id:GGML_BROWSER_PACK,bytes:GGML_ASR_BYTES,modelBytes:GGML_SPEECH_MODEL.bytes,sha256:GGML_SPEECH_MODEL.sha256,vadBytes:GGML_VAD_MODEL.bytes,vadVersion:GGML_VAD_MODEL.version,vadModelSHA256:GGML_VAD_MODEL.sha256,backend:'web',runtimeBackend:backend,create:options=>new BrowserGGMLSpeech({...options,backend})};
}
export class BrowserGGMLSpeech{
 constructor({signal,backend=CPU_BACKEND}={}){if(!((backend===CPU_BACKEND&&GGML_BROWSER_ENABLED)||(backend===WEBGPU_BACKEND&&GGML_WEBGPU_RELEASE_VERIFIED))||!immutableHFURL(GGML_SPEECH_MODEL.url))throw Error('Selected browser meeting model not enabled');this.backend=backend;this.signal=signal;this.worker=new Worker(new URL('./meeting-ggml-worker.js',import.meta.url),{type:'module',name:'som-private-selected-ggml'});this.pending=null;this.closed=false;this.seq=0;this.abort=()=>this.stop();signal?.addEventListener('abort',this.abort,{once:true});this.worker.onmessage=e=>{const p=this.pending,d=e.data;if(!p||d.job!==p.id)return;if(d.progress){p.progress?.(d.progress);return;}clearTimeout(p.timer);this.pending=null;d.error?p.reject(Error(d.error)):p.resolve(d.result);};this.worker.onerror=()=>this.stop(Error('Local browser speech runtime unavailable'));if(signal?.aborted)this.stop();}
 call(kind,pack,payload={},transfer=[],progress){if(pack!==GGML_BROWSER_PACK||this.closed||this.signal?.aborted)return Promise.reject(Error('Selected speech engine closed or unavailable'));if(this.pending)return Promise.reject(Error('Local speech engine busy'));return new Promise((resolve,reject)=>{const id=++this.seq;this.pending={id,resolve,reject,progress,timer:setTimeout(()=>this.stop(Error('Local speech timed out; audio retained')),kind==='capability'?8000:kind==='install'?3600000:1800000)};this.worker.postMessage({job:id,kind,pack,backend:this.backend,...payload},transfer);});}
 status(pack,{verify=false}={}){return this.call(verify?'verify':'status',pack);}
 install(pack,progress){return this.call('install',pack,{},[],progress);}
 async transcribe(pack,bytes,_language='auto',options={}){const samples=await decodeMono(bytes);if(this.closed)throw Error('Speech engine closed');let segments=[],silence=true;
  for(const {offsetSamples,samples:part} of canonicalSpeechWindows(samples)){const local=part.slice(),r=await this.call('transcribe',pack,{samples:local},[local.buffer]);if(r?.engine!==GGML_ENGINE||r.backend!==this.backend||!Array.isArray(r.segments))throw Error('Invalid exact local speech result');silence=silence&&r.silence===true;
   if(offsetSamples===0&&part.length===samples.length)segments=r.segments;else{const zero=r.segments.filter(s=>s.end===s.start).map(s=>({...s,start:s.start+offsetSamples/16000,end:s.end+offsetSamples/16000,languageUncertain:true})),oldZero=segments.filter(s=>s.end===s.start);segments=[...mergeUtteranceSegments(segments.filter(s=>s.end>s.start),r.segments.filter(s=>s.end>s.start),offsetSamples/16000,part.length/16000),...oldZero,...zero].sort((a,b)=>a.start-b.start||a.end-b.end);}}
  return {segments,silence,engine:GGML_ENGINE,backend:this.backend};
 }
 resetSpeakers(){if(this.closed||this.signal?.aborted)return Promise.reject(Error('Selected speech engine closed'));return Promise.resolve({ok:true});}
 stop(error=Error('Local speech processing cancelled')){if(this.closed)return;this.closed=true;this.worker.terminate();this.signal?.removeEventListener('abort',this.abort);if(this.pending){clearTimeout(this.pending.timer);this.pending.reject(error);this.pending=null;}}
}
