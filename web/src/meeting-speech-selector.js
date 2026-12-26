// Capability-gated local model registry. Platform builds may add separately
// verified native adapters; absent/disabled native engines never get a model
// picker entry or a fabricated backend label. No model is downloaded here.
import {decodeMono} from './meeting-asr.js';
import {GGML_BROWSER_PACK,GGML_ASR_BYTES} from './meeting-ggml-model.js';
// One product-selected transcription family; there is no user model picker.
// The successor is development-only until comparative results choose the final
// family. Native/web quantization may differ, but a different base model is
// never substituted silently.
export const SELECTED_TRANSCRIPTION_FAMILY='thewhisper-turbo';
// Conditionally chosen exact TheWhisper derivative. Production provider is
// unavailable until licensed VAD/no-speech and exact published artifact gates.
export const THEWHISPER_NATIVE_TARGET=Object.freeze({id:'native-thewhisper-turbo-q5_0',bytes:574040862,sha256:'fee6d43e3197c50f5561dd01fac580cf4636f22da77139cdfdc3abffa27d89d3'});
export const THEWHISPER_NATIVE_VAD=Object.freeze({version:'6.2.0',bytes:885098,sha256:'2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987'});
// Candidate discovery is distinct from installed readiness. The native adapter
// itself requires configured immutable URL/build and device capability, then
// verifies both weights and a real local runtime self-test during status/install.
const nativeVadCandidate=info=>info?.runtimeCandidate===true&&info.vadVersion===THEWHISPER_NATIVE_VAD.version&&info.vadModelSHA256===THEWHISPER_NATIVE_VAD.sha256;
const familyOf=id=>id===THEWHISPER_NATIVE_TARGET.id||id===GGML_BROWSER_PACK?'thewhisper-turbo':id?.includes('turbo')?'original-whisper-turbo':id?.includes('small')?'whisper-small':null;
// A phone that is just starting the app can take seconds to answer; a missed answer would look like "cannot".
const NATIVE_MS=10000;
const within=(p,ms)=>new Promise(resolve=>{let done=false;const finish=x=>{if(done)return;done=true;clearTimeout(timer);resolve(x);},timer=setTimeout(()=>finish(null),ms);Promise.resolve(p).then(finish,()=>finish(null));});
export async function meetingSpeechSelector({enabled=true,cap=globalThis.Capacitor}={}){
 const packs=Object.create(null),factories=new Map();let unavailableReason=null;
 // A single exact GGML family/format: the old ONNX variant is never a fallback.
 if(enabled&&cap?.isNativePlatform?.()!==true){const m=await within(import('./meeting-web-ggml.js'),1500);if(m){const p=await within(m.probeBrowserGGML({cap}),10000);if(p?.available!==true&&typeof p?.reason==='string')unavailableReason=p.reason;if(p?.available===true&&p.runtimeCandidate===true&&p.id===GGML_BROWSER_PACK&&p.bytes===GGML_ASR_BYTES&&p.modelBytes===THEWHISPER_NATIVE_TARGET.bytes&&p.sha256===THEWHISPER_NATIVE_TARGET.sha256&&p.vadVersion===THEWHISPER_NATIVE_VAD.version&&p.vadModelSHA256===THEWHISPER_NATIVE_VAD.sha256&&typeof p.create==='function'){packs[p.id]={label:'TheWhisper Turbo (on-device)',languages:'Automatic multilingual',bytes:p.bytes,backend:'web',notice:p.runtimeBackend==='webgpu'?'Verified local WebGPU model runtime; installation checks actual speech and timing.':'Local selected browser GGML CPU engine; ordinary processing can be slow.'};factories.set(p.id,p.create);}}}
 if(enabled&&cap?.isNativePlatform?.()===true&&cap?.getPlatform?.()==='android'){
  const m=await within(import('./meeting-native-android-speech.js'),NATIVE_MS);
  if(m){const info=await within(m.androidNativeSpeechCapabilities(cap),NATIVE_MS);
   if(info?.available){const ids=Array.isArray(info.packs)?info.packs:[m.ANDROID_NATIVE_SPEECH_PACK];for(const id of ids){const entry=m.ANDROID_NATIVE_SPEECH_PACKS?.[id]??(id===m.ANDROID_NATIVE_SPEECH_PACK?{label:'Native multilingual Small',bytes:m.ANDROID_NATIVE_SPEECH_BYTES}:null);if(!entry||familyOf(id)!==SELECTED_TRANSCRIPTION_FAMILY||entry.modelBytes!==THEWHISPER_NATIVE_TARGET.bytes||entry.sha256!==THEWHISPER_NATIVE_TARGET.sha256||!nativeVadCandidate(info)||entry.bytes!==THEWHISPER_NATIVE_TARGET.bytes+THEWHISPER_NATIVE_VAD.bytes)continue;packs[id]={label:'TheWhisper Turbo (on-device)',languages:'Automatic multilingual',bytes:entry.bytes,backend:'native-android',notice:'Configured local Android candidate. Installation verifies exact model and actual device inference; Vulkan remains disabled until physical device testing.'};factories.set(id,options=>new m.NativeAndroidSpeech({...options,decodeMono,cap,experimentalVulkan:false}));}}
  }
 }
 if(enabled&&cap?.isNativePlatform?.()===true&&['ios','macos','windows','linux'].includes(cap?.getPlatform?.())){
  const m=await within(import('./meeting-native-inference.js'),NATIVE_MS);
  if(m){const info=await within(m.probeAppleNativeSpeech(),NATIVE_MS);
   if(info?.available)for(const [id,value] of Object.entries(info.packs||{})){if(familyOf(id)!==SELECTED_TRANSCRIPTION_FAMILY||value.modelBytes!==THEWHISPER_NATIVE_TARGET.bytes||value.sha256!==THEWHISPER_NATIVE_TARGET.sha256||!nativeVadCandidate(info)||value.bytes!==THEWHISPER_NATIVE_TARGET.bytes+THEWHISPER_NATIVE_VAD.bytes)continue;packs[id]={...value,backend:['windows','linux'].includes(cap?.getPlatform?.())||globalThis.somDesktop?.native===true?'native-desktop':'native-apple'};factories.set(id,options=>new m.NativeSpeech({...options,decoder:decodeMono}));}
  }
 }
 const preferred=[THEWHISPER_NATIVE_TARGET.id,GGML_BROWSER_PACK].find(id=>Object.hasOwn(packs,id));
 return {packs,preferred,available:Object.keys(packs).length>0,reason:preferred?null:unavailableReason,fallbacks(id){return Object.keys(packs).filter(key=>key!==id&&familyOf(key)===familyOf(id));},packSize(id){if(!Object.hasOwn(packs,id))throw Error('No supported local model selected');return packs[id].bytes;},create(id,options){const factory=factories.get(id);if(!factory)throw Error('This local model is unavailable on this device; use an installed supported model');return factory(options);}};
}
