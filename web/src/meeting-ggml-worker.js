// Production candidate worker. The browser feature is disabled in the static
// manifest until explicit user decision + immutable public artifact + usable
// actual runtime. No override from page data, no alternate model. This worker
// never exchanges raw audio with any network service.
import {GGML_BROWSER_PACK,GGML_BROWSER_ENABLED,GGML_SPEECH_MODEL,GGML_VAD_MODEL,GGML_ASR_BYTES,GGML_RUNTIME_ID,GGML_WEBGPU_RUNTIME_ID,GGML_WEBGPU_RELEASE_VERIFIED,GGML_SUSTAINED_SWITCH_RUNTIME_VERIFIED,GGML_SPEAKER_CHANGE_RUNTIME_VERIFIED,immutableHFURL} from './meeting-ggml-model.js';
import {GGMLModelStore} from './meeting-ggml-opfs.js';
import {openGGML,recognizeGGML,probeGGMLRuntime} from './meeting-ggml-engine.js';
import {CPU_BACKEND,WEBGPU_BACKEND,assertWebGPUTime} from './meeting-ggml-webgpu-gate.js';
import {SPEAKER_CHANGE_ENABLED} from './meeting-speaker-change.js';
import {readSelftest,verifyGGMLSelftest} from './meeting-ggml-selftest.js';
const runtime=new URL('../vendor/meeting-ggml/',import.meta.url),controller=new AbortController();
let engine=null,installed=false,busy=false,receipt=null,chosenBackend=null,gpuPreflight=false;const check=()=>{if(controller.signal.aborted)throw new DOMException('Cancelled','AbortError');};
function enabled(pack,backend){
 if(pack!==GGML_BROWSER_PACK||!immutableHFURL(GGML_SPEECH_MODEL.url)||!immutableHFURL(GGML_VAD_MODEL.url)||!((backend===CPU_BACKEND&&GGML_BROWSER_ENABLED===true)||(backend===WEBGPU_BACKEND&&GGML_WEBGPU_RELEASE_VERIFIED===true)))throw Error('The selected browser meeting model is not yet available');
 if(chosenBackend&&chosenBackend!==backend)throw Error('Local speech backend changed');chosenBackend=backend;
}
function store(){return new GGMLModelStore({assets:[GGML_SPEECH_MODEL,GGML_VAD_MODEL],runtimeId:chosenBackend===WEBGPU_BACKEND?GGML_WEBGPU_RUNTIME_ID:GGML_RUNTIME_ID,signal:controller.signal});}
function publicStatus(r){return {installed:r.installed===true,verified:r.verified===true,runtimeVerified:r.runtimeVerified===true,vadVerified:r.vadVerified===true,sustainedSwitchVerified:r.sustainedSwitchVerified===true,pack:GGML_BROWSER_PACK,bytes:GGML_ASR_BYTES,backend:chosenBackend};}
async function preflight(){if(chosenBackend!==WEBGPU_BACKEND||gpuPreflight)return;await probeGGMLRuntime({runtime,backend:chosenBackend,signal:controller.signal});check();gpuPreflight=true;}
async function testActual(x){const speech=await readSelftest(fetch.bind(globalThis),controller.signal);const result=await verifyGGMLSelftest(x,speech,{check});if(chosenBackend===WEBGPU_BACKEND){
 // First verified pass includes model initialization. Measure a real second
 // voiced decode on the same model/adapter, require correct output again and
 // warm <=1x duration. No CPU substitution or hardware label from a hint.
 const start=performance.now(),warm=await verifyGGMLSelftest(x,speech,{check});const elapsed=performance.now()-start;assertWebGPUTime({elapsedMs:elapsed,samples:speech.length});if(!warm.selftest)throw Error('WebGPU warm model proof failed');
 }
 return {...result,sustainedSwitchVerified:GGML_SUSTAINED_SWITCH_RUNTIME_VERIFIED===true};}
async function install(job){if(!navigator.locks)throw Error('Safe private model installation is unavailable in this browser');await preflight();return navigator.locks.request('som-exact-ggml-model-install',{mode:'exclusive',signal:controller.signal},async()=>{const s=store(),old=await s.status();if(old.verified){receipt=old;installed=true;return publicStatus(old);}const selftest=async files=>{let x;try{x=await openGGML({runtime,files,signal:controller.signal,backend:chosenBackend});return await testActual(x);}finally{await x?.close();}};
 const r=await s.install({selftest,progress:p=>postMessage({job,progress:p})});check();receipt=r;installed=r.verified===true;return publicStatus(r);});}
async function ensure(){check();if(engine)return engine;if(!installed||!receipt?.verified){receipt=await store().status();installed=receipt.verified===true;}if(!installed)throw Error('Download and verify selected local speech first');check();const opened=await openGGML({runtime,files:receipt.files,signal:controller.signal,backend:chosenBackend});
 // A historical digest receipt alone is not proof the current GPU remains
 // usable. Repeat the genuine synthetic runtime/elapsed test on each fresh
 // engine before accepting any private audio.
 try{if(chosenBackend===WEBGPU_BACKEND)await testActual(opened);check();engine=opened;return engine;}catch(e){await opened.close();throw e;}
}
self.onmessage=async event=>{const {job,kind,pack,samples,backend,speakerActivity}=event.data||{};if(kind==='cancel'){controller.abort();await engine?.close();return;}if(busy){postMessage({job,error:'Local speech engine busy'});return;}busy=true;try{enabled(pack,backend);check();let result;
 if(kind==='capability'){await preflight();result={available:true,backend:chosenBackend};}
 else if(kind==='status'||kind==='verify'){await preflight();receipt=await store().status();installed=receipt.verified===true;result=publicStatus(receipt);}
 else if(kind==='install')result=await install(job);
 else if(kind==='transcribe'){if(!(samples instanceof Float32Array)||!samples.length||samples.length>480000)throw Error('Invalid canonical speech audio');const x=await ensure();result=await recognizeGGML(x,samples,{sustainedSwitchVerified:GGML_SUSTAINED_SWITCH_RUNTIME_VERIFIED===true&&receipt.sustainedSwitchVerified===true,speakerChangeVerified:SPEAKER_CHANGE_ENABLED===true&&GGML_SPEAKER_CHANGE_RUNTIME_VERIFIED===true,speakerActivity,check});}
 else if(kind==='resetSpeakers')result={ok:true};else throw Error('Invalid local speech request');check();postMessage({job,result});}
 catch(e){postMessage({job,error:String(e.message||e).slice(0,220)});}finally{busy=false;}};
