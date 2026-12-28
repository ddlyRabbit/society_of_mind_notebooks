import test from 'node:test';import assert from 'node:assert/strict';import 'fake-indexeddb/auto';
import {PERSONAS,WELCOME,starterPlan,planEvents,structurePlan,originalPlan,templateOf,quietContents,welcomeBook} from '../web/src/starter-notebooks.js';
import {Library,reduceEvents} from '../web/src/library.js';import {isNew,welcomed,forgetWelcome,makeStarters,settleStarters,joiningFolders,STARTERS_KEY} from '../web/src/starter-workspace.js';
import {reduceFolders} from '../web/src/folder-model.js';import {parseLine} from '../web/src/text-blocks.js';
let n=0;const fresh=()=>new Library({name:'starter-'+(++n)}).open(),noInk={pageIds:async()=>[]},unbound=async()=>null,device={device:'computer'};
const headings=d=>d.objects.flatMap(o=>o.text.split('\n').map(parseLine).filter(l=>l.level).map(l=>l.text)),meetings=d=>d.sections.filter(s=>s.type==='meeting');
test('six workspaces of a few folders and notebooks, each with one place to write at once',()=>{
 assert.deepEqual(PERSONAS.map(p=>p.id),['student','researcher','professional','founder','creative','personal']);
 for(const p of PERSONAS){
  const books=[...p.loose,...p.folders.flatMap(([,...b])=>b)];assert.ok(p.folders.length>=2&&p.folders.length<=4&&books.length>=4&&books.length<=8,p.id);assert.equal(p.loose.length,1);
  const {docs}=planEvents(starterPlan(p.id,device),{uuid:()=>crypto.randomUUID(),clock:1}),made=docs.map(d=>reduceEvents(d.events));assert.equal(made[0].title,WELCOME);assert.ok(made.every((d,i)=>!i||d.updatedAt<made[i-1].updatedAt),'in the order they are meant to be read');
  for(const d of made.slice(1)){
   const text=d.objects.reduce((a,o)=>a+o.h,0);assert.ok(headings(d).length<=4&&text<.2,d.title+' is mostly empty');assert.ok(d.objects.every(o=>o.pageId===d.pages[0].id&&o.y+o.h<1),'only the first page');assert.ok(!meetings(d).length||Object.keys(meetings(d)[0].records).join()==='blockLayout','an empty meeting');assert.equal(d.pages.length,meetings(d).length?2:1);
  }
 }
 const sketch=planEvents(starterPlan('creative',device),{uuid:()=>crypto.randomUUID(),clock:1}).docs.map(d=>reduceEvents(d.events)).find(d=>d.title==='Sketchbook');assert.equal(sketch.objects.length,0);assert.equal(sketch.pages[0].template,'blank');
});
test('Getting started has five short pages in the words of the device',()=>{
 for(const kind of ['phone','tablet','touch','computer','remarkable','something new'])for(const web of [false,true]){const b=welcomeBook({device:kind,web});assert.equal(b.pages.length,5);assert.ok(b.pages.every(l=>l.length&&l.every(o=>o.y+o.h<=.98)),kind);assert.equal(b.meeting.page,3);assert.ok(b.paper.height<700);}
 for(const kind of ['phone','tablet','touch','computer','remarkable'])assert.match(welcomeBook({device:kind}).pages[2][0].text,kind==='computer'?/Right-click a folder.*Duplicate structure/:/Hold a folder.*Duplicate structure/);const says=(o,i)=>welcomeBook(o).pages[i][0].text;assert.match(says({device:'tablet'},0),/pen/);assert.doesNotMatch(says({device:'phone'},0),/\bpen\b|Ctrl/);assert.match(says({device:'remarkable'},3),/phone or computer/);assert.match(says({device:'computer',web:true},4),/signed in/);assert.match(says({device:'computer',mac:true},0),/⌘Z/);
 const told=welcomeBook({device:'phone',download:'575 MB'});assert.match(told.pages[3][1].text,/575 MB/);assert.ok(told.meeting.y>told.pages[3][1].y+told.pages[3][1].h);assert.doesNotMatch(JSON.stringify(welcomeBook({device:'phone'})),/ MB/);
});
test('starters come all at once, only into an empty library, and once',async()=>{
 const l=await fresh();assert.equal(await isNew(l),true);const made=await makeStarters(l,'student',device);assert.equal(made.docs.length,7);assert.deepEqual(made.folders.map(f=>f.name),['My first course','Semester']);
 const docs=await l.list(),course=made.folders[0].id;assert.equal(docs[0].title,WELCOME);assert.deepEqual(docs.filter(d=>d.folderId===course).map(d=>d.title),['Lecture notes','Assignments','Revision']);assert.equal(await isNew(l),false);
 assert.equal(await makeStarters(l,'founder',device),null);assert.equal((await l.list()).length,7);
 // Any notebook at all, and nobody is welcomed. Everything thrown away, and someone starts over: Trash and empty folders do not count.
 const used=await fresh(),d=await used.createNotebook('Mine');assert.equal(await isNew(used),false);await used.trashDocument(d.id);assert.equal(await isNew(used),true);await used.changeFolder(null,'create',{name:'Left over'});assert.equal(await isNew(used),true);
 const over=await makeStarters(used,'founder',device);assert.equal(over.docs.length,8);assert.equal((await used.list()).length,8);assert.equal((await used.list({includeTrashed:true})).length,9,'what is in Trash stays there');assert.deepEqual(reduceFolders(await used.folderEvents(null)).map(f=>f.name).sort(),['Company','Customers','Left over','Product']);
 const removed=await fresh(),r=await removed.createNotebook('Mine');await removed.remove(r.id);assert.equal(await isNew(removed),true);
 // Chosen once, all of it deleted: again. Skipped: not again, until that person signs out.
 for(const x of await used.list())await used.trashDocument(x.id);await welcomed(used,'founder');assert.equal(await isNew(used),true);
 const skipped=await fresh();await welcomed(skipped);assert.equal(await isNew(skipped),false);await forgetWelcome(skipped);assert.equal(await isNew(skipped),true);
 for(const x of [l,used,removed,skipped])x.db.close();
});
test('signing in to an account with notebooks leaves behind what nobody touched, and nothing else',async()=>{
 const l=await fresh(),made=await makeStarters(l,'student',device),by=t=>made.docs.find(d=>d.title===t).id,removed=[];
 await l.update(by('Lecture notes'),{title:'Biology'});const drawn=by('Study plan'),ink={pageIds:async id=>id===drawn?['x']:[]},own=await l.createNotebook('My own');
 // Offline nothing is decided: the untouched ones wait, the others may go ahead.
 const args={library:l,ink,bindingFor:unbound,onRemove:async id=>removed.push(id)},wait=await settleStarters({...args,holds:async()=>{throw Error('offline');}});
 assert.equal(wait.size,5);assert.ok(!wait.has(by('Lecture notes'))&&!wait.has(drawn)&&!wait.has(own.id));assert.equal((await l.list()).length,8);assert.equal((await joiningFolders(l,true)).length,0);
 assert.equal((await settleStarters({...args,holds:async()=>true})).size,0);assert.equal(removed.length,5);assert.deepEqual((await l.list()).map(d=>d.title).sort(),['Biology','My own','Study plan']);
 const kept=reduceFolders(await joiningFolders(l)).filter(f=>f.created&&!f.deleted).map(f=>f.name);assert.deepEqual(kept.sort(),['My first course','Semester'],'folders still in use stay');
 let asked=0;await settleStarters({...args,holds:async()=>{asked++;return true;}});assert.equal(asked,0,'decided once');l.db.close();
});
test('an empty folder goes with its notebooks, an empty account takes everything',async()=>{
 const l=await fresh();await makeStarters(l,'founder',device);await settleStarters({library:l,ink:noInk,bindingFor:unbound,holds:async()=>true});assert.equal((await l.list()).length,0);assert.deepEqual(await joiningFolders(l),[]);l.db.close();
 const e=await fresh();await makeStarters(e,'founder',device);assert.equal((await settleStarters({library:e,ink:noInk,bindingFor:unbound,holds:async()=>false})).size,0);assert.equal((await e.list()).length,8);assert.equal((await joiningFolders(e)).length,3);assert.equal((await e.cacheState(STARTERS_KEY)).settled,true);e.db.close();
});
test('copy current template: every heading, close together, one empty meeting and paper, nothing that was written',async()=>{
 const l=await fresh(),made=await makeStarters(l,'researcher',device),folder=made.folders[0],a={binding:null,lockTokens:[]};let inside=(await l.list()).filter(d=>d.folderId===folder.id);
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
 assert.equal((await l.list()).length,10);await assert.rejects(l.addPlan(()=>({folders:[],docs:[{id:'x',events:[]}],clock:1})));assert.equal((await l.list()).length,10,'all or nothing');l.db.close();
});
test('the contents list stays away until a notebook has more than it came with',()=>{
 const doc={source:{starter:'student',headings:3}},h={level:1},m={block:'b'};assert.equal(quietContents(doc,[h,h,h]),true);assert.equal(quietContents(doc,[h,h,h,h]),false);assert.equal(quietContents(doc,[h,m]),true);assert.equal(quietContents(doc,[m,m]),false);assert.equal(quietContents({source:{webUrl:'x'}},[h]),false);assert.equal(quietContents({},[h]),false);
});
// The structure as it was specified: folder, then notebook: headings, a kind of blank paper, a meeting or a picture.
const SPEC={
 student:{'':['Quick notes: blank ruled'],'My first course':['Lecture notes: Topic · Key concepts · Questions','Assignments: Problem · Approach · Solution','Revision: Important concepts · Things to revisit'],Semester:['Deadlines: Upcoming submissions · Exams','Study plan: This week · Next week']},
 researcher:{'':['Ideas & questions: blank dot'],'My research project':['Research journal: Question · Approach · Observations','Experiments: Hypothesis · Setup · Observations · Results','Discussions: meeting'],Literature:['Paper reviews: Paper · Key contribution · Limitations','Reading list: To read · Revisit']},
 professional:{'':['Daily notes: Priorities · Follow-ups'],'My first project':['Project overview: Objective · Milestones · Next steps','Working notes: blank dot','Meetings: meeting'],People:['One-on-ones: Discussion points · Follow-ups','Feedback: Observations · Actions']},
 founder:{'':['Founder’s journal: What matters today · Open questions'],Product:['Product ideas: Problem · Proposed solution','Roadmap: Now · Next · Later'],Customers:['Conversations: meeting','Customer insights: Recurring problems · Opportunities'],Company:['Weekly review: Progress · Risks · Priorities','Decisions: Decision · Reasoning']},
 creative:{'':['Sketchbook: blank blank'],Inspiration:['References: picture','Ideas: blank dot'],'My first project':['Creative brief: Concept · Mood · Constraints','Explorations: blank blank','Feedback: What works · What to change']},
 personal:{'':['Quick notes: blank ruled'],Journal:['Daily journal: Today · What’s on my mind','Reflections: Things I’ve learned'],Life:['Lists: Things to do · Things to buy','Plans: Places to go · Things to try'],Interests:['Books & learning: Title · Thoughts · Takeaways']}
};
test('every workspace has exactly the folders, notebooks and headings that were asked for',()=>{
 for(const [id,want] of Object.entries(SPEC)){
  const {folders,docs}=planEvents(starterPlan(id,device),{uuid:()=>crypto.randomUUID(),clock:1}),name=new Map(folders.map(f=>[f.folderId,f.name])),got={'':[]};for(const f of folders)got[f.name]=[];
  for(const d of docs.slice(1).map(d=>reduceEvents(d.events)))got[name.get(d.folderId)||''].push(d.title+': '+(meetings(d).length?'meeting':headings(d).join(' · ')||(d.objects.length?'picture':'blank '+d.pages[0].template)));assert.deepEqual(got,want,id);
 }
 assert.equal(starterPlan('researcher',device).notebooks.find(b=>b.title==='Experiments').template,'grid');
});
test('copy original template: the folder as it first came, whatever became of it',async()=>{
 const l=await fresh(),made=await makeStarters(l,'student',device),course=made.folders[0].id,all=()=>l.list({includeDeleted:true,includeTrashed:true}),inside=async id=>(await l.list()).filter(d=>d.folderId===id);
 // Renamed, moved out, trashed and deleted: the folder still knows its template, and another folder does not get it.
 const [notes,tasks,revision]=['Lecture notes','Assignments','Revision'].map(t=>made.docs.find(d=>d.title===t));const other=(await l.changeFolder(null,'create',{name:'Mine'})),mine=reduceFolders(await l.folderEvents(null)).find(f=>f.name==='Mine').id;
 await l.changeFolder(null,'rename',{id:course,name:'Biology'});await l.update(notes.id,{title:'Cells'});await l.trashDocument(tasks.id);await l.remove(revision.id);await l.createNotebook('Extra');
 const key=templateOf(course,await all());assert.equal(key,'student/My first course');assert.equal(templateOf(mine,await all()),'');
 const again=await l.addPlan(({uuid,clock})=>planEvents(originalPlan('Biology copy',key),{uuid,clock})),id=again.folders[0].id;assert.deepEqual((await inside(id)).map(d=>d.title),['Lecture notes','Assignments','Revision']);assert.deepEqual(headings(again.docs[0]),['Topic','Key concepts','Questions']);assert.equal(again.docs[1].pages[0].template,'grid');
 // A copy, of either kind, can go back to the same original.
 assert.equal(templateOf(id,await all()),key);const now=await l.addPlan(({uuid,clock})=>planEvents(structurePlan('Now',[again.docs[0]],key),{uuid,clock}));assert.equal(templateOf(now.folders[0].id,await all()),key);assert.throws(()=>originalPlan('x','student/Nothing'));assert.equal(templateOf('nowhere',[{source:{home:'nowhere',template:'__proto__/x'}}]),'');l.db.close();
});
