// Meeting metadata is private notebook metadata. Audio bytes never enter records.
export const RECORDINGS='meetingSessions', CHUNKS='meetingChunks', TRANSCRIPT='meetingTranscript', SUMMARY='meetingSummary', INK='meetingInk', SETTINGS='meetingSettings', TRANSCRIPT_STATE='meetingTranscriptState', DELETED='meetingAudioDeletion';
// Stopped by the person. The state is one that every version knows: no notes, and Create notes makes them after all.
export const NOTES_STOPPED='You stopped these notes.';
export const withoutNotes=(s,origin='')=>({...s,processing:{pack:'',language:'auto',includeNotes:true,origin,...s.processing,state:'failed',reason:NOTES_STOPPED}});
export const CHUNK_MS=15000, MAX_CHUNK_BYTES=2*1024*1024, MAX_RECORD_MS=8*60*60*1000, MAX_SEGMENTS=4000;
export const AUDIO_MIMES=['audio/mp4','audio/webm','audio/ogg','audio/wav'];
export const AUDIO_SOURCES=['microphone','remote','eligible-app-playback','imported-recording'];
export function audioSource(value){if(value==null)return 'microphone';if(!AUDIO_SOURCES.includes(value))throw Error('Unsupported audio source');return value;}
const SAFE_ID=/^[\w-]{1,90}$/;
export function validId(id){if(typeof id!=='string'||!SAFE_ID.test(id))throw Error('Invalid recording identity');return id;}
export function integer(n,min=0,max=Number.MAX_SAFE_INTEGER){if(!Number.isSafeInteger(n)||n<min||n>max)throw Error('Invalid recording timing or size');return n;}
export function normalizeText(value,max=800){return String(value??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').trim().slice(0,max);}
export function audioMime(value){const mime=String(value).split(';')[0].toLowerCase();if(!AUDIO_MIMES.includes(mime))throw Error('Unsupported audio format');return mime;}
export async function sha256(bytes){const raw=bytes instanceof Blob?await bytes.arrayBuffer():bytes;return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),v=>v.toString(16).padStart(2,'0')).join('');}
export function scopeIdentity({docId,sectionId,binding}){return [validId(docId),validId(sectionId),binding?.provider??'local',String(binding?.accountId??'device-only')];}
export async function scopeHash(authority){return sha256(new TextEncoder().encode(JSON.stringify(scopeIdentity(authority))));}
export function scopeKey(scope,id){if(!/^[a-f0-9]{64}$/.test(scope))throw Error('Invalid private audio scope');return scope+'/'+validId(id);}
export function chunkRecord(rec){if(!/^[a-f0-9]{64}$/.test(rec.sha256))throw Error('Invalid audio digest');return {recordingId:validId(rec.recordingId),index:integer(rec.index,0,4095),startMs:integer(rec.startMs,0,MAX_RECORD_MS),durationMs:integer(rec.durationMs,1,300000),mime:audioMime(rec.mime),source:audioSource(rec.source),size:integer(rec.size,1,MAX_CHUNK_BYTES),sha256:rec.sha256};}
export function chunkId(id,i){return validId(validId(id)+'-'+integer(i,0,4095));}
export function timelineGap(chunks,activeEndMs=0){const ordered=[...chunks].sort((a,b)=>a.startMs-b.startMs||a.index-b.index), gaps=[];let end=0;for(const c of ordered){if(c.startMs>end+120)gaps.push({fromMs:end,toMs:c.startMs});end=Math.max(end,c.startMs+c.durationMs);}if(activeEndMs>end+120)gaps.push({fromMs:end,toMs:activeEndMs});return gaps;}
export function transcriptSegment(x){return {recordingId:validId(x.recordingId),chunkIndex:integer(x.chunkIndex,0,4095),source:audioSource(x.source),startMs:integer(x.startMs,0,MAX_RECORD_MS),endMs:integer(x.endMs,x.startMs,MAX_RECORD_MS+60000),speaker:normalizeText(x.speaker,40)||'Unknown speaker',...(x.speakerId?{speakerId:validId(x.speakerId)}:{}),speakerSuggested:!!x.speakerSuggested,overlapUncertain:!!x.overlapUncertain,languageUncertain:!!x.languageUncertain,...(/^[a-z]{2,3}$/.test(x.languageCode||'')?{languageCode:x.languageCode}:{}),...(Number.isFinite(x.languageConfidence)&&x.languageConfidence>=0&&x.languageConfidence<=1?{languageConfidence:x.languageConfidence}:{}),text:normalizeText(x.text,1400),engine:normalizeText(x.engine,40)||'manual'};}
export function sortedRecords(records,col,id){return Object.entries(records?.[col]||{}).filter(([,r])=>r.recordingId===id).map(([key,r])=>({...r,id:key})).sort((a,b)=>(a.startMs??a.index??0)-(b.startMs??b.index??0));}
const echoText=text=>String(text??'').normalize('NFKC').toLocaleLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'');
export function matchingDigitalEcho(existing,candidate){
 const source=audioSource(candidate.source),remote=s=>s==='remote'||s==='eligible-app-playback',normalized=echoText(candidate.text);
 // Never collapse short reactions or unrelated imported/legacy recordings.
 // Preserve both raw source tracks; only avoid a second automatically
 // generated copy of a long identical passage with overlapping timing.
 if(normalized.length<20||!(source==='microphone'||remote(source)))return null;
 for(const prior of existing||[]){if(prior.engine==='manual')continue;const old=audioSource(prior.source);if(!((source==='microphone'&&remote(old))||(remote(source)&&old==='microphone')))continue;
  const duration=Math.min(candidate.endMs-candidate.startMs,prior.endMs-prior.startMs);if(duration<=0)continue;
  const overlap=Math.min(candidate.endMs+200,prior.endMs+200)-Math.max(candidate.startMs-200,prior.startMs-200);
  if(overlap>=duration*.65&&echoText(prior.text)===normalized)return prior.id;
 }
 return null;
}
const decisionRe=/\b(decid(?:e|ed)|agreed|approved|resolved|concluded|will proceed|go ahead|selected)\b/i;
const actionRe=/\b(action item|follow up|to do|will\s+(?:send|prepare|review|check|share|schedule|update|finish|deliver|draft|contact|complete)|needs? to|assigned|please\s+(?:send|prepare|review|check|share|schedule|update|finish|deliver|draft|contact|complete))\b/i;
const deadlineRe=/\b(?:by|on|before|due)\s+(?:\d{4}-\d{2}-\d{2}|(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)|(?:tomorrow|today|next week)|(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:,?\s+\d{4})?)/i;
const explicitOwnerRe=/^(?:([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\s+(?:will|needs? to|is assigned to)|(?:owner|assigned to):\s*([\p{L}][\p{L} .'-]{0,40}))/u;
function evidence(seg){return {id:validId(seg.id),startMs:integer(seg.startMs,0,MAX_RECORD_MS),quote:normalizeText(seg.text,360),audioSource:audioSource(seg.source)};}
function extractOwner(text){const m=explicitOwnerRe.exec(text);if(!m)return 'Unknown';const value=normalizeText(m[1]||m[2],50);if(m[1]&&/^(?:I|We|You|They|He|She|It|Someone|Anyone|Everyone|Nobody|The|Team|Our|My)\b/i.test(value))return 'Unknown';return value||'Unknown';}
function extractDeadline(text){const m=deadlineRe.exec(text)||/\b(?:tomorrow|today|next week|next month)\b/i.exec(text);return m?normalizeText(m[0],80):'Unknown';}
// Extractive, conservative: no invented narrative, assignment or inferred dates.
// Every item is verbatim, evidence points back to transcript time/segment.
const STOP_WORDS=new Set('a an and are as at be been but by can could did do for from had has have he her here him his i if in is it its just like may me might more most my no not of on one or our out said say she should so some than that the their them then there these they this those to too up us was we were what when where which who will with would you your um uh okay right'.split(' '));
const significantWords=text=>[...new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[]).filter(w=>!STOP_WORDS.has(w)))];
export function extractSummary(segments,{maxItems=16}={}){
 const unique=new Set(),candidates=[],decisions=[],actions=[],frequency=new Map();
 for(const seg of segments){const text=normalizeText(seg.text,1400);if(!text||unique.has(text.toLowerCase()))continue;unique.add(text.toLowerCase());const item=evidence(seg),words=significantWords(text);
  const uncertainDecision=/\b(?:no decision|not yet decided|haven['’]t decided|hasn['’]t decided|did not decide|didn['’]t decide|not agreed|nobody agreed|could decide|might decide|should decide|proposed|suggested)\b/i.test(text);
  const uncertainAction=/\b(?:nobody|no one)\s+(?:will|agreed|committed)|\b(?:may|might|could)\s+(?:send|prepare|review|check|share|schedule|update|finish|deliver|draft|contact|complete)/i.test(text);
  const decision=decisionRe.test(text)&&!uncertainDecision&&!seg.overlapUncertain&&!seg.languageUncertain,action=actionRe.test(text)&&!uncertainAction&&!seg.overlapUncertain&&!seg.languageUncertain;
  if(decision&&decisions.length<maxItems)decisions.push(item);
  if(action&&actions.length<maxItems)actions.push({...item,owner:extractOwner(text),deadline:extractDeadline(text)});
  if(words.length){for(const w of words)frequency.set(w,(frequency.get(w)||0)+1);candidates.push({item,words,decision,action,text});}
 }
 // Rank informative verbatim passages over the entire transcript, balancing
 // recurrent meeting topics and decision/action cues, with redundancy penalty.
 const overview=[],chosenWords=new Set(),chosenIds=new Set(),duration=candidates.reduce((m,c)=>Math.max(m,c.item.startMs),1),buckets=new Map();
 for(let k=0;k<Math.min(maxItems,candidates.length);k++){
  let best=null,bestScore=-Infinity;
  for(const c of candidates){if(chosenIds.has(c.item.id))continue;const uniqueWords=c.words.filter(w=>!chosenWords.has(w)).length;let topical=c.words.reduce((a,w)=>a+Math.log1p(frequency.get(w)||1),0)/Math.sqrt(c.words.length);const bucket=Math.min(5,Math.floor(6*c.item.startMs/duration));
   const score=topical+1.5*(uniqueWords/c.words.length)+(c.decision?1.5:0)+(c.action?1:0)-.8*(buckets.get(bucket)||0);
   if(score>bestScore){best={...c,bucket};bestScore=score;}
  }
  if(!best)break;overview.push(best.item);chosenIds.add(best.item.id);for(const w of best.words)chosenWords.add(w);buckets.set(best.bucket,(buckets.get(best.bucket)||0)+1);
 }
 overview.sort((a,b)=>a.startMs-b.startMs);
 return {schema:1,method:'local-extractive',generatedAt:Date.now(),overview,decisions,actions,transcriptUncertainty:segments.filter(s=>s.overlapUncertain||s.languageUncertain).length,limitations:'Extracted from transcript, not a verified meeting record. Review every item. Unknown means no explicit owner or deadline was identified.'};
}
// Summary sources remain distinct. A user's notes may disagree with a spoken
// statement, and an OCR draft is not a verified commitment. Never merge them
// into transcript decisions/actions or guess who authored a handwritten note.
export function summarizeMeetingSources(segments,noteEvidence={},{maxItems=16}={}){
 const transcript=extractSummary(segments,{maxItems}),items=Array.isArray(noteEvidence.items)?noteEvidence.items:[],sourceById=new Map(),noteSegments=[];let uncertain=Math.max(0,Math.min(10000,Number(noteEvidence.omittedUncertain)||0)),unprocessed=Math.max(0,Math.min(10000,Number(noteEvidence.omittedUnprocessed)||0));
 for(const [index,n] of items.slice(0,1000).entries()){
  if(!n||!['typed','handwritten'].includes(n.type)||typeof n.text!=='string')continue;
  if(n.type==='handwritten'&&!n.reviewed&&!n.acceptedCleanup&&(!Number.isFinite(n.confidence)||n.confidence<.75)){uncertain++;continue;}
  let pageId,id;try{pageId=validId(n.pageId);id=validId(n.id);}catch{unprocessed++;continue;}
  const text=normalizeText(n.text,1400);if(!text)continue;
  const key='note-source-'+index,start=Number.isSafeInteger(n.startMs)&&n.startMs>=0&&n.startMs<=MAX_RECORD_MS?n.startMs:null;
  sourceById.set(key,{source:n.type==='typed'?'typed-note':'handwritten-note',pageId,sourceId:id,startMs:start,reviewed:!!n.reviewed,acceptedCleanup:!!n.acceptedCleanup,...(Number.isFinite(n.confidence)&&n.confidence>=0&&n.confidence<=1?{confidence:n.confidence}:{})});
  noteSegments.push({id:key,startMs:start??0,text});
 }
 unprocessed+=Math.max(0,items.length-1000);
 const notes=extractSummary(noteSegments,{maxItems:Math.min(8,maxItems)});
 const restore=x=>{const {audioSource,...item}=x;return {...item,...sourceById.get(x.id),id:sourceById.get(x.id)?.sourceId||x.id};};
 return {...transcript,method:'local-extractive-with-notes',overview:transcript.overview.map(x=>({...x,source:'transcript'})),decisions:transcript.decisions.map(x=>({...x,source:'transcript'})),actions:transcript.actions.map(x=>({...x,source:'transcript'})),
  noteHighlights:notes.overview.map(restore),noteDecisions:notes.decisions.map(restore),noteActions:notes.actions.map(restore),
  noteCoverage:{included:noteSegments.length,omittedUncertain:uncertain,omittedUnprocessed:unprocessed},
  limitations:'Transcript and written notes are separate evidence sources; they may disagree. Written-note items are not verified spoken commitments. Review wording and source before relying on them. Unknown means no explicit owner or deadline was identified.'};
}
// Conservative local speaker similarity suggestion. Features are ephemeral; no voiceprint is retained.
// This is not speaker identity recognition and overlapping speech remains unknown.
function acousticFeature(samples,rate,start,end){
 let left=Math.max(0,Math.floor(start*rate)),right=Math.min(samples.length,Math.floor(end*rate));if(right-left<rate*.35)return null;
 const size=Math.round(rate*.03),step=Math.round(rate*.02),lags=[3,5,8,12,18,26,38,54,76,106].map(v=>Math.round(v*rate/16000)), features=[],pitches=[];
 for(let p=left;p+size<right;p+=step){let power=0,zc=0;for(let i=1;i<size;i++){const v=samples[p+i];power+=v*v;if(v*samples[p+i-1]<0)zc++;}const rms=Math.sqrt(power/size);if(rms<.012||zc/size>.32)continue;const vec=[];for(const lag of lags){let n=0,a=0,b=0;for(let i=lag;i<size;i++){const x=samples[p+i],y=samples[p+i-lag];n+=x*y;a+=x*x;b+=y*y;}vec.push(n/(Math.sqrt(a*b)||1));}
  let bestCorr=.5,best=0;for(let lag=Math.floor(rate/350);lag<=Math.min(Math.floor(rate/70),size*.65);lag+=2){let n=0,a=0,b=0;for(let i=lag;i<size;i++){const x=samples[p+i],y=samples[p+i-lag];n+=x*y;a+=x*x;b+=y*y;}let c=n/(Math.sqrt(a*b)||1);if(c>bestCorr){best=lag;bestCorr=c;}}
  if(best)pitches.push(rate/best);features.push(vec);
 }
 if(features.length<10||pitches.length<5)return null;const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
 return [...lags.map((_,i)=>median(features.map(f=>f[i]))),Math.log2(median(pitches)/150)];
}
function dist(a,b){return Math.sqrt(a.reduce((s,x,i)=>s+(x-b[i])**2*(i===a.length-1?1.4:1),0)/a.length);}
export function suggestSpeakers(samples,rate,segments,tracker={centers:[]}){
 const centers=tracker.centers;return segments.map(s=>{const f=acousticFeature(samples,rate,s.start,s.end);if(!f)return {...s,speaker:'Unknown speaker',speakerSuggested:false};
  let distances=centers.map((c,i)=>({i,d:dist(c.f,f)})).sort((a,b)=>a.d-b.d);let best=distances[0];
  if(best&&best.d<.21&&(distances.length===1||distances[1].d-best.d>.07)){const c=centers[best.i];c.n++;c.f=c.f.map((x,i)=>x+(f[i]-x)/c.n);return {...s,speaker:'Speaker '+(best.i+1),speakerSuggested:true};}
  if((!best||best.d>.36)&&centers.length<4){centers.push({f,n:1});return {...s,speaker:'Speaker '+centers.length,speakerSuggested:true};}
  return {...s,speaker:'Unknown speaker',speakerSuggested:false};
 });
}
