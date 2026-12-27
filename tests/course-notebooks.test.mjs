import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {Library,sha256} from '../web/src/library.js';
import {CourseNotebooks,courseNotebookId,courseSectionPageId,pagesFor} from '../web/src/course-notebooks.js';
import {SyncEngine} from '../web/src/sync.js';
import {referenceUrl} from '../web/src/study.js';
import {pcmWav} from '../web/src/audio.js';
const context={courseId:'private-mit',courseTitle:'MIT Manipulation',dayId:'day-2',dayTitle:'Day 2',topicId:'topic-1',topicTitle:'Grasping',sourceUrl:'https://learn.societyofmind.co/c++/?course=private-mit',conceptIds:['grasping']};
const sections=[{dayId:'day-1',dayTitle:'Day 1'},{dayId:'day-1',dayTitle:'Day 1',topicId:'a',topicTitle:'Intro'},{dayId:'day-2',dayTitle:'Day 2'},context];
const makeInk=()=>{const pending=[],remote=[];return {pending,remote,pendingPages:async()=>pending.map(op=>({doc:op.doc,page:op.page})),pending:undefined,queue(op){pending.push(op);},async pending(d,p){return pending.filter(op=>op.doc===d&&op.page===p);},async markSynced(d,p,ids){for(let i=pending.length-1;i>=0;i--)if(ids.includes(pending[i].id))pending.splice(i,1);},async mergeRemote(d,p,ops){for(const op of ops)if(!remote.some(x=>x.id===op.id))remote.push(op);}};};
function server(){let accountId='account-a',connected=true,offline=false;const maps=new Map();const bucket=()=>{if(!maps.has(accountId))maps.set(accountId,new Map());return maps.get(accountId);};const check=opts=>{if(!connected||offline)throw Error('offline');if(opts.accountId!==accountId)throw Error('account mismatch');};
 const adapter={listConnections:async()=>connected?[{provider:'google',accountId}]:[],listPrivate:async(p,prefix,opts)=>{check(opts);return [...bucket()].filter(([path])=>path.startsWith(prefix)).map(([path,v])=>({path,hash:v.hash,size:v.bytes.length}));},readPrivate:async(p,path,opts)=>{check(opts);return bucket().get(path)?.bytes;},uploadPrivate:async(p,path,bytes,opts)=>{check(opts);assert.ok(path.length<=135);const hash=await sha256(bytes);const old=bucket().get(path);if(old&&old.hash!==hash)throw Error('immutable conflict');bucket().set(path,{hash,bytes});return {path,hash};}};
 return {adapter,bucket,setAccount:id=>accountId=id,setConnected:v=>connected=v,setOffline:v=>offline=v};}
async function device(name,adapter){const library=await new Library({name}).open(),ink=makeInk(),sync=new SyncEngine(library,ink,{cloudAdapter:adapter}),courses=new CourseNotebooks({library,ink,cloudAdapter:adapter,sync});return {library,ink,sync,courses};}
test('concurrent first-open converges, full template, offline durability, no stale overwrites, account isolation',async()=>{
 const srv=server(),a=await device('course-a',srv.adapter),b=await device('course-b',srv.adapter);
 const [ra,rb]=await Promise.all([a.courses.open({...context,sections},{online:false}),b.courses.open({...context,sections},{online:false})]);
 assert.equal(ra.document.id,rb.document.id);assert.equal(ra.pageId,rb.pageId);
 assert.equal(ra.document.pages.length,4);assert.equal(ra.document.pages.at(-1).context.topicTitle,'Grasping');
 const docId=ra.document.id,pg=ra.pageId;const id=crypto.randomUUID();a.ink.queue({id,doc:docId,page:pg,time:Date.now(),kind:'add',stroke:{id,tool:'pen',color:'#112233',width:.01,points:[{x:.1,y:.2,pressure:.5}]}});
 let doc=await a.courses.addPage(docId,context,pg,'grid');const extra=doc.pages.find(p=>p.id!==pg&&p.context.topicId==='topic-1');assert.equal(extra.template,'grid');
 await a.library.setPageTemplate(docId,pg,'dot');
 await a.library.update(docId,{title:'My notebook'});
 await a.library.addObject(docId,extra.id,{kind:'text',text:'My own note',x:.1,y:.1,w:.3,h:.2,fontSize:.03,color:'#112233',fontFamily:'sans',bold:false,italic:false,align:'left'});
 await b.courses.addPage(docId,context,pg,'blank');
 srv.setOffline(true);await assert.rejects(a.sync.sync('google'),/offline/);srv.setOffline(false);
 await a.sync.sync('google');await b.sync.sync('google');await a.sync.sync('google');await b.sync.sync('google');
 doc=await a.library.get(docId);assert.equal(doc.pages.length,6);assert.equal(doc.pages.find(p=>p.id===pg).template,'dot');
 assert.equal(doc.title,'My notebook');assert.equal(doc.objects.length,1);assert.equal(b.ink.remote.length,1);
 assert.deepEqual((await b.library.get(docId)).pages,doc.pages);
 const revised=await b.courses.open({...context,topicTitle:'Renamed curriculum heading',sections:[...sections,{dayId:'day-3',dayTitle:'New day'}]});
 assert.equal(revised.document.pages.length,7);assert.equal(revised.document.pages.find(p=>p.id===pg).context.topicTitle,'Grasping');
 assert.equal(revised.document.pages.find(p=>p.id===pg).template,'dot');assert.equal(revised.document.title,'My notebook');
 await a.sync.sync('google'); // b local change not uploaded yet
 await b.sync.sync('google');await a.sync.sync('google');
 assert.equal((await a.library.get(docId)).pages.length,7);
 const reopened=await device('course-a',srv.adapter);assert.equal((await reopened.courses.list()).length,1);
 srv.setAccount('account-b');assert.equal((await reopened.courses.list()).length,0);await assert.rejects(reopened.courses.assertAccess(doc),/account/);
 const other=await reopened.courses.open({...context,sections},{online:false});assert.notEqual(other.document.id,docId);assert.equal(other.document.objects.length,0);await reopened.sync.sync('google');assert.ok([...srv.bucket().keys()].every(k=>!k.includes(docId)));
 srv.setConnected(false);assert.equal((await reopened.courses.list()).length,0);await assert.rejects(reopened.courses.open(context),/Connect/);
});
test('section identity/path length and template guard',async()=>{
 const a=await courseNotebookId('account','course'),b=await courseNotebookId('different','course'),p=await courseSectionPageId(context);
 assert.notEqual(a,b);assert.equal(p,await courseSectionPageId({...context,topicTitle:'new'}));assert.ok(('i/'+a+'/'+p+'/'+'1'.repeat(32)+'.bin').length<=135);
 const srv=server(),d=await device('course-id',srv.adapter);const opened=await d.courses.open({...context,sections},{online:false});
 await assert.rejects(d.library.deletePage(opened.document.id,opened.pageId),/cannot be deleted/);
 await assert.rejects(d.courses.addPage(opened.document.id,{...context,courseId:'other',sourceUrl:undefined}),/match/);
 await assert.rejects(d.courses.open({...context,sourceUrl:'javascript:alert(1)'}),/HTTPS/);
 assert.equal(pagesFor(opened.document,'day-2').length,2);
 const day={...context,topicId:undefined,topicTitle:undefined};await assert.rejects(d.courses.addPage(opened.document.id,day,opened.pageId),/different section/);
 const next=await d.courses.addPage(opened.document.id,day,null,'grid');const daySection=await courseSectionPageId(day);const dayIndex=next.pages.findIndex(p=>p.id===daySection);assert.equal(next.pages[dayIndex+1].template,'grid');assert.equal(next.pages[dayIndex+1].context.topicId,undefined);
});
test('a Learn notebook moved to Trash in Notebooks stays there when its lesson is opened again, and Restore brings everything back',async()=>{
 const srv=server(),notes=await device('trash-notes',srv.adapter),learn=await device('trash-learn',srv.adapter),fresh=await device('trash-fresh',srv.adapter);
 const opened=await learn.courses.open({...context,sections}),id=opened.document.id;
 await learn.library.addObject(id,opened.pageId,{kind:'text',text:'Keep me',x:.1,y:.1,w:.3,h:.2,fontSize:.03,color:'#112233',fontFamily:'sans',bold:false,italic:false,align:'left'});
 await learn.sync.sync('google');await notes.sync.sync('google');
 await notes.library.trashDocument(id);await notes.sync.sync('google');
 assert.deepEqual((await notes.library.list()).map(d=>d.id),[]);
 // A device that hasn't heard yet can still write; the notebook stays in Trash all the same.
 await learn.library.addObject(id,opened.pageId,{kind:'text',text:'Late',x:.2,y:.3,w:.3,h:.2,fontSize:.03,color:'#112233',fontFamily:'sans',bold:false,italic:false,align:'left'});
 await learn.sync.sync('google');await fresh.sync.sync('google');
 for(const d of [learn,fresh]){await assert.rejects(d.courses.open({...context,sections}),/in Trash/);assert.deepEqual((await d.courses.list()).map(x=>x.id),[]);}
 await notes.sync.sync('google');await notes.library.restoreTrash(id);await notes.sync.sync('google');await learn.sync.sync('google');
 const back=await learn.courses.open({...context,sections});assert.equal(back.document.id,id);
 assert.deepEqual(back.document.objects.map(o=>o.text).sort(),['Keep me','Late']);
});
test('ordinary Drive notebooks appear across both apps, local or other-account notebooks do not',async()=>{
 const srv=server(),a=await device('ordinary-a',srv.adapter),b=await device('ordinary-b',srv.adapter);
 const local=await a.library.createNotebook('Local keep private');
 const regular=await a.courses.createDriveNotebook('Shared private notebook','grid','account-a');
 assert.deepEqual((await a.courses.listDrive()).map(d=>d.id),[regular.id]);
 await a.sync.sync('google');await b.sync.sync('google');
 assert.deepEqual((await b.courses.listDrive()).map(d=>d.id),[regular.id]);
 assert.equal(await b.library.get(local.id),undefined);
 await assert.rejects(a.courses.assertDriveNotebook(local),/local-only/);
 srv.setAccount('account-b');assert.deepEqual(await a.courses.listDrive(),[]);
 await assert.rejects(a.courses.createDriveNotebook('Wrong account','blank','account-a'),/changed/);
 await assert.rejects(a.courses.assertDriveNotebook(regular),/storage account/);
 assert.equal(srv.bucket().size,0);
});
test('300-page notebook, bounded template batches, section reorder/delete and syllabus churn',async()=>{
 const srv=server(),a=await device('large-a',srv.adapter),b=await device('large-b',srv.adapter);
 const large=Array.from({length:300},(_,i)=>({dayId:'day-'+(i+1),dayTitle:'Day '+(i+1)}));
 const c={...context,dayId:'day-150',dayTitle:'Day 150',topicId:undefined,topicTitle:undefined,sections:large};
 const opened=await a.courses.open(c,{online:false});const id=opened.document.id,anchor=opened.pageId;
 assert.equal(opened.document.pages.length,300);
 assert.equal((await a.library.events(id)).filter(e=>e.kind==='course-template').length,3);
 let doc=await a.courses.addPage(id,c,anchor,'grid'),p1=doc.pages.find(p=>p.template==='grid');
 doc=await a.courses.addPage(id,c,p1.id,'dot');const p2=doc.pages.find(p=>p.template==='dot');
 doc=await a.library.movePage(id,p2.id,doc.pages.findIndex(p=>p.id===p1.id));
 assert.deepEqual(pagesFor(doc,c.dayId).map(p=>p.id),[anchor,p2.id,p1.id]);
 await assert.rejects(a.library.movePage(id,p1.id,0),/same course section/);
 await assert.rejects(a.library.movePage(id,anchor,doc.pages.findIndex(p=>p.id===p1.id)),/same course section/);
 await a.sync.sync('google');await b.sync.sync('google');
 await b.library.deletePage(id,p1.id);await b.sync.sync('google');await a.sync.sync('google');
 assert.equal((await a.library.get(id)).pages.length,301);
 const changed=large.slice(10).reverse().map(p=>({...p,dayTitle:'Updated '+p.dayTitle}));
 changed.push({dayId:'extra-day',dayTitle:'Extra day'});
 const late=await a.courses.open({...c,dayTitle:'Edited days',sections:changed},{online:false});
 assert.equal(late.document.pages.length,302);
 assert.equal(late.document.pages.find(p=>p.id===anchor).context.dayTitle,'Day 150');
 assert.equal(late.document.pages.filter(p=>p.id===p1.id).length,0);
 assert.equal(late.document.pages[0].context.dayId,'day-1');
 await a.sync.sync('google');await b.sync.sync('google');assert.deepEqual((await b.library.get(id)).pages,late.document.pages);
});
test('partial metadata upload, no duplicate root/doc, reconnect and account switch preserve pending ink/assets',async()=>{
 const srv=server(),base=srv.adapter;let disrupted=true,attempts=0;
 const adapter={...base,uploadPrivate:async(p,path,bytes,opts)=>{if(path.startsWith('m/'))attempts++;if(disrupted&&path.startsWith('m/')&&attempts===2)throw Error('token expired');return base.uploadPrivate(p,path,bytes,opts);}};
 const a=await device('partial-course-a',adapter),b=await device('partial-course-b',adapter);
 const r=await a.courses.open({...context,sections},{online:false});let doc=r.document;
 const png=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/i9sAAAAASUVORK5CYII=','base64'));
 const assetHash=await sha256(png);
 doc=await a.library.addObject(doc.id,r.pageId,{kind:'image',x:.1,y:.1,w:.3,h:.3,pixelWidth:1,pixelHeight:1,assetHash,assetSize:png.length,name:'screenshot',mime:'image/png'},{bytes:png});
 doc=await a.library.addObject(doc.id,r.pageId,{kind:'text',text:'Handwriting transcription',x:.1,y:.45,w:.5,h:.2,fontSize:.03,color:'#112233',fontFamily:'handwriting',bold:false,italic:false,align:'left'});
 const wav=pcmWav(new Float32Array(1600),16000),audioHash=await sha256(wav);
 doc=await a.library.addObject(doc.id,r.pageId,{kind:'audio',x:.1,y:.7,w:.5,h:.15,assetHash:audioHash,assetSize:wav.length,name:'Voice fixture',mime:'audio/wav',durationMs:100},{bytes:wav});
 await assert.rejects(a.sync.sync('google'),/expired/);
 disrupted=false;await a.sync.sync('google');await b.sync.sync('google');
 const copy=await b.library.get(doc.id);assert.equal(copy.objects.length,3);assert.deepEqual(await b.library.asset(copy.id,audioHash),wav);assert.equal(copy.objects.find(o=>o.kind==='text').fontFamily,'handwriting');
 assert.deepEqual(await b.library.asset(copy.id,assetHash),png);
 assert.equal((await b.courses.listDrive()).length,1);
 // Stale cached token unavailable, but verified account remains visible offline.
 srv.setOffline(true);assert.equal((await a.courses.listDrive()).length,1);const offline=await a.courses.open(context,{online:false});assert.equal(offline.document.id,doc.id);
 srv.setAccount('unrelated');assert.equal((await a.courses.listDrive()).length,0);assert.equal(srv.bucket().size,0);
 srv.setOffline(false);srv.setAccount('account-a');assert.equal((await a.courses.listDrive())[0].id,doc.id);
 await a.sync.sync('google');await b.sync.sync('google');assert.deepEqual((await b.library.get(doc.id)).objects,doc.objects);
});
test('source references dedupe by exact page/time, preserve canonical SPA route, synchronize, and honor user removal',async()=>{
 const srv=server(),a=await device('reference-a',srv.adapter),b=await device('reference-b',srv.adapter);
 const source={...context,sourceUrl:'https://learn.societyofmind.co/c++/?course=private-mit&item=topic-1&source=0&notePage=17#/day/2',sourceLabel:'Lecture slides',sourcePage:17};
 const open=await a.courses.open({...source,sections},{online:false});
 const initial=open.document.study.references[0];assert.equal(initial.kind,'pdf');assert.equal(initial.pdfPage,17);assert.equal(referenceUrl(initial),source.sourceUrl);
 const repeat=await a.courses.open({...source,sourceLabel:'Renamed source'},{online:false});assert.equal(repeat.document.study.references.length,1);
 assert.equal((await a.library.events(open.document.id)).filter(e=>e.kind==='study-add').length,1);
 const v={...context,sourceUrl:'https://learn.societyofmind.co/c++/?course=private-mit&item=topic-1&source=1&noteTime=42#/day/2',sourceLabel:'Lecture video',sourceTime:42};
 const other=await a.courses.addReference(open.document.id,open.pageId,v);assert.equal(other.study.references.length,2);assert.equal(other.study.references.find(r=>r.kind==='video').timestamp,42);
 const newNote=await a.courses.createDriveNotebook('Ordinary notes');const linked=await a.courses.addReference(newNote.id,newNote.pages[0].id,v);assert.equal(linked.study.references.length,1);
 await a.sync.sync('google');await b.sync.sync('google');assert.deepEqual((await b.library.get(open.document.id)).study.references,other.study.references);
 await b.library.removeStudyReference(open.document.id,initial.id);await b.sync.sync('google');await a.sync.sync('google');
 const after=await a.courses.open(source,{online:false});assert.equal(after.document.study.references.length,1);
 // An explicit re-save after deletion creates a new generation, not a false
 // success; simultaneous explicit saves from equal history still dedupe.
 const [savedA,savedB]=await Promise.all([a.courses.addReference(open.document.id,open.pageId,source,{explicit:true}),b.courses.addReference(open.document.id,open.pageId,source,{explicit:true})]);
 const refA=savedA.study.references.find(r=>r.kind==='pdf'),refB=savedB.study.references.find(r=>r.kind==='pdf');assert.notEqual(refA.id,initial.id);assert.equal(refA.id,refB.id);
 await a.sync.sync('google');await b.sync.sync('google');assert.equal((await b.library.get(open.document.id)).study.references.filter(r=>r.kind==='pdf').length,1);
 const again=await b.courses.addReference(open.document.id,open.pageId,source,{explicit:true});assert.equal(again.study.references.filter(r=>r.kind==='pdf').length,1);
 await assert.rejects(a.courses.open({...context,sourceUrl:'https://evil.example/a'}),/canonical/);
 await assert.rejects(a.courses.open({...context,sourceUrl:'https://learn.societyofmind.co/c++/?token=secret'}),/canonical/);
});
test('cached contextual open never waits for Drive, background sync discovers tombstone, uncached open checks remote before creating',async()=>{
 const srv=server(),base=srv.adapter;let inventories=0,block=false,release;
 const adapter={...base,listPrivate:async(...args)=>{inventories++;if(block)await new Promise(resolve=>release=resolve);return base.listPrivate(...args);}};
 const a=await device('cached-open-a',adapter),b=await device('cached-open-b',adapter);
 const r=await a.courses.open({...context,sections});assert.ok(inventories>0);
 await a.sync.sync('google');await b.sync.sync('google');const id=r.document.id;
 const prior=inventories;block=true;
 const opened=await Promise.race([a.courses.open(context),new Promise((_,reject)=>setTimeout(()=>reject(Error('cached open blocked by Drive')),500))]);
 assert.equal(opened.document.id,id);assert.equal(inventories,prior,'cached open must not perform cloud inventory');
 block=false;
 await b.library.remove(id);await b.sync.sync('google');await a.sync.sync('google');
 assert.equal((await a.library.get(id)).deleted,true);await assert.rejects(a.courses.open(context),/unavailable/);
 const fresh=await device('cached-open-fresh',adapter);await assert.rejects(fresh.courses.open(context),/unavailable/);assert.equal((await fresh.library.get(id)).deleted,true);assert.deepEqual(await fresh.courses.listDrive(),[]);
});
test('syllabus adds day/topic anchors in order without moving user pages; concurrent offline reconciliation converges',async()=>{
 const srv=server(),a=await device('anchor-a',srv.adapter),b=await device('anchor-b',srv.adapter);
 const day=(id,title)=>({dayId:id,dayTitle:title}),topic=(id,title,tid,t)=>({...day(id,title),topicId:tid,topicTitle:t});
 const d1=day('d1','First Day'),t1=topic('d1','First Day','a','Topic A'),d2=day('d2','Second Day'),t2=topic('d2','Second Day','b','Topic B');
 const course={courseId:'anchors',courseTitle:'Anchored Course',...d1,sections:[d1,t1,d2,t2]};
 const first=await a.courses.open(course,{online:false}),id=first.document.id;
 const t1Page=await courseSectionPageId({...course,...t1});
 const withExtra=await a.courses.addPage(id,{...course,...t1},t1Page,'grid'),extra=withExtra.pages.find(p=>p.template==='grid');
 const originalIds=withExtra.pages.map(p=>p.id);
 await a.sync.sync('google');await b.sync.sync('google');
 const before=day('d0','New orientation'),newTopic=topic('d1','Updated first day','c','Topic C'),mid=day('d15','New middle day'),newSecond=topic('d2','Second Day','d','Topic D');
 const revision={...course,...newTopic,sections:[before,{...d1,dayTitle:'Updated first day'},t1,newTopic,mid,d2,t2,newSecond]};
 const [ra,rb]=await Promise.all([a.courses.open(revision,{online:false}),b.courses.open(revision,{online:false})]);
 const expected=['d0:','d1:','d1:a','d1:a','d1:c','d15:','d2:','d2:b','d2:d'];
 const shape=doc=>doc.pages.map(p=>p.context.dayId+':'+(p.context.topicId||''));
 assert.deepEqual(shape(ra.document),expected);assert.deepEqual(shape(rb.document),expected);
 assert.deepEqual(ra.document.pages.filter(p=>originalIds.includes(p.id)).map(p=>p.id),originalIds);
 assert.equal(ra.document.pages.find(p=>p.id===extra.id).template,'grid');
 assert.equal(ra.document.pages.find(p=>p.id===first.pageId).context.dayTitle,'First Day');
 await a.sync.sync('google');await b.sync.sync('google');await a.sync.sync('google');
 assert.deepEqual((await a.library.get(id)).pages,(await b.library.get(id)).pages);
 const changed=await a.courses.open({...revision,sections:[d2,newSecond,t2,d1,newTopic,t1]},{online:false});
 assert.deepEqual(shape(changed.document),expected); // never reorder/delete historical pages
});
