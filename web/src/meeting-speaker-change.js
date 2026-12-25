// Independently guarded speaker-change partition, not speaker identification.
// Fixed research-only rule: exact selected ASR + actual Silero VAD + actual
// exclusive diarization activity. No language hint, no invented word times.
// Requires genuine backend tokenCount and quality metadata. Unverified or
// missing evidence always retains identical whole-context segments.
import {interpretVad} from './meeting-vad.js';
const RATE=16000,FRAME=512,OVERLAP=1280,MAX=30*RATE;
const prob=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
const overlap=(a,b,c,d)=>Math.max(0,Math.min(b,d)-Math.max(a,c));
export const SPEAKER_CHANGE_POLICY=Object.freeze({version:1,minActivityMs:1200,minQuietMs:320,maxQuietPosterior:.35,minPartitionSec:2,maxParts:3,overlapSamples:OVERLAP,languagePosterior:.70,meanTokenPosterior:.60,maxNoSpeech:.55,maxRepeat:.25,minVoicedCoverage:.75,minWholeTokenFraction:.60,maxCoverageLoss:.02});
export const SPEAKER_CHANGE_ENABLED=false; // exact per-backend runtime and device proof required
function validTimeline(p,n){return (Array.isArray(p)||p instanceof Float32Array)&&Number.isSafeInteger(n)&&n>0&&n<=MAX&&p.length===Math.ceil(n/FRAME)&&Array.from(p).every(prob);}
export function chooseSpeakerChanges({probabilities,intervals,sampleCount}={}){
 if(!validTimeline(probabilities,sampleCount)||!Array.isArray(intervals)||!intervals.length||intervals.length>4000)return null;
 const duration=sampleCount/RATE*1000;
 const rows=[...intervals].sort((a,b)=>a.startMs-b.startMs||a.endMs-b.endMs);
 for(const a of rows)if(!Number.isInteger(a.slot)||a.slot<0||a.slot>7||!Number.isFinite(a.startMs)||!Number.isFinite(a.endMs)||a.startMs<0||a.endMs<=a.startMs||a.endMs>duration+.01)return null;
 // Any detected competing overlap invalidates entire strict partition.
 for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length&&rows[j].startMs<rows[i].endMs;j++)if(rows[j].slot!==rows[i].slot)return null;
 const groups=[];for(const r of rows){const a=groups.at(-1);if(a?.slot===r.slot){a.activeMs+=Math.max(0,r.endMs-Math.max(a.endMs,r.startMs));a.endMs=Math.max(a.endMs,r.endMs);}else groups.push({...r,activeMs:r.endMs-r.startMs});}
 if(groups.length<2||groups.length>SPEAKER_CHANGE_POLICY.maxParts||groups.some(g=>g.activeMs<1200))return null;
 const quiet=[];for(let i=0;i<probabilities.length;){if(probabilities[i]>=.35){i++;continue;}const first=i;while(i<probabilities.length&&probabilities[i]<.35)i++;quiet.push([first*FRAME,Math.min(sampleCount,i*FRAME)]);}
 const cuts=[];for(let i=0;i<groups.length-1;i++){const left=groups[i],right=groups[i+1];let best=null;for(const [a,b] of quiet){const lo=Math.max(a,Math.ceil(left.endMs*16)),hi=Math.min(b,Math.floor(right.startMs*16));if(hi-lo<5120)continue;if(!best||hi-lo>best.hi-best.lo)best={lo,hi};}if(!best)return null;cuts.push(Math.floor((best.lo+best.hi)/2));}
 const bounds=[0,...cuts,sampleCount];if(bounds.slice(1).some((v,i)=>v-bounds[i]<2*RATE))return null;
 return {cuts,parts:bounds.slice(0,-1).map((a,i)=>({coreStart:a,coreEnd:bounds[i+1],start:Math.max(0,a-(i?OVERLAP:0)),end:Math.min(sampleCount,bounds[i+1]+(i<bounds.length-2?OVERLAP:0)),slot:groups[i].slot}))};
}
function validText(s){return typeof s==='string'&&s.trim().length>0&&!s.includes('\ufffd')&&[...s].every(c=>c.length!==1||!/[\uD800-\uDFFF]/.test(c));}
function tokens(n){return Number.isSafeInteger(n)&&n>0&&n<=100000;}
function validSide(r,duration){if(r?.qualityAvailable!==true||r.silence===true||!/^[a-z]{2,3}$/.test(r.languageCode||'')||!prob(r.languageConfidence)||r.languageConfidence<.70||!prob(r.meanTokenPosterior)||r.meanTokenPosterior<.60||!prob(r.noSpeechProbability)||r.noSpeechProbability>.55||!prob(r.repeatedTrigramRatio)||r.repeatedTrigramRatio>.25||!tokens(r.tokenCount)||!Array.isArray(r.segments)||!r.segments.length||r.segments.length>160)return false;return r.segments.every(s=>validText(s?.text)&&Number.isFinite(s.start)&&Number.isFinite(s.end)&&s.start>=0&&s.end>s.start&&s.end<=duration+1e-6);}
function coverage(voices,rows,start,end){const clipped=rows.map(s=>[Math.max(start,s.start),Math.min(end,s.end)]).filter(([a,b])=>b>a).sort((a,b)=>a[0]-b[0]),merged=[];for(const [a,b]of clipped){const last=merged.at(-1);if(last&&a<=last[1])last[1]=Math.max(last[1],b);else merged.push([a,b]);}let total=0,covered=0;for(const [a,b]of voices){const lo=Math.max(a,start),hi=Math.min(b,end);if(hi<=lo)continue;total+=hi-lo;for(const [c,d]of merged)covered+=overlap(lo,hi,c,d);}return total?covered/total:0;}
export async function applySpeakerChanges({samples,probabilities,whole,intervals,decode,qualityAvailable=false,check=()=>{}}={}){
 const baseline=Array.isArray(whole?.segments)?whole.segments:[],fallback=(reason,attempted=false)=>({accepted:false,attempted,segments:baseline,reason});
 const guard=async()=>{if(await check()===false)throw Error('Speaker partition authorization changed');};
 await guard();if(!(samples instanceof Float32Array)||!validTimeline(probabilities,samples.length))return fallback('invalid-timeline');const plan=chooseSpeakerChanges({probabilities,intervals,sampleCount:samples.length});if(!plan)return fallback('no-qualified-speaker-change');
 if(qualityAvailable!==true||whole?.qualityAvailable!==true||!tokens(whole.tokenCount)||!prob(whole.repeatedTrigramRatio)||typeof decode!=='function')return fallback('actual-token-or-side-quality-unavailable',true);
 const voices=interpretVad(probabilities,samples.length/RATE).segments;const aligned=[];let count=0;
 try{for(const part of plan.parts){await guard();const result=await decode(samples.subarray(part.start,part.end));await guard();if(!validSide(result,(part.end-part.start)/RATE))return fallback('side-quality-unqualified',true);count+=result.tokenCount;
  // Constrain decoder's genuine coarse segment times to the non-overlapping
  // source core; surrounding 80ms audio is a known quiet context, never new text.
  const rows=result.segments.map(s=>({...s,start:Math.max(part.coreStart/RATE,s.start+part.start/RATE),end:Math.min(part.coreEnd/RATE,s.end+part.start/RATE),languageCode:result.languageCode,languageConfidence:result.languageConfidence,languageUncertain:false}));if(rows.some(s=>s.end<=s.start))return fallback('side-outside-core',true);
  if(coverage(voices,rows,part.coreStart/RATE,part.coreEnd/RATE)<.75)return fallback('side-voiced-coverage-loss',true);aligned.push(...rows);
 }
 if(count<.60*whole.tokenCount*(1-whole.repeatedTrigramRatio))return fallback('token-coverage-loss',true);
 const base=coverage(voices,baseline,0,samples.length/RATE),next=coverage(voices,aligned,0,samples.length/RATE);if(next<Math.max(.75,base-.02))return fallback('whole-voiced-coverage-loss',true);
 return {accepted:true,attempted:true,segments:aligned,reason:'qualified-speaker-change',cuts:plan.cuts};
 }catch(e){await guard();return fallback('side-inference-failed',true);}
}
