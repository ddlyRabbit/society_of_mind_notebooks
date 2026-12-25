// Local language-neutral utterance boundaries. No language model or network
// is used here; each resulting clip is independently transcribed with auto
// language detection. This improves inter-utterance changes but does not
// promise perfect within-sentence code-switching.
export function splitSpeechUtterances(samples,{sampleRate=16000,maxSeconds=12,minQuietSeconds=.48,padSeconds=.12,overlapSeconds=.28}={}){
 if(!(samples instanceof Float32Array)||!Number.isInteger(sampleRate)||sampleRate<8000||sampleRate>48000||!samples.length||samples.length>sampleRate*301)throw Error('Invalid bounded speech clip');
 const frame=Math.max(1,Math.round(sampleRate*.02)),powers=[];
 for(let i=0;i<samples.length;i+=frame){let power=0,n=0;for(let j=i;j<Math.min(i+frame,samples.length);j++){const v=samples[j];if(!Number.isFinite(v))throw Error('Invalid PCM speech sample');power+=v*v;n++;}powers.push(Math.sqrt(power/n));}
 const sorted=[...powers].sort((a,b)=>a-b),noise=sorted[Math.floor(sorted.length*.15)]??0,threshold=Math.max(.0035,Math.min(.018,noise*2.5));
 const quietFrames=Math.ceil(minQuietSeconds*sampleRate/frame),pad=Math.round(padSeconds*sampleRate),max=Math.floor(maxSeconds*sampleRate),overlap=Math.round(overlapSeconds*sampleRate);
 const voiced=[];let start=-1,last=-1;
 for(let i=0;i<powers.length;i++){if(powers[i]>=threshold){if(start<0)start=i;last=i;}else if(start>=0&&i-last>=quietFrames){voiced.push([start*frame,Math.min(samples.length,(last+1)*frame)]);start=-1;last=-1;}}
 if(start>=0)voiced.push([start*frame,Math.min(samples.length,(last+1)*frame)]);
 // A very quiet recording may still be real speech; preserve its input and
 // let recognizer silence logic decide rather than dropping it on a VAD guess.
 if(!voiced.length)voiced.push([0,samples.length]);
 const result=[];
 function add(a,b){if(b<=a)return;result.push({offsetSamples:a,samples:samples.subarray(a,b)});}
 for(const [a,b] of voiced){let left=Math.max(0,a-pad),right=Math.min(samples.length,b+pad);
  while(right-left>max){let cut=left+max,best=cut,bestPower=Infinity; // prefer quiet boundary near the limit
   const from=Math.max(left+Math.floor(max*.72),cut-Math.round(sampleRate*.6));
   for(let i=Math.floor(from/frame);i<Math.floor(cut/frame);i++){if(powers[i]<bestPower){bestPower=powers[i];best=i*frame;}}
   if(bestPower<threshold&&best>left+sampleRate*.5)cut=best;
   add(left,cut);left=Math.max(left+1,cut-overlap);
  }add(left,right);
 }
 return result;
}
const sameText=(a,b)=>String(a||'').normalize('NFKC').toLocaleLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'')===String(b||'').normalize('NFKC').toLocaleLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'');
export function mergeUtteranceSegments(existing,fresh,offsetSeconds=0,durationSeconds=Infinity){
 if(!Array.isArray(existing)||!Array.isArray(fresh)||!Number.isFinite(offsetSeconds)||offsetSeconds<0)throw Error('Invalid utterance timeline');
 const out=[...existing];
 for(const row of fresh){const text=String(row.text||'').trim(),start=Number(row.start),end=Number(row.end);if(!text||!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<start)continue;
  const next={...row,text,start:offsetSeconds+Math.min(durationSeconds,start),end:offsetSeconds+Math.min(durationSeconds,end)};
  if(next.end<=next.start)continue;
  const overlapping=out.filter(old=>next.start<old.end&&next.end>old.start);
  // Exact duplicated content in overlapped windows is suppressed only if the
  // timing actually overlaps; genuine repeated statements later are retained.
  if(overlapping.some(old=>sameText(old.text,next.text)))continue;
  if(overlapping.length){next.overlapUncertain=true;for(const old of overlapping){const i=out.indexOf(old);out[i]={...old,overlapUncertain:true};}}
  out.push(next);
 }
 return out.sort((a,b)=>a.start-b.start||a.end-b.end);
}
