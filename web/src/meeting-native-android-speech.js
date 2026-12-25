// Optional native Android adapter. It never sends source audio or transcripts
// to a URL. Model download is an explicit native fixed public asset operation.
import {suggestSpeakers} from './meeting-model.js';
import {splitSpeechUtterances,mergeUtteranceSegments} from './meeting-language.js';
export const ANDROID_NATIVE_SPEECH_PACK='native-whisper-small-q5_1';
export const ANDROID_NATIVE_SPEECH_BYTES=190085487;
export const ANDROID_NATIVE_SPEECH_LABEL='Native Whisper Small · multilingual · 181 MiB';
export const ANDROID_NATIVE_TURBO_PACK='native-whisper-turbo-q5_0';
export const ANDROID_NATIVE_TURBO_BYTES=574041195;
export const ANDROID_NATIVE_SPEECH_PACKS=Object.freeze({
 [ANDROID_NATIVE_SPEECH_PACK]:Object.freeze({label:ANDROID_NATIVE_SPEECH_LABEL,bytes:ANDROID_NATIVE_SPEECH_BYTES,engine:'whisper.cpp small q5_1'}),
 [ANDROID_NATIVE_TURBO_PACK]:Object.freeze({label:'Native Whisper Turbo · multilingual · 547 MiB',bytes:ANDROID_NATIVE_TURBO_BYTES,engine:'whisper.cpp large-v3-turbo q5_0'})
});
const invalid=()=>Error('Native speech session closed or cancelled');
function nativePlugin(cap=globalThis.Capacitor){
 if(cap?.getPlatform?.()!=='android'||cap?.isNativePlatform?.()!==true)return null;
 return cap.Plugins?.AndroidSpeechNative||null;
}
export async function androidNativeSpeechCapabilities(cap=globalThis.Capacitor){
 const plugin=nativePlugin(cap);if(!plugin)return {available:false};
 try{const p=await plugin.probe();const available=p?.available===true&&p.pack===ANDROID_NATIVE_SPEECH_PACK&&p.bytes===ANDROID_NATIVE_SPEECH_BYTES;
  const result={available,vulkanCompiled:p?.vulkanCompiled===true,npu:false,gpuVerified:false};
  if(Array.isArray(p?.packs))result.packs=available?[...new Set(p.packs.filter(x=>Object.hasOwn(ANDROID_NATIVE_SPEECH_PACKS,x?.id)&&ANDROID_NATIVE_SPEECH_PACKS[x.id].bytes===x.bytes).map(x=>x.id))]:[];
  return result;
 }catch{return {available:false};}
}

// Public OS capability only; an exposed accelerator is not a supported speech
// graph. Debug synthetic operator execution has no user-facing selector.
export async function androidNnapiCapabilities(cap=globalThis.Capacitor){
 const plugin=nativePlugin(cap);if(!plugin)return {systemApi:false,acceleratorCount:0,speechGraphVerified:false};
 try{const p=await plugin.nnapiStatus({debugOperatorSmoke:false});return {systemApi:p?.systemApi===true,acceleratorCount:Number.isInteger(p?.acceleratorCount)&&p.acceleratorCount>=0&&p.acceleratorCount<=64?p.acceleratorCount:0,speechGraphVerified:false};}
 catch{return {systemApi:false,acceleratorCount:0,speechGraphVerified:false};}
}
export function encodeSpeechPCM(samples){
 if(!(samples instanceof Float32Array)||samples.length===0||samples.length>400000)throw Error('Invalid native speech clip');
 let pcm=new Uint8Array(samples.length*2),view=new DataView(pcm.buffer);
 for(let i=0;i<samples.length;i++){
  const v=samples[i];if(!Number.isFinite(v)||v<-1.01||v>1.01)throw Error('Invalid native speech sample');
  view.setInt16(i*2,Math.round(Math.max(-1,Math.min(32767/32768,v))*32768),true);
 }
 let text='';for(let i=0;i<pcm.length;i+=8192)text+=String.fromCharCode(...pcm.subarray(i,i+8192));
 return btoa(text);
}
function validSegments(raw,duration){
 if(!Array.isArray(raw)||raw.length>250)throw Error('Invalid native transcript');
 return raw.map(v=>({text:String(v?.text??'').trim().slice(0,1400),start:Number(v?.start),end:Number(v?.end)})).filter(v=>v.text)
 .map(v=>{if(!Number.isFinite(v.start)||!Number.isFinite(v.end)||v.start<0||v.end<v.start||v.end>duration+.02)throw Error('Invalid native transcript timestamp');return {...v,start:Math.min(duration,v.start),end:Math.min(duration,v.end)};});
}
export class NativeAndroidSpeech{
 constructor({signal,decodeMono,cap,experimentalVulkan=false}={}){
  const plugin=nativePlugin(cap);if(!plugin||typeof decodeMono!=='function')throw Error('Native Android speech unavailable');
  this.plugin=plugin;this.decodeMono=decodeMono;this.signal=signal;this.closed=false;this.busy=false;
  this.session=crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(24)),x=>x.toString(16).padStart(2,'0')).join('');
  this.tracker={centers:[]};this.experimentalVulkan=experimentalVulkan===true;
  this.abort=()=>this.stop();signal?.addEventListener('abort',this.abort,{once:true});if(signal?.aborted)this.stop();
 }
 assert(){if(this.closed||this.signal?.aborted)throw invalid();}
 async request(method,pack,payload,timeout=180000){
  this.assert();if(this.busy)throw Error('Native speech engine busy');this.busy=true;
  let timer;
  try{
   const stopped=new Promise((_,reject)=>this.reject=reject);
   const timed=new Promise((_,reject)=>timer=setTimeout(()=>{this.stop();reject(Error('Native speech timed out; recording retained'));},timeout));
   const data=await Promise.race([this.plugin[method]({session:this.session,pack,...payload}),stopped,timed]);
   this.assert();return data;
  }finally{clearTimeout(timer);this.reject=null;this.busy=false;}
 }
 assertPack(pack){if(!Object.hasOwn(ANDROID_NATIVE_SPEECH_PACKS,pack))throw Error('Unsupported native speech pack');}
 status(pack){this.assertPack(pack);return this.request('status',pack,{});}
 async install(pack,progress){
  this.assertPack(pack);this.assert();
  let listener;
  try{
   listener=await this.plugin.addListener('modelProgress',p=>{if(!this.closed&&p?.session===this.session&&p.total===ANDROID_NATIVE_SPEECH_PACKS[pack].bytes&&Number.isFinite(p.loaded)&&p.loaded>=0&&p.loaded<=p.total)progress?.({loaded:p.loaded,total:p.total});});
   this.assert();return await this.request('install',pack,{confirmed:true},15*60*1000);
  }finally{await listener?.remove?.().catch?.(()=>{});}
 }
 async transcribe(pack,bytes){
  this.assertPack(pack);this.assert();
  const samples=await this.decodeMono(bytes);this.assert();
  if(!(samples instanceof Float32Array)||!samples.length||samples.length>16000*301)throw Error('Invalid bounded speech recording');
  let all=[];let backend='native-cpu',silence=true,engine=ANDROID_NATIVE_SPEECH_PACKS[pack].engine;
  for(const {offsetSamples,samples:part} of splitSpeechUtterances(samples)){
   const r=await this.request('transcribe',pack,{pcm16:encodeSpeechPCM(part),language:'auto',experimentalVulkan:this.experimentalVulkan});
   if(r?.engine!==engine||!['native-cpu','vulkan-requested-unverified'].includes(r?.backend))throw Error('Unrecognized native speech backend');
   backend=r.backend;silence=silence&&r.silence===true;
   const segs=suggestSpeakers(part,16000,validSegments(r.segments,part.length/16000),this.tracker);
   all=mergeUtteranceSegments(all,segs,offsetSamples/16000,part.length/16000);
  }return {segments:all,engine,silence,backend};
 }
 resetSpeakers(){this.assert();this.tracker={centers:[]};return Promise.resolve({ok:true});}
 stop(){
  if(this.closed)return;
  this.closed=true;this.signal?.removeEventListener('abort',this.abort);this.reject?.(invalid());
  Promise.resolve().then(()=>this.plugin.close({session:this.session})).catch(()=>{});
 }
}
