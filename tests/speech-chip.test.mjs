import test from 'node:test';
import assert from 'node:assert/strict';
import {trySpeechChip,NativeAndroidSpeech,ANDROID_NATIVE_SPEECH_PACK as PACK,ANDROID_NATIVE_SPEECH_BYTES,ANDROID_NATIVE_MODEL_BYTES,ANDROID_NATIVE_MODEL_SHA,ANDROID_NATIVE_VAD_BYTES,ANDROID_NATIVE_VAD_SHA} from '../web/src/meeting-native-android-speech.js';
import {installSpeechChipTrial} from '../web/src/speech-chip.js';
import {speedLines} from '../web/src/speed-log.js';
import {speechText} from '../web/src/local-ai.js';
const id={pack:PACK,bytes:ANDROID_NATIVE_SPEECH_BYTES,modelBytes:ANDROID_NATIVE_MODEL_BYTES,sha256:ANDROID_NATIVE_MODEL_SHA,vadBytes:ANDROID_NATIVE_VAD_BYTES,vadVersion:'6.2.0',vadModelSHA256:ANDROID_NATIVE_VAD_SHA},ready={...id,installed:true,verified:true,runtimeVerified:true,vadVerified:true,sustainedSwitchVerified:true},wait=ms=>new Promise(r=>setTimeout(r,ms));
function phone({chipOpen=true,installed=true,takes=60}={}){
 // One engine, as in the app: a second session is refused while it works, and closing ends the work.
 const log=[];let busy=null;const plugin={log,
  status:async()=>{if(busy)throw Error('Native speech busy or closed');return {...ready,installed,chipOpen:plugin.chipOpen};},chipOpen,
  tryChip:({session})=>new Promise((ok,no)=>{if(busy)return no(Error('Native speech busy or closed'));log.push('trial');const t=setTimeout(()=>{busy=null;plugin.chipOpen=false;log.push('answer');ok({...ready,chip:'gpu',chipName:'Mali-G715',cpuMs:9000,gpuMs:1500,chipEngine:'litert'});},takes);busy={session,stop:()=>{clearTimeout(t);setTimeout(()=>{busy=null;log.push('ended');no(Error('Native speech cancelled'));},15);}};}),
  transcribe:async()=>{if(busy)throw Error('Native speech busy or closed');log.push('meeting');return {...id,engine:'thewhisper.cpp turbo q5_0',backend:'native-cpu',vadVerified:true,vadMax:.01,vadSegments:0,silence:true,segments:[],vadProbabilities:[]};},
  close:async({session})=>{if(busy?.session===session)busy.stop();}};
 return {plugin,cap:{getPlatform:()=>'android',isNativePlatform:()=>true,Plugins:{AndroidSpeechNative:plugin}}};
}
test('both chips are tried once, and what was found is told',async()=>{
 const {plugin,cap}=phone();assert.equal(await trySpeechChip({cap}),true);assert.deepEqual(plugin.log,['trial','answer']);assert.match(speedLines({getItem:()=>null}).at(-1),/graphics chip \(Mali-G715\): 6\.0 times/);
 assert.equal(await trySpeechChip({cap}),true);assert.deepEqual(plugin.log,['trial','answer'],'not a second time');
 const none=phone({installed:false});assert.equal(await trySpeechChip({cap:none.cap}),false);assert.deepEqual(none.plugin.log,[]);
});
test('a chip that is quick at once is told without a comparison, and one that brought the device down is named',async()=>{
 const say=async row=>{const {plugin,cap}=phone();plugin.tryChip=async()=>({...ready,chipEngine:'litert',...row});await trySpeechChip({cap});return speedLines({getItem:()=>null}).at(-1);};
 assert.equal(await say({chip:'gpu',chipName:'',cpuMs:0,gpuMs:5200}),'Transcription uses the graphics chip: 5 seconds for up to half a minute of sound.');
 assert.match(await say({chip:'cpu',chipName:'',cpuMs:0,gpuMs:0,chipWhy:'restarted'}),/uses the processor: this device restarted while the graphics chip worked/);
});
test('a meeting ends the trial and is transcribed at once; the trial comes again later',async()=>{
 const {plugin,cap}=phone({takes:4000}),trial=trySpeechChip({cap});await wait(20);assert.deepEqual(plugin.log,['trial']);
 const engine=new NativeAndroidSpeech({cap,decodeMono:async()=>new Float32Array(16000)});assert.equal((await engine.status(PACK)).installed,true,'ready, whatever the trial is doing');
 const began=Date.now();await engine.transcribe(PACK,new Uint8Array(4),'auto');assert.ok(Date.now()-began<500);assert.deepEqual(plugin.log,['trial','ended','meeting']);assert.equal(await trial,false);engine.stop();
 const again=phone({takes:4000});let needed=false;const t=trySpeechChip({cap:again.cap,needed:()=>needed});await wait(20);needed=true;assert.equal(await t,false);assert.deepEqual(again.plugin.log,['trial','ended']);
});
test('the trial waits until nobody writes, records or makes notes',async()=>{
 let clock=0,busy=true;const timers=[],listeners={},target={addEventListener:(n,f)=>{listeners[n]=f;},removeEventListener:n=>{delete listeners[n];},document:{visibilityState:'visible'}},tried=[];
 installSpeechChipTrial({busy:()=>busy,cap:phone().cap,now:()=>clock,wait:f=>timers.push(f),target,attempt:async()=>{tried.push(clock);return tried.length>1;}});
 const step=async ms=>{clock+=ms;timers.shift()?.();await wait(0);};await step(9000);assert.deepEqual(tried,[]);busy=false;listeners.pointerdown();await step(5000);assert.deepEqual(tried,[],'someone is still writing');
 await step(5000);assert.equal(tried.length,1);await step(5000);assert.equal(tried.length,2);assert.deepEqual(Object.keys(listeners),[],'found out: nothing listens any more');await step(5000);assert.equal(tried.length,2);
 installSpeechChipTrial({busy:()=>false,cap:{getPlatform:()=>'linux'},target,wait:()=>assert.fail('only on Android')});
});
test('once everything is downloaded it says that it is being tried out, not 100%',()=>{
 const say=(loaded,total)=>speechText({known:true,possible:true,progress:{loaded,total}});assert.equal(say(50,200),'Getting transcription ready · 25%');assert.equal(say(199,200),'Getting transcription ready · 99%');assert.equal(say(200,200),'Trying transcription out on this device…');
});
