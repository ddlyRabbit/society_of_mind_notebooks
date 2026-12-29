// Fixed root-approved conservative sustained-language-switch contract.
// Provenance: implementation-contract.md SHA256
// 5563e37f29a36f7b85a5ab32d4974ade1030eb04a26887001e171ff5f80a7d30.
// This is a policy, not a language classifier: only genuine model posterior
// and exact local VAD probabilities may pass. No translation, no model hints,
// no rewriting by a text model, no visible uncertainty badges. Raw source audio untouched.
const RATE=16000,FRAME=512,PROBE=8*RATE,OVERLAP=1280,MAX=30*RATE;
const finiteProbability=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
const lang=x=>typeof x==='string'&&/^[a-z]{2,3}$/.test(x);
const plain=x=>String(x||'').normalize('NFC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'');
export const SUSTAINED_SWITCH_POLICY=Object.freeze({frameSamples:FRAME,probeSamples:PROBE,overlapSamples:OVERLAP,minGapSeconds:.75,minWallSeconds:8,minVoicedSeconds:5,probePosterior:.80,sidePosterior:.85,meanTokenPosterior:.60,maxNoSpeech:.55,maxRepeatedTrigram:.25,minCoverage:.80,maxCoverageLoss:.02});
function validTimeline(probabilities,sampleCount){return (Array.isArray(probabilities)||probabilities instanceof Float32Array)&&Number.isSafeInteger(sampleCount)&&sampleCount>0&&sampleCount<=MAX&&probabilities.length===Math.ceil(sampleCount/FRAME)&&Array.from(probabilities).every(finiteProbability);}
function voicedSamples(probabilities,start,end,sampleCount){let count=0;for(let i=0;i<probabilities.length;i++){if(probabilities[i]<.5)continue;const a=Math.max(start,i*FRAME),b=Math.min(end,sampleCount,(i+1)*FRAME);if(b>a)count+=b-a;}return count;}
export function chooseSustainedBoundary(probabilities,sampleCount){
 if(!validTimeline(probabilities,sampleCount))return null;
 let strongest=null;
 for(let i=0;i<probabilities.length;){if(probabilities[i]>=.2){i++;continue;}const first=i;while(i<probabilities.length&&probabilities[i]<.2)i++;const a=first*FRAME,b=Math.min(sampleCount,i*FRAME),length=b-a,cut=Math.floor((a+b)/2);
  if(length<.75*RATE||cut<PROBE||sampleCount-cut<PROBE||a<PROBE||sampleCount-b<PROBE)continue;
  if(voicedSamples(probabilities,0,cut,sampleCount)<5*RATE||voicedSamples(probabilities,cut,sampleCount,sampleCount)<5*RATE)continue;
  if(strongest&&length<=strongest.length)continue; // first wins exact tie
  strongest={length,cutSamples:cut,gapStartSamples:a,gapEndSamples:b,leftProbe:{start:a-PROBE,end:a},rightProbe:{start:b,end:b+PROBE},left:{start:0,end:Math.min(sampleCount,cut+OVERLAP)},right:{start:Math.max(0,cut-OVERLAP),end:sampleCount}};
 }
 return strongest;
}
function wellFormed(text){if(typeof text!=='string'||!text.trim()||!plain(text)||text.includes('\ufffd'))return false;for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);if(c>=0xd800&&c<=0xdbff){const next=text.charCodeAt(++i);if(!(next>=0xdc00&&next<=0xdfff))return false;}else if(c>=0xdc00&&c<=0xdfff)return false;}return true;}
function repeatedTrigramRatio(text){const words=String(text||'').normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)||[];if(words.length<6)return 0;const known=new Set();let repeat=0;for(let i=0;i+2<words.length;i++){const key=words.slice(i,i+3).join(' ');if(known.has(key))repeat++;known.add(key);}return repeat/(words.length-2);}
function strictSegments(rows,duration){if(!Array.isArray(rows)||!rows.length)return null;const result=[];for(const row of rows){if(!row||!wellFormed(row.text)||typeof row.start!=='number'||typeof row.end!=='number'||!Number.isFinite(row.start)||!Number.isFinite(row.end)||row.start<0||row.end<=row.start||row.end>duration+1e-6)return null;result.push({...row,start:row.start,end:Math.min(row.end,duration)});}return result;}
function coverage(probabilities,sampleCount,segments,start=0,end=sampleCount){let total=0,covered=0;for(let i=0;i<probabilities.length;i++){if(probabilities[i]<.5)continue;const a=i*FRAME,b=Math.min(sampleCount,(i+1)*FRAME),center=(a+b)/2;if(center<start||center>=end)continue;total++;const t=center/RATE;if((segments||[]).some(r=>typeof r.start==='number'&&typeof r.end==='number'&&Number.isFinite(r.start)&&Number.isFinite(r.end)&&t>=r.start-.04&&t<=r.end+.04))covered++;}return total?covered/total:0;}
function actualProbe(value){return value&&lang(value.languageCode)&&finiteProbability(value.languageConfidence)&&value.languageConfidence>=.80;}
function actualSide(value,expected,duration){if(!value||value.languageCode!==expected||!finiteProbability(value.languageConfidence)||value.languageConfidence<.85||!finiteProbability(value.meanTokenPosterior)||value.meanTokenPosterior<.60||!finiteProbability(value.noSpeechProbability)||value.noSpeechProbability>.55)return null;const rows=strictSegments(value.segments,duration);if(!rows||repeatedTrigramRatio(rows.map(r=>r.text).join(' '))>.25)return null;return rows;}
function aligned(rows,part,side){return rows.map(r=>({...r,start:r.start+part.start/RATE,end:r.end+part.start/RATE,languageCode:side.languageCode,languageConfidence:side.languageConfidence,languageUncertain:false}));}
export function mergeSustainedSegments(a,b){const all=[...a,...b].sort((x,y)=>x.start-y.start||x.end-y.end);const out=[];for(const next of all){if(out.some(old=>old.start<next.end&&next.start<old.end&&plain(old.text)===plain(next.text)))continue;out.push(next);}return out;}
export async function applySustainedSwitch({samples,probabilities,whole,probe,decode,qualityAvailable=false,check=()=>{}}={}){
 const baseline=Array.isArray(whole?.segments)?whole.segments:[];
 const fallback=reason=>({accepted:false,segments:baseline,reason});
 const guard=async()=>{if(await check()===false)throw Error('Sustained switch authorization changed');};
 await guard();if(!(samples instanceof Float32Array)||!validTimeline(probabilities,samples.length))return fallback('invalid-timeline');
 // Missing token posterior (e.g. Transformers.js3.7.2 generation) cannot be
 // repaired with guessed values. Avoid expensive probes when a side can
 // never satisfy the quality contract.
 if(qualityAvailable!==true||typeof probe!=='function'||typeof decode!=='function')return fallback('quality-metadata-unavailable');
 const c=chooseSustainedBoundary(probabilities,samples.length);if(!c)return fallback('no-qualified-gap');
 const slice=part=>samples.subarray(part.start,part.end);
 try{
  const lp=await probe(slice(c.leftProbe));await guard();if(!actualProbe(lp))return fallback('left-probe-unqualified');
  const rp=await probe(slice(c.rightProbe));await guard();if(!actualProbe(rp)||rp.languageCode===lp.languageCode)return fallback('right-probe-unqualified-or-same-language');
  const left=await decode(slice(c.left));await guard();const lr=actualSide(left,lp.languageCode,(c.left.end-c.left.start)/RATE);if(!lr)return fallback('left-side-unqualified');
  const right=await decode(slice(c.right));await guard();const rr=actualSide(right,rp.languageCode,(c.right.end-c.right.start)/RATE);if(!rr||left.languageCode===right.languageCode)return fallback('right-side-unqualified');
  const la=aligned(lr,c.left,left),ra=aligned(rr,c.right,right),lc=coverage(probabilities,samples.length,la,0,c.cutSamples),rc=coverage(probabilities,samples.length,ra,c.cutSamples,samples.length);
  if(lc<.80||rc<.80)return fallback('side-voiced-coverage-loss');
  const merged=mergeSustainedSegments(la,ra),wholeCoverage=coverage(probabilities,samples.length,baseline),mergedCoverage=coverage(probabilities,samples.length,merged);
  if(mergedCoverage<Math.max(.80,wholeCoverage-.02))return fallback('merged-voiced-coverage-loss');
  return {accepted:true,segments:merged,reason:'qualified-sustained-switch',diagnostics:{cutSamples:c.cutSamples,leftLanguage:lp.languageCode,rightLanguage:rp.languageCode,leftProbePosterior:lp.languageConfidence,rightProbePosterior:rp.languageConfidence,leftPosterior:left.languageConfidence,rightPosterior:right.languageConfidence,leftCoverage:lc,rightCoverage:rc,mergedCoverage,wholeCoverage}};
 }catch(error){await guard();return fallback('probe-or-side-inference-failed');}
}
