// Silero v6.2.0 MIT ONNX 16k, exact public release bytes. Inference only
// inside this worker; model/cache is device-scoped and contains no audio.
// Preserve uncertain clips. Never crop original audio or hide uncertainty.
export const SILERO_VAD=Object.freeze({version:'6.2.0',file:'silero_vad_16k_op15.onnx',bytes:1289603,sha256:'7ed98ddbad84ccac4cd0aeb3099049280713df825c610a8ed34543318f1b2c49',runtimeFile:'ort.webgpu.min.mjs',runtimeSHA256:'0e8b345c2fa92adac1a309e0d01fb8ba3aaf1e42140734bbed6f4ffad0bfcfd6'});
const RATE=16000,FRAME=512,CONTEXT=64;
export function interpretVad(probabilities,durationSeconds){
 if(!Array.isArray(probabilities)&&!(probabilities instanceof Float32Array))throw Error('Invalid local speech probabilities');
 if(!Number.isFinite(durationSeconds)||durationSeconds<=0||durationSeconds>61||!probabilities.length||probabilities.length!==Math.ceil(durationSeconds*RATE/FRAME))throw Error('Invalid local speech probability timeline');
 const segments=[];let start=null,endCandidate=null,maxProbability=0;
 function keep(end){if(start===null)return;const a=start*FRAME/RATE,b=Math.min(durationSeconds,end*FRAME/RATE);if(b-a>=.12)segments.push([Math.max(0,a-.18),Math.min(durationSeconds,b+.18)]);start=null;endCandidate=null;}
 for(let i=0;i<probabilities.length;i++){const p=probabilities[i];if(!Number.isFinite(p)||p<0||p>1)throw Error('Invalid local speech probability');maxProbability=Math.max(maxProbability,p);
  if(p>=.5){if(start===null)start=i;endCandidate=null;}
  else if(start!==null&&p<.35){if(endCandidate===null)endCandidate=i;if((i-endCandidate)*FRAME/RATE>=.35)keep(endCandidate);}
 }
 if(start!==null)keep(probabilities.length);
 const merged=[];for(const interval of segments){const previous=merged.at(-1);if(previous&&previous[1]>=interval[0])previous[1]=Math.max(previous[1],interval[1]);else merged.push(interval);}
 return {segments:merged,maxProbability,silence:merged.length===0&&maxProbability<.2,uncertain:merged.length===0&&maxProbability>=.2};
}
export async function runSilero(session,Tensor,samples,{check=()=>{},includeProbabilities=false}={}){
 if(!(samples instanceof Float32Array)||!samples.length||samples.length>RATE*61)throw Error('Invalid bounded local VAD audio');
 const state=new Float32Array(256);let current=state,context=new Float32Array(CONTEXT);const probabilities=[];
 for(let at=0;at<samples.length;at+=FRAME){check();const input=new Float32Array(CONTEXT+FRAME);input.set(context);const frame=samples.subarray(at,at+FRAME);for(const x of frame)if(!Number.isFinite(x))throw Error('Invalid PCM sample');input.set(frame,CONTEXT);context=input.slice(-CONTEXT);
  const inputTensor=new Tensor('float32',input,[1,input.length]),stateTensor=new Tensor('float32',current,[2,1,128]),rateTensor=new Tensor('int64',BigInt64Array.of(BigInt(RATE)),[]);let output;
  try{output=await session.run({input:inputTensor,state:stateTensor,sr:rateTensor});check();const next=output.stateN?.data,p=output.output?.data?.[0];if(!(next instanceof Float32Array)||next.length!==256||!Number.isFinite(p)||p<0||p>1)throw Error('Unexpected local VAD output');current=next.slice();probabilities.push(p);}
  finally{for(const t of [inputTensor,stateTensor,rateTensor,...Object.values(output||{})])try{t?.dispose?.();}catch{}}
 }
 const result=interpretVad(probabilities,samples.length/RATE);return includeProbabilities?{...result,probabilities:Float32Array.from(probabilities)}:result;
}
export async function openSilero({runtime,fetchPublic,hash}){
 // Verify executable bytes before dynamic import, even when called directly.
 for(const [name,digest] of [[SILERO_VAD.runtimeFile,SILERO_VAD.runtimeSHA256],['ort-wasm-simd-threaded.jsep.mjs','08fb86ec433c78bfb032c5d84a68b8e8e5a8d81268fa39e24314179a5767a5b9'],['ort-wasm-simd-threaded.jsep.wasm','c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39']]){const r=await fetchPublic(new URL(name,runtime),{credentials:'omit',referrerPolicy:'no-referrer'});if(!r.ok||await hash(new Uint8Array(await r.arrayBuffer()))!==digest)throw Error('Local VAD runtime integrity check failed');}
 const exact=await fetchPublic(new URL(SILERO_VAD.file,runtime),{credentials:'omit',referrerPolicy:'no-referrer'});if(!exact.ok)throw Error('Verified local VAD model unavailable');const bytes=new Uint8Array(await exact.arrayBuffer());if(bytes.length!==SILERO_VAD.bytes||await hash(bytes)!==SILERO_VAD.sha256)throw Error('Local VAD integrity check failed');
 const ort=await import(new URL(SILERO_VAD.runtimeFile,runtime).href);ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;ort.env.wasm.wasmPaths={mjs:new URL('ort-wasm-simd-threaded.jsep.mjs',runtime).href,wasm:new URL('ort-wasm-simd-threaded.jsep.wasm',runtime).href};
 const session=await ort.InferenceSession.create(bytes,{executionProviders:['wasm']});
 return {run:(samples,opts)=>runSilero(session,ort.Tensor,samples,opts),close:()=>session.release()};
}
// Internal only. Repetition may occur legitimately; it marks uncertain
// summary evidence but never alters or deletes recognized text.
export function repeatedTrigramRatio(text){const words=String(text||'').normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)||[];if(words.length<6)return 0;const counts=new Map();let repeated=0;for(let i=0;i+2<words.length;i++){const key=words.slice(i,i+3).join(' '),n=(counts.get(key)||0)+1;counts.set(key,n);if(n>1)repeated++;}return repeated/(words.length-2);}
