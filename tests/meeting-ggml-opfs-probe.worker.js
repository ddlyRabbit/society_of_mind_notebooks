// Explicit opt-in dev fixture. Never imported by production worker.
import {GGMLModelStore} from '../web/src/meeting-ggml-opfs.js';
import {GGML_SPEECH_MODEL,GGML_VAD_MODEL,GGML_RUNTIME_ID} from '../web/src/meeting-ggml-model.js';
import {openGGML} from '../web/src/meeting-ggml-engine.js';
import {readSelftest,verifyGGMLSelftest} from '../web/src/meeting-ggml-selftest.js';
const runtime=new URL('../web/vendor/meeting-ggml/',import.meta.url);
let cancel=null;
self.onmessage=async e=>{const {kind}=e.data||{};if(kind==='cancel'){cancel?.abort();return;}try{const controller=new AbortController();cancel=controller;const store=new GGMLModelStore({assets:[{...GGML_SPEECH_MODEL,url:new URL('/fixture-model',location.href).href},{...GGML_VAD_MODEL,url:new URL('/fixture-vad',location.href).href}],runtimeId:GGML_RUNTIME_ID,signal:controller.signal,cacheDir:'som-ggml-fixture-v1'});
 if(kind==='status'){const {files,...status}=await store.status();postMessage({result:status});return;}
 if(kind==='install'){const start=performance.now();let heap=0;const result=await store.install({progress:p=>{postMessage({progress:p});if(e.data.cancelAt&&p.loaded>=e.data.cancelAt)controller.abort();},selftest:async files=>{postMessage({stage:'verified OPFS files; opening exact runtime',elapsedMs:0,heap});const engine=await openGGML({runtime,files,signal:controller.signal,onDiagnostic:d=>{heap=Math.max(heap,d.heapBytes);postMessage({stage:'native decode returned',elapsedMs:0,heap});}});try{postMessage({stage:'exact Blob import and read-only WORKERFS mount initialized',elapsedMs:0,heap:engine.heapBytes()});const speech=await readSelftest();const before=performance.now();const r=await verifyGGMLSelftest(engine,speech,{onStage:stage=>postMessage({stage,elapsedMs:0,heap:engine.heapBytes()})});postMessage({stage:'actual speech self-test passed',elapsedMs:performance.now()-before,heap});return r;}finally{engine.close();}}});const {files,...status}=result;postMessage({result:{...status,elapsedMs:performance.now()-start,heap}});return;}
 throw Error('Unknown fixture request');}catch(e){postMessage({error:String(e.message||e),cancelled:e.name==='AbortError'});}};
