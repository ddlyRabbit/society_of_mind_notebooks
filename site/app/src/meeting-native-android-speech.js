import {suggestSpeakers} from './meeting-model.js';
// Exact selected transcription model; one pack includes its verified Silero
// helper. Native candidate capability is not installed/device runtime proof.
import {mergeUtteranceSegments} from './meeting-language.js';
import {applySustainedSwitch} from './meeting-sustained-switch.js';
import {noteSpeechChip} from './speed-log.js';
export const ANDROID_NATIVE_SPEECH_PACK='native-thewhisper-turbo-q5_0';
export const ANDROID_NATIVE_MODEL_BYTES=574040862;
export const ANDROID_NATIVE_MODEL_SHA='fee6d43e3197c50f5561dd01fac580cf4636f22da77139cdfdc3abffa27d89d3';
export const ANDROID_NATIVE_VAD_BYTES=885098;
export const ANDROID_NATIVE_VAD_SHA='2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987';
export const ANDROID_NATIVE_SPEECH_BYTES=ANDROID_NATIVE_MODEL_BYTES+ANDROID_NATIVE_VAD_BYTES;
const ENGINE='thewhisper.cpp turbo q5_0',VAD_VERSION='6.2.0',CHIPS=['native-cpu','native-gpu'];
export const ANDROID_NATIVE_SPEECH_PACKS=Object.freeze({
 [ANDROID_NATIVE_SPEECH_PACK]:Object.freeze({label:'TheWhisper Turbo (on-device)',bytes:ANDROID_NATIVE_SPEECH_BYTES,modelBytes:ANDROID_NATIVE_MODEL_BYTES,sha256:ANDROID_NATIVE_MODEL_SHA,vadBytes:ANDROID_NATIVE_VAD_BYTES,vadVersion:VAD_VERSION,vadModelSHA256:ANDROID_NATIVE_VAD_SHA,engine:ENGINE})
});
const invalid=()=>Error('Native speech session closed or cancelled');
function nativePlugin(cap=globalThis.Capacitor){return cap?.getPlatform?.()==='android'&&cap?.isNativePlatform?.()===true?cap.Plugins?.AndroidSpeechNative:null;}
function identity(p){return p?.pack===ANDROID_NATIVE_SPEECH_PACK&&p.bytes===ANDROID_NATIVE_SPEECH_BYTES&&p.modelBytes===ANDROID_NATIVE_MODEL_BYTES&&p.sha256===ANDROID_NATIVE_MODEL_SHA&&p.vadBytes===ANDROID_NATIVE_VAD_BYTES&&p.vadVersion===VAD_VERSION&&p.vadModelSHA256===ANDROID_NATIVE_VAD_SHA;}
function readiness(p){if(!identity(p))throw Error('Unexpected native selected speech/VAD pack');const ready=p.installed===true&&p.verified===true&&p.runtimeVerified===true&&p.vadVerified===true;
 return {installed:ready,verified:ready,runtimeVerified:ready,vadVerified:ready,sustainedSwitchVerified:ready&&p.sustainedSwitchVerified===true,pack:ANDROID_NATIVE_SPEECH_PACK,vadVersion:VAD_VERSION,vadModelSHA256:ANDROID_NATIVE_VAD_SHA};}
export async function androidNativeSpeechCapabilities(cap=globalThis.Capacitor){
 const plugin=nativePlugin(cap);if(!plugin)return {available:false};
 try{const p=await plugin.probe();if(p?.available!==true||p.runtimeCandidate!==true||!identity(p)||!CHIPS.includes(p.backend)||p.npu!==false||p.gpuVerified!==(p.backend==='native-gpu')||!Array.isArray(p.packs)||p.packs.length!==1)return {available:false};
  const entry=p.packs[0];if(entry.id!==ANDROID_NATIVE_SPEECH_PACK||entry.bytes!==ANDROID_NATIVE_SPEECH_BYTES||entry.modelBytes!==ANDROID_NATIVE_MODEL_BYTES||entry.sha256!==ANDROID_NATIVE_MODEL_SHA)return {available:false};
  const ready=readiness(p).installed;
  return {available:true,runtimeCandidate:true,runtimeVerified:ready,vadVerified:ready,vadVersion:VAD_VERSION,vadModelSHA256:ANDROID_NATIVE_VAD_SHA,packs:[ANDROID_NATIVE_SPEECH_PACK],vulkanCompiled:p.vulkanCompiled===true,npu:false,gpuVerified:p.gpuVerified};
 }catch{return {available:false};}
}
// A public system accelerator enumeration must never imply graph placement.
export async function androidNnapiCapabilities(cap=globalThis.Capacitor){
 const p=nativePlugin(cap);if(!p)return {systemApi:false,acceleratorCount:0,speechGraphVerified:false};
 try{const r=await p.nnapiStatus({debugOperatorSmoke:false});return {systemApi:r?.systemApi===true,acceleratorCount:Number.isInteger(r?.acceleratorCount)&&r.acceleratorCount>=0&&r.acceleratorCount<=64?r.acceleratorCount:0,speechGraphVerified:false};}
 catch{return {systemApi:false,acceleratorCount:0,speechGraphVerified:false};}
}
export function encodeSpeechPCM(samples){
 if(!(samples instanceof Float32Array)||samples.length===0||samples.length>480000)throw Error('Invalid native speech clip');
 let pcm=new Uint8Array(samples.length*2),view=new DataView(pcm.buffer);
 for(let i=0;i<samples.length;i++){const v=samples[i];if(!Number.isFinite(v)||v<-1.01||v>1.01)throw Error('Invalid native speech sample');view.setInt16(i*2,Math.round(Math.max(-1,Math.min(32767/32768,v))*32768),true);}
 let text='';for(let i=0;i<pcm.length;i+=8192)text+=String.fromCharCode(...pcm.subarray(i,i+8192));return btoa(text);
}
// Existing recordings normally have 15s chunks. Legacy larger clips use
// overlapping fixed bounded windows, never a heuristic/VAD utterance cut.
function *wholeWindows(samples){const maximum=30*16000,overlap=4480;for(let offset=0;offset<samples.length;){const end=Math.min(samples.length,offset+maximum);yield {offset,part:samples.subarray(offset,end)};if(end===samples.length)break;offset=end-overlap;}}
function validateResult(r,duration){
 if(r?.pack!==ANDROID_NATIVE_SPEECH_PACK||r.engine!==ENGINE||!CHIPS.includes(r.backend)||r.vadVerified!==true||r.vadVersion!==VAD_VERSION||r.vadModelSHA256!==ANDROID_NATIVE_VAD_SHA||
   !Number.isFinite(r.vadMax)||r.vadMax<0||r.vadMax>1||!Number.isInteger(r.vadSegments)||r.vadSegments<0||r.vadSegments>1000||typeof r.silence!=='boolean'||r.silence!==(r.vadSegments===0&&r.vadMax<.2)||!Array.isArray(r.segments)||r.segments.length>250||(r.silence&&r.segments.length))throw Error('Unverified selected speech/VAD result');
 const languageCode=/^[a-z]{2,3}$/.test(r.languageCode||'')?r.languageCode:undefined;
 const languageConfidence=Number.isFinite(r.languageConfidence)&&r.languageConfidence>=0&&r.languageConfidence<=1?r.languageConfidence:undefined;
 const segments=r.segments.map(v=>{
  if(typeof v?.text!=='string'||!Number.isFinite(v.start)||!Number.isFinite(v.end)||v.start<0||v.end<v.start||v.end>duration+.02)throw Error('Invalid native transcript');
  // Retain original words and script, flag uncertain evidence, no invented
  // speaker identity/diarization or language certainty. User can edit.
  const lowToken=!Number.isFinite(v.tokenConfidence)||v.tokenConfidence<.6;
  const repetition=Number.isFinite(v.repeatRatio)&&v.repeatRatio>.25;
  const noSpeech=Number.isFinite(v.noSpeech)&&v.noSpeech>.55;
  return {text:v.text.trim().slice(0,1400),start:Math.min(duration,v.start),end:Math.min(duration,v.end),speaker:'Unknown speaker',speakerSuggested:false,
   languageUncertain:!!v.languageUncertain||r.vadSegments===0||v.end===v.start||v.text.length>1400||lowToken||repetition||noSpeech||!languageCode||languageConfidence==null||languageConfidence<.7,
   ...(languageCode?{languageCode}:{}),...(languageConfidence==null?{}:{languageConfidence})};
 }).filter(v=>v.text);
 const probability=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
 const probabilities=Array.isArray(r.vadProbabilities)&&r.vadProbabilities.length===Math.ceil(Math.round(duration*16000)/512)&&r.vadProbabilities.every(probability)?r.vadProbabilities:null;
 const exactTimeline=probabilities&&Math.abs(Math.max(...probabilities)-r.vadMax)<=.000001;
 const qualityAvailable=r.sustainedSwitchVerified===true&&r.qualityAvailable===true&&exactTimeline&&languageCode&&languageConfidence!=null&&probability(r.meanTokenPosterior)&&probability(r.noSpeechProbability)&&probability(r.repeatedTrigramRatio);
 return {segments,languageCode,languageConfidence,probabilities:exactTimeline?probabilities:null,
  qualityAvailable:!!qualityAvailable,meanTokenPosterior:qualityAvailable&&r.repeatedTrigramRatio<=.25?r.meanTokenPosterior:undefined,
  noSpeechProbability:qualityAvailable&&r.repeatedTrigramRatio<=.25?r.noSpeechProbability:undefined,
  repeatedTrigramRatio:qualityAvailable?r.repeatedTrigramRatio:undefined,tokenCount:qualityAvailable&&Number.isSafeInteger(r.tokenCount)&&r.tokenCount>0&&r.tokenCount<=100000?r.tokenCount:undefined,silence:r.silence,backend:r.backend};
}
// The phone has one speech engine. Asking it whether it is installed while it transcribes another meeting
// gets no answer, and between two clips the question would make it load again. An engine at work is an answer.
// Which chip is quicker is tried when nothing else needs the engine. A meeting that does ends the trial, and is not kept
// waiting for it: transcription works without the answer, and the trial is made again later.
let trial=null;
async function endTrial(){const t=trial;if(!t)return;t.engine.stop();await t.ended;}
/** Try both chips once, when quiet(). needed(): something else wants the engine now. True when there is an answer. */
export async function trySpeechChip({cap,quiet=()=>true,needed=()=>false}={}){
 const plugin=nativePlugin(cap);if(!plugin||typeof plugin.tryChip!=='function'||trial||atWork(null)||!quiet())return false;
 const engine=new NativeAndroidSpeech({cap,decodeMono:()=>{throw Error('Only a trial');}}),mine=trial={engine,ended:null};let over;mine.ended=new Promise(r=>over=r);
 try{
  const row=await engine.request('status',ANDROID_NATIVE_SPEECH_PACK,{});if(!readiness(row).installed)return false;noteSpeechChip(row);if(row.chipOpen!==true)return true;if(!quiet())return false;
  // Whoever asks meanwhile whether transcription is ready hears yes, without disturbing it.
  engine.installed=true;engine.switchVerified=row.sustainedSwitchVerified===true;engine.known=readiness(row);
  let answer=null,settled=false;const done=Promise.resolve(plugin.tryChip({session:engine.session,pack:ANDROID_NATIVE_SPEECH_PACK})).then(r=>{answer=r;},()=>{}).finally(()=>{settled=true;});
  while(!settled){await Promise.race([done,later(400)]);if(!settled&&!engine.closed&&needed())engine.stop();}
  await done;if(!answer)return false;noteSpeechChip(answer);return true;
 }catch{return false;}finally{engine.stop();if(trial===mine)trial=null;over();}
}
const engines=new Set(),atWork=me=>[...engines].find(e=>e!==me&&e.plugin===me.plugin&&e.installed&&!e.closed),later=ms=>new Promise(r=>setTimeout(r,ms));
export class NativeAndroidSpeech{
 constructor({signal,decodeMono,cap}={}){
  const plugin=nativePlugin(cap);if(!plugin||typeof decodeMono!=='function')throw Error('Native Android speech unavailable');
  this.plugin=plugin;this.decodeMono=decodeMono;this.signal=signal;this.closed=false;this.busy=false;this.installed=false;this.switchVerified=false;
  this.session=crypto.randomUUID();engines.add(this);this.abort=()=>this.stop();signal?.addEventListener('abort',this.abort,{once:true});if(signal?.aborted)this.stop();
 }
 assert(){if(this.closed||this.signal?.aborted)throw invalid();}
 // Half a minute of speech can take a slow phone several minutes; the limit is for work that hangs.
 async request(method,pack,payload,timeout=900000){
  this.assert();if(this.busy)throw Error('Native speech busy');this.busy=true;let timer;
  try{const stopped=new Promise((_,reject)=>this.reject=reject);const timed=new Promise((_,reject)=>timer=setTimeout(()=>{this.stop();reject(Error('Local speech timed out; recording retained'));},timeout));
   const data=await Promise.race([this.plugin[method]({session:this.session,pack,...payload}),stopped,timed]);this.assert();return data;
  }finally{clearTimeout(timer);this.reject=null;this.busy=false;}
 }
 assertPack(pack){if(pack!==ANDROID_NATIVE_SPEECH_PACK)throw Error('Only the selected TheWhisper model is supported');}
 async status(pack,{patience=120000}={}){
  this.assertPack(pack);let row;
  for(let waited=0;;waited+=250){
   const other=atWork(this);if(other){this.assert();this.installed=true;this.switchVerified=other.switchVerified;this.known=other.known;return {...other.known};}
   try{row=await this.request('status',pack,{});break;}catch(e){if(this.closed||waited>=patience||!/\bbusy\b/i.test(e?.message||''))throw e;}
   await later(250);
  }
  const status=this.known=readiness(row);noteSpeechChip(row);this.installed=status.installed;this.switchVerified=status.sustainedSwitchVerified;return status;}
 async install(pack,progress){
  this.assertPack(pack);this.assert();await endTrial();let listener;
  try{listener=await this.plugin.addListener('modelProgress',p=>{if(!this.closed&&p?.session===this.session&&p.total===ANDROID_NATIVE_SPEECH_BYTES&&Number.isSafeInteger(p.loaded)&&p.loaded>=0&&p.loaded<=p.total)progress?.({loaded:p.loaded,total:p.total});});
   this.assert();const row=await this.request('install',pack,{confirmed:true},3600000),status=this.known=readiness(row);noteSpeechChip(row);
   if(!status.installed)throw Error('Exact speech/VAD runtime self-test did not pass');this.installed=true;this.switchVerified=status.sustainedSwitchVerified;return status;
  }finally{await listener?.remove?.().catch?.(()=>{});}
 }
 async transcribe(pack,bytes,language,speakerOptions){
  this.assertPack(pack);this.assert();
  if(!this.installed&&!(await this.status(pack)).installed)throw Error('Download and verify the selected speech/VAD pack first');
  const samples=await this.decodeMono(bytes);await endTrial();this.assert();
  if(!(samples instanceof Float32Array)||!samples.length||samples.length>16000*301)throw Error('Invalid bounded speech recording');
  let all=[],silence=true,backend='native-cpu';
  const decodeWindow=async part=>{this.assert();const r=await this.request('transcribe',pack,{pcm16:encodeSpeechPCM(part),language:'auto'});const v=validateResult(r,part.length/16000);backend=v.backend;return v;};
  const probeWindow=async part=>{
   this.assert();if(part.length!==8*16000||typeof this.plugin.probeLanguage!=='function')throw Error('Actual eight-second native language probe unavailable');
   const r=await this.request('probeLanguage',pack,{pcm16:encodeSpeechPCM(part)});
   if(r?.pack!==ANDROID_NATIVE_SPEECH_PACK||r.vadVerified!==true||r.vadVersion!==VAD_VERSION||r.vadModelSHA256!==ANDROID_NATIVE_VAD_SHA||r.probeSamples!==128000||
     !/^[a-z]{2,3}$/.test(r.languageCode||'')||typeof r.languageConfidence!=='number'||!Number.isFinite(r.languageConfidence)||r.languageConfidence<0||r.languageConfidence>1)throw Error('Unverified actual native language posterior');
   return {languageCode:r.languageCode,languageConfidence:r.languageConfidence};
  };
  for(const {offset,part} of wholeWindows(samples)){
   const whole=await decodeWindow(part);silence=silence&&whole.silence===true;
   // Shared conservative policy alone proposes at most one sustained split.
   // Missing runtime receipt, actual frame/quality metadata or either actual
   // posterior never triggers a speculative decode or a fallback model.
   const result=await applySustainedSwitch({samples:part,probabilities:whole.probabilities,whole,probe:probeWindow,decode:decodeWindow,
    qualityAvailable:this.switchVerified&&whole.qualityAvailable&&typeof this.plugin.probeLanguage==='function',check:()=>this.assert()});
   const segs=result.segments;
   if(offset===0&&part.length===samples.length)all=segs;
   else{
    const zero=segs.filter(s=>s.end===s.start).map(s=>({...s,start:s.start+offset/16000,end:s.end+offset/16000,languageUncertain:true}));
    const oldZero=all.filter(s=>s.end===s.start);
    all=[...mergeUtteranceSegments(all.filter(s=>s.end>s.start),segs.filter(s=>s.end>s.start),offset/16000,part.length/16000),...oldZero,...zero].sort((a,b)=>a.start-b.start||a.end-b.end);
   }
  }
  // Opt in only for the meeting pipeline. Keep uncertain / silent segments
  // unassigned. No samples or acoustic features leave this session.
  if(speakerOptions?.suggest&&!silence){
   const tracker=this.tracker??={centers:[]};
   all=suggestSpeakers(samples,16000,all,tracker).map((s,i)=>s.overlapUncertain||s.languageUncertain?all[i]:s);
  }
  return {segments:all,engine:ENGINE,silence,backend,vadVerified:true};
 }
 resetSpeakers(){this.assert();this.tracker={centers:[]};return Promise.resolve({ok:true});}
 stop(){
  this.tracker=null;if(this.closed)return;this.closed=true;engines.delete(this);this.signal?.removeEventListener('abort',this.abort);this.reject?.(invalid());
  Promise.resolve().then(()=>this.plugin.close({session:this.session})).catch(()=>{});
 }
}
