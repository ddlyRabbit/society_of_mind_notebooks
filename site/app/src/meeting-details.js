// Per-meeting display names. A provisional number from an acoustic tracker
// belongs to just that recording. Never link voices across recordings.
import {legacySpeakerLabel,resolvedSpeaker,rosterEntries} from './meeting-speakers.js';

export const fields=[['Key points','keyPoints','None.'],['Action items','actions','No action items.'],['Open questions','questions','No open questions.']];
export function latestSummary(records){
 return Object.values(records?.meetingSummary||{}).filter(s=>s.schema>=2).sort((a,b)=>(b.generatedAt||0)-(a.generatedAt||0))[0];
}
export function attribution(block,records){
 if(block.speakerId||legacySpeakerLabel(block)||block.speakerEdited)return block;
 // Earlier versions saved the label on the raw segment only. A mixed
 // paragraph must not be credited to just the first person in it.
 const match=Object.values(records.meetingTranscript||{}).filter(s=>s.recordingId===block.recordingId&&s.startMs<block.endMs&&s.endMs>block.startMs);
 return match.length&&match.every(s=>s.speakerId===match[0].speakerId&&legacySpeakerLabel(s)===legacySpeakerLabel(match[0]))?match[0]:block;
}
export function speakerOf(block,records){
 const src=attribution(block,records),raw=legacySpeakerLabel(src);
 const alias=raw?JSON.stringify([src.speakerSuggested||/^speaker \d+$/i.test(raw)?block.recordingId:'',raw]):null;
 const id=src.speakerId||(alias&&rosterEntries(records).find(r=>r.alias===alias)?.id);
 const name=id?resolvedSpeaker({speakerId:id},records):raw;
 return {id,alias,name:name&&name!=='Unknown speaker'?name:'',suggested:!!src.speakerSuggested&&!id};
}
export function labelledText(block,records){
 const {name}=speakerOf(block,records);
 return (name?name+': ':'')+block.text;
}
// A short extractive heading also works on devices that can only paste notes.
// A name mentioned as the owner of an action does not prove attendance.
export function suggestions(notes,lines){
 const text=fields.flatMap(([,k])=>notes[k]||[]).map(p=>p.text).find(Boolean)||'';
 const sentence=text.split(/[.!?。！？।](?:\s|$)/u)[0].replace(/^(?:we (?:discussed|reviewed)|the team discussed)\s+/i,'').trim();
 const title=sentence.length<=70?sentence:sentence.slice(0,68).replace(/\s+\S*$/,'')+'…';
 const participants=new Set();
 for(const {text} of lines){
  for(const m of text.matchAll(/(?:^|[.!?]\s+)(?:[Hh](?:i|ello)[, ]+)?(?:[Mm]y name is|I am|I['’]m)\s+(\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+)?)(?=[,!.?]|\s+(?:from|here|and I\b)|$)/gu)){
   if(!/^(?:The|Ready|Here|Sorry|Happy|Sure|Good|Fine|Okay|OK|Available|Not|Going|Done|Back|In|On)\b/i.test(m[1]))participants.add(m[1]);
  }
 }
 return {title:title.replace(/^./u,c=>c.toLocaleUpperCase()),participants:[...participants].slice(0,24)};
}
/** Two lists of names as one: "Mira" and "Mira Shah" are the same person. */
export function joinNames(...lists){
 const out=[];
 for(const name of lists.flat().map(n=>String(n||'').trim()).filter(Boolean)){
  const same=out.findIndex(o=>{const [a,b]=[o,name].map(x=>x.toLocaleLowerCase());return a===b||a.startsWith(b+' ')||b.startsWith(a+' ');});
  if(same<0)out.push(name);else if(name.length>out[same].length)out[same]=name;
 }
 return out.slice(0,24);
}
/** What the model or a pasted summary says, and the plain reading where it says nothing. */
export function betterSuggestions(found,plain){
 return {title:found?.title||plain.title,participants:joinNames(plain.participants||[],found?.participants||[])};
}
export function suggestedFields(records){
 const latest=latestSummary(records);
 if(!latest)return {};
 const hint=latest.suggestions||{};
 const names=new Set(hint.participants||[]);
 for(const row of rosterEntries(records))if(!/^speaker \d+$/i.test(row.speakerName))names.add(row.speakerName);
 for(const b of Object.values(records.meetingText||{})){
  const label=legacySpeakerLabel(b);
  if(label&&!b.speakerSuggested&&!/^speaker \d+$/i.test(label))names.add(speakerOf(b,records).name);
 }
 return {title:hint.title,participants:[...names].filter(Boolean).join(', ').slice(0,300)};
}
// Keep a manually curated section intact across Resume. Only the untouched
// sections are replaced by the combined summary of the recording sessions.
export function retainEdits(next,prior){
 if(!prior?.edited&&!prior?.pasted)return next;
 const keys=prior.editedParts||fields.map(([,k])=>k);
 return {...next,edited:true,editedParts:keys,...Object.fromEntries(keys.map(k=>[k,prior[k]||[]]))};
}
