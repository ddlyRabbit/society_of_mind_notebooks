// CPU-only optional Apple speaker activity helper. One pinned existing model,
// native graph outputs only, reused exact shared state/preprocessing, no identity.
import {NativeSpeech} from './meeting-native-inference.js';
import {StatefulDiarization} from './meeting-diarization-engine.js';
import {NEMOTRON} from './meeting-diarization-model.js';
const abort=()=>new DOMException('Local speaker processing cancelled','AbortError');
const bridge=()=>['ios','macos'].includes(globalThis.Capacitor?.getPlatform?.())?globalThis.Capacitor?.Plugins?.MeetingInferenceNative:null;
const bounded=(a,max)=>{if(!(a instanceof Float32Array)||a.length>max)throw Error('Invalid speaker tensor');const b=new Uint8Array(a.length*4),v=new DataView(b.buffer);for(let i=0;i<a.length;i++){if(!Number.isFinite(a[i]))throw Error('Invalid speaker feature');v.setFloat32(i*4,a[i],true);}let text='';for(let i=0;i<b.length;i+=0x4000)text+=String.fromCharCode(...b.subarray(i,i+0x4000));return btoa(text);};
const decoded=(raw,n)=>{if(typeof raw!=='string'||raw.length!==4*Math.ceil(n*4/3))throw Error('Invalid native speaker output');const b=Uint8Array.from(atob(raw),c=>c.charCodeAt(0));if(b.length!==n*4)throw Error('Invalid native speaker output');const v=new DataView(b.buffer),a=new Float32Array(n);for(let i=0;i<n;i++){a[i]=v.getFloat32(i*4,true);if(!Number.isFinite(a[i]))throw Error('Invalid native speaker output');}return a;};
const exactStatus=r=>r?.modelId===NEMOTRON.id&&r.bytes===NEMOTRON.bytes;
function checkedState(r){if(!exactStatus(r))throw Error('Native speaker model identity changed');const verified=r.installed===true&&r.verified===true&&r.runtimeVerified===true;return {modelId:NEMOTRON.id,bytes:NEMOTRON.bytes,installed:verified,verified,runtimeVerified:verified};}
export class AppleDiarization extends NativeSpeech{
 constructor(options={}){super(options);this.stream=null;}
 async status(){return checkedState(await this.call('diarizationStatus'));}
 async install(progress){const r=checkedState(await this.call('installDiarization',{consent:true},1200000,progress));if(!r.verified)throw Error('Native speaker self-test not verified');return r;}
 async start({onFrames}){if(this.stream)throw Error('Speaker stream already active');const r=await this.call('startDiarization');if(r?.modelId!==NEMOTRON.id||r.verified!==true)throw Error('Native speaker runtime not verified');
  const check=()=>{if(this.closed||this.signal?.aborted)throw abort();};
  const infer=async({features,frames,cached,attention})=>{check();if(!Number.isSafeInteger(frames)||frames<1||frames>3040||features.length!==frames*128||cached.length%512||cached.length>304*512||attention.length!==cached.length/512+Math.ceil(frames/8)||attention.some(x=>x!==0&&x!==1))throw Error('Invalid bounded speaker tensors');
   const r=await this.call('stepDiarization',{features:bounded(features,3040*128),cached:bounded(cached,304*512),frames,attention});check();if(r?.modelId!==NEMOTRON.id)throw Error('Native speaker model identity changed');
   return {logits:decoded(r.logits,attention.length*64),emb:decoded(r.emb,Math.ceil(frames/8)*512),sil:decoded(r.sil,512)};};
  const state=new StatefulDiarization({infer,check,onFrames});this.stream=state;let done=false;
  const close=async()=>{if(done)return;done=true;state.stop();this.stream=null;await this.api.releaseDiarization?.();};
  return {push:async pcm=>{if(done)throw Error('Speaker stream closed');await state.push(pcm);},finish:async()=>{try{await state.finish();}finally{await close();}},stop:close};
 }
 stop(error=abort()){if(this.closed)return;this.stream?.stop();this.stream=null;super.stop(error);this.api.releaseDiarization?.().catch(()=>{});}
}
export async function probeAppleDiarization({signal}={}){
 if(signal?.aborted)throw abort();const api=bridge();if(!api||!['diarizationCapability','diarizationStatus','installDiarization','startDiarization','stepDiarization','releaseDiarization','cancel'].every(k=>typeof api[k]==='function'))return {available:false,runtimeVerified:false,modelId:NEMOTRON.id,bytes:NEMOTRON.bytes};
 let timer;try{const r=await Promise.race([api.diarizationCapability(),new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('Native speaker capability timeout')),1400))]);if(signal?.aborted)throw abort();const candidate=exactStatus(r)&&r.runtimeCandidate===true;const verified=candidate&&r.runtimeBuildVerified===true&&r.available===true&&r.backend==='native-cpu'&&['official-ort-cpu-1.20.1','official-ort-cpu-1.23.2'].includes(r.runtime);return {available:verified,runtimeCandidate:candidate,runtimeBuildVerified:verified,runtimeVerified:false,modelId:NEMOTRON.id,bytes:NEMOTRON.bytes,backend:'native-cpu',...(verified?{create:o=>new AppleDiarization(o)}:{})};}catch(e){if(signal?.aborted)throw e;return {available:false,runtimeVerified:false,modelId:NEMOTRON.id,bytes:NEMOTRON.bytes};}finally{clearTimeout(timer);}
}
