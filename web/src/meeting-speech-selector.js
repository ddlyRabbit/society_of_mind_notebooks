// Capability-gated local model registry. Platform builds may add separately
// verified native adapters; absent/disabled native engines never get a model
// picker entry or a fabricated backend label. No model is downloaded here.
import {LocalSpeech, speechAvailable, SPEECH_PACKS, packSize, decodeMono} from './meeting-asr.js';
const within=(p,ms)=>new Promise(resolve=>{let done=false;const finish=x=>{if(done)return;done=true;clearTimeout(timer);resolve(x);},timer=setTimeout(()=>finish(null),ms);Promise.resolve(p).then(finish,()=>finish(null));});
export async function meetingSpeechSelector({enabled=true,cap=globalThis.Capacitor}={}){
 const packs=Object.create(null),factories=new Map();
 if(enabled&&speechAvailable())for(const [id,value] of Object.entries(SPEECH_PACKS)){packs[id]={...value,bytes:packSize(id),backend:'web'};factories.set(id,options=>new LocalSpeech(options));}
 if(enabled&&cap?.isNativePlatform?.()===true&&cap?.getPlatform?.()==='android'){
  const m=await within(import('./meeting-native-android-speech.js'),1500);
  if(m){const info=await within(m.androidNativeSpeechCapabilities(cap),1500);
   if(info?.available){const id=m.ANDROID_NATIVE_SPEECH_PACK;packs[id]={label:'Native multilingual quality',languages:'Multilingual; language hint optional',bytes:m.ANDROID_NATIVE_SPEECH_BYTES,backend:'native-android',notice:'Verified local Android model. Native CPU; experimental Vulkan remains disabled until device testing.'};factories.set(id,options=>new m.NativeAndroidSpeech({...options,decodeMono,cap,experimentalVulkan:false}));}
  }
 }
 if(enabled&&cap?.isNativePlatform?.()===true&&['ios','macos'].includes(cap?.getPlatform?.())){
  const m=await within(import('./meeting-native-inference.js'),1500);
  if(m){const info=await within(m.probeAppleNativeSpeech(),1500);
   if(info?.available)for(const [id,value] of Object.entries(info.packs||{})){if(!Number.isSafeInteger(value.bytes)||value.bytes<=0)continue;packs[id]={...value,backend:'native-apple'};factories.set(id,options=>new m.NativeSpeech({...options,decoder:decodeMono}));}
  }
 }
 return {packs,available:Object.keys(packs).length>0,packSize(id){if(!Object.hasOwn(packs,id))throw Error('No supported local model selected');return packs[id].bytes;},create(id,options){const factory=factories.get(id);if(!factory)throw Error('This local model is unavailable on this device; use an installed supported model');return factory(options);}};
}
