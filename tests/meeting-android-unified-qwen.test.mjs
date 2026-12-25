import test from 'node:test';
import assert from 'node:assert/strict';
import {ANDROID_QWEN_BYTES,AndroidQwenSummary,probeAndroidQwenSummary,validateAndroidQwenEvidence,validateAndroidQwenSelection} from '../web/src/meeting-native-android-summary.js';
const modelId='qwen3.5-2b',bytes=ANDROID_QWEN_BYTES;
const inputs=[{id:'s1',text:'We agreed to ship.',source:'transcript'},{id:'s2',text:'Aman will test.',source:'typed-note'}];
const selection={overview:['s1','s2'],decisions:['s1'],actions:['s2'],questions:[]};
const response={modelId,verified:true,backend:'native-cpu',selection};
const cap=api=>({isNativePlatform:()=>true,getPlatform:()=> 'android',Plugins:{AndroidSummaryNative:api}});
const ready={modelId,bytes,backend:'native-cpu',installed:true,verified:true,runtimeVerified:true};
test('requires exact universal GGUF candidate and genuine readiness receipt',async()=>{
 const calls=[];let verified=false;
 const api={probe:async()=>({available:true,compiled:true,modelId,bytes,backend:'native-cpu',gpuVerified:false,npu:false}),
  status:async p=>{calls.push(p);return {...ready,runtimeVerified:verified};},
  install:async p=>{assert.equal(p.confirmed,true);verified=true;return ready;},
  addListener:async()=>({remove:async()=>{}}),selectSources:async p=>{assert.deepEqual(p.entries,inputs);return response;},close:async p=>calls.push(p)};
 const p=await probeAndroidQwenSummary({cap:cap(api)});assert.equal(p.available,true);assert.equal(p.runtimeVerified,false);assert.equal(p.bytes,1396198496);
 const engine=p.create({});assert.equal((await engine.status()).installed,false);assert.equal((await engine.install()).verified,true);
 assert.deepEqual((await engine.selectSources(inputs)).selection,selection);engine.stop();await Promise.resolve();assert.equal(calls.length,2);
 assert.equal((await probeAndroidQwenSummary({cap:cap({...api,probe:async()=>({available:true,compiled:true,modelId,bytes:2043740160,backend:'native-cpu'})})})).available,false);
});
test('strict existing source IDs, bounded row type and four categories',()=>{
 assert.deepEqual(validateAndroidQwenEvidence(inputs),inputs);assert.throws(()=>validateAndroidQwenEvidence([{...inputs[0],source:'untrusted'}]));assert.throws(()=>validateAndroidQwenEvidence([{...inputs[0],text:'x'.repeat(901)}]));assert.throws(()=>validateAndroidQwenEvidence([inputs[0],inputs[0]]));
 assert.throws(()=>validateAndroidQwenSelection({...response,selection:{...selection,actions:['invented']}},inputs));
 assert.throws(()=>validateAndroidQwenSelection({...response,selection:{...selection,actions:['s2','s2']}},inputs));
 assert.throws(()=>validateAndroidQwenSelection({...response,verified:false},inputs));
});
test('abort cancels exact native session; late reply cannot complete',async()=>{
 const ctl=new AbortController();let complete,closed;
 const api={status:()=>new Promise(resolve=>{complete=resolve}),close:async p=>{closed=p.session}};
 const engine=new AndroidQwenSummary({cap:cap(api),signal:ctl.signal});const status=engine.status();await Promise.resolve();ctl.abort();await assert.rejects(status);await Promise.resolve();assert.equal(closed,engine.session);complete(ready);await assert.rejects(engine.status());
});
