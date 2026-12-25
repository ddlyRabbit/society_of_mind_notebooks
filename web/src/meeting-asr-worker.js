import {packFor,packAssetURL,packSize} from './meeting-asr-models.js';
import {sha256,suggestSpeakers} from './meeting-model.js';
const DB='som-local-speech-models-v1',runtime=new URL('../vendor/meeting-asr/',import.meta.url),publicFetch=globalThis.fetch.bind(globalThis);
let dbPromise,activePipeline,activePack,activeBackend='wasm',gpuFailure='',gpuDisabled=false,tracker={centers:[]};
function db(){if(!dbPromise)dbPromise=new Promise((ok,no)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>r.result.createObjectStore('assets',{keyPath:'key'});r.onerror=()=>no(r.error);r.onsuccess=()=>ok(r.result);});return dbPromise;}
function request(r){return new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});}
async function storeCall(mode,fn){const d=await db(),t=d.transaction('assets',mode),done=new Promise((ok,no)=>{t.oncomplete=ok;t.onabort=()=>no(t.error);t.onerror=()=>no(t.error);});try{const result=await fn(t.objectStore('assets'));await done;return result;}catch(e){try{t.abort();}catch{}await done.catch(()=>{});throw e;}}
const ASSET_PART_BYTES=8*1024*1024;
function key(id,file){return id+'/'+file;}
const partKey=(id,file,index)=>key(id,file)+'/part/'+index;
async function assetRow(id,file){return storeCall('readonly',s=>request(s.get(key(id,file))));}
async function assetPresent(id,file){
 const [size,digest]=packFor(id).files[file],row=await assetRow(id,file);
 if(row?.sha256!==digest)return false;
 if(row.bytes?.byteLength===size)return true; // existing verified small packs
 if(row.size!==size||row.partCount!==Math.ceil(size/ASSET_PART_BYTES))return false;
 for(let i=0;i<row.partCount;i++)if(!await storeCall('readonly',s=>request(s.getKey(partKey(id,file,i)))))return false;
 return true;
}
async function cached(id,file,verified=false){
 const [size,digest]=packFor(id).files[file],row=await assetRow(id,file);
 if(row?.sha256!==digest)return null;
 let bytes=row.bytes;
 if(!bytes&&row.size===size&&row.partCount===Math.ceil(size/ASSET_PART_BYTES)){
  bytes=new Uint8Array(size);
  for(let i=0;i<row.partCount;i++){const part=await storeCall('readonly',s=>request(s.get(partKey(id,file,i))));const expected=Math.min(ASSET_PART_BYTES,size-i*ASSET_PART_BYTES);if(part?.bytes?.byteLength!==expected)return null;bytes.set(part.bytes,i*ASSET_PART_BYTES);}
 }
 if(bytes?.byteLength!==size)return null;if(verified&&await sha256(bytes)!==digest)return null;return bytes;
}
async function saveAsset(id,file,bytes,digest){
 // Chromium limits individual IndexedDB values; 156MB+ model files require
 // bounded records. The verified manifest is written last; partial assets
 // are never marked installed and retries overwrite their old parts.
 const partCount=Math.ceil(bytes.byteLength/ASSET_PART_BYTES);
 for(let i=0;i<partCount;i++)await storeCall('readwrite',s=>request(s.put({key:partKey(id,file,i),bytes:bytes.slice(i*ASSET_PART_BYTES,(i+1)*ASSET_PART_BYTES)})));
 await storeCall('readwrite',s=>request(s.put({key:key(id,file),sha256:digest,size:bytes.byteLength,partCount})));
}
async function downloaded(id){for(const file of Object.keys(packFor(id).files)){if(!await assetPresent(id,file))return false;}return true;}
async function runtimeReady(){
 const files=[['transformers.min.js','489ae9fa3deae4eed28f83b9f94a32342c63cffdabd56ad990f76d28c858a1c2'],['ort-wasm-simd-threaded.jsep.mjs','08fb86ec433c78bfb032c5d84a68b8e8e5a8d81268fa39e24314179a5767a5b9'],['ort-wasm-simd-threaded.jsep.wasm','c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39']];
 // Warm all exact local runtime paths before reporting the model installed so
 // the PWA's lazy same-origin cache also supports first inference offline.
 for(const [file,digest] of files){const r=await publicFetch(new URL(file,runtime).href,{credentials:'omit',referrerPolicy:'no-referrer'});if(!r.ok||await sha256(await r.arrayBuffer())!==digest)throw Error('Verified local speech runtime is not installed in this build');}
}
async function install(id,job){await runtimeReady();const pack=packFor(id);let complete=0;for(const [file,[size,digest]] of Object.entries(pack.files)){
 const existing=await cached(id,file,true);if(!existing){const response=await publicFetch(packAssetURL(pack,file),{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'follow'});if(!response.ok)throw Error('Speech model download failed. Keep your recording and retry.');
  const length=Number(response.headers.get('content-length')||0);if(length>size)throw Error('Unexpected model file size');
  let bytes;if(response.body?.getReader){let total=0,parts=[];const reader=response.body.getReader();try{while(true){const value=await reader.read();if(value.done)break;total+=value.value.length;if(total>size){await reader.cancel();throw Error('Model file exceeds expected size');}parts.push(value.value);postMessage({job,progress:{loaded:complete+total,total:packSize(id)}});}}finally{reader.releaseLock();}bytes=new Uint8Array(total);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.length;}}
  else bytes=new Uint8Array(await response.arrayBuffer());if(bytes.length!==size||await sha256(bytes)!==digest)throw Error('Model asset failed integrity check');
  await saveAsset(id,file,bytes,digest);
 }complete+=size;postMessage({job,progress:{loaded:complete,total:packSize(id)}});
}}
async function initialize(id,{forceCPU=false}={}){if(activePipeline&&activePack===id&&!forceCPU)return;await runtimeReady();const pack=packFor(id);if(!await downloaded(id))throw Error('Download and verify the local speech model first');if(activePipeline){await activePipeline.dispose();activePipeline=null;}
 // Once inference starts, only bundled runtime resources may be fetched.
 // Requests to any remote inference API or unverified model path are rejected.
 globalThis.fetch=async(input,options={})=>{const url=new URL(typeof input==='string'?input:input.url??input.href,import.meta.url);if(!url.href.startsWith(runtime.href)||!['ort-wasm-simd-threaded.jsep.wasm','ort-wasm-simd-threaded.jsep.mjs'].includes(url.href.slice(runtime.href.length)))throw Error('Network access refused during local speech inference');return publicFetch(input,{...options,credentials:'omit',referrerPolicy:'no-referrer'});};
 const {pipeline,env}=await import(new URL('transformers.min.js',runtime).href);
 env.allowRemoteModels=false;env.allowLocalModels=true;env.localModelPath=new URL('../private-model-cache/',import.meta.url).href;env.useBrowserCache=false;env.useFSCache=false;env.useCustomCache=true;
 env.customCache={match:async name=>{const url=String(name),prefix=env.localModelPath+pack.repo+'/';const file=url.startsWith(prefix)?url.slice(prefix.length):null;if(!file||!Object.hasOwn(pack.files,file))return undefined;const bytes=await cached(id,file,true);return bytes?new Response(bytes,{headers:{'Content-Length':String(bytes.byteLength)}}):undefined;},put:async()=>{throw Error('Unverified inference cache write refused');}};
 env.backends.onnx.wasm.numThreads=1;env.backends.onnx.wasm.proxy=false;env.backends.onnx.wasm.wasmPaths={mjs:new URL('ort-wasm-simd-threaded.jsep.mjs',runtime).href,wasm:new URL('ort-wasm-simd-threaded.jsep.wasm',runtime).href};
 const options={dtype:'q8',revision:pack.revision,local_files_only:true};
 activeBackend='wasm';
 // Attempt WebGPU only with a real adapter; software fallback adapters are not
 // treated as hardware acceleration. ORT may still place unsupported ops on CPU.
 if(!forceCPU&&!gpuDisabled&&globalThis.navigator?.gpu){
  try{const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
   if(adapter&&!adapter.info?.isFallbackAdapter){activePipeline=await pipeline('automatic-speech-recognition',pack.repo,{...options,device:'webgpu'});activeBackend='webgpu';}
   else gpuFailure=adapter?'Software WebGPU adapter; CPU fallback selected':'No WebGPU adapter available';
  }catch(e){gpuDisabled=true;gpuFailure='WebGPU unavailable for this model; CPU fallback selected';if(activePipeline){await activePipeline.dispose().catch(()=>{});activePipeline=null;}}
 }
 if(!activePipeline)activePipeline=await pipeline('automatic-speech-recognition',pack.repo,{...options,device:'wasm'});
 activePack=id;tracker={centers:[]};
}
function rms(samples){let sum=0,peak=0;for(const v of samples){sum+=v*v;peak=Math.max(peak,Math.abs(v));}return {rms:Math.sqrt(sum/Math.max(1,samples.length)),peak};}
async function transcribe(id,samples,language){await initialize(id);if(!(samples instanceof Float32Array)||!samples.length||samples.length>16000*61)throw Error('Invalid speech audio chunk');const stats=rms(samples);if(stats.rms<.002||stats.peak<.015)return {segments:[],silence:true};
 const pack=packFor(id);const opts={return_timestamps:true,chunk_length_s:25,stride_length_s:3};
 if(pack.languages!=='English only'){opts.task='transcribe';if(language&&language!=='auto')opts.language=language;}
 let output;try{output=await activePipeline(samples,opts);}catch(e){
  if(activeBackend!=='webgpu')throw e;
  gpuDisabled=true;gpuFailure='WebGPU inference failed; resumed on CPU';const prior=tracker;
  await activePipeline.dispose().catch(()=>{});activePipeline=null;activePack=null;
  await initialize(id,{forceCPU:true});tracker=prior;output=await activePipeline(samples,opts);
 }const duration=samples.length/16000;
 let segs=(output.chunks||[]).map(v=>({text:String(v.text||'').trim(),start:Math.max(0,Math.min(duration,Number(v.timestamp?.[0]??0))),end:Math.max(0,Math.min(duration,Number(v.timestamp?.[1]??duration)))})).filter(v=>v.text&&v.end>=v.start);
 if(!segs.length&&output.text?.trim())segs=[{text:output.text.trim(),start:0,end:duration}];
 return {segments:suggestSpeakers(samples,16000,segs,tracker),engine:pack.model,backend:activeBackend,gpuNote:gpuFailure};
}
let busy=false;
self.onmessage=async event=>{const {job,kind,pack,samples,language}=event.data||{};if(busy){postMessage({job,error:'Local speech engine busy'});return;}busy=true;
 try{if(kind==='status')postMessage({job,result:{installed:await downloaded(pack)}});
 else if(kind==='install'){await install(pack,job);postMessage({job,result:{installed:true}});}
 else if(kind==='transcribe'){postMessage({job,result:await transcribe(pack,samples,language)});}
 else if(kind==='resetSpeakers'){tracker={centers:[]};postMessage({job,result:{ok:true}});}
 else throw Error('Invalid local speech request');
 }catch(e){postMessage({job,error:String(e.message||e).slice(0,220)});}finally{busy=false;}
};
