import {audioSource,integer,sha256,validId} from './meeting-model.js';
import {decodeMono} from './meeting-asr.js';
import {SpeakerActivity} from './meeting-diarization-engine.js';
export const DIAR_ASSIGNMENT_POLICY=Object.freeze({version:1,minDurationMs:1000,minExclusiveCoverage:.8,maxRolloverMs:120,threshold:.5});
const checkAbort=signal=>{if(signal?.aborted)throw new DOMException('Local speaker assignment cancelled','AbortError');};
const overlap=(a,b,c,d)=>Math.max(0,Math.min(b,d)-Math.max(a,c));
export async function anonymousSpeakerId(recordingId,source,runStartMs,slot){validId(recordingId);source=audioSource(source);integer(runStartMs,0,8*60*60*1000);integer(slot,0,7);return 'diar-'+(await sha256(new TextEncoder().encode(JSON.stringify([DIAR_ASSIGNMENT_POLICY.version,recordingId,source,runStartMs,slot])))).slice(0,40);}
// Only contiguous same-source runs share arrival-order model slots. Across
// source, discontinuity or recording, no voice matching or identity reuse.
export function speakerRuns(chunks){const by=new Map();for(const c of chunks){const src=audioSource(c.source),a=by.get(src)||[];a.push(c);by.set(src,a);}const runs=[];for(const [source,items]of by){let run=null;for(const c of items.sort((a,b)=>a.startMs-b.startMs||a.index-b.index)){const end=c.startMs+c.durationMs;if(!run||Math.abs(c.startMs-run.endMs)>DIAR_ASSIGNMENT_POLICY.maxRolloverMs){run={source,startMs:c.startMs,endMs:end,clips:[c]};runs.push(run);}else{run.clips.push(c);run.endMs=Math.max(run.endMs,end);}}}return runs.sort((a,b)=>a.startMs-b.startMs||a.source.localeCompare(b.source));}
export function exclusiveSpeaker(intervals,startMs,endMs){if(!Number.isFinite(startMs)||!Number.isFinite(endMs)||endMs-startMs<DIAR_ASSIGNMENT_POLICY.minDurationMs)return null;
 const hits=new Float64Array(8);
 for(const a of intervals){if(!Number.isInteger(a.slot)||a.slot<0||a.slot>7||!Number.isFinite(a.startMs)||!Number.isFinite(a.endMs)||a.endMs<=a.startMs)throw Error('Invalid anonymous speaker interval');hits[a.slot]+=overlap(startMs,endMs,a.startMs,a.endMs);}
 // Any second active slot, including non-overlapping succession inside segment,
 // makes whole segment unassigned. No splitting or rewriting raw transcript.
 let best=-1;for(let i=0;i<8;i++)if(hits[i]>0){if(best>=0)return null;best=i;}
 return best>=0&&hits[best]<=endMs-startMs&&hits[best]>=(endMs-startMs)*DIAR_ASSIGNMENT_POLICY.minExclusiveCoverage?best:null;
}
export async function collectSpeakerActivity({chunks,load,decode=decodeMono,provider,signal,authorize=async()=>{},progress=()=>{}}){if(!provider||typeof provider.start!=='function')return null;
 const check=async()=>{checkAbort(signal);await authorize();checkAbort(signal);};let completed=0,totalIntervals=0;const results=[];
 try{await check();for(const run of speakerRuns(chunks)){await check();const activity=new SpeakerActivity(),stream=await provider.start({onFrames:f=>activity.push(f)});let covered=run.startMs;try{for(const c of run.clips){await check();const bytes=await load(c);await check();const pcm=await decode(bytes);await check();const target=c.durationMs*16;if(!(pcm instanceof Float32Array)||!pcm.length||Math.abs(pcm.length-target)>DIAR_ASSIGNMENT_POLICY.maxRolloverMs*16)throw Error('Speaker audio duration mismatch');const gap=Math.max(0,c.startMs-covered)*16,skip=Math.max(0,covered-c.startMs)*16;if(gap)await stream.push(new Float32Array(gap));await check();const wanted=Math.max(0,target-skip);if(wanted){const x=new Float32Array(wanted);x.set(pcm.subarray(skip,skip+wanted));await stream.push(x);}covered=Math.max(covered,c.startMs+c.durationMs);await check();progress(++completed,chunks.length);}
   await stream.finish();await check();const intervals=activity.finish().map(x=>({...x,startMs:x.startMs+run.startMs,endMs:x.endMs+run.startMs}));totalIntervals+=intervals.length;if(totalIntervals>120000)throw Error('Recording speaker activity limit');results.push({source:run.source,startMs:run.startMs,endMs:run.endMs,intervals});
  }finally{await stream.stop?.();}}
 return results;
 }finally{await provider.stop?.();}
}
export function suggestionFor(segment,runs){if(!runs||segment?.speakerId||segment?.overlapUncertain)return null;const source=audioSource(segment.source),matches=runs.filter(r=>r.source===source&&segment.startMs>=r.startMs&&segment.endMs<=r.endMs);if(matches.length!==1)return null;const r=matches[0],slot=exclusiveSpeaker(r.intervals,segment.startMs,segment.endMs);return slot===null?null:{source,runStartMs:r.startMs,slot};}

// Relative activity for one canonical window only; no cross-source/gap reuse.
export function speakerActivityForWindow(window,runs){if(!runs)return null;const source=audioSource(window.source),matches=runs.filter(r=>r.source===source&&window.startMs>=r.startMs&&window.endMs<=r.endMs);if(matches.length!==1)return null;return matches[0].intervals.map(x=>({slot:x.slot,startMs:Math.max(0,x.startMs-window.startMs),endMs:Math.min(window.endMs-window.startMs,x.endMs-window.startMs)})).filter(x=>x.endMs>x.startMs);}
