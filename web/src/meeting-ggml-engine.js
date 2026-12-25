// Actual product native Engine, dedicated worker, read-only verified files.
// No remote model or audio inference. Only public runtime bytes loaded.
import {GGML_ENGINE,GGML_RUNTIME_FILES} from './meeting-ggml-model.js';
import {applySustainedSwitch} from './meeting-sustained-switch.js';
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const hash=async b=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',b)));
const probability=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
const lang=x=>typeof x==='string'&&/^[a-z]{2,3}$/.test(x);
const safeText=s=>typeof s==='string'&&!s.includes('\ufffd')&&(!s.isWellFormed||s.isWellFormed());
const abortError=()=>new DOMException('Local GGML processing cancelled','AbortError');
function assertPCM(samples,max=480000){if(!(samples instanceof Float32Array)||!samples.length||samples.length>max||samples.some(x=>!Number.isFinite(x)||Math.abs(x)>1.01))throw Error('Invalid bounded local speech PCM');}
export function validateGGMLResult(r,count){
 const duration=count/16000;
 if(r?.engine!==GGML_ENGINE||r.backend!=='native-cpu'||!probability(r.vadMax)||!Number.isSafeInteger(r.vadSegments)||r.vadSegments<0||r.vadSegments>1000||typeof r.silence!=='boolean'||r.silence!==(r.vadSegments===0&&r.vadMax<.2)||!Array.isArray(r.segments)||r.segments.length>250||r.silence&&r.segments.length)throw Error('Invalid exact selected native speech result');
 const probs=r.vadProbabilities;if(!Array.isArray(probs)||probs.length!==Math.ceil(count/512)||!probs.every(probability)||Math.abs(Math.max(...probs)-r.vadMax)>.000001)throw Error('Invalid genuine selected VAD timeline');
 const languageCode=lang(r.languageCode)?r.languageCode:undefined,languageConfidence=probability(r.languageConfidence)?r.languageConfidence:undefined;
 const segments=r.segments.map(v=>{if(!safeText(v?.text)||!v.text.trim()||v.text.length>1400||!Number.isFinite(v.start)||!Number.isFinite(v.end)||v.start<0||v.end<v.start||v.end>duration+.02)throw Error('Invalid or over-limit native transcript; original audio retained');
  return {...v,text:v.text.trim(),start:Math.min(duration,v.start),end:Math.min(duration,v.end),speaker:'Unknown speaker',speakerSuggested:false,languageUncertain:!!v.languageUncertain||r.vadSegments===0||v.end===v.start||!probability(v.tokenConfidence)||v.tokenConfidence<.6||probability(v.repeatRatio)&&v.repeatRatio>.25||probability(v.noSpeech)&&v.noSpeech>.55||!languageCode||languageConfidence==null||languageConfidence<.7,...(languageCode?{languageCode}:{}),...(languageConfidence==null?{}:{languageConfidence})};});
 const qualityAvailable=r.qualityAvailable===true&&!!languageCode&&languageConfidence!=null&&probability(r.meanTokenPosterior)&&probability(r.noSpeechProbability)&&probability(r.repeatedTrigramRatio);
 return {segments,silence:r.silence,languageCode,languageConfidence,probabilities:probs,qualityAvailable,meanTokenPosterior:qualityAvailable&&r.repeatedTrigramRatio<=.25?r.meanTokenPosterior:undefined,noSpeechProbability:qualityAvailable&&r.repeatedTrigramRatio<=.25?r.noSpeechProbability:undefined,repeatedTrigramRatio:qualityAvailable?r.repeatedTrigramRatio:undefined};
}
export function validateGGMLProbe(r){if(r?.probeSamples!==128000||!lang(r.languageCode)||!probability(r.languageConfidence))throw Error('Actual native language posterior unavailable');return {languageCode:r.languageCode,languageConfidence:r.languageConfidence};}
export async function openGGML({runtime,files,signal,fetchPublic=globalThis.fetch.bind(globalThis),runtimeFiles=GGML_RUNTIME_FILES,onDiagnostic=()=>{}}){
 const check=()=>{if(signal?.aborted)throw abortError();};check();if(!Array.isArray(files)||files.length!==2||files[0].name!=='thewhisper.ggml'||files[1].name!=='silero.bin')throw Error('Verified model file snapshots required');
 const js='som-selected-speech.mjs',wasm='som-selected-speech.wasm';let wasmBytes,jsBytes;
 for(const name of [js,wasm]){const spec=runtimeFiles[name];if(!spec||!Number.isSafeInteger(spec.bytes)||!/[a-f0-9]{64}/.test(spec.sha256))throw Error('Exact browser runtime not staged');const response=await fetchPublic(new URL(name,runtime),{credentials:'omit',referrerPolicy:'no-referrer',signal});check();if(!response.ok)throw Error('Verified local speech runtime unavailable');const b=new Uint8Array(await response.arrayBuffer());if(b.length!==spec.bytes||await hash(b)!==spec.sha256)throw Error('Selected local runtime integrity failed');if(name===wasm)wasmBytes=b;else jsBytes=b;}
 // Execute exactly the verified executable bytes, not a second URL fetch.
 // Requires blob script permission in the dedicated worker only; if its
 // existing CSP denies that, fail closed instead of weakening page CSP.
 const jsURL=URL.createObjectURL(new Blob([jsBytes],{type:'text/javascript'}));let create;try{create=(await import(jsURL)).default;}finally{URL.revokeObjectURL(jsURL);}check();const mod=await create({wasmBinary:wasmBytes,noInitialRun:true,print:()=>{},printErr:()=>{},locateFile:name=>{if(name!==wasm)throw Error('Unexpected runtime asset');return new URL(name,runtime).href;}});check();
 let closed=false;
 try{if(!mod.FS?.filesystems?.WORKERFS)throw Error('Read-only browser model mount unavailable');mod.FS.mkdir('/models');mod.FS.mount(mod.FS.filesystems.WORKERFS,{files},'/models');if(mod._som_init()!==1)throw Error('Selected local speech engine initialization failed');}
 catch(error){try{mod._som_close();}catch{}try{mod.FS.unmount('/models');}catch{}throw error;}
 function call(samples,method){check();if(closed)throw Error('Local speech engine closed');assertPCM(samples,method==='probe'?128000:480000);if(method==='probe'&&samples.length!==128000)throw Error('Actual eight-second probe required');const n=samples.length,ptr=mod._malloc(n*4);if(!ptr)throw Error('Not enough browser memory for speech processing');
  let result;try{mod.HEAPF32.set(samples,ptr>>>2);const address=method==='probe'?mod._som_probe(ptr,n):mod._som_transcribe(ptr,n);if(!address)throw Error('Selected local engine returned no result');const str=mod.UTF8ToString(address,2*1024*1024);result=JSON.parse(str);if(result?.error)throw Error('Local selected speech engine failed; audio retained');check();}
  finally{try{mod.HEAPF32.fill(0,ptr>>>2,(ptr>>>2)+n);}catch{}mod._free(ptr);}
  onDiagnostic({backend:'wasm-simd-single',heapBytes:mod.HEAPU8.byteLength});return method==='probe'?validateGGMLProbe(result):validateGGMLResult(result,n);
 }
 return {decode:s=>call(s,'decode'),probe:s=>call(s,'probe'),heapBytes:()=>mod.HEAPU8.byteLength,close(){if(closed)return;closed=true;try{mod._som_close();}finally{try{mod.FS.unmount('/models');}catch{}}}};
}
export async function recognizeGGML(engine,samples,{sustainedSwitchVerified=false,check=()=>{}}={}){const whole=await engine.decode(samples);check();if(whole.silence)return {segments:[],silence:true,engine:GGML_ENGINE,backend:'wasm-simd-single'};
 const result=await applySustainedSwitch({samples,probabilities:whole.probabilities,whole,probe:s=>engine.probe(s),decode:s=>engine.decode(s),qualityAvailable:sustainedSwitchVerified===true&&whole.qualityAvailable===true,check});
 return {segments:result.segments,silence:false,engine:GGML_ENGINE,backend:'wasm-simd-single'};
}
