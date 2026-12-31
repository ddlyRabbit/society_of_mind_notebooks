import test from 'node:test';import assert from 'node:assert/strict';
import {NativeSpeech,probeAppleNativeSpeech,nativeApplePackSize,NATIVE_APPLE_SPEECH_PACKS} from '../web/src/meeting-native-inference.js';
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
 
 delete globalThis.Capacitor;
});
test('selected Apple model requires VAD capability, install receipt and whole context; no fabricated speaker',async()=>{
 const id='native-thewhisper-turbo-q5_0',calls=[];let ready=false,vad=false,proof=false;
 const api={probe:async()=>({speechAvailable:true,packs:[id],runtimeCandidate:vad,vadVersion:'6.2.0',vadModelSHA256:NATIVE_APPLE_SPEECH_PACKS[id].vadSHA256}),modelStatus:async()=>({installed:ready,verified:proof,vadVerified:proof}),installModel:async()=>({installed:true,verified:proof,vadVerified:proof}),cancel:async()=>{},transcribePCM:async a=>{calls.push(a);return {modelId:id,vadVerified:true,backend:'native-cpu',silence:false,segments:[{text:'A private example',start:0,end:1,languageUncertain:true}]};}};
 globalThis.Capacitor={getPlatform:()=> 'macos',Plugins:{MeetingInferenceNative:api}};assert.equal((await probeAppleNativeSpeech()).available,false);vad=true;assert.equal((await probeAppleNativeSpeech()).packs[id].bytes,574925960);
 const audio=new Float32Array(15*16000);audio.fill(.25,100,32000);audio.fill(.25,160000,180000);
 const speech=new NativeSpeech({decoder:async()=>audio});ready=true;assert.equal((await speech.status(id)).installed,false);await assert.rejects(speech.install(id),/Verified model/);proof=true;await speech.install(id);
 const result=await speech.transcribe(id,new Uint8Array([1]));assert.equal(calls.length,1);assert.equal(calls[0].pcmBase64.length,1280000);assert.equal(calls[0].language,'auto');assert.equal(result.segments[0].speaker,'Unknown speaker');assert.equal(result.segments[0].speakerSuggested,false);assert.equal(result.segments[0].languageUncertain,true);speech.stop();delete globalThis.Capacitor;
});
test('Mac, iPhone, Windows and Ubuntu: a piece with two languages is heard again in parts; weak answers never replace words',async()=>{
 const id='native-thewhisper-turbo-q5_0',samples=new Float32Array(30*16000).fill(.2),voiced=Array.from({length:Math.ceil(samples.length/512)},(_,i)=>i>=375&&i<416?.05:.95);
 const EN='The first English clause is about the factory and the trucks and what they cost, and who will look after them until the end of the year',HI='दूसरा हिन्दी वाक्य जयपुर की बैठक और नए ट्रक और उनके दाम के बारे में है और साल के अंत तक उनकी देखभाल कौन करेगा यह भी तय करना है',WHOLE='The whole of it as it was heard at first with both of its halves in it and enough words for all that time, as there would be in a real meeting where people talk about the factory and the trucks and what all of it will cost next year';
 for(const platform of ['macos','ios','windows','linux'])for(const scenario of ['two','weak','sure','no-measure']){
  const calls=[];const api={probe:async()=>({speechAvailable:true,packs:[id],runtimeCandidate:true,vadVersion:'6.2.0',vadModelSHA256:NATIVE_APPLE_SPEECH_PACKS[id].vadSHA256}),modelStatus:async()=>({installed:true,verified:true,vadVerified:true}),installModel:async()=>({installed:true,verified:true,vadVerified:true}),cancel:async()=>{},probeLanguagePCM:async()=>{throw Error('not asked');},transcribePCM:async a=>{calls.push(a);const n=Buffer.from(a.pcmBase64,'base64').length/4,duration=n/16000,i=calls.length;
    return {modelId:id,vadVerified:true,qualityAvailable:i>1,vadProbabilities:scenario==='no-measure'?[]:i===1?voiced:Array(Math.ceil(n/512)).fill(.95),languageCode:i===3?'hi':'en',languageConfidence:i===1&&scenario!=='sure'?.8:.998,meanTokenPosterior:.9,noSpeechProbability:.05,backend:'native-cpu',silence:false,segments:[{text:i===1?WHOLE:i===2?EN:HI,start:0,end:duration,tokenConfidence:i===3&&scenario==='weak'?.3:.9,noSpeech:.05}]};}};
  globalThis.Capacitor={getPlatform:()=>platform,Plugins:{MeetingInferenceNative:api}};const speech=new NativeSpeech({decoder:async()=>samples});const r=await speech.transcribe(id,new Uint8Array([1]));speech.stop();
  assert.equal(calls.length,scenario==='two'?3:scenario==='weak'?calls.length:1);
  if(scenario==='two'){assert.deepEqual(r.segments.map(v=>[v.text,v.languageCode]),[[EN,'en'],[HI,'hi']]);assert.ok(r.segments[1].start>12&&r.segments[1].start<13);}
  else if(scenario!=='weak')assert.deepEqual(r.segments.map(v=>v.text),[WHOLE]);else assert.ok(!r.segments.some(v=>v.text===HI));
  assert.ok(r.segments.every(v=>v.speaker==='Unknown speaker'&&v.speakerSuggested===false&&!('tokenConfidence' in v)));delete globalThis.Capacitor;
 }
});
