// The first notebooks someone gets: a workspace for how they work, and "Getting started" to try things in.
// Pure data and events, with nothing from the browser, because reMarkable makes the same notebooks from this file
// (remarkable/shared/reducers.mjs). Everything in them is ordinary: it can be edited, renamed, moved and deleted.
import {parseLine,stripInline} from './text-blocks.js';
import {sectionsFor} from './section-model.js';

export const WELCOME='Getting started';
const book=(title,paper,...headings)=>({title,paper,headings}),meeting=title=>({title,paper:'ruled',meeting:true});
// What stands under a heading: boxes to tick, or a table with its columns and its rows (how many, or their names).
const tasks=(label,ticks)=>({label,ticks}),table=(label,rows,...columns)=>({label,rows,columns}),room=(label,free=0)=>({label,free});
const DAYS=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'],PARTS=['Morning','Midday','Afternoon','Evening'];
// One page for each day: what must happen, the day itself from morning to evening, and what is left of it.
const week=(days,paper,...day)=>({title:'This week',paper,days:DAYS.slice(0,days),day}),DAY='Day to day';
// Folders are what someone remembers their work by. Day to day comes first: it is opened every morning.
export const PERSONAS=[
 {id:'student',name:'Student',line:'Classes, homework and exams',loose:[book('Quick notes','ruled')],folders:[
  [DAY,week(7,'ruled',tasks('To hand in',2),table('My day',PARTS,'Class','What to bring'),tasks('Study tonight',3),room('Ask next time')),book('Week plan','dot',tasks('Due this week',4),'Exams coming up','Next week')],
  ['My first course',book('Lecture notes','ruled','Topic','Key concepts','Questions'),book('Homework','grid','Problem','Approach','Solution'),book('Revision','ruled',tasks('Know well',3),tasks('Go over again',3))],
  ['Exams',book('Dates and deadlines','ruled',table('Coming up',8,'Date','Subject','What')),book('Practice','grid','Question','My answer','What I missed')]]},
 {id:'researcher',name:'Researcher',line:'Problems, papers and experiments',loose:[book('Ideas & questions','dot')],folders:[
  [DAY,week(5,'ruled',tasks('One thing to move forward',1),table('My day',PARTS,'Working on','Check or result'),tasks('To read',2),room('What I saw today')),book('Weekly review','ruled','Moved forward','Stuck',tasks('Next week',3))],
  ['My research project',book('Experiments','grid','Hypothesis','Setup','Observations','Results'),book('Research journal','ruled','Question','Approach','Observations'),meeting('Discussions')],
  ['Literature',book('Reading list','ruled',table('To read',9,'Paper','Why','Read')),book('Paper reviews','ruled','Paper','Key contribution','Limitations')]]},
 {id:'professional',name:'Professional',line:'Projects, meetings and people',loose:[book('Quick notes','ruled')],folders:[
  [DAY,week(5,'ruled',tasks('Top three',3),table('My day',PARTS,'Meeting or task','With'),tasks('Follow up',3),room('Notes')),book('Weekly review','ruled','Done','Stuck',tasks('Next week',3))],
  ['My first project',book('Project overview','dot','Objective',table('Milestones',4,'What','By when','Who'),tasks('Next steps',3)),meeting('Meetings'),book('Working notes','dot')],
  ['People',book('One-on-ones','ruled','Since last time','Discussion points',tasks('Follow-ups',3)),book('Feedback','ruled','Observations','Actions')]]},
 {id:'founder',name:'Founder',line:'Product, customers and company',loose:[book('Founder’s journal','ruled','On my mind','Open questions')],folders:[
  [DAY,week(5,'ruled',tasks('What matters today',1),table('My day',PARTS,'What','Who to talk to'),tasks('Decide',2),room('What I learned')),book('Weekly review','ruled',table('Numbers',3,'What','Last week','This week'),'Progress','Risks',tasks('Priorities',3))],
  ['Customers',meeting('Conversations'),book('Customer insights','ruled','Recurring problems','Opportunities')],
  ['Product',book('Product ideas','dot','Problem','Proposed solution'),book('Roadmap','dot',table('What comes when',5,'Now','Next','Later'))],
  ['Company',book('Decisions','ruled',table('What we decided',7,'Date','Decision','Reasoning'))]]},
 {id:'creative',name:'Creative',line:'Sketches, images and ideas',loose:[book('Sketchbook','blank')],folders:[
  [DAY,week(7,'blank',room('Warm-up: ten minutes, anything goes',.27),tasks('Work on',2),room('Found today')),book('Projects','blank',table('On my desk',6,'What','For whom','By when'))],
  ['Inspiration',{title:'References',paper:'blank',image:true},book('Ideas','dot')],
  ['My first project',book('Creative brief','blank','Concept','Mood','Constraints'),book('Explorations','blank'),book('Feedback','blank','What works','What to change')]]},
 {id:'personal',name:'Personal',line:'Days, plans and interests',loose:[book('Quick notes','ruled')],folders:[
  [DAY,week(7,'ruled',tasks('Must do',3),table('My day',PARTS,'Plan','Where'),tasks('For me',1),room('Good today')),book('Meals and shopping','ruled',table('Meals',DAYS,'Lunch','Dinner'),tasks('Shopping',6))],
  ['Journal',book('Daily journal','ruled','Today','What’s on my mind'),book('Reflections','ruled','Things I’ve learned')],
  ['Plans',book('Places and things','dot','Places to go','Things to try'),book('Books & learning','ruled','Title','Thoughts','Takeaways')]]}
];
// The first set, of December 2026. A folder made from it can still be copied the way it first came.
const FIRST=[
 {id:'student',folders:[
  ['My first course',book('Lecture notes','ruled','Topic','Key concepts','Questions'),book('Assignments','grid','Problem','Approach','Solution'),book('Revision','ruled','Important concepts','Things to revisit')],
  ['Semester',book('Deadlines','ruled','Upcoming submissions','Exams'),book('Study plan','dot','This week','Next week')]]},
 {id:'researcher',folders:[
  ['My research project',book('Research journal','ruled','Question','Approach','Observations'),book('Experiments','grid','Hypothesis','Setup','Observations','Results'),meeting('Discussions')],
  ['Literature',book('Paper reviews','ruled','Paper','Key contribution','Limitations'),book('Reading list','ruled','To read','Revisit')]]},
 {id:'professional',folders:[
  ['My first project',book('Project overview','dot','Objective','Milestones','Next steps'),book('Working notes','dot'),meeting('Meetings')],
  ['People',book('One-on-ones','ruled','Discussion points','Follow-ups'),book('Feedback','ruled','Observations','Actions')]]},
 {id:'founder',folders:[
  ['Product',book('Product ideas','dot','Problem','Proposed solution'),book('Roadmap','dot','Now','Next','Later')],
  ['Customers',meeting('Conversations'),book('Customer insights','ruled','Recurring problems','Opportunities')],
  ['Company',book('Weekly review','ruled','Progress','Risks','Priorities'),book('Decisions','ruled','Decision','Reasoning')]]},
 {id:'creative',folders:[
  ['Inspiration',{title:'References',paper:'blank',image:true},book('Ideas','dot')],
  ['My first project',book('Creative brief','blank','Concept','Mood','Constraints'),book('Explorations','blank'),book('Feedback','blank','What works','What to change')]]},
 {id:'personal',folders:[
  ['Journal',book('Daily journal','ruled','Today','What’s on my mind'),book('Reflections','ruled','Things I’ve learned')],
  ['Life',book('Lists','ruled','Things to do','Things to buy'),book('Plans','dot','Places to go','Things to try')],
  ['Interests',book('Books & learning','ruled','Title','Thoughts','Takeaways')]]}
];
const personaOf=id=>PERSONAS.find(p=>p.id===id)||null;

const A4={width:595.28,height:841.89},SQUARE={width:595.28,height:595.28,spacing:12.4,margin:37.2,color:'#fffdf8'};
const HEADING=.0176,GREY='#7d7a86',SCALE=[1,1.7,1.35,1.12];
/** A text box as tall as its words need, reckoned a little generously: nothing may be cut off on any device. */
export function textBox(text,{x=.06,y=.05,w=.88,size=.0165,color='#000000',letter=.5}={},paper=null){
 const page=paper||A4,unit=size*Math.min(page.width,page.height),pad=unit*.22;let tall=pad*2;
 for(const raw of text.split('\n')){const l=parseLine(raw),em=unit*(SCALE[l.level]||1),room=w*page.width-pad*2-(l.list?unit*1.55*(l.depth+1):0);tall+=Math.max(1,Math.ceil(stripInline(l.text).length*em*letter/room))*em*1.35;}
 return {kind:'text',x,y:Math.round(y*1e4)/1e4,w,h:Math.min(.98-y,Math.ceil(tall/page.height*1e4)/1e4+.004),text,color,fontSize:size,fontFamily:'calibri',bold:false,italic:false,align:'left'};
}
// Letters for what is filled in, as large as each device needs them.
const SIZES={phone:.033,remarkable:.022},sizeOn=device=>SIZES[device]||.0185,label=h=>h.label??h,headSize=size=>Math.max(HEADING,Math.min(size,.034));
const ticked=n=>Array.from({length:n||0},()=>'- [ ] ');
/** A table of a page's width: its columns in bold, then rows to fill in. Named rows get a narrow first column. */
function grid({rows,columns},y,size){
 const named=Array.isArray(rows),head=(named?['']:[]).concat(columns.map(c=>'**'+c+'**')),lines=named?rows.map(r=>[r,...columns.map(()=>'')]):Array.from({length:rows},()=>columns.map(()=>'')),w=.88,first=Math.min(.34,.115*size/.0185),widths=named?[first,...columns.map(()=>(1-first)/columns.length)]:columns.map(()=>1/columns.length);
 const tall=(lines.length+1)*(size*1.35+size*.44)*Math.min(A4.width,A4.height)/A4.height;return {...textBox('x',{y,w,size}),h:Math.ceil((tall+.004)*1e4)/1e4,text:[head,...lines].map(c=>c.join('\t')).join('\n'),table:{widths:widths.map(x=>Math.round(x*1e4)/1e4).map((x,i,a)=>i===a.length-1?Math.round((1-a.slice(0,-1).reduce((n,v)=>n+v,0))*1e4)/1e4:x)}};
}
// Headings share the page evenly, so there is as much room to write under each. What is to be filled in stands below its
// own, and a heading moves down when that needs more.
const headed=(headings,size=.0185)=>{let free=0;return headings.flatMap((h,i)=>{
 const y=Math.max(free,.045+i*(headings.length>3?.24:headings.length>2?.31:.47)),top=textBox('# '+label(h),{y,w:size>.03?.88:.6,size:headSize(size)}),below=top.y+top.h+.004;
 const list=h.ticks?[top,textBox(ticked(h.ticks).join('\n'),{y:below,size})]:h.columns?[top,grid(h,below,size)]:[top];free=list.at(-1).y+list.at(-1).h+.025;return list;
});};
/** A day: its name, then each part right after the one before, and the rest of the page is free. */
function dayPage(name,parts,size,tip=''){
 const list=[textBox('# '+name,{y:.04,w:.6,size:headSize(size)})],gap=.012;let y=list[0].y+list[0].h+gap;
 for(const p of parts){
  const box=textBox(['**'+p.label+'**',...ticked(p.ticks)].join('\n'),{y,size});list.push(box);y=box.y+box.h;
  if(p.columns){const t=grid(p,y+.002,size);list.push(t);y=t.y+t.h;}y=Math.round((y+gap+(p.free||0))*1e4)/1e4;
 }
 if(tip)list.push(textBox(tip,{y:.93,size:Math.min(size,.022)*.85,color:GREY}));return list;
}
const TIP='For a new week, hold or right-click the folder Day to day in your library: Duplicate structure, then Copy original template.';
const pagesOf=(b,size)=>b.image?[[textBox('Add a picture you like: Insert, then Image',{size:.0165,color:GREY})]]:b.days?b.days.map((d,i)=>dayPage(d,b.day,size,i===b.days.length-1?TIP:'')):[headed(b.headings||[],size)];

// What to try, in the words of the device in hand. Every line starting with [] can be ticked.
const TRY={
 write:{phone:['Tap the paper and type a line','Select a word, then tap **B** to make it bold','Tap the undo arrow'],
  tablet:['Write your name with the pen','Tap the line beside the colours to draw thicker or thinner','Rub something out, then undo it','Tap Text, then the paper, and type a line'],
  touch:['Tap the paper and type a line','Select a word, then tap **B** to make it bold','Tap the undo arrow'],
  computer:['Choose the pen under Draw and write something','Click the line beside the colours to draw thicker or thinner','Choose Text under Insert, click the paper and type','Rub something out, then press Ctrl+Z'],
  remarkable:['Write your name here with the Marker','Choose Eraser and rub something out','Tap Undo to bring it back','Tap Pen twice for Pencil, colours and how thick the line is']},
 paper:{phone:['Tap the page button at the top and pick squares or dots','Move the slider to change the spacing','Tap the sun to make the paper warmer or cooler'],
  tablet:['Tap Page and pick squares or dots','Move the slider to change the spacing','Tap the sun to make the paper warmer or cooler'],
  computer:['Open Page and pick squares or dots','Move the slider to change the spacing','Click the sun to make the paper warmer or cooler'],
  remarkable:['Tap Page and pick squares or dots','The whole notebook changes, your writing stays']},
 ideas:{phone:['Hold the note below, then drag it','Tap + to add a picture or a table','Hold empty paper, then drag down for room or up to close it','Hold a folder in your library and choose Duplicate structure to use its template again'],
  tablet:['Hold empty paper, then drag down for room or up to close it','Tap Text and add a picture or a table','Tap the note below, then drag its bar','Hold a folder in your library and choose Duplicate structure to use its template again'],
  computer:['Click the note below, then drag its bar','Add a picture or a table from Insert','Under Page, choose Extra space, then drag down for room or up to close it','Right-click a folder in your library and choose Duplicate structure to use its template again'],
  remarkable:['Hold a finger on empty paper, then drag down for room or up to close it','Tap Insert to type a note or add a picture','Hold a folder in your library and choose Duplicate structure to use its template again']},
 meeting:{phone:['Tap Record, say a few words, then Stop','Read the transcript and the summary, and change what you like'],
  tablet:['Tap Record, say a few words, then Stop','Read the transcript and the summary, and change what you like'],
  computer:['Press Record, say a few words, then Stop','Read the transcript and the summary, and change what you like'],
  web:['Press Record, say a few words, then Stop','Open this notebook in the Android, Ubuntu or Mac app, and it writes the notes'],
  remarkable:['Open this notebook on your phone or computer','Press Record there, and Stop when you’re done','The summary appears here, on this page']},
 everywhere:{phone:['Open Accounts and choose Google Drive','Sign in the same way on another device'],
  tablet:['Open Accounts and choose Google Drive','Sign in the same way on another device'],
  computer:['Open your account, top left, and choose Google Drive','Sign in the same way on another device'],
  web:['You’re signed in, so these notebooks are in your Drive','Sign in on your phone, tablet or reMarkable to open them there'],
  remarkable:['Tap Accounts, then Sign in, and scan the code','Sign in the same way on your phone or computer']}
};
const PAGES=[['Make your first note','write'],['Make the page yours','paper'],['Bring your ideas together','ideas'],['Capture a meeting','meeting'],['Take it everywhere','everywhere']];
const KINDS=['phone','tablet','touch','computer','remarkable'];
/** device: phone, tablet (with a pen), touch (a tablet without one), computer or remarkable. web: in the browser. */
// download: how much transcription is about to fetch by itself, for example "575 MB"; said once, where it is used.
export function welcomeBook({device='computer',web=false,mac=false,download=''}={}){
 if(!KINDS.includes(device))device='computer';const words=key=>(web&&TRY[key].web||TRY[key][device]||TRY[key].tablet).map(t=>mac?t.replace('Ctrl+Z','⌘Z'):t);
 // A phone's page is narrow, so its words are larger on it.
 const size=device==='phone'?.0407:device==='remarkable'?.024:.0205,paper=SQUARE;let card=null;
 const pages=PAGES.map(([title,key],i)=>{
  const list=[textBox(['# '+title,...words(key).map(t=>'- [ ] '+t)].join('\n'),{size},paper)],foot=list[0].y+list[0].h;
  if(key==='ideas'&&device!=='remarkable')list.push(textBox('Move me',{x:.3,y:Math.min(.8,foot+.12),w:device==='phone'?.36:.18,size,color:'#4d418d'},paper));
  if(key==='meeting'){
   if(download)list.push(textBox('Transcription downloads once by itself, '+download+'. On mobile data it waits for Wi-Fi.',{y:foot+.01,size:size*.9,color:GREY},paper));
   const end=list.at(-1);card={page:i,y:Math.round((end.y+end.h+.03)*1e4)/1e4};
  }
  return list;
 });
 return {title:WELCOME,template:'ruled',paper,folder:null,pages,meeting:card,starter:{starter:'welcome',headings:PAGES.length}};
}
// Where a notebook came from: 'student2/Exams'; the first set had no 2. The folder it was made in is added in planEvents.
const starterBook=(p,b,folder,into=folder,{size,set=2}={})=>({title:b.title,template:b.paper,paper:null,folder:into,pages:pagesOf(b,size),meeting:b.meeting?{page:0,y:0}:null,starter:{starter:p.id,headings:b.days?b.days.length:(b.headings||[]).length,...(folder?{template:p.id+(set===2?'2':'')+'/'+folder}:{})}});
/** Everything a new person starts with, Day to day first. persona null: only Getting started. */
export function starterPlan(persona,options={}){
 const p=personaOf(persona),o={size:sizeOn(options.device)},made=p?p.folders.map(([name,...books])=>books.map(b=>starterBook(p,b,name,name,o))):[];
 return {folders:p?p.folders.map(([name])=>name):[],notebooks:[welcomeBook(options),...(p?[...made[0],...p.loose.map(b=>starterBook(p,b,null,null,o)),...made.slice(1).flatMap(x=>x)]:[])]};
}
const original=key=>{const [,id,two,name]=/^([a-z]+)(2?)\/(.+)$/.exec(String(key||''))||[],p=(two?PERSONAS:FIRST).find(p=>p.id===id),folder=p?.folders.find(([n])=>n===name);return folder?{p,name,books:folder.slice(1),set:two?2:1}:null;};
/** The template a folder was made from, told by any notebook made with it, also one deleted or moved since. '' without one. */
export function templateOf(folderId,docs){
 const key=docs.find(d=>d.source?.home===folderId&&original(d.source.template))?.source.template;return key||'';
}
/** Copy original template: the folder as it first came, whatever became of it. */
export function originalPlan(name,key,{device}={}){
 const from=original(key);if(!from)throw Error('This folder has no original template.');
 return {folders:[name],notebooks:from.books.map(b=>starterBook(from.p,b,from.name,name,{size:sizeOn(device),set:from.set}))};
}
const GAP=4,TOP=.045;
// One heading under the other, four ruled lines apart, on as many pages as they need.
function stacked(heads,paper){
 const page=paper||A4,line=Math.min(16.9,paper?.spacing||A4.width/48)/page.height,pages=[[]];let y=TOP;
 for(const {o,text} of heads){
  const make=()=>({...textBox(text,{y,size:o.fontSize,color:o.color,letter:.62},paper),fontFamily:o.fontFamily,italic:o.italic});let box=make();
  if(y>TOP&&y+textBox(text,{size:o.fontSize,letter:.62},paper).h>.95){pages.push([]);y=TOP;box=make();}
  pages.at(-1).push(box);y=box.y+box.h+GAP*line;
 }
 return {pages,y:Math.round(y*1e4)/1e4};
}
/**
 * Copy current template: the notebooks a folder has now, with every heading and subheading in them, the paper, and an
 * empty meeting where there were meetings. Nothing else that was written, drawn or recorded.
 */
export function structurePlan(name,docs,template=''){
 const usable=docs.filter(d=>d.type==='notebook'&&!d.deleted&&!d.trashed&&!d.course&&!d.locked);
 return {folders:[name],notebooks:usable.map(d=>{
  const first=d.pages[0]?.paper,paper=first?Object.fromEntries(Object.entries(first).filter(([k])=>k!=='backgroundId')):null;
  const heads=d.pages.flatMap(p=>(d.objects||[]).filter(o=>o.pageId===p.id&&o.kind==='text'&&!o.cleanup&&!o.table).sort((a,b)=>a.y-b.y||a.x-b.x).flatMap(o=>o.text.split('\n').filter(l=>{const h=parseLine(l);return h.level&&stripInline(h.text).trim();}).map(text=>({o,text}))));
  const {pages,y}=stacked(heads,paper),meets=sectionsFor(d).some(s=>s.type==='meeting'&&s.pageIds.length);let meeting=null;
  if(meets){if(y>.7){pages.push([]);meeting={page:pages.length-1,y:0};}else meeting={page:pages.length-1,y:heads.length?y:0};}
  return {title:d.title,template:d.pages[0]?.template||'ruled',paper,folder:name,pages,meeting,starter:{starter:'copy',headings:heads.length,...(template?{template}:{})}};
 })};
}
/**
 * A plan as the library's own events. The first notebook gets the latest time, so it is at the top of the list.
 * uuid makes IDs, clock is the first free time; the last one used comes back.
 */
export function planEvents(plan,{uuid,clock}){
 const folders=[],ids=new Map(),docs=[];
 for(const name of plan.folders){const folderId=uuid();ids.set(name,folderId);folders.push({v:1,id:uuid(),folderId,clock:clock++,op:'create',name});}
 for(const b of [...plan.notebooks].reverse()){
  const docId=uuid(),events=[],add=(kind,payload)=>events.push({id:uuid(),docId,kind,payload,clock:clock++}),page=()=>({id:uuid(),template:b.template,...(b.paper?{paper:b.paper}:{})}),pages=b.pages.map(page),folder=b.folder==null?null:ids.get(b.folder);
  add('create',{type:'notebook',title:b.title,provider:null,pages,source:folder&&b.starter.template?{...b.starter,home:folder}:b.starter,...(folder?{folderV1:{v:1,id:folder}}:{})});
  b.pages.forEach((list,i)=>{for(const o of list)add('object-add',{object:{...o,id:uuid(),pageId:pages[i].id}});});
  if(b.meeting){
   const section=uuid(),own=page();add('page-add',{page:own,afterId:pages.at(-1).id,sectionV1:{v:1,op:'create',id:section,title:'Meeting',type:'meeting',pageId:own.id,afterId:'section-default'}});
   add('patch',{sectionV1:{v:1,op:'record',id:section,collection:'blockLayout',recordId:'position',value:{pageId:pages[b.meeting.page].id,y:b.meeting.y}}});
  }
  docs.unshift({id:docId,title:b.title,events});
 }
 return {folders,docs,clock:clock-1};
}
