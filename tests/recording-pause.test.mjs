// A pause is not part of a recording: the timer stands still, the next piece goes on where the last one ended, and the
// saved length and the longest length leave it out, as on Android. The recorder of the browser is made up and so is the
// time, which lets a pause last nine hours. tests/recording-pause-browser.cjs does it with real ones.
import test from 'node:test';import assert from 'node:assert/strict';
import {MAX_RECORD_MS} from '../web/src/meeting-model.js';
let now=1000,due=[],one=false,running=0;
const later=(fn,ms=0)=>{const t={fn,at:now+ms};due.push(t);return t;},settle=()=>new Promise(r=>setImmediate(r));
async function pass(ms){const end=now+ms;for(;;){await settle();await settle();due=due.filter(t=>!t.off);const next=due.filter(t=>t.at<=end).sort((a,b)=>a.at-b.at)[0];if(!next)break;due.splice(due.indexOf(next),1);now=Math.max(now,next.at);next.fn();}now=end;await settle();}
const real={performance:globalThis.performance,setTimeout,clearTimeout};
class Track extends EventTarget{readyState='live';enabled=true;stop(){this.readyState='ended';}}
const stream=()=>{const t=[new Track()];return {getTracks:()=>t,getAudioTracks:()=>t,getVideoTracks:()=>[]};};
class Recorder extends EventTarget{
 static isTypeSupported=t=>t==='audio/webm';state='inactive';mimeType='audio/webm';
 data(){this.ondataavailable?.({data:new Blob([Uint8Array.of(0x1a,0x45,0xdf,0xa3),new Uint8Array(60)])});}
 start(slice){if(one&&running)throw Error('One recorder at a time');running++;this.state='recording';const tick=()=>{if(this.state!=='recording')return;this.data();later(tick,slice);};later(tick,slice);}
 stop(){if(this.state==='inactive')throw Error('Not recording');this.state='inactive';later(()=>{running--;this.data();this.onstop?.();this.dispatchEvent(new Event('stop'));},4);}
}
async function record(t,mode='in-person',alone=false){
 due=[];running=0;one=alone;
 for(const [k,v] of Object.entries({performance:{now:()=>now},setTimeout:later,clearTimeout:x=>{if(x)x.off=true;},MediaRecorder:Recorder,isSecureContext:true}))Object.defineProperty(globalThis,k,{value:v,configurable:true,writable:true});
 Object.defineProperty(globalThis,'navigator',{value:{mediaDevices:{getUserMedia:async()=>stream()}},configurable:true});
 t.after(()=>{for(const [k,v] of Object.entries(real))Object.defineProperty(globalThis,k,{value:v,configurable:true,writable:true});});
 const {beginCapture}=await import('../web/src/meeting-capture.js?'+crypto.randomUUID()),pieces=[],told=[],id=crypto.randomUUID();
 const capture=await beginCapture({scope:'a'.repeat(64),id,docId:'d',sectionId:'s',consent:true,mode,store:{put:async(scope,rec,row)=>{pieces.push(row);}},onState:s=>told.push(s),...(mode==='online'?{preparedOnline:{microphone:stream(),remote:stream(),display:stream(),stop(){}}}:{})});
 // What a press does: it waits for the recorder while the time goes on.
 const press=async what=>{let done=false,failed;capture[what]().then(()=>done=true,e=>{done=true;failed=e;});for(let i=0;i<10&&!done;i++)await pass(2);/* the digest of a piece takes real time */for(let i=0;i<2000&&!done;i++)await new Promise(ok=>real.setTimeout.call(globalThis,ok,1));if(failed)throw failed;assert.ok(done,what);};
 return {capture,pieces,told,press,timer:()=>capture.status().elapsedMs};
}
const near=(a,b,by,what)=>assert.ok(Math.abs(a-b)<=by,`${what}: ${a}, expected about ${b}`);
const joined=(pieces,what)=>{const row=[...pieces].sort((a,b)=>a.startMs-b.startMs);for(let i=1;i<row.length;i++){const gap=row[i].startMs-row[i-1].startMs-row[i-1].durationMs;assert.ok(gap>=-150&&gap<=60,`${what}: ${gap} ms between pieces ${i-1} and ${i}`);}return row.at(-1).startMs+row.at(-1).durationMs;};
for(const [name,mode,alone] of [['a microphone','in-person',false],['a browser with one recorder at a time','in-person',true],['an online meeting','online',false]])test('the timer stands still through every pause: '+name,async t=>{
 const r=await record(t,mode,alone);let heard=0;
 for(const [say,rest] of [[4000,60000],[20000,5000],[3000,700]]){
  await pass(say);heard+=say;await r.press('pause');const at=r.timer();near(at,heard,60,'at the pause');assert.equal(r.capture.status().state,'paused');near(r.told.at(-1).elapsedMs,at,20,'and that is what is written down');
  await pass(rest/2);assert.equal(r.timer(),at,'still the same in the middle');await pass(rest/2);assert.equal(r.timer(),at,'still the same at its end');await r.press('resume');near(r.timer(),at,10,'it goes on from there');
 }
 await pass(2000);heard+=2000;near(r.timer(),heard,150,'it runs again');await r.press('stop');const length=r.timer();near(length,heard,150,'the length');assert.equal(r.told.at(-1).state,'stopped');assert.equal(r.told.at(-1).elapsedMs,length,'the length that is saved');
 await pass(9000);assert.equal(r.timer(),length,'a finished recording gets no longer');
 for(const source of mode==='online'?['microphone','remote']:[undefined])near(joined(r.pieces.filter(p=>!source||p.source===source),source||name),length,20,'the sound ends with the recording');
 if(mode==='online'){const of=s=>r.pieces.filter(p=>p.source===s).map(p=>p.startMs).sort((a,b)=>a-b);assert.equal(of('remote').length,of('microphone').length);of('remote').forEach((at,i)=>near(at,of('microphone')[i],10,'both sources start together'));}
});
test('stopped while paused, it is as long as it was at the pause',async t=>{
 for(const mode of ['in-person','online']){const r=await record(t,mode);await pass(5000);await r.press('pause');const at=r.timer();await pass(30000);await r.press('stop');assert.equal(r.told.at(-1).state,'stopped');assert.equal(r.told.at(-1).elapsedMs,at,mode);near(at,5000,60,mode);assert.equal(r.timer(),at);}
});
test('a pause uses up nothing of the longest length',async t=>{
 const r=await record(t);await pass(5000);await r.press('pause');await pass(MAX_RECORD_MS+3600000);await r.press('resume');await pass(5000);assert.equal(r.capture.status().state,'recording');near(r.timer(),10000,60,'after nine hours');await r.press('stop');
});
