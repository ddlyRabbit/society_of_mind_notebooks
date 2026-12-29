import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {NativeAndroidSpeech,androidNativeSpeechCapabilities,encodeSpeechPCM,ANDROID_NATIVE_SPEECH_PACK as pack,ANDROID_NATIVE_SPEECH_BYTES as bytes,ANDROID_NATIVE_MODEL_BYTES as modelBytes,ANDROID_NATIVE_MODEL_SHA as sha256,ANDROID_NATIVE_VAD_BYTES as vadBytes,ANDROID_NATIVE_VAD_SHA as vadModelSHA256,androidNnapiCapabilities} from '../web/src/meeting-native-android-speech.js';
globalThis.crypto??=webcrypto;
const identity={pack,bytes,modelBytes,sha256,vadBytes,vadVersion:'6.2.0',vadModelSHA256};
const ready={...identity,installed:true,verified:true,runtimeVerified:true,vadVerified:true};
const voice={pack,engine:'thewhisper.cpp turbo q5_0',backend:'native-cpu',vadVerified:true,vadVersion:'6.2.0',vadModelSHA256,vadMax:.99,vadSegments:1,silence:false,languageCode:'hi',languageConfidence:.9,segments:[{text:'यह बैठक है।',start:0,end:1,tokenConfidence:.9,repeatRatio:0,noSpeech:.01,languageUncertain:false}]};
function fake(overrides={}){
 const calls=[],listeners=new Map();
 const plugin={probe:async()=>({...identity,available:true,runtimeCandidate:true,runtimeVerified:false,vadVerified:false,backend:'native-cpu',npu:false,gpuVerified:false,packs:[{id:pack,bytes,modelBytes,sha256}]}),
 status:async x=>(calls.push(['status',x]),ready),
 install:async x=>{calls.push(['install',x]);listeners.get('modelProgress')?.({session:'other',loaded:1,total:bytes});listeners.get('modelProgress')?.({session:x.session,loaded:bytes,total:bytes});return ready;},
 transcribe:async x=>(calls.push(['transcribe',x]),voice),
 close:async x=>{calls.push(['close',x]);},addListener:async (n,f)=>{listeners.set(n,f);return {remove:async()=>listeners.delete(n)};},...overrides};
 return {cap:{getPlatform:()=> 'android',isNativePlatform:()=>true,Plugins:{AndroidSpeechNative:plugin}},calls,listeners};
}
test('one exact configured candidate; probe is not verified installed readiness',async()=>{
 const {cap}=fake();const c=await androidNativeSpeechCapabilities(cap);assert.equal(c.available,true);assert.deepEqual(c.packs,[pack]);assert.equal(c.runtimeVerified,false);assert.equal(c.vadVerified,false);assert.equal(bytes,574925960);
 assert.deepEqual(await androidNativeSpeechCapabilities({...cap,getPlatform:()=> 'web'}),{available:false});
 const bad=fake({probe:async()=>({available:true,runtimeCandidate:true,...identity,sha256:'bad',backend:'native-cpu',npu:false,gpuVerified:false,packs:[]})});
 assert.equal((await androidNativeSpeechCapabilities(bad.cap)).available,false);
});
test('confirmed combined pack validates actual receipt and exact download progress',async()=>{
 const {cap,calls}=fake();const engine=new NativeAndroidSpeech({cap,decodeMono:async()=>new Float32Array(16000)});const progress=[];
 const r=await engine.install(pack,p=>progress.push(p));assert.equal(r.vadVerified,true);assert.equal(r.runtimeVerified,true);assert.deepEqual(progress,[{loaded:bytes,total:bytes}]);assert.equal(calls[0][1].confirmed,true);
 assert.throws(()=>engine.assertPack('native-whisper-small-q5_1'));engine.stop();
 const unverified=fake({install:async()=>({...ready,vadVerified:false})});const e=new NativeAndroidSpeech({cap:unverified.cap,decodeMono:async()=>new Float32Array(16000)});
 await assert.rejects(e.install(pack),/self-test/);e.stop();
});
test('15-second recording is one whole context; real script and unknown speaker preserved',async()=>{
 const {cap,calls}=fake();const pcm=new Float32Array(15*16000).map((_,i)=>i%17===0?.1:0);const e=new NativeAndroidSpeech({cap,decodeMono:async()=>pcm});
 const r=await e.transcribe(pack,new Uint8Array([1]));const transcriptions=calls.filter(x=>x[0]==='transcribe');assert.equal(transcriptions.length,1);assert.equal(atob(transcriptions[0][1].pcm16).length,15*16000*2);assert.equal(transcriptions[0][1].language,'auto');assert.equal(r.segments[0].text,voice.segments[0].text);assert.equal(r.segments[0].speaker,'Unknown speaker');assert.equal(r.segments[0].speakerSuggested,false);assert.equal(r.segments[0].languageCode,'hi');assert.equal(r.segments[0].languageUncertain,false);e.stop();
});
test('conservative VAD suppresses only zero primary and maximum below .2',async()=>{
 const silent={...voice,vadSegments:0,vadMax:.02,silence:true,segments:[]};
 const {cap}=fake({transcribe:async()=>silent});const e=new NativeAndroidSpeech({cap,decodeMono:async()=>new Float32Array(16000)});
 assert.equal((await e.transcribe(pack,new Uint8Array([1]))).silence,true);e.stop();
 const uncertain=fake({transcribe:async()=>({...voice,vadSegments:0,vadMax:.24,silence:false})});const u=new NativeAndroidSpeech({cap:uncertain.cap,decodeMono:async()=>new Float32Array(16000)});
 const r=await u.transcribe(pack,new Uint8Array([1]));assert.equal(r.silence,false);assert.equal(r.segments[0].languageUncertain,true);u.stop();
 const invalid=fake({transcribe:async()=>({...silent,vadMax:.25})});const bad=new NativeAndroidSpeech({cap:invalid.cap,decodeMono:async()=>new Float32Array(16000)});
 await assert.rejects(bad.transcribe(pack,new Uint8Array([1])),/Unverified/);bad.stop();
});
test('bounded PCM conversion and cancellation of pending native call',async()=>{
 assert.throws(()=>encodeSpeechPCM(new Float32Array([NaN])));assert.equal(atob(encodeSpeechPCM(new Float32Array([1,-1]))).length,4);assert.equal(encodeSpeechPCM(new Float32Array([1.4,-3])),encodeSpeechPCM(new Float32Array([1,-1])),'a loud knock is limited, not refused');
 let complete;const ctl=new AbortController();const {cap,calls}=fake({transcribe:()=>new Promise(resolve=>complete=resolve)});
 const e=new NativeAndroidSpeech({cap,signal:ctl.signal,decodeMono:async()=>new Float32Array(16000)});const p=e.transcribe(pack,new Uint8Array([1]));
 while(!complete)await new Promise(r=>setTimeout(r,0));ctl.abort();await assert.rejects(p,/cancelled/);complete(voice);await Promise.resolve();assert.equal(calls.filter(x=>x[0]==='close').length,1);
});
test('public accelerator discovery is not verified speech graph placement',async()=>{
 const {cap}=fake({nnapiStatus:async x=>(assert.equal(x.debugOperatorSmoke,false),{systemApi:true,acceleratorCount:1,speechGraphVerified:true})});
 assert.deepEqual(await androidNnapiCapabilities(cap),{systemApi:true,acceleratorCount:1,speechGraphVerified:false});
});
test('canonical 30-second PCM is one window, exact limit rejects overlength',async()=>{
 const {cap,calls}=fake();const pcm=new Float32Array(30*16000);const e=new NativeAndroidSpeech({cap,decodeMono:async()=>pcm});
 await e.transcribe(pack,new Uint8Array([1]));const tx=calls.filter(x=>x[0]==='transcribe');assert.equal(tx.length,1);assert.equal(atob(tx[0][1].pcm16).length,960000);
 assert.throws(()=>encodeSpeechPCM(new Float32Array(480001)));e.stop();
});
test('Android adapter uses exact shared boundary policy with actual metadata contract, no hinted language',async()=>{
 // Deliberately mocked bridge test (actual native posterior/model proof is separate).
 const length=24*16000,samples=new Float32Array(length).fill(.1);const frames=Array.from({length:Math.ceil(length/512)},(_,i)=>i*512>=11*16000&&i*512<13*16000?.01:.99);
 let count=0,probes=0;const {cap}=fake({
 status:async()=>({...ready,sustainedSwitchVerified:true}),
 probeLanguage:async x=>{assert.equal(atob(x.pcm16).length,8*16000*2);assert.equal(x.language,undefined);return {pack,vadVerified:true,vadVersion:'6.2.0',vadModelSHA256,probeSamples:128000,languageCode:probes++===0?'en':'hi',languageConfidence:.95};},
 transcribe:async x=>{assert.equal(x.language,'auto');const seconds=atob(x.pcm16).length/(2*16000);const index=count++,lang=index===2?'hi':'en';const probabilities=index===0?frames:Array(Math.ceil(seconds*16000/512)).fill(.99);
   return {...voice,languageCode:lang,languageConfidence:.95,sustainedSwitchVerified:true,qualityAvailable:true,vadProbabilities:probabilities,meanTokenPosterior:.9,noSpeechProbability:.01,repeatedTrigramRatio:0,
    segments:[{...voice.segments[0],text:lang==='hi'?'यह नया खंड है।':'Approved the plan.',end:seconds}]};}
 });
 const e=new NativeAndroidSpeech({cap,decodeMono:async()=>samples});const r=await e.transcribe(pack,new Uint8Array([1]));assert.equal(probes,2);assert.equal(count,3);
 assert.deepEqual(r.segments.map(s=>s.languageCode),['en','hi']);assert.ok(r.segments.every(s=>s.speaker==='Unknown speaker'&&!s.speakerSuggested));e.stop();
});
test('unproven probe receipt or weak metadata cannot initiate speculative split',async()=>{
 const pcm=new Float32Array(24*16000);let probes=0;
 const {cap}=fake({status:async()=>({...ready,sustainedSwitchVerified:false}),probeLanguage:async()=>{probes++;throw Error('Unexpected probe')},transcribe:async()=>({...voice,qualityAvailable:true,vadProbabilities:Array(Math.ceil(pcm.length/512)).fill(.99),meanTokenPosterior:.95,noSpeechProbability:.01,repeatedTrigramRatio:0})});
 const e=new NativeAndroidSpeech({cap,decodeMono:async()=>pcm});await e.transcribe(pack,new Uint8Array([1]));assert.equal(probes,0);e.stop();
});

test('opt-in meeting labels use local audio, clear on reset and leave silence unassigned',async()=>{
 const {cap}=fake(),pcm=Float32Array.from({length:16000},(_,i)=>.2*Math.sin(i*2*Math.PI*140/16000));
 const engine=new NativeAndroidSpeech({cap,decodeMono:async()=>pcm});
 const listen=async()=> (await engine.transcribe(pack,new Uint8Array([1]),'auto',{suggest:true})).segments[0];
 const hint=await listen();assert.equal(hint.speaker,'Speaker 1');assert.ok(hint.speakerSuggested);
 await engine.resetSpeakers();assert.deepEqual(engine.tracker.centers,[]);
 pcm.fill(0);assert.equal((await listen()).speakerSuggested,false);engine.stop();
});

test('an engine at work on another meeting still says it is installed, and one that is only busy is asked again',async()=>{
 let busy=true,asked=0;const {cap,calls}=fake({status:async()=>{asked++;if(busy)throw Error('Native speech busy or closed');return ready;}}),make=()=>new NativeAndroidSpeech({cap,decodeMono:async()=>new Float32Array(16000)});
 const first=make(),waiting=first.status(pack);setTimeout(()=>{busy=false;},300);assert.equal((await waiting).installed,true);assert.ok(asked>1);
 // While the first one works the phone would answer "busy", and between two clips the question would unload the model.
 busy=true;const before=asked,second=make();assert.equal((await second.status(pack)).verified,true);assert.equal(asked,before);
 first.stop();second.stop();const third=make();await assert.rejects(third.status(pack,{patience:0}),/busy/);third.stop();
 const broken=fake({status:async()=>{throw Error('no such file');}}),fourth=new NativeAndroidSpeech({cap:broken.cap,decodeMono:async()=>null});await assert.rejects(fourth.status(pack),/no such file/);fourth.stop();
});
