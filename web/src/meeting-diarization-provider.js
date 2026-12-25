import {NEMOTRON,NEMOTRON_BROWSER_ENABLED} from './meeting-diarization-model.js';
export const qualifiesDiarizationProvider=p=>p?.available===true&&p.modelId===NEMOTRON.id&&p.bytes===NEMOTRON.bytes&&typeof p.create==='function'&&(p.runtimeVerified===true||(p.runtimeCandidate===true&&p.runtimeBuildVerified===true));
export const verifiedDiarizationStatus=s=>s?.modelId===NEMOTRON.id&&s.bytes===NEMOTRON.bytes&&s.installed===true&&s.verified===true&&s.runtimeVerified===true;
const abort=()=>new DOMException('Local speaker processing cancelled','AbortError');
export class BrowserDiarization{
 constructor({signal}={}){if(!NEMOTRON_BROWSER_ENABLED||!globalThis.Worker)throw Error('Local speaker model unavailable');this.signal=signal;this.worker=new Worker(new URL('./meeting-diarization-worker.js',import.meta.url),{type:'module',name:'som-private-speaker-activity'});this.closed=false;this.seq=0;this.pending=null;this.worker.onmessage=e=>{const x=e.data,p=this.pending;if(!p||p.id!==x.job)return;if(x.progress){p.progress?.(x.progress);return;}clearTimeout(p.timer);this.pending=null;x.error?p.reject(Error(x.error)):p.resolve(x.result);};this.worker.onerror=()=>this.stop(Error('Local speaker runtime unavailable'));this.abort=()=>this.stop(abort());signal?.addEventListener('abort',this.abort,{once:true});if(signal?.aborted)this.abort();}
 call(kind,payload={},transfer=[],progress){if(this.closed||this.signal?.aborted)return Promise.reject(abort());if(this.pending)return Promise.reject(Error('Local speaker engine busy'));return new Promise((resolve,reject)=>{const id=++this.seq;this.pending={id,kind,resolve,reject,progress,timer:setTimeout(()=>this.stop(Error('Local speaker processing timed out')),kind==='install'?20*60*1000:180000)};this.worker.postMessage({job:id,kind,...payload},transfer);});}
 status(){return this.call('status');}
 install(progress){return this.call('install',{},[],progress);}
 async start({onFrames}){await this.call('start');let done=false;const accept=r=>{for(const f of r.frames||[]){if(this.signal?.aborted)throw abort();onFrames(f);}};return {push:async pcm=>{if(done)throw Error('Speaker stream closed');const p=pcm.slice();accept(await this.call('push',{pcm:p},[p.buffer]));},finish:async()=>{if(done)throw Error('Speaker stream closed');done=true;accept(await this.call('finish'));},stop:async()=>{if(!done&&!this.closed){done=true;await this.call('reset').catch(()=>{});}}};}
 stop(error=abort()){if(this.closed)return;this.closed=true;this.signal?.removeEventListener('abort',this.abort);const pending=this.pending;this.pending=null;if(pending){clearTimeout(pending.timer);pending.reject(error);}if(pending?.kind==='install'){/* Public model only: allow bounded abort flush of partial OPFS bytes. */try{this.worker.postMessage({kind:'cancel'});}catch{}setTimeout(()=>this.worker.terminate(),1500);}else this.worker.terminate();}
}
export async function probeMeetingDiarization({signal}={}){
 if(signal?.aborted)throw abort();
 if(globalThis.Capacitor?.isNativePlatform?.()===true){
  const platform=globalThis.Capacitor?.getPlatform?.();
  try{let p;
   if(platform==='android'){const {probeAndroidDiarization}=await import('./meeting-native-android-diarization.js');p=await probeAndroidDiarization({signal});}
   else if(['ios','macos'].includes(platform)){const {probeAppleDiarization}=await import('./meeting-native-apple-diarization.js');p=await probeAppleDiarization({signal});}
   if(qualifiesDiarizationProvider(p))return p;
  }catch(e){if(signal?.aborted)throw e;}
 }
 // Current exact browser proof is host-only qualification, not deployed
 // runtime/device permission, and native Android/Apple are not parity-tested.
 if(!NEMOTRON_BROWSER_ENABLED||globalThis.Capacitor?.isNativePlatform?.()===true)return {available:false,runtimeVerified:false,modelId:NEMOTRON.id,bytes:NEMOTRON.bytes,reason:'Automatic speaker assignment is not verified on this device; use the editable speaker roster.'};
 if(!globalThis.Worker||!globalThis.WebAssembly||!globalThis.navigator?.storage?.getDirectory||!globalThis.navigator?.locks||!globalThis.crypto?.subtle)return {available:false,runtimeVerified:false,modelId:NEMOTRON.id,bytes:NEMOTRON.bytes,reason:'Local speaker model storage or execution unavailable.'};
 return {available:true,runtimeVerified:true,modelId:NEMOTRON.id,bytes:NEMOTRON.bytes,backend:'local-web-wasm',create:o=>new BrowserDiarization(o)};
}
export async function openVerifiedMeetingDiarization({signal}={}){const p=await probeMeetingDiarization({signal});if(!qualifiesDiarizationProvider(p))return null;const x=p.create({signal});try{const s=await x.status();if(verifiedDiarizationStatus(s))return x;}catch(e){x.stop();if(signal?.aborted)throw e;return null;}x.stop();return null;}
