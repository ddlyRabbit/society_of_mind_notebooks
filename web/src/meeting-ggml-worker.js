// Production candidate worker. The browser feature is disabled in the static
// manifest until explicit user decision + immutable public artifact + usable
// actual runtime. No override from page data, no alternate model. This worker
// never exchanges raw audio with any network service.
import {GGML_BROWSER_PACK,GGML_BROWSER_ENABLED,GGML_SPEECH_MODEL,GGML_VAD_MODEL,GGML_ASR_BYTES,GGML_RUNTIME_ID,GGML_SUSTAINED_SWITCH_RUNTIME_VERIFIED,immutableHFURL} from './meeting-ggml-model.js';
import {GGMLModelStore} from './meeting-ggml-opfs.js';
import {openGGML,recognizeGGML} from './meeting-ggml-engine.js';
import {readSelftest,verifyGGMLSelftest} from './meeting-ggml-selftest.js';
const runtime=new URL('../vendor/meeting-ggml/',import.meta.url),controller=new AbortController();
let engine=null,installed=false,busy=false,receipt=null;const check=()=>{if(controller.signal.aborted)throw new DOMException('Cancelled','AbortError');};
function enabled(pack){if(pack!==GGML_BROWSER_PACK||GGML_BROWSER_ENABLED!==true||!immutableHFURL(GGML_SPEECH_MODEL.url)||!immutableHFURL(GGML_VAD_MODEL.url))throw Error('The selected browser meeting model is not yet available');}
function store(){return new GGMLModelStore({assets:[GGML_SPEECH_MODEL,GGML_VAD_MODEL],runtimeId:GGML_RUNTIME_ID,signal:controller.signal});}
function publicStatus(r){return {installed:r.installed===true,verified:r.verified===true,runtimeVerified:r.runtimeVerified===true,vadVerified:r.vadVerified===true,sustainedSwitchVerified:r.sustainedSwitchVerified===true,pack:GGML_BROWSER_PACK,bytes:GGML_ASR_BYTES,backend:'wasm-simd-single'};}
async function install(job){if(!navigator.locks)throw Error('Safe private model installation is unavailable in this browser');return navigator.locks.request('som-exact-ggml-model-install',{mode:'exclusive',signal:controller.signal},async()=>{const s=store(),old=await s.status();if(old.verified){receipt=old;installed=true;return publicStatus(old);}const selftest=async files=>{let x;try{x=await openGGML({runtime,files,signal:controller.signal});const speech=await readSelftest(fetch.bind(globalThis),controller.signal);const result=await verifyGGMLSelftest(x,speech,{check});return {...result,sustainedSwitchVerified:GGML_SUSTAINED_SWITCH_RUNTIME_VERIFIED===true};}finally{x?.close();}};
 const r=await s.install({selftest,progress:p=>postMessage({job,progress:p})});check();receipt=r;installed=r.verified===true;return publicStatus(r);});}
async function ensure(){check();if(engine)return engine;if(!installed||!receipt?.verified){receipt=await store().status();installed=receipt.verified===true;}if(!installed)throw Error('Download and verify selected local speech first');check();engine=await openGGML({runtime,files:receipt.files,signal:controller.signal});return engine;}
self.onmessage=async event=>{const {job,kind,pack,samples}=event.data||{};if(kind==='cancel'){controller.abort();engine?.close();return;}if(busy){postMessage({job,error:'Local speech engine busy'});return;}busy=true;try{enabled(pack);check();let result;
 if(kind==='status'||kind==='verify'){receipt=await store().status();installed=receipt.verified===true;result=publicStatus(receipt);}
 else if(kind==='install')result=await install(job);
 else if(kind==='transcribe'){if(!(samples instanceof Float32Array)||!samples.length||samples.length>480000)throw Error('Invalid canonical speech audio');const x=await ensure();result=await recognizeGGML(x,samples,{sustainedSwitchVerified:GGML_SUSTAINED_SWITCH_RUNTIME_VERIFIED===true&&receipt.sustainedSwitchVerified===true,check});}
 else if(kind==='resetSpeakers')result={ok:true};else throw Error('Invalid local speech request');check();postMessage({job,result});}
 catch(e){postMessage({job,error:String(e.message||e).slice(0,220)});}finally{busy=false;}};
