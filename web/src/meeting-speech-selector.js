// Capability-gated local model registry. Platform builds may add separately
// verified native adapters; absent/disabled native engines never get a model
// picker entry or a fabricated backend label. No model is downloaded here.
import {LocalSpeech, speechAvailable, SPEECH_PACKS, packSize, decodeMono} from './meeting-asr.js';
// One product-selected transcription family; there is no user model picker.
// The successor is development-only until comparative results choose the final
// family. Native/web quantization may differ, but a different base model is
// never substituted silently.
export const SELECTED_TRANSCRIPTION_FAMILY='thewhisper-turbo';
// Conditionally chosen exact TheWhisper derivative. Production provider is
// unavailable until licensed VAD/no-speech and exact published artifact gates.
export const THEWHISPER_NATIVE_TARGET=Object.freeze({id:'native-thewhisper-turbo-q5_0',bytes:574040862,sha256:'fee6d43e3197c50f5561dd01fac580cf4636f22da77139cdfdc3abffa27d89d3'});
const familyOf=id=>id===THEWHISPER_NATIVE_TARGET.id||id==='multilingual-thewhisper-turbo'?'thewhisper-turbo':id?.includes('turbo')?'original-whisper-turbo':id?.includes('small')?'whisper-small':null;
const within=(p,ms)=>new Promise(resolve=>{let done=false;const finish=x=>{if(done)return;done=true;clearTimeout(timer);resolve(x);},timer=setTimeout(()=>finish(null),ms);Promise.resolve(p).then(finish,()=>finish(null));});
export async function meetingSpeechSelector({enabled=true,cap=globalThis.Capacitor}={}){
 const packs=Object.create(null),factories=new Map();
 if(enabled&&speechAvailable())for(const [id,value] of Object.entries(SPEECH_PACKS)){if(familyOf(id)!==SELECTED_TRANSCRIPTION_FAMILY||value.vadVerified!==true||value.exactTokenizerVerified!==true)continue;packs[id]={...value,bytes:packSize(id),backend:'web'};factories.set(id,options=>new LocalSpeech(options));}
 if(enabled&&cap?.isNativePlatform?.()===true&&cap?.getPlatform?.()==='android'){
  const m=await within(import('./meeting-native-android-speech.js'),1500);
  if(m){const info=await within(m.androidNativeSpeechCapabilities(cap),1500);
   if(info?.available){const ids=Array.isArray(info.packs)?info.packs:[m.ANDROID_NATIVE_SPEECH_PACK];for(const id of ids){const entry=m.ANDROID_NATIVE_SPEECH_PACKS?.[id]??(id===m.ANDROID_NATIVE_SPEECH_PACK?{label:'Native multilingual Small',bytes:m.ANDROID_NATIVE_SPEECH_BYTES}:null);if(!entry||familyOf(id)!==SELECTED_TRANSCRIPTION_FAMILY||entry.modelBytes!==THEWHISPER_NATIVE_TARGET.bytes||entry.sha256!==THEWHISPER_NATIVE_TARGET.sha256||info.vadVerified!==true||!Number.isSafeInteger(entry.bytes))continue;packs[id]={label:'TheWhisper Turbo (on-device)',languages:'Automatic multilingual',bytes:entry.bytes,backend:'native-android',notice:'Verified local Android model. Experimental Vulkan remains disabled until physical device testing.'};factories.set(id,options=>new m.NativeAndroidSpeech({...options,decodeMono,cap,experimentalVulkan:false}));}}
  }
 }
 if(enabled&&cap?.isNativePlatform?.()===true&&['ios','macos'].includes(cap?.getPlatform?.())){
  const m=await within(import('./meeting-native-inference.js'),1500);
  if(m){const info=await within(m.probeAppleNativeSpeech(),1500);
   if(info?.available)for(const [id,value] of Object.entries(info.packs||{})){if(familyOf(id)!==SELECTED_TRANSCRIPTION_FAMILY||value.modelBytes!==THEWHISPER_NATIVE_TARGET.bytes||value.sha256!==THEWHISPER_NATIVE_TARGET.sha256||info.vadVerified!==true||!Number.isSafeInteger(value.bytes)||value.bytes<=0)continue;packs[id]={...value,backend:'native-apple'};factories.set(id,options=>new m.NativeSpeech({...options,decoder:decodeMono}));}
  }
 }
 const preferred=[THEWHISPER_NATIVE_TARGET.id,'multilingual-thewhisper-turbo'].find(id=>Object.hasOwn(packs,id));
 return {packs,preferred,available:Object.keys(packs).length>0,fallbacks(id){return Object.keys(packs).filter(key=>key!==id&&familyOf(key)===familyOf(id));},packSize(id){if(!Object.hasOwn(packs,id))throw Error('No supported local model selected');return packs[id].bytes;},create(id,options){const factory=factories.get(id);if(!factory)throw Error('This local model is unavailable on this device; use an installed supported model');return factory(options);}};
}
