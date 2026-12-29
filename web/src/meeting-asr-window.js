// Durable media remains unchanged. Window plans and completed clip checkpoints
// use exact source IDs/times; no mixdown of microphone and digital streams.
import {audioSource,chunkId,transcriptSegment,normalizeText} from './meeting-model.js';
import {decodeMono} from './meeting-asr.js';
import {splitSpeechUtterances} from './meeting-language.js';
// Two pieces may share a moment: a recorder goes on until the next one has started.
export const MAX_ASR_WINDOW_MS=30000,ROLLOVER_TOLERANCE_MS=120,SHARED_LIMIT_MS=1000;
const end=c=>c.startMs+c.durationMs,source=c=>audioSource(c.source);
const fingerprint=clips=>JSON.stringify(clips.map(c=>[c.index,c.startMs,c.durationMs,source(c),c.sha256??null]));
const fail=()=>new DOMException('Local meeting processing cancelled','AbortError');
const checkSignal=signal=>{if(signal?.aborted)throw fail();};
const compatible=(a,b)=>source(a)===source(b)&&b.startMs-end(a)<=ROLLOVER_TOLERANCE_MS&&end(a)-b.startMs<=SHARED_LIMIT_MS&&end(b)-a.startMs<=MAX_ASR_WINDOW_MS;
function windowOf(clips){if(!clips.length||clips.length>2||clips.some(c=>c.durationMs<1||c.durationMs>MAX_ASR_WINDOW_MS)||clips.length===2&&!compatible(...clips))throw Error('Unsupported or changed recording-window layout; existing transcript retained');return {clips,startMs:clips[0].startMs,endMs:Math.max(...clips.map(end)),source:source(clips[0]),fingerprint:fingerprint(clips)};}
export function meetingWindowPlans(recordingId,chunks,states={},transcript={}){
 const byIndex=new Map(chunks.map(c=>[c.index,c])),reserved=new Set(),plans=[];
 for(const [key,state] of Object.entries(states)){
  if(state.windowVersion!==1||!Array.isArray(state.windowIndices))continue;
  const clips=state.windowIndices.map(i=>byIndex.get(i));if(clips.some(c=>!c)||key!==chunkId(recordingId,clips[0]?.index))throw Error('Recording window checkpoint no longer matches audio');
  const window=windowOf(clips);if(window.fingerprint!==state.windowFingerprint||clips.some(c=>reserved.has(c.index)))throw Error('Conflicting recording window checkpoint');
  for(const c of clips){if(c.index!==clips[0].index&&states[chunkId(recordingId,c.index)]?.complete&&!state.complete)throw Error('Incomplete anchor conflicts with completed clip');reserved.add(c.index);}
  plans.push({...window,checkpoint:state});
 }
 const group=new Map(),generatedIds=Object.keys(transcript);
 const partial=c=>generatedIds.some(k=>k.startsWith(chunkId(recordingId,c.index)+'-'));
 for(const c of chunks){const list=group.get(source(c))||[];list.push(c);group.set(source(c),list);}
 for(const list of group.values()){
  list.sort((a,b)=>a.startMs-b.startMs||a.index-b.index);
  for(let i=0;i<list.length;i++){
   const c=list[i],id=chunkId(recordingId,c.index);if(reserved.has(c.index)||states[id]?.complete)continue;
   const d=list[i+1],clips=[c];if(d&&!reserved.has(d.index)&&!states[chunkId(recordingId,d.index)]?.complete&&!partial(c)&&!partial(d)&&compatible(c,d)){clips.push(d);i++;}
   plans.push(windowOf(clips));
  }
 }
 return plans.sort((a,b)=>a.startMs-b.startMs||a.clips[0].index-b.clips[0].index);
}
export function newWindowCheckpoint(recordingId,window){return {recordingId,chunkIndex:window.clips[0].index,source:window.source,complete:false,windowVersion:1,windowIndices:window.clips.map(c=>c.index),windowFingerprint:window.fingerprint};}
function pcmWave(samples){const bytes=new Uint8Array(44+samples.length*2),v=new DataView(bytes.buffer),tag=(i,s)=>bytes.set(new TextEncoder().encode(s),i);tag(0,'RIFF');v.setUint32(4,bytes.length-8,true);tag(8,'WAVE');tag(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,'data');v.setUint32(40,samples.length*2,true);for(let i=0;i<samples.length;i++){const x=Math.max(-1,Math.min(1,samples[i]));v.setInt16(44+2*i,Math.round(x*(x<0?32768:32767)),true);}return bytes;}
/** Cut a clip at its pauses into phrases of at least three seconds. */
export async function phraseClips(bytes,decode=decodeMono){
 const samples=await decode(bytes),parts=[];
 for(const u of splitSpeechUtterances(samples,{maxSeconds:29,minQuietSeconds:.36})){const last=parts.at(-1),end=u.offsetSamples+u.samples.length;if(last&&(last.end-last.start<48000||end-u.offsetSamples<16000))last.end=end;else parts.push({start:u.offsetSamples,end});}
 if(parts.length>1&&parts.at(-1).end-parts.at(-1).start<48000){const tail=parts.pop();parts.at(-1).end=tail.end;}
 return parts.map(p=>({offset:p.start/16000,bytes:pcmWave(samples.subarray(p.start,p.end))}));
}
export async function assembleMeetingWindow(window,{load,authorize,signal,decode=decodeMono}){
 checkSignal(signal);await authorize();
 if(window.clips.length===1){const bytes=await load(window.clips[0]);checkSignal(signal);await authorize();return bytes;}
 const count=(window.endMs-window.startMs)*16;if(count<=0||count>MAX_ASR_WINDOW_MS*16)throw Error('Recording window exceeds local ASR bound');
 const pcm=new Float32Array(count);let covered=0;
 for(const clip of window.clips){checkSignal(signal);await authorize();const bytes=await load(clip);checkSignal(signal);await authorize();const decoded=await decode(bytes);checkSignal(signal);await authorize();const target=clip.durationMs*16,offset=(clip.startMs-window.startMs)*16;if(!decoded.length||Math.abs(decoded.length-target)>ROLLOVER_TOLERANCE_MS*16)throw Error('Decoded clip duration does not match the recording timeline');const skip=Math.max(0,covered-offset),usable=Math.max(0,Math.min(decoded.length,target,count-offset));if(skip<usable)pcm.set(decoded.subarray(skip,usable),offset+skip);covered=Math.max(covered,offset+target);}
 // Exact known rollover gaps remain silence. Overlap is never decoded twice.
 return pcmWave(pcm);
}
export function stageWindowSegments(recordingId,window,data){
 const raw=data.segments||[];if(!Array.isArray(raw)||raw.length>80*window.clips.length)throw Error('Transcript segment limit reached; completed text retained');
 const segments=raw.map((v,k)=>{const start=window.startMs+Math.max(0,Math.round(v.start*1000)),finish=window.startMs+Math.max(0,Math.round(v.end*1000));const startMs=Math.min(window.endMs,start),endMs=Math.min(window.endMs,Math.max(startMs,finish));const c=[...window.clips].reverse().find(x=>x.startMs<=startMs)||window.clips[0];return {id:chunkId(recordingId,window.clips[0].index)+'-'+k,value:transcriptSegment({...v,recordingId,chunkIndex:c.index,source:window.source,startMs,endMs,engine:data.engine})};}).filter(x=>x.value.text&&x.value.endMs>x.value.startMs);
 if(new TextEncoder().encode(JSON.stringify(segments)).byteLength>48000)throw Error('Transcript window metadata exceeds safe limit; completed text retained');
 return {pendingSegments:segments,silence:!!data.silence,backend:data.backend||'unknown',gpuNote:normalizeText(data.gpuNote,100)};
}

export function validateStagedWindow(recordingId,window,items){
 const prefix=chunkId(recordingId,window.clips[0].index)+'-',ids=new Set(),indices=new Set(window.clips.map(c=>c.index));if(!Array.isArray(items)||items.length>80*window.clips.length||new TextEncoder().encode(JSON.stringify(items)).byteLength>48000)throw Error('Invalid staged transcription window');
 for(const item of items){const v=item?.value;if(!v||typeof item.id!=='string'||!item.id.startsWith(prefix)||!/^\d{1,3}$/.test(item.id.slice(prefix.length))||ids.has(item.id)||v.recordingId!==recordingId||source(v)!==window.source||!indices.has(v.chunkIndex)||v.startMs<window.startMs||v.endMs>window.endMs||v.endMs<=v.startMs)throw Error('Staged transcription does not match its recording window');ids.add(item.id);transcriptSegment(v);}
 return items;
}
