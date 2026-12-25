import {NEMOTRON} from './meeting-diarization-model.js';
import {StatefulDiarization} from './meeting-diarization-engine.js';
const backend='native-cpu',native=cap=>cap?.getPlatform?.()==='android'&&cap?.isNativePlatform?.()===true?cap.Plugins?.AndroidSpeakerNative:null;
const cancelled=()=>new DOMException('Local speaker processing cancelled','AbortError');
function valid(p){return p?.modelId===NEMOTRON.id&&p.bytes===NEMOTRON.bytes&&p.backend===backend;}
function encode(f){if(!(f instanceof Float32Array))throw Error('Invalid speaker tensor');const b=new Uint8Array(f.length*4),v=new DataView(b.buffer);for(let i=0;i<f.length;i++){if(!Number.isFinite(f[i]))throw Error('Nonfinite speaker tensor');v.setFloat32(i*4,f[i],true);}let t='';for(let i=0;i<b.length;i+=8192)t+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(t);}
function decode(s,n){if(typeof s!=='string'||s.length!==4*Math.ceil(n*4/3))throw Error('Invalid speaker output bytes');const b=Uint8Array.from(atob(s),x=>x.charCodeAt(0));if(b.length!==n*4)throw Error('Invalid speaker output length');const out=new Float32Array(n),v=new DataView(b.buffer);for(let i=0;i<n;i++){out[i]=v.getFloat32(i*4,true);if(!Number.isFinite(out[i]))throw Error('Nonfinite speaker output');}return out;}
export async function probeAndroidDiarization({cap=globalThis.Capacitor,signal}={}){
 const p=native(cap);if(!p?.probe||!p.status||!p.install||!p.infer||!p.close)return {available:false};
 let timer;try{const r=await Promise.race([p.probe(),new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('Speaker probe timeout')),1400))]);if(signal?.aborted)throw cancelled();
 if(!valid(r)||r.available!==true||r.runtimeCandidate!==true||r.runtimeBuildVerified!==true)return {available:false};
 return {available:true,runtimeCandidate:true,runtimeBuildVerified:true,runtimeVerified:false,modelId:NEMOTRON.id,bytes:NEMOTRON.bytes,backend:'android-native-speaker-cpu',create:o=>new AndroidDiarization({...o,cap})};
 }catch(e){if(signal?.aborted)throw e;return {available:false};}finally{clearTimeout(timer);}
}
export class AndroidDiarization{
 constructor({cap=globalThis.Capacitor,signal}={}){this.api=native(cap);if(!this.api)throw Error('Native speaker unavailable');this.session=crypto.randomUUID();this.signal=signal;this.closed=false;this.pending=null;this.abort=()=>this.stop();signal?.addEventListener('abort',this.abort,{once:true});if(signal?.aborted)this.stop();}
 assert(){if(this.closed||this.signal?.aborted)throw cancelled();}
 request(method,args={},limit=180000,progress){this.assert();if(this.pending)throw Error('Local speaker engine busy');
 return new Promise((resolve,reject)=>{const task={listener:null,done:false};this.pending=task;
 task.finish=(error,result)=>{if(task.done)return;task.done=true;clearTimeout(task.timer);void task.listener?.remove?.().catch(()=>{});if(this.pending===task)this.pending=null;if(error)reject(error);else resolve(result);};
 task.timer=setTimeout(()=>this.stop(Error('Local speaker processing timed out')),limit);
 void(async()=>{try{if(progress){let prev=0;const l=await this.api.addListener('modelProgress',p=>{if(!task.done&&p?.session===this.session&&p.total===NEMOTRON.bytes&&Number.isSafeInteger(p.loaded)&&p.loaded>=prev&&p.loaded<=p.total){prev=p.loaded;progress({loaded:p.loaded,total:p.total});}});if(task.done){await l?.remove?.();return;}task.listener=l;}
 if(!task.done){this.assert();const r=await this.api[method]({session:this.session,modelId:NEMOTRON.id,...args});this.assert();task.finish(null,r);}
 }catch(e){task.finish(e);}})();});}
 validate(r){if(!valid(r))throw Error('Wrong local speaker model');const installed=r.installed===true&&r.verified===true&&r.runtimeVerified===true;return {modelId:NEMOTRON.id,bytes:NEMOTRON.bytes,installed,verified:installed,runtimeVerified:installed};}
 async status(){return this.validate(await this.request('status'));}
 async install(progress){const s=this.validate(await this.request('install',{confirmed:true},1800000,progress));if(!s.installed)throw Error('Actual local speaker fixture failed');return s;}
 async infer({features,frames,cached,attention}){const cacheFrames=cached.length/512,k=Math.ceil(frames/8);if(!Number.isInteger(cacheFrames)||cacheFrames>304||frames<1||frames>3040||features.length!==frames*128||attention.length!==cacheFrames+k)throw Error('Invalid bounded speaker tensors');
 const r=await this.request('infer',{features:encode(features),frames,cached:encode(cached),cacheFrames,attention});if(r?.verified!==true)throw Error('Unverified speaker inference');return {logits:decode(r.logits,(cacheFrames+k)*64),emb:decode(r.emb,k*512),sil:decode(r.sil,512)};}
 async start({onFrames}){if(!(await this.status()).installed)throw Error('Speaker model not installed');const stream=new StatefulDiarization({infer:v=>this.infer(v),onFrames,check:()=>this.assert()});let done=false;
 return {push:pcm=>{if(done)throw Error('Speaker stream closed');return stream.push(pcm);},finish:async()=>{if(done)throw Error('Speaker stream closed');done=true;try{await stream.finish();}finally{stream.stop();}},stop:()=>{if(!done){done=true;stream.stop();this.stop();}}};}
 stop(error=cancelled()){if(this.closed)return;this.closed=true;this.signal?.removeEventListener('abort',this.abort);this.pending?.finish(error);Promise.resolve().then(()=>this.api.close({session:this.session})).catch(()=>{});}
}
