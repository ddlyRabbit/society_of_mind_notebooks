import test from 'node:test';import assert from 'node:assert/strict';import 'fake-indexeddb/auto';
import {PERSONAS,WELCOME,starterPlan,planEvents,structurePlan,originalPlan,templateOf,welcomeBook} from '../web/src/starter-notebooks.js';
import {Library,reduceEvents} from '../web/src/library.js';import {isNew,welcomed,forgetWelcome,makeStarters,settleStarters,joiningFolders,STARTERS_KEY} from '../web/src/starter-workspace.js';
import {reduceFolders} from '../web/src/folder-model.js';import {parseLine} from '../web/src/text-blocks.js';
let n=0;const fresh=()=>new Library({name:'starter-'+(++n)}).open(),noInk={pageIds:async()=>[]},unbound=async()=>null,device={device:'computer'};
const headings=d=>d.objects.flatMap(o=>o.text.split('\n').map(parseLine).filter(l=>l.level).map(l=>l.text)),meetings=d=>d.sections.filter(s=>s.type==='meeting');
test('six workspaces of a few folders and notebooks, each with one place to write at once',()=>{
 assert.deepEqual(PERSONAS.map(p=>p.id),['student','researcher','professional','founder','creative','personal']);
 for(const p of PERSONAS){
  const books=[...p.loose,...p.folders.flatMap(([,...b])=>b)];assert.ok(p.folders.length>=2&&p.folders.length<=4&&books.length>=4&&books.length<=8,p.id);assert.equal(p.loose.length,1);assert.equal(p.folders[0][0],'Day to day');
  for(const kind of ['computer','phone','remarkable']){const {docs}=planEvents(starterPlan(p.id,{device:kind}),{uuid:()=>crypto.randomUUID(),clock:1}),made=docs.map(d=>reduceEvents(d.events));assert.equal(made[0].title,WELCOME);assert.equal(made[1].title,'This week');assert.ok(made.every((d,i)=>!i||d.updatedAt<made[i-1].updatedAt),'in the order they are meant to be read');
  for(const d of made.slice(1)){
   const days=d.title==='This week';for(const p of d.pages){const on=d.objects.filter(o=>o.pageId===p.id).sort((a,b)=>a.y-b.y);assert.ok(on.reduce((a,o)=>a+o.h,0)<(kind==='phone'?.75:.62),d.title+' leaves room to write');for(const [i,o] of on.entries())assert.ok(o.y+o.h<.98&&(!i||o.y>=on[i-1].y+on[i-1].h-1e-6),d.title+': nothing lies on something else');}
   assert.ok(days||headings(d).length<=4&&d.objects.every(o=>o.pageId===d.pages[0].id),'only the first page');assert.ok(!meetings(d).length||Object.keys(meetings(d)[0].records).join()==='blockLayout','an empty meeting');assert.equal(d.pages.length,days?headings(d).length:meetings(d).length?2:1);
  }}
 }
 const sketch=planEvents(starterPlan('creative',device),{uuid:()=>crypto.randomUUID(),clock:1}).docs.map(d=>reduceEvents(d.events)).find(d=>d.title==='Sketchbook');assert.equal(sketch.objects.length,0);assert.equal(sketch.pages[0].template,'blank');
});
test('Getting started has five short pages in the words of the device',()=>{
 for(const kind of ['phone','tablet','touch','computer','remarkable','something new'])for(const web of [false,true]){const b=welcomeBook({device:kind,web});assert.equal(b.pages.length,5);assert.ok(b.pages.every(l=>l.length&&l.every(o=>o.y+o.h<=.98)),kind);assert.equal(b.meeting.page,3);assert.ok(b.paper.height<700);}
 for(const kind of ['phone','tablet','touch','computer','remarkable'])assert.match(welcomeBook({device:kind}).pages[2][0].text,kind==='computer'?/Right-click a folder.*Duplicate structure/:/Hold a folder.*Duplicate structure/);const says=(o,i)=>welcomeBook(o).pages[i][0].text;assert.match(says({device:'tablet'},0),/pen/);assert.doesNotMatch(says({device:'phone'},0),/\bpen\b|Ctrl/);assert.match(says({device:'remarkable'},3),/phone or computer/);assert.match(says({device:'computer',web:true},4),/signed in/);assert.match(says({device:'computer',mac:true},0),/⌘Z/);
 const told=welcomeBook({device:'phone',download:'575 MB'});assert.match(told.pages[3][1].text,/575 MB/);assert.ok(told.meeting.y>told.pages[3][1].y+told.pages[3][1].h);assert.doesNotMatch(JSON.stringify(welcomeBook({device:'phone'})),/ MB/);
});
test('starters come all at once, only into an empty library, and once',async()=>{
 const l=await fresh();assert.equal(await isNew(l),true);const made=await makeStarters(l,'student',device);assert.equal(made.docs.length,9);assert.deepEqual(made.folders.map(f=>f.name),['Day to day','My first course','Exams']);
 const docs=await l.list(),course=made.folders[1].id;assert.equal(docs[0].title,WELCOME);assert.deepEqual(docs.filter(d=>d.folderId===course).map(d=>d.title),['Lecture notes','Homework','Revision']);assert.equal(await isNew(l),false);
 assert.equal(await makeStarters(l,'founder',device),null);assert.equal((await l.list()).length,9);
 // Any notebook at all, and nobody is welcomed. Everything thrown away, and someone starts over: Trash and empty folders do not count.
 const used=await fresh(),d=await used.createNotebook('Mine');assert.equal(await isNew(used),false);await used.trashDocument(d.id);assert.equal(await isNew(used),true);await used.changeFolder(null,'create',{name:'Left over'});assert.equal(await isNew(used),true);
 const over=await makeStarters(used,'founder',device);assert.equal(over.docs.length,9);assert.equal((await used.list()).length,9);assert.equal((await used.list({includeTrashed:true})).length,10,'what is in Trash stays there');assert.deepEqual(reduceFolders(await used.folderEvents(null)).map(f=>f.name).sort(),['Company','Customers','Day to day','Left over','Product']);
 const removed=await fresh(),r=await removed.createNotebook('Mine');await removed.remove(r.id);assert.equal(await isNew(removed),true);
 // Chosen once, all of it deleted: again. Skipped: not again, until that person signs out.
 for(const x of await used.list())await used.trashDocument(x.id);await welcomed(used,'founder');assert.equal(await isNew(used),true);
 const skipped=await fresh();await welcomed(skipped);assert.equal(await isNew(skipped),false);await forgetWelcome(skipped);assert.equal(await isNew(skipped),true);
 for(const x of [l,used,removed,skipped])x.db.close();
});
test('signing in to an account with notebooks leaves behind what nobody touched, and nothing else',async()=>{
 const l=await fresh(),made=await makeStarters(l,'student',device),by=t=>made.docs.find(d=>d.title===t).id,removed=[];
 await l.update(by('Lecture notes'),{title:'Biology'});const drawn=by('Practice'),ink={pageIds:async id=>id===drawn?['x']:[]},own=await l.createNotebook('My own');
 // Offline nothing is decided: the untouched ones wait, the others may go ahead.
 const args={library:l,ink,bindingFor:unbound,onRemove:async id=>removed.push(id)},wait=await settleStarters({...args,holds:async()=>{throw Error('offline');}});
 assert.equal(wait.size,7);assert.ok(!wait.has(by('Lecture notes'))&&!wait.has(drawn)&&!wait.has(own.id));assert.equal((await l.list()).length,10);assert.equal((await joiningFolders(l,true)).length,0);
 assert.equal((await settleStarters({...args,holds:async()=>true})).size,0);assert.equal(removed.length,7);assert.deepEqual((await l.list()).map(d=>d.title).sort(),['Biology','My own','Practice']);
 const kept=reduceFolders(await joiningFolders(l)).filter(f=>f.created&&!f.deleted).map(f=>f.name);assert.deepEqual(kept.sort(),['Exams','My first course'],'folders still in use stay');
 let asked=0;await settleStarters({...args,holds:async()=>{asked++;return true;}});assert.equal(asked,0,'decided once');l.db.close();
});
test('an empty folder goes with its notebooks, an empty account takes everything',async()=>{
 const l=await fresh();await makeStarters(l,'founder',device);await settleStarters({library:l,ink:noInk,bindingFor:unbound,holds:async()=>true});assert.equal((await l.list()).length,0);assert.deepEqual(await joiningFolders(l),[]);l.db.close();
 const e=await fresh();await makeStarters(e,'founder',device);assert.equal((await settleStarters({library:e,ink:noInk,bindingFor:unbound,holds:async()=>false})).size,0);assert.equal((await e.list()).length,9);assert.equal((await joiningFolders(e)).length,4);assert.equal((await e.cacheState(STARTERS_KEY)).settled,true);e.db.close();
});
test('copy current template: every heading, close together, one empty meeting and paper, nothing that was written',async()=>{
 const l=await fresh(),made=await makeStarters(l,'researcher',device),folder=made.folders[1],a={binding:null,lockTokens:[]};let inside=(await l.list()).filter(d=>d.folderId===folder.id);
 const lab=inside.find(d=>d.title==='Experiments'),talk=inside.find(d=>d.title==='Discussions'),head=lab.objects.find(o=>/Setup/.test(o.text));
 await l.updateObject(lab.id,head.id,{text:'# Setup\nSecret note\n## Materials\n### Glass',x:head.x,y:head.y,w:head.w,h:.2});await l.addObject(lab.id,lab.pages[0].id,{...head,id:undefined,text:'Private words',y:.8,h:.05});await l.addPage(lab.id,'grid',lab.pages[0].id);
 const section=meetings(talk)[0];await l.putSectionRecord(talk.id,section.id,'meetingInfo','header',{title:'With Ana'},a);await l.createSection(talk.id,{title:'Another',type:'meeting',afterPageId:talk.pages.at(-1).id},a);
 inside=(await l.list()).filter(d=>d.folderId===folder.id);const again=await l.addPlan(({uuid,clock})=>planEvents(structurePlan('Second project',inside),{uuid,clock}));
 assert.deepEqual(again.docs.map(d=>d.title).sort(),['Discussions','Experiments','Research journal']);assert.ok(again.docs.every(d=>d.folderId===again.folders[0].id));assert.doesNotMatch(JSON.stringify(again.docs),/Secret|Private|Ana/);
 const lab2=again.docs.find(d=>d.title==='Experiments'),talk2=again.docs.find(d=>d.title==='Discussions');assert.deepEqual(headings(lab2),['Hypothesis','Setup','Materials','Glass','Observations','Results']);
 for(const [i,o] of lab2.objects.entries())if(i){const lines=(o.y-lab2.objects[i-1].y-lab2.objects[i-1].h)*841.89/12.4;assert.ok(lines>=3&&lines<=5,'three to five free lines, not '+lines);}assert.equal(lab2.pages[0].template,'grid');assert.equal(lab2.pages.length,1);assert.equal(meetings(talk2).length,1);
 // Many headings go on over the page, still in order.
 const many=Array.from({length:23},(_,i)=>(i%3?'## ':'# ')+'Part '+i).join('\n'),long=reduceEvents(planEvents(structurePlan('Long',[{...lab,objects:[{...head,text:many,h:.9,y:.02}]}]),{uuid:()=>crypto.randomUUID(),clock:1}).docs[0].events);
 assert.deepEqual(long.pages.flatMap(p=>long.objects.filter(o=>o.pageId===p.id).sort((a,b)=>a.y-b.y).map(o=>o.text)).join('\n'),many);assert.ok(long.pages.length>=2&&long.pages.length<=4&&long.objects.every(o=>o.y+o.h<=.98));
 assert.equal((await l.list()).length,12);await assert.rejects(l.addPlan(()=>({folders:[],docs:[{id:'x',events:[]}],clock:1})));assert.equal((await l.list()).length,12,'all or nothing');l.db.close();
});
// The structure: folder, then notebook: headings, a kind of blank paper, a meeting or a picture. [3] are boxes to tick, {A|B 4} a
// table with its columns and rows. The days of This week are all alike, so it is said once what is in one.
const DAYS='Monday · Tuesday · Wednesday · Thursday · Friday',ALL=DAYS+' · Saturday · Sunday',day=(...x)=>x.join(', ');
const SPEC={
 student:{'':['Quick notes: blank ruled'],'Day to day':[`This week: ${ALL}: `+day('To hand in [2]','My day {Class|What to bring 4}','Study tonight [3]','Ask next time'),'Week plan: Due this week [4] · Exams coming up · Next week'],'My first course':['Lecture notes: Topic · Key concepts · Questions','Homework: Problem · Approach · Solution','Revision: Know well [3] · Go over again [3]'],Exams:['Dates and deadlines: Coming up {Date|Subject|What 8}','Practice: Question · My answer · What I missed']},
 researcher:{'':['Ideas & questions: blank dot'],'Day to day':[`This week: ${DAYS}: `+day('One thing to move forward [1]','My day {Working on|Check or result 4}','To read [2]','What I saw today'),'Weekly review: Moved forward · Stuck · Next week [3]'],'My research project':['Experiments: Hypothesis · Setup · Observations · Results','Research journal: Question · Approach · Observations','Discussions: meeting'],Literature:['Reading list: To read {Paper|Why|Read 9}','Paper reviews: Paper · Key contribution · Limitations']},
 professional:{'':['Quick notes: blank ruled'],'Day to day':[`This week: ${DAYS}: `+day('Top three [3]','My day {Meeting or task|With 4}','Follow up [3]','Notes'),'Weekly review: Done · Stuck · Next week [3]'],'My first project':['Project overview: Objective · Milestones {What|By when|Who 4} · Next steps [3]','Meetings: meeting','Working notes: blank dot'],People:['One-on-ones: Since last time · Discussion points · Follow-ups [3]','Feedback: Observations · Actions']},
 founder:{'':['Founder’s journal: On my mind · Open questions'],'Day to day':[`This week: ${DAYS}: `+day('What matters today [1]','My day {What|Who to talk to 4}','Decide [2]','What I learned'),'Weekly review: Numbers {What|Last week|This week 3} · Progress · Risks · Priorities [3]'],Customers:['Conversations: meeting','Customer insights: Recurring problems · Opportunities'],Product:['Product ideas: Problem · Proposed solution','Roadmap: What comes when {Now|Next|Later 5}'],Company:['Decisions: What we decided {Date|Decision|Reasoning 7}']},
 creative:{'':['Sketchbook: blank blank'],'Day to day':[`This week: ${ALL}: `+day('Warm-up: ten minutes, anything goes','Work on [2]','Found today'),'Projects: On my desk {What|For whom|By when 6}'],Inspiration:['References: picture','Ideas: blank dot'],'My first project':['Creative brief: Concept · Mood · Constraints','Explorations: blank blank','Feedback: What works · What to change']},
 personal:{'':['Quick notes: blank ruled'],'Day to day':[`This week: ${ALL}: `+day('Must do [3]','My day {Plan|Where 4}','For me [1]','Good today'),'Meals and shopping: Meals {Lunch|Dinner 7} · Shopping [6]'],Journal:['Daily journal: Today · What’s on my mind','Reflections: Things I’ve learned'],Plans:['Places and things: Places to go · Things to try','Books & learning: Title · Thoughts · Takeaways']}
};
/** What stands on a page, in the words of SPEC. */
function said(d,page,mark){
 const out=[];for(const o of d.objects.filter(o=>o.pageId===page.id).sort((a,b)=>a.y-b.y)){
  if(o.table){const rows=o.text.split('\n').map(r=>r.split('\t'));assert.ok(rows.every(r=>r.length===o.table.widths.length));assert.ok(Math.abs(o.table.widths.reduce((a,b)=>a+b)-1)<.001);out[out.length-1]+=' {'+rows[0].filter(Boolean).map(c=>c.replace(/\*\*/g,'')).join('|')+' '+(rows.length-1)+'}';continue;}
  const lines=o.text.split('\n'),ticks=lines.filter(l=>l==='- [ ] ').length,name=mark==='#'?/^# (.+)$/.exec(lines[0])?.[1]:/^\*\*(.+)\*\*$/.exec(lines[0])?.[1];if(name)out.push(name);if(ticks)out[out.length-1]+=` [${ticks}]`;}
 return out;
}
test('every workspace has exactly these folders, notebooks, headings and things to fill in',()=>{
 for(const [id,want] of Object.entries(SPEC)){
  const {folders,docs}=planEvents(starterPlan(id,device),{uuid:()=>crypto.randomUUID(),clock:1}),name=new Map(folders.map(f=>[f.folderId,f.name])),got={'':[]};for(const f of folders)got[f.name]=[];
  for(const d of docs.slice(1).map(d=>reduceEvents(d.events))){const days=d.title==='This week',one=days?said(d,d.pages[0],'**').join(', '):'';if(days)for(const p of d.pages)assert.equal(said(d,p,'**').join(', '),one,id+': the days are alike');got[name.get(d.folderId)||''].push(d.title+': '+(days?headings(d).join(' · ')+': '+one:meetings(d).length?'meeting':said(d,d.pages[0],'#').join(' · ')||(d.objects.length?'picture':'blank '+d.pages[0].template)));}assert.deepEqual(got,want,id);
 }
 assert.equal(starterPlan('researcher',device).notebooks.find(b=>b.title==='Experiments').template,'grid');
});
test('copy original template: the folder as it first came, whatever became of it',async()=>{
 const l=await fresh(),made=await makeStarters(l,'student',device),course=made.folders[1].id,all=()=>l.list({includeDeleted:true,includeTrashed:true}),inside=async id=>(await l.list()).filter(d=>d.folderId===id);
 // Renamed, moved out, trashed and deleted: the folder still knows its template, and another folder does not get it.
 const [notes,tasks,revision]=['Lecture notes','Homework','Revision'].map(t=>made.docs.find(d=>d.title===t));const other=(await l.changeFolder(null,'create',{name:'Mine'})),mine=reduceFolders(await l.folderEvents(null)).find(f=>f.name==='Mine').id;
 await l.changeFolder(null,'rename',{id:course,name:'Biology'});await l.update(notes.id,{title:'Cells'});await l.trashDocument(tasks.id);await l.remove(revision.id);await l.createNotebook('Extra');
 const key=templateOf(course,await all());assert.equal(key,'student2/My first course');assert.equal(templateOf(mine,await all()),'');
 const again=await l.addPlan(({uuid,clock})=>planEvents(originalPlan('Biology copy',key),{uuid,clock})),id=again.folders[0].id;assert.deepEqual((await inside(id)).map(d=>d.title),['Lecture notes','Homework','Revision']);assert.deepEqual(headings(again.docs[0]),['Topic','Key concepts','Questions']);assert.equal(again.docs[1].pages[0].template,'grid');
 // A copy, of either kind, can go back to the same original.
 assert.equal(templateOf(id,await all()),key);const now=await l.addPlan(({uuid,clock})=>planEvents(structurePlan('Now',[again.docs[0]],key),{uuid,clock}));assert.equal(templateOf(now.folders[0].id,await all()),key);assert.throws(()=>originalPlan('x','student/Nothing'));assert.throws(()=>originalPlan('x','student2/Semester'));
 // A folder from the first set, made before these, still gets back what it came with.
 assert.deepEqual(originalPlan('Again','student/Semester').notebooks.map(b=>[b.title,b.starter.template]),[['Deadlines','student/Semester'],['Study plan','student/Semester']]);assert.deepEqual(originalPlan('Again','student/My first course').notebooks.map(b=>b.title),['Lecture notes','Assignments','Revision']);
 // The week again, as large as this device needs it.
 const more=o=>originalPlan('Next week','student2/Day to day',o).notebooks[0];assert.equal(more({}).pages.length,7);assert.ok(more({device:'phone'}).pages[0][1].fontSize>more({}).pages[0][1].fontSize);
assert.equal(templateOf('nowhere',[{source:{home:'nowhere',template:'__proto__/x'}}]),'');l.db.close();
});
