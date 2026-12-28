// What stands in a notebook beside its paper: the name with the contents below it, meetings, tasks and times.
// For a PDF they are drawn as on the screen, in rows, so that a long transcript can go on over several pages.
// All measures are the screen's, for a page 885 wide; the pen scales them to the paper.
import {latestSummary,speakerOf} from './meeting-details.js';
import {sectionSearchStrings} from './section-model.js';
import {SPEAKERS} from './meeting-speakers.js';
import {MEETING_INFO,meetingInfo,meetingFields} from './meeting-header.js';
import {clock} from './meeting-compose.js';
export const WIDE=885,PAPER='#fffdf8';
const LEFT=55,CARD=775,PAD=22,IN=LEFT+PAD+1,INNER=CARD-2*PAD-2;
const INK='#1c1e2a',MUTED='#5d5e68',ACCENT='#4d418d',DEEP='#3e3475',TINT='#efeaf6',EDGE='#c8c1dd',WARM='#faecde',WARM_INK='#7e4220',RULE='#dad4e8';
const clean=v=>typeof v==='string'?v:String(v??''),values=(s,k)=>Object.values(s.records?.[k]||{}),finite=n=>Number.isFinite(n)?n:0;
const hms=ms=>{const s=Math.max(0,Math.floor(finite(Number(ms))/1000));return [Math.floor(s/3600),String(Math.floor(s%3600/60)).padStart(2,'0'),String(s%60).padStart(2,'0')].join(':');};
/** Everything a block prints, without how it looks. */
export function blockContent(section,now=Date.now()){
 const records=section.records||{},ended=values(section,'meetingSessions').filter(s=>!['starting','recording','paused'].includes(s.state)&&(s.elapsedMs>0||s.audioOmitted||values(section,'meetingText').some(t=>t.recordingId===s.recordingId))).sort((a,b)=>finite(a.startedAt)-finite(b.startedAt));
 const offset=new Map();let length=0;for(const s of ended){offset.set(s.recordingId,length);length+=finite(s.elapsedMs);}
 const summary=latestSummary(records),list=k=>(summary?.[k]||[]).map(r=>clean(r?.text).trim()).filter(Boolean),started=ended.find(s=>s.startedAt>0)?.startedAt;
 const words=values(section,'meetingText').filter(t=>clean(t.text).trim()).map(t=>({at:finite(offset.get(t.recordingId))+finite(t.startMs),index:finite(t.index),who:clean(speakerOf(t,records).name),text:clean(t.text)})).sort((a,b)=>a.at-b.at||a.index-b.index);
 const tasks=values(section,'tasks').sort((a,b)=>finite(a.order)-finite(b.order)).map(t=>({done:!!(t.complete||t.completed),text:clean(t.title),more:[t.assignee,t.dueDate,t.notes].map(clean).filter(Boolean).join(' · ')}));
 let total=0;const times=values(section,'timeEntries').sort((a,b)=>finite(a.createdAt)-finite(b.createdAt)).map(t=>{const ms=finite(Number(t.elapsedMs))+(t.status==='running'&&Number.isFinite(t.segmentStartedAt)?Math.max(0,now-t.segmentStartedAt):0);total+=ms;return {text:clean(t.title),time:hms(ms),more:[t.recordDate,t.notes].map(clean).filter(Boolean).join(' · ')};});
 // What a later version may keep here is printed as plain lines rather than left out in silence.
 const known=new Set(['tasks','timeEntries','meetingSessions','meetingTranscript','meetingText','meetingSummary','meetingChunks','meetingInk','meetingSettings','meetingAudioDeletion','meetingTranscriptState','blockLayout',MEETING_INFO,SPEAKERS]);
 const more=Object.entries(records).filter(([k,r])=>!known.has(k)&&Object.keys(r||{}).length).flatMap(([k,r])=>sectionSearchStrings({title:'',records:{[k]:r}})).filter(Boolean);
 return {meeting:section.type==='meeting'||!!(words.length||summary||ended.length),name:clean(section.title),...meetingInfo(records),fields:meetingFields(records),when:started?new Date(started).toLocaleString([],{dateStyle:'medium',timeStyle:'short'})+' · '+clock(length):length?clock(length):'',partial:!!summary?.partialAudio,
  keyPoints:list('keyPoints'),actions:list('actions'),questions:list('questions'),words,tasks,times,total:times.length?hms(total):'',more};
}
/** The same as plain lines. */
export function blockLines(section,now=Date.now()){
 const c=blockContent(section,now),out=[],put=(head,rows)=>{if(rows.length)out.push(head,...rows);};if(c.title)out.push('Title: '+c.title);if(c.participants)out.push('Participants: '+c.participants);if(c.when)out.push(c.when);
 put('Key points',c.keyPoints);put('Action items',c.actions);put('Open questions',c.questions);put('Transcript',c.words.map(w=>'['+clock(w.at)+'] '+(w.who?w.who+': ':'')+w.text));
 put('Tasks',c.tasks.map(t=>(t.done?'[x] ':'[ ] ')+[t.text,t.more].filter(Boolean).join(' · ')));put('Time entries',c.times.map(t=>t.time+' '+[t.text,t.more].filter(Boolean).join(' · ')));if(c.total)out.push('Total: '+c.total);return out.concat(c.more);
}
/** Breaks text into lines that fit; a word longer than a line is broken inside. */
export function wrap(text,fits){
 const lines=[];for(const paragraph of clean(text).split(/\r?\n/)){let row='';for(const word of paragraph.split(/\s+/)){const next=row?row+' '+word:word;if(fits(next)){row=next;continue;}if(row){lines.push(row);row='';}for(const c of word){if(row&&!fits(row+c)){lines.push(row);row='';}row+=c;}}lines.push(row);}return lines;
}
// A row: h; draw(pen,top); panels it stands on, outermost first; keep: never the last on a page; space: dropped at the top of one.
const wrapped=(pen,text,size,bold,width)=>wrap(text,s=>pen.width(s,size,bold)<=width);
/** The notebook's name, and its contents where the screen lists them: [{number,level,text,when}]. */
export function titleRows(pen,name,contents=[]){
 const width=WIDE-2*LEFT,rows=[{h:30}];for(const line of wrapped(pen,name,38,true,width))rows.push({h:50,draw:(p,y)=>p.text(line,LEFT,y+38,38,{bold:true})});
 if(contents.length){rows.push({h:53,keep:true,draw:(p,y)=>p.text('Contents',LEFT,y+40,22,{bold:true})});
  for(const c of contents){const deep=Math.min(3,c.level),size=[16,15,14.5][deep-1],at=LEFT+[0,33,72][deep-1],text=at+[35,42,42][deep-1],lines=wrapped(pen,c.text,size,deep<3,WIDE-LEFT-text);
   for(const [i,line] of lines.entries())rows.push({h:i?21:31,keep:!!c.when,draw:(p,y)=>{if(!i)p.text(c.number,at,y+20,size,{color:MUTED});p.text(line,text,y+(i?15:20),size,{bold:deep<3});}});
   if(c.when)rows.push({h:18,draw:(p,y)=>p.text(c.when,text,y+11,13,{color:MUTED})});}
 }
 rows.push({h:22});return rows;
}
function headRow(pen,c,card){
 const at=IN+110,width=INNER-110,field=(key,size,line)=>{const ink=c.fields[key].ink,lines=wrapped(pen,c.fields[key].text,size,true,width-28).filter(Boolean);return {ink,lines,size,line,h:Math.max(44,lines.length*line+18)};};
 const name=wrapped(pen,c.name,16,true,INNER-45),fields=[['Title',field('title',20,26)],['Participants',field('participants',18,24)]],top=Math.max(34,name.length*22),h=17+top+12+fields.reduce((n,[,f])=>n+f.h+8,0)+6;
 return {h,panels:[card],keep:true,draw:(p,y)=>{
  p.head(LEFT,y,CARD,h,20);p.mark(IN,y+17,34);for(const [i,line] of name.entries())p.text(line,IN+45,y+17+top/2-name.length*11+17+i*22,16,{bold:true,color:DEEP});let t=y+17+top+12;
  for(const [label,f] of fields){p.text(label,IN,t+f.h/2+5,14,{bold:true});p.box(at,t,width,f.h,11,{fill:'#ffffff',opacity:.78,stroke:EDGE});for(const [i,line] of f.lines.entries())p.text(line,at+14,t+(f.h-f.lines.length*f.line)/2+f.line*.72+i*f.line,f.size,{bold:true});for(const s of f.ink)p.ink(s,at,t,width,width/14);t+=f.h+8;}
 }};
}
/** Lists beside each other, as tall as the longest. */
function listRows(pen,card,lists){
 const gap=10,w=(INNER-gap*(lists.length-1))/lists.length,columns=lists.map(({head,rows,fill,stroke,color,dot,id},n)=>{const x=IN+n*(w+gap),lines=rows.flatMap(t=>wrapped(pen,t,15,false,w-54).map((line,i)=>({line,first:!i})));return {x,head,color,dot,lines,panel:{id:card.id+id,x,w,r:13,fill,stroke}};});
 const panels=[card,...columns.map(c=>c.panel)],most=Math.max(...columns.map(c=>c.lines.length)),rows=[{h:36,panels,keep:true,draw:(p,y)=>{for(const c of columns)p.text(c.head,c.x+16,y+27,15,{bold:true,color:c.color});}}];
 // The last line keeps the foot of its box with it.
 for(let i=0;i<most;i++)rows.push({h:25,panels,keep:i===most-1,draw:(p,y)=>{for(const c of columns){const l=c.lines[i];if(!l)continue;if(l.first)p.dot(c.x+22,y+12.5,2.6,c.dot);p.text(l.line,c.x+36,y+18,15);}}});
 rows.push({h:12,panels},{h:gap,panels:[card],space:true});return rows;
}
const headed=(card,text)=>({h:52,panels:[card],keep:true,draw:(p,y)=>{p.line(IN,y+.5,IN+INNER,y+.5,1,RULE);p.text(text,IN,y+34,17,{bold:true});}});
/** A meeting, or a list of tasks or times, as a card. */
export function blockRows(pen,section,now){
 const c=blockContent(section,now),card={id:'card-'+section.id,x:LEFT,w:CARD,r:c.meeting?20:12,fill:'#ffffff',stroke:EDGE},on=[card],rows=[{h:20,space:true}],gap=h=>rows.push({h,panels:on,space:true}),plain=(text,size=15,x=IN,color=INK,bold=false,line=23)=>{for(const l of wrapped(pen,text,size,bold,IN+INNER-x))rows.push({h:line,panels:on,draw:(p,y)=>p.text(l,x,y+line*.72,size,{color,bold})});};
 if(c.meeting)rows.push(headRow(pen,c,card));else{gap(14);plain(c.name,17,IN,DEEP,true,28);rows.at(-1).keep=true;}
 gap(16);if(c.when){rows.push({h:46,panels:[card,{id:card.id+'when',x:IN,w:INNER,r:16,fill:TINT}],draw:(p,y)=>p.text(c.when,IN+21,y+28,15)});gap(12);}
 const lists=[c.keyPoints.length&&{id:'k',head:'Key points',rows:c.keyPoints,fill:TINT,color:DEEP,dot:ACCENT}].filter(Boolean),pair=[c.actions.length&&{id:'a',head:'Action items',rows:c.actions,fill:WARM,color:WARM_INK,dot:WARM_INK},c.questions.length&&{id:'q',head:'Open questions',rows:c.questions,fill:'#ffffff',stroke:EDGE,color:DEEP,dot:ACCENT}].filter(Boolean);
 if(lists.length||pair.length){rows.push(headed(card,'Summary'));if(c.partial){plain('Part of this recording is missing.',15,IN,MUTED);gap(4);}if(lists.length)rows.push(...listRows(pen,card,lists));if(pair.length)rows.push(...listRows(pen,card,pair));gap(6);}
 if(c.words.length){rows.push(headed(card,'Transcript'));const x=IN+64;
  for(const [n,w] of c.words.entries()){const lines=wrapped(pen,w.text,15,false,INNER-64),time=(p,y)=>{if(n)p.line(IN,y+.5,IN+INNER,y+.5,1,'#e4e0ee');p.box(IN,y+6,52,22,11,{fill:TINT});const t=clock(w.at);p.text(t,IN+26-p.width(t,12.5,true)/2,y+21.5,12.5,{bold:true,color:DEEP});};
   if(w.who)rows.push({h:30,panels:on,keep:true,draw:(p,y)=>{time(p,y);p.text(w.who,x,y+21.5,13,{bold:true,color:DEEP});}});
   for(const [i,l] of lines.entries()){const first=!i&&!w.who;rows.push({h:first?30:23,panels:on,draw:(p,y)=>{if(first)time(p,y);p.text(l,x,y+(first?22:16.5),15);}});}
   rows.push({h:7,panels:on,space:true});}
 }
 for(const t of c.tasks){const lines=wrapped(pen,t.text,15,false,INNER-28);for(const [i,l] of lines.entries())rows.push({h:25,panels:on,draw:(p,y)=>{if(!i)p.check(IN,y+4,16,t.done);p.text(l,IN+28,y+17.5,15);}});if(t.more)plain(t.more,13,IN+28,MUTED,false,20);gap(4);}
 for(const t of c.times){const lines=wrapped(pen,t.text,15,false,INNER-90);for(const [i,l] of lines.entries())rows.push({h:25,panels:on,draw:(p,y)=>{if(!i)p.text(t.time,IN,y+17.5,15,{bold:true,color:DEEP});p.text(l,IN+90,y+17.5,15);}});if(t.more)plain(t.more,13,IN+90,MUTED,false,20);gap(4);}
 if(c.total)plain('Total '+c.total,15,IN,DEEP,true,26);for(const m of c.more)plain(m);
 // The foot of the card stays with its last line.
 for(let i=rows.findLastIndex(r=>r.draw);i<rows.length;i++)rows[i].keep=true;rows.push({h:16,panels:on},{h:20,space:true});return rows;
}
