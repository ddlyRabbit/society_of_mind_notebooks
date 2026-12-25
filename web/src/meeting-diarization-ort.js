import {NEMOTRON_ASSETS,NEMOTRON_RUNTIME} from './meeting-diarization-model.js';
import {StatefulDiarization,SpeakerActivity} from './meeting-diarization-engine.js';
import {sha256 as shaStream} from './vendor/noble-hashes/sha2.js';
const hex=x=>Array.from(x,n=>n.toString(16).padStart(2,'0')).join('');
const check=signal=>{if(signal?.aborted)throw new DOMException('Local speaker processing cancelled','AbortError');};
// Verify exact runtime assets and both exact model File snapshots before use.
// No user PCM enters any request; browser model data is bounded at exact bytes.
export async function verifyNemotronRuntime({runtime=new URL('../vendor/meeting-asr/',import.meta.url),fetchPublic=globalThis.fetch.bind(globalThis),signal}={}){
 const rb={};for(const [name,h] of Object.entries(NEMOTRON_RUNTIME)){check(signal);const u=new URL(name,runtime);if(u.origin!==location.origin)throw Error('Speaker runtime must be same-origin');const r=await fetchPublic(u,{credentials:'omit',referrerPolicy:'no-referrer',signal});if(!r.ok)throw Error('Pinned speaker runtime unavailable');const b=new Uint8Array(await r.arrayBuffer());if(hex(shaStream(b))!==h)throw Error('Pinned speaker runtime integrity failed');rb[name]=b;}return rb;
}
export async function openNemotron({files,runtime=new URL('../vendor/meeting-asr/',import.meta.url),fetchPublic=globalThis.fetch.bind(globalThis),signal}={}){
 if(!Array.isArray(files)||files.length!==2)throw Error('Missing verified speaker model files');const bytes=[];
 for(let i=0;i<2;i++){check(signal);const a=NEMOTRON_ASSETS[i],f=files[i];if(f.size!==a.bytes||f.name!==a.name)throw Error('Unexpected speaker model bytes');const b=new Uint8Array(await f.arrayBuffer());check(signal);if(hex(shaStream(b))!==a.sha256)throw Error('Speaker model integrity failed');bytes.push(b);}
 const rb=await verifyNemotronRuntime({runtime,fetchPublic,signal});
 // ORT's Emscripten loader resolves its own import.meta.url, so blob module
 // URLs are unsupported. The verified static same-origin app runtime asset
 // is within the existing deployment trust boundary; exact WASM bytes are
 // passed directly. Fail closed if source path or runtime digest changed.
 const jsURL=new URL('ort.webgpu.min.mjs',runtime).href,mjsURL=new URL('ort-wasm-simd-threaded.jsep.mjs',runtime).href;let session;
 try{const ort=await import(jsURL);check(signal);ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;ort.env.wasm.wasmPaths={mjs:mjsURL,wasm:new URL('ort-wasm-simd-threaded.jsep.wasm',runtime).href};ort.env.wasm.wasmBinary=rb['ort-wasm-simd-threaded.jsep.wasm'];
  session=await ort.InferenceSession.create(bytes[0],{executionProviders:['wasm'],externalData:[{path:'model.onnx_data',data:bytes[1]}]});bytes.length=0;check(signal);
  const infer=async({features,frames,cached,attention})=>{check(signal);const f=new ort.Tensor('float32',features,[1,frames,128]),c=new ort.Tensor('float32',cached,[1,cached.length/512,512]),m=new ort.Tensor('int64',BigInt64Array.from(attention,BigInt),[1,attention.length]);let out;try{out=await session.run({input_features:f,cached_embeds:c,attention_mask:m});check(signal);return {logits:out.logits.data.slice(),emb:out.chunk_embeds.data.slice(),sil:out.silence_embeds.data.slice()};}finally{for(const t of [f,c,m,...Object.values(out||{})])try{t.dispose();}catch{}}};
  return {stream(onFrames){return new StatefulDiarization({infer,check:()=>check(signal),onFrames});},async run(samples){const a=new SpeakerActivity(),s=new StatefulDiarization({infer,check:()=>check(signal),onFrames:f=>a.push(f)});try{await s.push(samples);await s.finish();return a.finish();}finally{s.stop();}},async close(){await session.release();}};
 }catch(e){if(session)await session.release().catch(()=>{});throw e;}
}
