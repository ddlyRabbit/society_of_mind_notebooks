// The app's own way from recorded pieces to transcript and summary, with the real engines, outside the app's window.
// node whole.mjs <repository> <models> <sound> <out> [--words] names...   --words: without Gemma.
import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';import {pathToFileURL} from 'node:url';
const [repo,dir,sound,out,...rest]=process.argv.slice(2),wordsOnly=rest[0]==='--words',names=wordsOnly?rest.slice(1):rest,R=16000,PACK='native-thewhisper-turbo-q5_0';
const {LocalModels}=createRequire(import.meta.url)(path.resolve(repo,'desktop/src/model-runtime.cjs'));
const models=new LocalModels({dir,binDir:path.resolve(repo,'desktop/native-bin'),fixtures:path.resolve(repo,'android/app/src/main/speechNotices'),admission:true,gemma:!wordsOnly});let heard=[];
const api=new Proxy({},{get:(_,k)=>k==='then'?undefined:async a=>{const at=performance.now(),r=await models[k](a);if(k==='transcribePCM'||k==='probeLanguagePCM')heard.push({kind:k,seconds:Buffer.from(a.pcmBase64,'base64').length/4/R,ms:Math.round(performance.now()-at),language:r.languageCode,p:r.languageConfidence,parts:r.parts,text:(r.segments||[]).map(s=>s.text).join(' '),segments:r.segments});return r;}});
globalThis.localStorage={getItem:k=>k==='som-primary-language'?'en':null,setItem(){}};
globalThis.Capacitor={getPlatform:()=>'linux',isNativePlatform:()=>true,Plugins:{MeetingInferenceNative:{...Object.fromEntries(['probe','summaryCapability','modelStatus','summaryStatus','installModel','installSummary','transcribePCM','probeLanguagePCM','selectSummary','generate','cancel','releaseEngine','releaseSummary'].map(k=>[k,a=>api[k](a||{})])),addListener:async()=>({remove:async()=>{}})}}};
// Only sound that is a plain WAV file goes through here.
class Sound{async decodeAudioData(b){const v=new DataView(b),n=(b.byteLength-44)/2,x=new Float32Array(n);for(let i=0;i<n;i++)x[i]=v.getInt16(44+2*i,true)/32768;return {duration:n/R,x};}async close(){}}
class Off{constructor(_,n){this.n=n;}createBufferSource(){const me=this;return {connect(){},start(){},set buffer(b){me.b=b;}};}async startRendering(){const x=new Float32Array(this.n);x.set(this.b.x.subarray(0,this.n));return {getChannelData:()=>x};}}
globalThis.AudioContext=Sound;globalThis.OfflineAudioContext=Off;
const web=f=>import(pathToFileURL(path.resolve(repo,'web/src',f)));
const {createMeetingProcessingQueue}=await web('meeting-processing-queue.js'),{NativeSpeech,ComputerGemma}=await web('meeting-native-inference.js'),M=await web('meeting-model.js'),{TRANSCRIPT_BLOCKS}=await web('meeting-compose.js');
const wav=x=>{const b=Buffer.alloc(44+x.length*2);b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(R,24);b.writeUInt32LE(R*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(x.length*2,40);Buffer.from(x.buffer,x.byteOffset,x.byteLength).copy(b,44);return new Uint8Array(b);};
const peak=()=>{let most=0;for(const w of models.workers.values())try{most=Math.max(most,Number(/VmHWM:\s+(\d+)/.exec(fs.readFileSync('/proc/'+w.p.pid+'/status','utf8'))[1]));}catch{}return most;};
await api.installModel({requestId:'speech-0123456789abcdef',pack:PACK,consent:true});if(!wordsOnly)await api.installSummary({requestId:'gemma-0123456789abcdef',consent:true});
for(const name of names){
 const raw=fs.readFileSync(path.join(sound,name+'.raw')),all=new Int16Array(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length)),id='s1',authority={docId:'d1',sectionId:'c1',binding:null},records={[M.RECORDINGS]:{[id]:{recordingId:id,startedAt:1,elapsedMs:Math.round(all.length/16),state:'stopped',processing:{state:'queued',pack:PACK,origin:'here'},syncAudio:false}},[M.CHUNKS]:{}},clips=[];
 for(let i=0,at=0;at<all.length;i++,at+=15*R){const part=all.subarray(at,at+15*R);if(part.length<R/4)break;clips.push(wav(part));records[M.CHUNKS][M.chunkId(id,i)]={recordingId:id,index:i,startMs:i*15000,durationMs:Math.round(part.length/16)};}
 heard=[];const stages=[];let mem=0,since=performance.now();const timer=setInterval(()=>{mem=Math.max(mem,peak());},300);
 const journal={recordingId:id,docId:'d1',sectionId:'c1',signal:new AbortController().signal,authorize:async()=>authority,getRecords:async()=>structuredClone(records),putRecord:async(c,k,v)=>{(records[c]??={})[k]=structuredClone(v);},dispose(){}};
 const queue=createMeetingProcessingQueue({storage:{read:async(_,__,i)=>clips[i]},getSelector:async()=>({packs:{[PACK]:{}},fallbacks:()=>[],create:(_,o)=>new NativeSpeech(o)}),getAIStatus:async()=>({ready:true,textAvailable:!wordsOnly}),getOrigin:async()=>'here',withText:async({signal},fn)=>{const g=new ComputerGemma({signal});try{return await fn(r=>g.generate(r));}finally{g.stop();}},onStatus:s=>{if(s.stage!==stages.at(-1)?.[0])stages.push([s.stage,Math.round(performance.now()-since)]);}});
 await queue.enqueue(journal);await queue.idle();clearInterval(timer);
 const rows=(c)=>Object.values(records[c]||{}).sort((a,b)=>a.startMs-b.startMs),result={name,state:records[M.RECORDINGS][id].processing,stages,peakMB:Math.round(mem/1024),heard,segments:rows(M.TRANSCRIPT).map(s=>[s.startMs,s.endMs,s.languageCode,s.text]),blocks:rows(TRANSCRIPT_BLOCKS).map(b=>({text:b.text,language:b.language,from:b.translatedFrom,untranslated:b.untranslated})),summary:Object.values(records[M.SUMMARY]||{})[0]||null,meta:JSON.parse(fs.readFileSync(path.join(sound,name+'.json'),'utf8'))};
 fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(result));console.log(name,result.state.state,result.state.reason||'',Math.round(all.length/R)+' s of sound',JSON.stringify(stages),result.peakMB+' MB',heard.length+' questions');
}
process.exit(0);
