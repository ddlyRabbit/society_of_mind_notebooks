import {SPEECH_PACKS,packSize,packFor,hasVerifiedVad} from './meeting-asr-models.js';
import {splitSpeechUtterances,mergeUtteranceSegments,canonicalSpeechWindows} from './meeting-language.js';
export {SPEECH_PACKS,packSize};
export function speechAvailable(){return !!(globalThis.Worker&&globalThis.indexedDB&&globalThis.WebAssembly&&globalThis.crypto?.subtle);}
export class LocalSpeech{
 constructor({signal}={}){if(!speechAvailable())throw Error('Local speech recognition is unavailable on this device');this.signal=signal;this.worker=new Worker(new URL('./meeting-asr-worker.js',import.meta.url),{type:'module',name:'som-private-speech'});this.seq=0;this.pending=null;this.closed=false;this.worker.onmessage=e=>{const x=e.data,p=this.pending;if(!p||x.job!==p.id)return;if(x.progress){p.progress?.(x.progress);return;}clearTimeout(p.timer);this.pending=null;x.error?p.reject(Error(x.error)):p.resolve(x.result);};this.worker.onerror=()=>this.stop(Error('Local speech engine unavailable'));this.abort=()=>this.stop(new DOMException('Speech recognition cancelled','AbortError'));signal?.addEventListener('abort',this.abort,{once:true});if(signal?.aborted)this.abort();}
 call(kind,payload={},transfer=[],progress){if(this.closed||this.signal?.aborted)return Promise.reject(Error('Speech engine closed'));if(this.pending)return Promise.reject(Error('Speech engine busy'));return new Promise((resolve,reject)=>{const id=++this.seq;this.pending={id,resolve,reject,progress,timer:setTimeout(()=>this.stop(Error('Local speech processing timed out; audio retained')),kind==='install'?15*60*1000:180000)};this.worker.postMessage({job:id,kind,...payload},transfer);});}
 status(pack,{verify=false}={}){return this.call(verify?'verify':'status',{pack});}
 install(pack,progress){return this.call('install',{pack},[],progress);}
 async transcribe(pack,bytes,language){const samples=await decodeMono(bytes);if(this.closed)throw Error('Speech engine closed');let segments=[];let engine='',silence=true,backend='wasm',gpuNote='';for(const {offsetSamples,samples:utterance} of (hasVerifiedVad(packFor(pack))?canonicalSpeechWindows(samples):splitSpeechUtterances(samples))){const part=utterance.slice(),duration=part.length/16000;const result=await this.call('transcribe',{pack,samples:part,language:'auto'},[part.buffer]);engine=result.engine||engine;backend=result.backend||backend;gpuNote=result.gpuNote||gpuNote;silence=silence&&!!result.silence;segments=mergeUtteranceSegments(segments,result.segments||[],offsetSamples/16000,duration);}return {segments,engine,silence,backend,gpuNote};}
 resetSpeakers(){return this.call('resetSpeakers');}
 stop(error=Error('Local speech processing cancelled')){if(this.closed)return;this.closed=true;this.worker.terminate();this.signal?.removeEventListener('abort',this.abort);if(this.pending){clearTimeout(this.pending.timer);this.pending.reject(error);this.pending=null;}}
}
// A loud knock on the table sits at the top of the scale, and converting it can carry it a little beyond. The engines take
// nothing beyond, and one knock is no reason to refuse a whole meeting.
export function withinLimits(samples){for(let i=0;i<samples.length;i++){const v=samples[i];if(v>1)samples[i]=1;else if(v<-1)samples[i]=-1;}return samples;}
export async function decodeMono(value){
 const Ctx=globalThis.AudioContext||globalThis.webkitAudioContext,Off=globalThis.OfflineAudioContext||globalThis.webkitOfflineAudioContext;if(!Ctx||!Off)throw Error('This browser cannot decode local audio for recognition');
 const raw=value instanceof Uint8Array?value:new Uint8Array(value),ctx=new Ctx();
 try{const source=await ctx.decodeAudioData(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength));if(!source.duration||source.duration>301)throw Error('Audio clip exceeds recognition limit');
  const off=new Off(1,Math.max(1,Math.ceil(source.duration*16000)),16000),node=off.createBufferSource();node.buffer=source;node.connect(off.destination);node.start();const result=await off.startRendering();return withinLimits(new Float32Array(result.getChannelData(0)));
 }finally{await ctx.close().catch(()=>{});}
}
