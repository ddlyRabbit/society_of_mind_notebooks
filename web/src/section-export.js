// Additional structured section content is printed explicitly, not silently
// omitted from a notebook PDF. Original handwriting/pages are unchanged.
import {PDFDocument,StandardFonts,rgb} from '../vendor/pdf-lib.mjs';
import {sectionsFor,sectionSearchStrings} from './section-model.js';
import {resolvedSpeaker,speakerEvidenceLabel,rosterEntries,SPEAKERS} from './meeting-speakers.js';
import {abortIfNeeded} from './pdf-byte-source.js';
const clean=v=>typeof v==='string'?v:String(v??'');
const hh=ms=>{const sec=Math.max(0,Math.floor((Number(ms)||0)/1000));return [Math.floor(sec/3600),String(Math.floor(sec%3600/60)).padStart(2,'0'),String(sec%60).padStart(2,'0')].join(':');};
const values=(s,k)=>Object.values(s.records?.[k]||{});
function textOf(value){
 if(typeof value==='string')return value;
 if(Array.isArray(value))return value.map(textOf).filter(Boolean).join('\n');
 if(value&&typeof value==='object')return Object.entries(value).filter(([k])=>['title','text','summary','description','action','owner','assignee','deadline','dueDate','decision','question','status','speaker','speakerLabel','speakerName','notes','label','detail','items','transcript','actions','actionItems','decisions','openQuestions','questions','keyPoints','takeaways','summaryText','source','sources','quote','overview','limitations'].includes(k)).map(([k,v])=>[k,textOf(v)].filter(Boolean).join(': ')).join('\n');
 return clean(value);
}
export function structuredSectionLines(section,now=Date.now()){
 const result=[],add=(label,value)=>{if(value!==undefined&&value!==null&&value!=='')result.push(label?label+': '+value:String(value));};
 const tasks=values(section,'tasks').sort((a,b)=>(a.order||0)-(b.order||0));
 if(tasks.length){result.push('Tasks');for(const t of tasks){result.push((t.complete||t.completed?'[x] ':'[ ] ')+clean(t.title));add('Assignee',t.assignee);add('Due date',t.dueDate);add('Notes',t.notes);}}
 const time=values(section,'timeEntries').sort((a,b)=>(a.createdAt||0)-(b.createdAt||0));
 if(time.length){result.push('Time entries');let total=0;for(const t of time){const extra=t.status==='running'&&Number.isFinite(t.segmentStartedAt)?Math.max(0,now-t.segmentStartedAt):0,ms=(Number(t.elapsedMs)||0)+extra;total+=ms;
  result.push(clean(t.title)+' — '+hh(ms)+' ('+clean(t.status||'recorded')+')');add('Date',t.recordDate);add('Notes',t.notes);
 }result.push('Total recorded time: '+hh(total));}
 const sessions=Object.entries(section.records?.meetingSessions||{}),deleted=section.records?.meetingAudioDeletion||{};
 if(sessions.length){result.push('Recordings');for(const [i,[id,session]] of sessions.entries()){const removed=session.audioDeleted||deleted[id]||Object.values(deleted).some(r=>r?.recordingId===id);const label=clean(session.title||'Recording '+(i+1)),retention=removed?'deleted':session.audioOmitted?'omitted from archive':'not embedded in a PDF';result.push(label+' — '+hh(session.elapsedMs??session.durationMs)+' (audio '+retention+')');}}
 const transcript=values(section,'meetingTranscript').sort((a,b)=>(a.startMs||0)-(b.startMs||0));
 if(transcript.length){result.push('Transcript');for(const t of transcript)result.push('['+hh(t.startMs)+'] '+clean(resolvedSpeaker(t,section.records))+': '+clean(t.text));}
 const roster=rosterEntries(section.records);if(roster.length){result.push('Speakers');for(const r of roster)result.push(clean(r.speakerName));}
 const summaries=values(section,'meetingSummary');if(summaries.length){result.push('Summary and action items');for(const summary of summaries){if(summary.partialAudio)result.push('Partial recording: summary uses only available finalized audio and notes. Missing intervals are not reconstructed.');const text=textOf(summary)||textOf(summary?.result)||textOf(summary?.data);if(text)result.push(text);for(const field of ['overview','decisions','actions','questions'])for(const item of summary[field]||[]){const label=speakerEvidenceLabel(item,section.records,summary.recordingId);if(label)result.push('Spoken evidence ['+hh(item.startMs)+'] '+clean(label)+': '+clean(item.quote));}
  if(summary.noteCoverage){const c=summary.noteCoverage;result.push('Written notes evidence: '+(Number(c.included)||0)+' included; '+(Number(c.omittedUncertain)||0)+' uncertain; '+(Number(c.omittedUnprocessed)||0)+' unprocessed. Written notes may differ from the recording.');}
  for(const [label,key] of [['Written notes: highlights','noteHighlights'],['Written notes: possible decisions','noteDecisions'],['Written notes: possible actions','noteActions'],['Written notes: open questions','noteQuestions']]){const rows=summary[key]||[];if(!rows.length)continue;result.push(label);for(const item of rows){const source=item.source==='typed-note'?'Typed section note':item.reviewed?'Reviewed handwritten text':item.acceptedCleanup?'Previously accepted handwriting cleanup':'Handwritten section note (review OCR)';result.push(source+(Number.isFinite(item.startMs)?' ['+hh(item.startMs)+']':' (no recording timestamp)')+': '+clean(item.quote));if(key==='noteActions'){add('Possible owner',item.owner);add('Possible deadline',item.deadline);}}}
 }}
 const recognized=new Set(['tasks','timeEntries','meetingSessions','meetingTranscript','meetingSummary','meetingChunks','meetingInk','meetingSettings','meetingAudioDeletion','meetingTranscriptState',SPEAKERS]);
 for(const [key,records] of Object.entries(section.records||{}))if(!recognized.has(key)&&Object.keys(records).length){const strings=sectionSearchStrings({title:'',records:{[key]:records}}).filter(Boolean);if(strings.length)result.push(...strings);}
 return result;
}
const WIDTH=612,HEIGHT=792,MARGIN=42,LH=17,SIZE=11,MAX_PAGES=500;
function wraps(text,measure,max){
 let lines=[];
 for(const paragraph of String(text).split(/\r?\n/)){
  let row='';for(const token of paragraph.split(/\s+/)){
   const combined=row?row+' '+token:token;
   if(measure(combined)<=max){row=combined;continue;}
   if(row){lines.push(row);row='';}
   for(const c of token){if(row&&measure(row+c)>max){lines.push(row);row='';}row+=c;}
  }lines.push(row);
 }
 return lines;
}
async function rasterPage(pdf,lines,title){
 const canvas=document.createElement('canvas');canvas.width=WIDTH*2;canvas.height=HEIGHT*2;const c=canvas.getContext('2d');c.scale(2,2);c.fillStyle='#fff';c.fillRect(0,0,WIDTH,HEIGHT);c.fillStyle='#222';c.font='bold 15px system-ui,sans-serif';c.fillText(title,MARGIN,MARGIN+16);c.font=SIZE+'px system-ui,sans-serif';let y=MARGIN+42;for(const line of lines){c.fillText(line,MARGIN,y);y+=LH;}
 const blob=await new Promise((ok,no)=>canvas.toBlob(b=>b?ok(b):no(Error('Structured PDF text could not be rendered')),'image/png'));canvas.width=canvas.height=0;const image=await pdf.embedPng(new Uint8Array(await blob.arrayBuffer())),page=pdf.addPage([WIDTH,HEIGHT]);page.drawImage(image,{x:0,y:0,width:WIDTH,height:HEIGHT});
}
export async function appendStructuredSections(bytes,doc,selection,{signal,authorize=async()=>{}}={}){
 if(doc.type!=='notebook')return bytes;
 const selectedIds=new Set(selection.map(n=>doc.pages[n-1]?.id)),all=selection.length===doc.pages.length;
 const print=sectionsFor(doc).filter(s=>all||s.pageIds.some(id=>selectedIds.has(id))).map(section=>({section,lines:structuredSectionLines(section)})).filter(x=>x.lines.length);
 if(!print.length)return bytes;
 abortIfNeeded(signal);await authorize();
 const pdf=await PDFDocument.load(bytes,{updateMetadata:false}),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 let count=0;
 const c=typeof document==='undefined'?null:document.createElement('canvas').getContext('2d');if(c)c.font=SIZE+'px system-ui,sans-serif';
 const measure=s=>{try{return font.widthOfTextAtSize(s,SIZE);}catch{return c?c.measureText(s).width:s.length*SIZE;}};
 for(const {section,lines} of print){
  // Bound print work; no silent truncation. User can select fewer sections.
  const joined=lines.join('\n');if(joined.length>2_000_000)throw Error('Structured section too large for safe PDF export. Export the editable archive instead.');
  const wrapped=wraps(joined,measure,WIDTH-2*MARGIN),perPage=Math.floor((HEIGHT-2*MARGIN-50)/LH),title=section.title+' — structured notes';
  for(let i=0;i<wrapped.length;i+=perPage){
   if(++count>MAX_PAGES)throw Error('Structured notes exceed the PDF export limit. Select fewer pages or use editable archive.');
   abortIfNeeded(signal);await authorize();const part=wrapped.slice(i,i+perPage),header=title+(i?' (continued)':'');let vector=true;try{bold.encodeText(header);for(const line of part)font.encodeText(line);}catch{vector=false;}
   if(!vector){if(!c)throw Error('Unicode structured export unavailable in this environment');await rasterPage(pdf,part,header);}
   else{const page=pdf.addPage([WIDTH,HEIGHT]);page.drawText(header,{x:MARGIN,y:HEIGHT-MARGIN-15,size:15,font:bold,color:rgb(.1,.1,.1),maxWidth:WIDTH-2*MARGIN});let y=HEIGHT-MARGIN-42;for(const line of part){page.drawText(line,{x:MARGIN,y,size:SIZE,font,color:rgb(.13,.13,.13)});y-=LH;}}
  }
 }
 abortIfNeeded(signal);await authorize();return pdf.save();
}
