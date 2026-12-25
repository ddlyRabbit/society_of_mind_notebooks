import test from 'node:test';import assert from 'node:assert/strict';
import {StatefulDiarization,SpeakerActivity,diarFeatures} from '../web/src/meeting-diarization-engine.js';
import {exclusiveSpeaker,speakerRuns,suggestionFor,anonymousSpeakerId,collectSpeakerActivity} from '../web/src/meeting-diarization-assignment.js';
import {createMeetingAIManager} from '../web/src/meeting-ai-pack.js';
import {NEMOTRON} from '../web/src/meeting-diarization-model.js';
import {qualifiesDiarizationProvider,verifiedDiarizationStatus,BrowserDiarization} from '../web/src/meeting-diarization-provider.js';
import {packIsReady} from '../web/src/meeting-template-gate.js';
const c=(index,startMs,durationMs,source='microphone')=>({index,startMs,durationMs,source});
const interval=(slot,startMs,endMs)=>({slot,startMs,endMs});
test('single exclusive sustained model activity only; missing or overlap never forced',()=>{
 assert.equal(exclusiveSpeaker([interval(0,0,800)],0,1000),0);
 assert.equal(exclusiveSpeaker([interval(0,0,799)],0,1000),null);
 assert.equal(exclusiveSpeaker([interval(0,0,1000),interval(1,999,1100)],0,1000),null);
 assert.equal(exclusiveSpeaker([interval(0,0,1000),interval(1,1100,1400)],0,1000),0);
 assert.equal(exclusiveSpeaker([interval(0,0,900)],0,900),null);
 assert.equal(exclusiveSpeaker([interval(0,0,1000),interval(1,1000,2000)],0,2000),null);
});
test('source runs, gaps, recording ID, manual correction and overlap isolated',async()=>{
 const runs=speakerRuns([c(0,0,1000),c(1,0,1000,'remote'),c(2,1000,1000),c(3,2500,1000),c(4,1000,1000,'remote')]);
 assert.deepEqual(runs.map(r=>[r.source,r.startMs,r.endMs]),[['microphone',0,2000],['remote',0,2000],['microphone',2500,3500]]);
 for(const r of runs)r.intervals=[interval(0,r.startMs,r.endMs)];
 const seg={source:'microphone',startMs:0,endMs:1500};
 assert.deepEqual(suggestionFor(seg,runs),{source:'microphone',runStartMs:0,slot:0});
 assert.equal(suggestionFor({...seg,speakerId:'manual'},runs),null);
 assert.equal(suggestionFor({...seg,overlapUncertain:true},runs),null);
 assert.equal(suggestionFor({...seg,startMs:1500,endMs:3000},runs),null);
 const a=await anonymousSpeakerId('recording1','microphone',0,0);assert.equal(a,await anonymousSpeakerId('recording1','microphone',0,0));
 for(const v of [['recording2','microphone',0,0],['recording1','remote',0,0],['recording1','microphone',2500,0],['recording1','microphone',0,1]])assert.notEqual(a,await anonymousSpeakerId(...v));
});
test('exact streaming frame coverage, bounded cache and split ingestion independent',async()=>{
 const make=async sizes=>{const calls=[],activity=new SpeakerActivity();const infer=async({features,frames,cached,attention})=>{calls.push({frames,cache:cached.length/512,attention:attention.length});const logits=new Float32Array(attention.length*64).fill(-1);for(let i=0;i<logits.length;i+=8)logits[i]=1;return {logits,emb:new Float32Array((attention.length-cached.length/512)*512),sil:new Float32Array(512)};};
 const s=new StatefulDiarization({infer,onFrames:f=>activity.push(f)});let left=1440000;for(const size of sizes){const n=Math.min(left,size);if(n){await s.push(new Float32Array(n));left-=n;}}assert.equal(left,0);await s.finish();return {calls,intervals:activity.finish()};};
 const a=await make([1440000]),b=await make(Array(90).fill(16000));assert.deepEqual(a,b);assert.deepEqual(a.intervals,[interval(0,0,90000)]);assert.equal(a.calls.length,4);assert.ok(a.calls.every(x=>x.frames<=3040&&x.cache<=304));
 const f=diarFeatures({sample:()=>0,startFrame:0,frames:2,validFrames:1});assert.ok(f.slice(0,128).every(x=>Math.abs(x-Math.log(2**-24))<1e-6));assert.ok(f.slice(128).every(x=>x===0));
});
test('abort during authorized private audio stream never returns assignment',async()=>{
 const controller=new AbortController();let reads=0,stops=0;const provider={start:async()=>({push:async()=>controller.abort(),finish:async()=>{},stop:async()=>stops++}),stop:()=>stops++};
 await assert.rejects(collectSpeakerActivity({chunks:[c(0,0,1000),c(1,1000,1000)],load:async()=>{reads++;return new Uint8Array([1]);},decode:async()=>new Float32Array(16000),provider,signal:controller.signal}),/cancelled/);
 assert.equal(reads,1);assert.ok(stops>=2);
});
test('single combined download includes verified helper bytes with no independent option; unavailable is honest',async()=>{
 let a=false,q=false,d=false;const calls=[];const mk=(id,bytes,get,set)=>({available:true,runtimeVerified:true,modelId:id,bytes,backend:'web',create:()=>({status:async()=>({installed:get(),verified:get(),runtimeVerified:get(),modelId:id,bytes}),install:async(...args)=>{calls.push(id);set(true);args.at(-1)({loaded:bytes});},stop(){}})});
 const asr=mk('web-thewhisper-turbo-q5_0',100,()=>a,v=>a=v),qwen=mk('qwen3.5-2b',200,()=>q,v=>q=v),diar=mk(NEMOTRON.id,NEMOTRON.bytes,()=>d,v=>d=v);
 const getSpeech=async()=>({preferred:asr.modelId,packs:{[asr.modelId]:asr},create:asr.create});const m=createMeetingAIManager({getSpeech,getQwen:async()=>qwen,getDiarization:async()=>diar,estimate:async()=>({quota:1e9,usage:0})});
 const before=await m.status();assert.equal(before.requiredBytes,300+NEMOTRON.bytes);assert.equal(before.ready,false);const after=await m.install();assert.equal(after.ready,true);assert.equal(after.speakerAssignment.verified,true);assert.deepEqual(calls,[asr.modelId,qwen.modelId,diar.modelId]);assert.ok(packIsReady(after));assert.equal(packIsReady({...after,speakerAssignment:{available:true,verified:false}}),false);assert.equal(packIsReady({...after,speakerAssignment:{...after.speakerAssignment,modelId:'other'}}),false);assert.equal(packIsReady({...after,speakerAssignment:{...after.speakerAssignment,bytes:1}}),false);
 const n=createMeetingAIManager({getSpeech,getQwen:async()=>qwen,getDiarization:async()=>({available:false,modelId:diar.modelId,reason:'No automatic speaker assignment'})});const x=await n.status();assert.equal(x.ready,true);assert.equal(x.requiredBytes,300);assert.equal(x.speakerAssignment.verified,false);assert.match(x.speakerAssignment.reason,/No automatic/);
});

test('reviewed helper build qualification is distinct from exact per-device runtime receipt',async()=>{
const good={available:true,runtimeCandidate:true,runtimeBuildVerified:true,runtimeVerified:false,modelId:NEMOTRON.id,bytes:NEMOTRON.bytes,create(){}};
assert.equal(qualifiesDiarizationProvider(good),true);for(const x of [{...good,runtimeBuildVerified:false},{...good,bytes:1},{...good,modelId:'other'},{...good,create:null}])assert.equal(qualifiesDiarizationProvider(x),false);
const status={modelId:NEMOTRON.id,bytes:NEMOTRON.bytes,installed:true,verified:true,runtimeVerified:true};assert.equal(verifiedDiarizationStatus(status),true);
for(const x of [{...status,runtimeVerified:false},{...status,modelId:'other'},{...status,bytes:1},{...status,installed:false}])assert.equal(verifiedDiarizationStatus(x),false);
assert.throws(()=>new BrowserDiarization(),/unavailable/);
const id='native-thewhisper-turbo-q5_0',asr={bytes:100,backend:'native'},getSpeech=async()=>({preferred:id,packs:{[id]:asr},create:()=>({status:async()=>({installed:true,verified:true}),stop(){}})}),getQwen=async()=>({available:true,runtimeVerified:true,modelId:'qwen3.5-2b',bytes:200,backend:'native',create:()=>({status:async()=>({installed:true,verified:true,modelId:'qwen3.5-2b'}),stop(){}})});let actual=false;
const manager=createMeetingAIManager({getSpeech,getQwen,getDiarization:async()=>({...good,create:()=>({status:async()=>({...status,runtimeVerified:actual,modelId:actual?NEMOTRON.id:'wrong-model'}),install:async()=>{},stop(){}})})});
assert.equal((await manager.status()).ready,false);await assert.rejects(manager.install(),/speaker assignment model verification failed/);actual=true;assert.equal((await manager.status()).ready,true);
});
