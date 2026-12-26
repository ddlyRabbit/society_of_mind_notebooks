// Same exact Qwen3.5 2B Q4_K_M GGUF on native Android, Apple, and browser.
// A compiled capability is not a completed model/self-test or GPU/NPU claim.
export const ANDROID_QWEN_BYTES=1396198496;
const MODEL='qwen3.5-2b',BACKEND='android-native-gguf-cpu',KEYS=['overview','decisions','actions','questions'];
const native=cap=>cap?.getPlatform?.()==='android'&&cap?.isNativePlatform?.()===true?cap.Plugins?.AndroidSummaryNative:null;
const bytes=text=>new TextEncoder().encode(text).length;
const goodId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(id);
export function validateAndroidQwenEvidence(entries){
 if(!Array.isArray(entries)||entries.length<1||entries.length>24)throw Error('Invalid bounded local summary evidence');
 const ids=new Set(),rows=entries.map(e=>{
  if(!goodId(e?.id)||ids.has(e.id)||typeof e.text!=='string'||!e.text.trim()||bytes(e.text)>900||!['transcript','typed-note','handwritten-note'].includes(e.source))throw Error('Invalid local summary source');
  ids.add(e.id);return {id:e.id,text:e.text,source:e.source};
 });
 if(bytes(JSON.stringify(rows))>10000)throw Error('Summary evidence exceeds limit');
 return rows;
}
export function validateAndroidQwenSelection(r,entries){
 if(r?.modelId!==MODEL||r.verified!==true||r.backend!=='native-cpu'||!r.selection||Object.keys(r.selection).length!==4)throw Error('Native Qwen unavailable');
 const ids=new Set(entries.map(x=>x.id));
 const result=Object.fromEntries(KEYS.map(k=>{const v=r.selection[k];if(!Array.isArray(v)||v.length>4||new Set(v).size!==v.length||v.some(id=>!ids.has(id)))throw Error('Invalid source-grounded output');return [k,[...v]];}));
 return {modelId:MODEL,verified:true,backend:BACKEND,selection:result};
}
export async function probeAndroidQwenSummary({cap=globalThis.Capacitor}={}){
 const api=native(cap);if(!api?.probe||!api.status||!api.install||!api.selectSources||!api.close)return {available:false};
 let timer;
 try{
  const p=await Promise.race([api.probe(),new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('Native check timed out')),1400))]);
  if(p?.available!==true||p.compiled!==true||p.modelId!==MODEL||p.bytes!==ANDROID_QWEN_BYTES||p.backend!=='native-cpu'||p.gpuVerified!==false||p.npu!==false)return {available:false};
  return {available:true,runtimeCandidate:true,runtimeBuildVerified:p.runtimeBuildVerified===true,runtimeVerified:false,modelId:MODEL,bytes:ANDROID_QWEN_BYTES,backend:BACKEND,create:options=>new AndroidQwenSummary({...options,cap})};
 }catch{return {available:false};}finally{clearTimeout(timer);}
}
export class AndroidQwenSummary {
 constructor({cap=globalThis.Capacitor,signal}={}){
  this.api=native(cap);if(!this.api)throw Error('Android native Qwen unavailable');
  this.session=crypto.randomUUID();this.signal=signal;this.closed=false;this.pending=null;this.abort=()=>this.stop();
  signal?.addEventListener('abort',this.abort,{once:true});if(signal?.aborted)this.stop();
 }
 request(method,args={},timeout=180000,progress){
  if(this.closed||this.pending||this.signal?.aborted)return Promise.reject(Error('Local Qwen closed or busy'));
  return new Promise((resolve,reject)=>{
   const task={done:false,timer:null,listener:null};this.pending=task;
   task.finish=(e,v)=>{if(task.done)return;task.done=true;clearTimeout(task.timer);void task.listener?.remove?.().catch(()=>{});if(this.pending===task)this.pending=null;if(e)reject(e);else resolve(v);};
   task.timer=setTimeout(()=>this.stop(Error('Local model timed out; your notes are retained')),timeout);
   void(async()=>{try{
    if(progress){const listener=await this.api.addListener('modelProgress',p=>{if(!task.done&&p?.session===this.session&&p.total===ANDROID_QWEN_BYTES&&Number.isSafeInteger(p.loaded)&&p.loaded>=0&&p.loaded<=p.total)progress({loaded:p.loaded,total:p.total});});if(task.done){await listener?.remove?.();return;}task.listener=listener;}
    if(this.closed||task.done)return;const result=await this.api[method]({session:this.session,modelId:MODEL,...args});if(!task.done)task.finish(null,result);
   }catch(e){task.finish(e);}})();
  });
 }
 validateStatus(r){
  if(r?.modelId!==MODEL||r.bytes!==ANDROID_QWEN_BYTES||r.backend!=='native-cpu')throw Error('Unexpected Android Qwen model');
  const ready=r.installed===true&&r.verified===true&&r.runtimeVerified===true;
  return {modelId:MODEL,installed:ready,verified:ready,backend:BACKEND};
 }
 async status(){return this.validateStatus(await this.request('status'));}
 async install(progress){const status=this.validateStatus(await this.request('install',{confirmed:true},3600000,progress));if(!status.installed)throw Error('Native model integrity or grounded self-test did not pass');return status;}
 async selectSources(entries){const rows=validateAndroidQwenEvidence(entries);return validateAndroidQwenSelection(await this.request('selectSources',{entries:rows}),rows);}
 async generate({prompt,grammar}){const r=await this.request('generate',{prompt,grammar});if(r?.modelId!==MODEL||r.verified!==true||typeof r.text!=='string')throw Error('Local text model unavailable');return r.text;}
 stop(error=Error('Local Qwen cancelled')){
  if(this.closed)return;this.closed=true;this.signal?.removeEventListener('abort',this.abort);
  this.pending?.finish(error);Promise.resolve().then(()=>this.api.close({session:this.session})).catch(()=>{});
 }
}
