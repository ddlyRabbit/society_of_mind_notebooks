import test from 'node:test';import assert from 'node:assert/strict';
import {physicalWebGPU,assertWebGPUExecution,assertWebGPUTime,CPU_BACKEND,WEBGPU_BACKEND} from '../web/src/meeting-ggml-webgpu-gate.js';
import {GGML_BROWSER_ENABLED,GGML_WEBGPU_RELEASE_VERIFIED,GGML_WEBGPU_RUNTIME_ID,GGML_RUNTIME_ID,GGML_WEBGPU_RUNTIME_FILES,GGML_ASR_BYTES} from '../web/src/meeting-ggml-model.js';
import {probeBrowserGGML,BrowserGGMLSpeech} from '../web/src/meeting-web-ggml.js';
const wasm={promising(){},Suspending(){}},adapter=(fallback,f16=true)=>({info:{isFallbackAdapter:fallback},features:new Set(f16?['shader-f16']:[])});
const gpu=a=>({requestAdapter:async opts=>{assert.equal(opts.forceFallbackAdapter,false);return a;}});
test('webgpu requires explicit nonfallback adapter, shader-f16 and genuine JSPI surface, fail closed on abort/error',async()=>{
 assert.equal(await physicalWebGPU({gpu:gpu(adapter(false)),wasm}),true);
 for(const a of [adapter(true),adapter(undefined),adapter(false,false),null,{features:new Set(['shader-f16'])}])assert.equal(await physicalWebGPU({gpu:gpu(a),wasm}),false);
 assert.equal(await physicalWebGPU({gpu:gpu(adapter(false)),wasm:{}}),false);assert.equal(await physicalWebGPU({gpu:{async requestAdapter(){throw Error('no GPU');}},wasm}),false);
 assert.equal(await physicalWebGPU({gpu:gpu(adapter(false)),wasm,signal:{aborted:true}}),false);
});
test('actual completed graph evidence, not requested backend marker, required for voiced and probe decode',()=>{
 assert.doesNotThrow(()=>assertWebGPUExecution({graphBefore:2,graphAfter:5,backend:'webgpu-requested-unverified'}));
 assert.doesNotThrow(()=>assertWebGPUExecution({graphBefore:2,graphAfter:2,backend:'webgpu-requested-unverified',silence:true}));
 for(const x of [{graphBefore:2,graphAfter:2,backend:'webgpu-requested-unverified'},{graphBefore:2,graphAfter:5,backend:'native-cpu'},{graphBefore:5,graphAfter:4,backend:'webgpu-requested-unverified'},{graphBefore:0,graphAfter:Infinity,backend:'webgpu-requested-unverified'}])assert.throws(()=>assertWebGPUExecution(x),/not established/);
});
test('warm measured real-time gate rejects slow/invalid timing; production both backends off and exact model shared',async()=>{
 assert.equal(assertWebGPUTime({elapsedMs:800,samples:16000}),.8);
 assert.throws(()=>assertWebGPUTime({elapsedMs:1001,samples:16000}),/too slow/);
 for(const x of [NaN,0,-1,Infinity])assert.throws(()=>assertWebGPUTime({elapsedMs:x,samples:16000}),/too slow/);
 assert.equal(GGML_BROWSER_ENABLED,false);assert.equal(GGML_WEBGPU_RELEASE_VERIFIED,false);assert.notEqual(GGML_RUNTIME_ID,GGML_WEBGPU_RUNTIME_ID);assert.equal(GGML_ASR_BYTES,574925960);
 assert.ok(GGML_WEBGPU_RUNTIME_FILES['som-selected-webgpu.wasm'].bytes>1e6);assert.equal((await probeBrowserGGML()).available,false);
 for(const backend of [CPU_BACKEND,WEBGPU_BACKEND])assert.throws(()=>new BrowserGGMLSpeech({backend}),/not enabled/);
});
