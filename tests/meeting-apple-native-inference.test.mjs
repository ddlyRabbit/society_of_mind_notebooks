import test from 'node:test';import assert from 'node:assert/strict';
import {NativeSpeech,probeAppleNativeSpeech,nativeApplePackSize,nativeSummaryAvailable,selectNativeSummary,NATIVE_APPLE_SPEECH_PACKS} from '../web/src/meeting-native-inference.js';
const base='native-whisper-base-q5_1',small='native-whisper-small-q5_1';
test('Native Apple availability is explicit and only verified known model IDs are selectable',async()=>{
 delete globalThis.Capacitor;assert.equal((await probeAppleNativeSpeech()).available,false);
 const api={probe:async()=>({speechAvailable:true,packs:[base,small,'arbitrary'],metalCapable:true,runtime:'fixture'}),modelStatus(){},installModel(){},transcribePCM(){},cancel(){}};
 globalThis.Capacitor={getPlatform:()=> 'android',Plugins:{MeetingInferenceNative:api}};assert.equal((await probeAppleNativeSpeech()).available,false);
 globalThis.Capacitor.getPlatform=()=> 'ios';const p=await probeAppleNativeSpeech();assert.equal(p.available,true);assert.deepEqual(Object.keys(p.packs),[base,small]);assert.equal(nativeApplePackSize(small),190085487);assert.equal(nativeApplePackSize(base),59707625);
 delete globalThis.Capacitor;
});
test('bounded PCM bridge, consent, progress, honest backend, timestamp offset, cancellation and no alternate summary',async()=>{
 const transcriptCalls=[],cancelled=[],progress=[],downloads=[],listeners=new Map();let releaseHeld,hold=false,releaseCount=0;
 const api={probe:async()=>({speechAvailable:true,packs:[base,small]}),modelStatus:async()=>({installed:downloads.length>0}),installModel:async args=>{assert.equal(args.consent,true);downloads.push(args);listeners.get('modelProgress')?.({requestId:'wrong',loaded:10,total:100});listeners.get('modelProgress')?.({requestId:args.requestId,loaded:100,total:100});return {installed:true};},addListener:async(name,cb)=>{listeners.set(name,cb);return {remove:async()=>{listeners.delete(name);}};},cancel:async x=>{cancelled.push(x.requestId);},releaseEngine:async()=>{releaseCount++;},transcribePCM:async a=>{transcriptCalls.push(a);if(hold)await new Promise(r=>releaseHeld=r);return {modelId:base,segments:[{text:'Synthetic evidence',start:0,end:.5}],silence:false,backend:'native-metal-selected',metalBackendSelected:true};},summaryStatus:async()=>({available:true,modelId:'apple-foundation',verified:true}),selectSummary:async()=>{throw Error('Must not substitute a system model');}};
 globalThis.Capacitor={getPlatform:()=> 'ios',Plugins:{MeetingInferenceNative:api}};const samples=new Float32Array(16000*31).fill(.2),x=new NativeSpeech({decoder:async()=>samples});assert.equal((await x.status(base)).installed,false);
 await x.install(base,p=>progress.push(p.loaded));assert.deepEqual(progress,[100]);assert.equal(listeners.size,0);
 const r=await x.transcribe(base,new Uint8Array([1]),'en');assert.equal(r.backend,'native-metal-selected');assert.equal(transcriptCalls.length,3);assert.deepEqual(r.segments.map(v=>v.start),[0,11.72,23.44]);assert.ok(transcriptCalls.every(q=>q.pcmBase64.length<=1280000));assert.ok(transcriptCalls.every(q=>q.language==='auto'));assert.notEqual(r.engine,NATIVE_APPLE_SPEECH_PACKS[base].model);
 hold=true;const held=x.transcribe(base,new Uint8Array([1]),'en');for(let i=0;i<20&&!releaseHeld;i++)await new Promise(r=>setTimeout(r,10));assert.ok(releaseHeld);x.stop();await assert.rejects(held,/cancel/i);releaseHeld();assert.ok(cancelled.length);assert.equal(releaseCount,1);
 assert.equal(await nativeSummaryAvailable(),false);await assert.rejects(selectNativeSummary({segments:[{id:'a',text:'Example'}]}),/Qwen3.5 2B unavailable/);
 delete globalThis.Capacitor;
});
test('Qwen-only summary contract refuses arbitrary or invented IDs and unverified result',async()=>{
 let result={modelId:'qwen3.5-2b',verified:true,backend:'native-coreml',ids:['a']};
 globalThis.Capacitor={getPlatform:()=> 'ios',Plugins:{MeetingInferenceNative:{summaryStatus:async()=>({available:true,verified:true,modelId:'qwen3.5-2b'}),cancel:async()=>{},selectSummary:async a=>{assert.deepEqual(JSON.parse(a.evidenceJSON),[{id:'a',text:'Synthetic note',source:'typed-note'}]);return result;}}}};
 const req={segments:[{id:'a',text:'Synthetic note',source:'typed-note'}]};assert.equal(await nativeSummaryAvailable(),true);assert.deepEqual((await selectNativeSummary(req)).ids,['a']);result={...result,ids:['invented']};await assert.rejects(selectNativeSummary(req),/valid source/);result={...result,ids:['a'],verified:false};await assert.rejects(selectNativeSummary(req),/valid source/);delete globalThis.Capacitor;
});
