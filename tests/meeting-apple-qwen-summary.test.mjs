import test from 'node:test';import assert from 'node:assert/strict';
import {probeAppleQwenSummary,APPLE_QWEN_2B_BYTES} from '../web/src/meeting-native-inference.js';
test('Native Apple Qwen capability never claims runtime verification before an actual installed self-test',async()=>{
 let installed=false,installCalls=0,releaseCalls=0,selection={overview:['a'],decisions:[],actions:['b'],questions:[]};
 const api={summaryCapability:async()=>({available:true,compiled:true,modelId:'qwen3.5-2b',bytes:APPLE_QWEN_2B_BYTES,metalCapable:true}),summaryStatus:async()=>({modelId:'qwen3.5-2b',bytes:APPLE_QWEN_2B_BYTES,installed,verified:installed,runtimeVerified:installed}),installSummary:async a=>{assert.equal(a.consent,true);assert.ok(a.requestId);installCalls++;installed=true;return {modelId:'qwen3.5-2b',bytes:APPLE_QWEN_2B_BYTES,installed:true,verified:true,runtimeVerified:true,backend:'native-cpu'};},selectSummary:async a=>{assert.equal(JSON.parse(a.evidenceJSON).length,2);return {modelId:'qwen3.5-2b',verified:true,backend:'native-cpu',selection};},cancel:async()=>{},releaseEngine:async()=>{},releaseSummary:async()=>{releaseCalls++;}};
 globalThis.Capacitor={getPlatform:()=> 'ios',Plugins:{MeetingInferenceNative:api}};
 const p=await probeAppleQwenSummary();assert.equal(p.available,true);assert.equal(p.runtimeVerified,false);assert.equal(p.runtimeCandidate,true);const engine=p.create({});assert.equal((await engine.status()).installed,false);
 const rows=[{id:'a',text:'A decision',source:'transcript'},{id:'b',text:'An action',source:'typed-note'}];assert.equal((await engine.install()).verified,true);assert.equal(installCalls,1);assert.equal((await engine.status()).verified,true);
 assert.deepEqual((await engine.selectSources(rows)).selection,selection);selection={...selection,actions:['invented']};await assert.rejects(engine.selectSources(rows),/source-grounded/);await assert.rejects(engine.selectSources([rows[0],rows[0]]),/Invalid/);
 engine.stop();assert.equal(releaseCalls,1);delete globalThis.Capacitor;
});
