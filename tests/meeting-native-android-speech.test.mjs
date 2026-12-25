import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {NativeAndroidSpeech,androidNativeSpeechCapabilities,encodeSpeechPCM,ANDROID_NATIVE_SPEECH_PACK as pack,ANDROID_NATIVE_SPEECH_BYTES as bytes,ANDROID_NATIVE_TURBO_PACK as turbo,ANDROID_NATIVE_TURBO_BYTES as turboBytes,androidNnapiCapabilities} from '../web/src/meeting-native-android-speech.js';
globalThis.crypto??=webcrypto;
const fixture=new Float32Array(16000).map((_,i)=>Math.sin(i*0.1)*.3);
function fake(overrides={}){
 const calls=[],listeners=new Map();
 const plugin={probe:async()=>({available:true,pack,bytes,vulkanCompiled:false,npu:true,gpuVerified:true}),status:async x=>(calls.push(['status',x]),{installed:true}),
 install:async x=>{calls.push(['install',x]);listeners.get('modelProgress')?.({session:'other',loaded:1,total:bytes});listeners.get('modelProgress')?.({session:x.session,loaded:bytes,total:bytes});return {installed:true};},
 transcribe:async x=>(calls.push(['transcribe',x]),{engine:'whisper.cpp small q5_1',backend:'native-cpu',silence:false,segments:[{text:'Local sample',start:0,end:1}]}),
 close:async x=>{calls.push(['close',x]);},addListener:async (n,f)=>{listeners.set(n,f);return {remove:async()=>listeners.delete(n)};},...overrides};
 return {cap:{getPlatform:()=> 'android',isNativePlatform:()=>true,Plugins:{AndroidSpeechNative:plugin}},calls,listeners};
}
test('capability is native-Android gated and never accepts an unverified NPU claim',async()=>{
 const {cap}=fake();assert.deepEqual(await androidNativeSpeechCapabilities(cap),{available:true,vulkanCompiled:false,npu:false,gpuVerified:false});
 assert.deepEqual(await androidNativeSpeechCapabilities({...cap,getPlatform:()=> 'web'}),{available:false});
});
test('bounded PCM encoding, endian and finite checks',()=>{
 assert.deepEqual([...Buffer.from(encodeSpeechPCM(new Float32Array([-1,0,1])),'base64')],[0,128,0,0,255,127]);
 assert.throws(()=>encodeSpeechPCM(new Float32Array(400001)));assert.throws(()=>encodeSpeechPCM(new Float32Array([NaN])));
});
test('native installation explicitly selected; progress scoped and transcribe PCM only',async()=>{
 const {cap,calls,listeners}=fake();const engine=new NativeAndroidSpeech({cap,decodeMono:async()=>fixture});
 const p=[];assert.equal((await engine.status(pack)).installed,true);assert.equal((await engine.install(pack,x=>p.push(x))).installed,true);
 assert.deepEqual(p,[{loaded:bytes,total:bytes}]);assert.equal(listeners.size,0);
 const output=await engine.transcribe(pack,new Uint8Array([7]),'en');assert.equal(output.backend,'native-cpu');assert.equal(output.segments[0].text,'Local sample');
 assert.equal(calls.find(x=>x[0]==='install')[1].confirmed,true);
 const request=calls.find(x=>x[0]==='transcribe')[1];assert.deepEqual(Object.keys(request).sort(),['experimentalVulkan','language','pack','pcm16','session']);
 assert.equal(request.language,'auto');assert.equal(request.experimentalVulkan,false);assert.equal(Buffer.from(request.pcm16,'base64').length,32000);engine.stop();
});
test('clip splitting and absolute timestamp offsets',async()=>{
 const {cap,calls}=fake();const engine=new NativeAndroidSpeech({cap,decodeMono:async()=>new Float32Array(416000).fill(.1)});
 const output=await engine.transcribe(pack,new Uint8Array([7]),'en');assert.equal(calls.filter(x=>x[0]==='transcribe').length,3);assert.deepEqual(output.segments.map(x=>x.start),[0,11.72,23.44]);engine.stop();
});
test('abort rejects immediately and does not return late output',async()=>{
 let complete;const {cap,calls}=fake({transcribe:()=>new Promise(resolve=>{complete=resolve;})});
 const c=new AbortController(),engine=new NativeAndroidSpeech({cap,signal:c.signal,decodeMono:async()=>fixture});
 const p=engine.transcribe(pack,new Uint8Array([0]));while(!complete)await new Promise(r=>setTimeout(r,0));
 c.abort();await assert.rejects(p,/cancelled/);complete({backend:'native-cpu',segments:[]});await new Promise(r=>setTimeout(r,0));assert.equal(calls.filter(x=>x[0]==='close').length,1);
});

test('second pack and system accelerator are gated independently from real speech placement',async()=>{
 const {cap,calls}=fake({
  probe:async()=>({available:true,pack,bytes,packs:[{id:pack,bytes},{id:turbo,bytes:turboBytes},{id:'fake',bytes:1},{id:turbo,bytes:1}]}),
  nnapiStatus:async x=>(assert.equal(x.debugOperatorSmoke,false),{systemApi:true,acceleratorCount:1,speechGraphVerified:true}),
  transcribe:async x=>(calls.push(['transcribe',x]),{engine:'whisper.cpp large-v3-turbo q5_0',backend:'native-cpu',segments:[]})
 });
 assert.deepEqual((await androidNativeSpeechCapabilities(cap)).packs,[pack,turbo]);
 assert.deepEqual(await androidNnapiCapabilities(cap),{systemApi:true,acceleratorCount:1,speechGraphVerified:false});
 const engine=new NativeAndroidSpeech({cap,decodeMono:async()=>fixture});
 assert.equal((await engine.transcribe(turbo,new Uint8Array([1]))).engine,'whisper.cpp large-v3-turbo q5_0');
 assert.equal(calls.at(-1)[1].pack,turbo);await assert.rejects(engine.transcribe('unsupported',new Uint8Array([0])));engine.stop();
});
