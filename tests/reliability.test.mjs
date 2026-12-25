import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {Library,sha256,reduceEvents} from '../web/src/library.js';
import {InkStore} from '../web/src/ink.js';
import {createEditableArchive,inspectEditableArchive,importEditableArchive,recoverInterruptedArchives} from '../web/src/editable-archive.js';
import {packStoredZip,readStoredZip} from '../web/src/stored-zip.js';
import {CourseNotebooks} from '../web/src/course-notebooks.js';
import {SyncEngine,inkDocumentId} from '../web/src/sync.js';
const b=s=>new TextEncoder().encode(s);
const stroke={tool:'pen',color:'#222222',width:.004,points:[{x:.21,y:.13,pressure:.8},{x:.3,y:.4,pressure:.31}]};
const typed={kind:'text',x:.1,y:.2,w:.4,h:.15,text:'editable',color:'#202020',fontSize:.025,fontFamily:'sans',bold:false,italic:false,align:'left'};
test('Trash preserves originals, concurrent unseen delete wins and explicit purge is irreversible',async()=>{
 const a=await new Library({name:'trash-a'}).open(),c=await new Library({name:'trash-b'}).open();let d=await a.createNotebook('Test','ruled'),id=d.id;
 d=await a.addPage(id,'grid',d.pages[0].id);const page=d.pages[1].id;
 d=await a.addObject(id,page,typed);d=await a.addStudyReference(id,{id:'reference',pageId:page,kind:'pdf',url:'https://example.org/paper.pdf',pdfPage:2});
 await c.mergeEvents(await a.events(id));d=await a.trashPage(id,page);assert.equal(d.pages.length,1);assert.equal(d.objects.length,1);assert.equal(d.study.references.length,0);assert.equal(d.hiddenPageReferences.length,1);
 await c.trashPage(id,page);await a.restoreTrash(id,'page',page);await a.mergeEvents(await c.events(id));assert.equal((await a.get(id)).trashPages.length,1);
 d=await a.restoreTrash(id,'page',page);await c.mergeEvents(await a.events(id));assert.equal((await c.get(id)).pages.length,2);assert.equal(d.study.references[0].id,'reference');
 await a.trashReference(id,'reference');await assert.rejects(a.purgeTrash(id,'reference','reference','bad'),/confirm/);
 await a.restoreTrash(id,'reference','reference');await a.trashDocument(id);assert.equal((await a.list()).length,0);assert.equal((await a.list({includeTrashed:true})).length,1);await a.restoreTrash(id);assert.equal((await a.list()).length,1);
 await a.trashPage(id,page);await a.purgeTrash(id,'page',page,'DELETE PERMANENTLY');d=await a.get(id);assert.equal(d.pages.length,1);assert.equal(d.objects.length,0);assert.equal(d.study.references.length,0);await assert.rejects(a.restoreTrash(id,'page',page),/not found/);
 await a.trashDocument(id);await a.purgeTrash(id,'document',null,'DELETE PERMANENTLY');await c.mergeEvents(await a.events(id));assert.ok((await c.get(id)).deleted);await assert.rejects(c.restoreTrash(id),/permanently/);
});
test('editable exact archive roundtrip: raw ink and tombstones, media/text, hidden page/ref, independent identity',async()=>{
 const a=await new Library({name:'archive-a'}).open(),c=await new Library({name:'archive-c'}).open(),ink=await InkStore.open();let d=await a.createNotebook('Archive','dot');const id=d.id,p=d.pages[0].id;d=await a.addPage(id,'grid',p);const p2=d.pages[1].id;
 const s=await ink.addStroke(id,p,stroke),erase=await ink.addStroke(id,p,{...stroke,color:'#888888'});await ink.erase(id,p,[erase.id]);await ink.addStroke(id,p2,stroke);
 d=await a.addObject(id,p,typed);d=await a.addStudyReference(id,{id:'ref-a',pageId:p2,kind:'video',url:'https://youtu.be/abcd',timestamp:754});
 const data=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lIgAAAAASUVORK5CYII=','base64')),hash=await sha256(data);
 d=await a.addObject(id,p,{kind:'image',x:.1,y:.6,w:.2,h:.2,mime:'image/png',assetHash:hash,assetSize:data.length,pixelWidth:1,pixelHeight:1,name:'photo.png'},{bytes:data});
 d=await a.organizeStudy(id,{folder:'Course',tags:['robot'],pinned:true});d=await a.trashPage(id,p2);
 const file=await createEditableArchive(d,{library:a,ink});const snap=await inspectEditableArchive(file);assert.equal(snap.trash.length,1);assert.equal(snap.assets.size,1);
 const restored=await importEditableArchive(file,{library:c,ink});assert.notEqual(restored.id,id);assert.deepEqual(restored.pages,d.pages);assert.deepEqual(restored.trashPages,d.trashPages);assert.deepEqual(restored.objects,d.objects);assert.deepEqual(await c.asset(restored.id,hash),data);
 const ops=await ink.getOperations(restored.id,p);assert.deepEqual(ops.map(op=>({...op,doc:id})),await ink.getOperations(id,p));assert.equal((await ink.pending(restored.id,p)).length,ops.length);assert.deepEqual(await ink.getPage(restored.id,p),[s]);
 const visible=await c.restoreTrash(restored.id,'page',p2);assert.equal(visible.study.references[0].timestamp,754);assert.equal((await ink.getPage(restored.id,p2)).length,1);
 assert.equal((await a.get(id)).pages.length,1);ink.close();
});
test('PDF original exact archive and corrupted data, unexpected ZIP paths, duplicate entry, truncation',async()=>{
 const a=await new Library({name:'archive-pdf'}).open(),c=await new Library({name:'archive-pdf-copy'}).open(),ink=await InkStore.open();
 const pdf=b('%PDF-1.7\n synthetic test body');let d=await a.importPdf('paper',pdf,{source:{provider:'google',id:'private-token-not-exported'}});d=await a.update(d.id,{pages:[{id:'pdf-1',template:'blank'},{id:'pdf-2',template:'blank'}]});
 await ink.addStroke(inkDocumentId(d),'pdf-2',stroke);const archive=await createEditableArchive(d,{library:a,ink});const entries=await readStoredZip(archive),manifest=new TextDecoder().decode(await entries.get('manifest.json').read());assert.ok(!manifest.includes('private-token-not-exported'));const restored=await importEditableArchive(archive,{library:c,ink});assert.deepEqual(await c.bytes(restored.id),pdf);assert.equal((await ink.getPage(inkDocumentId(restored),'pdf-2')).length,1);
 const bytes=new Uint8Array(await archive.arrayBuffer());bytes[45]^=1;await assert.rejects(inspectEditableArchive(new Blob([bytes])),/CRC|integrity|Invalid/);await assert.rejects(inspectEditableArchive(archive.slice(0,-1)),/Invalid/);
 assert.throws(()=>packStoredZip([{name:'../secret',bytes:b('abc')}]),/Invalid/);assert.throws(()=>packStoredZip([{name:'manifest.json',bytes:b('a')},{name:'manifest.json',bytes:b('b')}]),/Invalid/);
 const abort=new AbortController();abort.abort();await assert.rejects(importEditableArchive(archive,{library:c,ink,signal:abort.signal}),/Aborted/);assert.equal((await c.list()).length,1);ink.close();
});
test('course Trash does not recreate offline; explicit confirmed permanent removal creates new deterministic generation online',async()=>{
 const library=await new Library({name:'course-trash'}).open(),ink=await InkStore.open();const files=new Map(),accountId='fake-id',adapter={listConnections:async()=>[{provider:'google',accountId}],listPrivate:async(p,prefix)=>[...files].filter(([k])=>k.startsWith(prefix)).map(([path,v])=>({path,hash:v.hash,size:v.bytes.length})),readPrivate:async(p,k)=>files.get(k)?.bytes,uploadPrivate:async(p,k,bytes)=>{const hash=await sha256(bytes);files.set(k,{hash,bytes});return{path:k,hash}}};
 const sync=new SyncEngine(library,ink,{cloudAdapter:adapter}),courses=new CourseNotebooks({library,ink,cloudAdapter:adapter,sync}),ctx={courseId:'course',courseTitle:'Course',dayId:'day',dayTitle:'Day'};
 const first=await courses.open(ctx,{online:true}),id=first.document.id;await library.trashDocument(id);await assert.rejects(courses.open(ctx,{online:false}),/Trash/);await library.restoreTrash(id);assert.equal((await courses.open(ctx,{online:false})).document.id,id);
 await library.trashDocument(id);await library.purgeTrash(id,'document',null,'DELETE PERMANENTLY');await assert.rejects(courses.open(ctx,{online:false}),/Connect/);
 const fresh=await courses.open(ctx,{online:true});assert.notEqual(fresh.document.id,id);assert.equal(fresh.document.course.generation,1);
 assert.equal((await courses.open(ctx,{online:false})).document.id,fresh.document.id);
 ink.close();
});
import {NotebookLock} from '../web/src/notebook-lock.js';
test('lock is optional, native proof exact scoped and expiring, web fail-closed, concurrent lock wins',async()=>{
 const a=await new Library({name:'lock-a'}).open(),bdb=await new Library({name:'lock-b'}).open(),doc=await a.createNotebook('Private study');let owner='ownerA',now=Date.now(),cleared=[];
 const authenticator=async request=>({...request,verified:true,expiresAt:now+30000});
 const lock=new NotebookLock({library:a,owner:async()=>owner,authenticate:authenticator,onRelock:id=>cleared.push(id),now:()=>now});
 assert.equal(await lock.canRead(doc.id),true);let enabled=await lock.enable(doc.id);assert.equal(enabled.locked,true);assert.equal(await lock.canRead(doc.id),true);
 const web=new NotebookLock({library:a,owner:async()=>owner,authenticate:null});assert.equal(await web.canRead(doc.id),false);await assert.rejects(web.unlock(doc.id),/unavailable/);
 lock.relock(doc.id);assert.equal(await lock.canRead(doc.id),false);await lock.unlock(doc.id);owner='ownerB';assert.equal(await lock.canRead(doc.id),false);
 owner='ownerA';await lock.unlock(doc.id);now+=16*60*1000;assert.equal(await lock.canRead(doc.id),false);assert.ok(cleared.includes(doc.id));
 const bad=new NotebookLock({library:a,owner:async()=>owner,authenticate:async request=>({...request,challenge:'wrong',verified:true,expiresAt:now+1000}),now:()=>now});await assert.rejects(bad.unlock(doc.id),/cancelled/);assert.equal(await bad.canRead(doc.id),false);
 let finish;const late=new NotebookLock({library:a,owner:async()=>owner,authenticate:request=>new Promise(resolve=>{finish=()=>resolve({...request,verified:true,expiresAt:now+1000});}),now:()=>now});const pending=late.unlock(doc.id);while(!finish)await new Promise(r=>setTimeout(r,0));late.relock();finish();await assert.rejects(pending,/expired/);
 await bdb.mergeEvents(await a.events(doc.id));await lock.disable(doc.id);assert.equal((await a.get(doc.id)).locked,undefined);const current=await bdb.get(doc.id);
 // A concurrent lock addition that a disabling client had not observed wins.
 await bdb.mergeEvents([{id:'lock-concurrent',docId:doc.id,kind:'patch',clock:Date.now()+1,payload:{lock:{action:'lock'}}}]);await a.mergeEvents(await bdb.events(doc.id));assert.equal((await a.get(doc.id)).locked,true);assert.deepEqual((await a.get(doc.id)).lockTokens,['lock-concurrent']);assert.equal(await lock.canRead(doc.id),false);lock.relock();
});

test('interrupted unpublished ink stage is cleaned without touching published document or active import',async()=>{
 const library=await new Library({name:'stage-test'}).open(),ink=await InkStore.open();const published=await library.createNotebook('Published'),page=published.pages[0].id,old=crypto.randomUUID(),active=crypto.randomUUID();
 for(const id of [published.id,old,active]){await ink.addStroke(id,page,stroke);await library.setCacheState('archive-stage:'+id,{id,inkId:id,pages:[page],time:id===active?Date.now():Date.now()-90000000});}
 await recoverInterruptedArchives({library,ink});assert.equal((await ink.getPage(old,page)).length,0);assert.equal((await ink.getPage(published.id,page)).length,1);assert.equal((await ink.getPage(active,page)).length,1);assert.equal((await library.importStages()).length,1);ink.close();
});
test('locked course does not add unseen sections or source until verified',async()=>{
 const library=await new Library({name:'course-locked'}).open(),ink=await InkStore.open(),cloud={listConnections:async()=>[{provider:'google',accountId:'a'}]},sync={bindingFor:async id=>library.cacheState('binding:'+id)},courses=new CourseNotebooks({library,ink,cloudAdapter:cloud,sync});
 const ctx={courseId:'course',courseTitle:'Course',dayId:'day1',dayTitle:'Day 1'},first=await courses.open(ctx,{online:false});await library.setNotebookLock(first.document.id,true,[]);
 const locked=await courses.open({...ctx,dayId:'day2',dayTitle:'Day 2',sourceUrl:'https://learn.societyofmind.co/c++/?course=course'},{online:false});
 assert.equal(locked.locked,true);assert.equal((await library.get(first.document.id)).pages.length,1);assert.equal((await library.get(first.document.id)).study.references.length,0);
 courses.canReadLocked=async()=>true;const unlocked=await courses.open({...ctx,dayId:'day2',dayTitle:'Day 2',sourceUrl:'https://learn.societyofmind.co/c++/?course=course'},{online:false});assert.equal(unlocked.document.pages.length,2);assert.equal(unlocked.document.study.references.length,1);ink.close();
});

test('system credential activity may hide WebView but never retains old grants or authorizes a hidden/wrong owner',async()=>{
 const l=await new Library({name:'lock-credential-return'}).open(),d1=await l.createNotebook('A'),d2=await l.createNotebook('B');await l.setNotebookLock(d1.id,true,[]);await l.setNotebookLock(d2.id,true,[]);
 let visible=true,owner='A',resolve=null;const auth=req=>new Promise(r=>{resolve=value=>r({...req,verified:true,expiresAt:Date.now()+30000,...value});});const lock=new NotebookLock({library:l,owner:async()=>owner,isVisible:()=>visible,authenticate:auth});
 const first=lock.unlock(d1.id);while(!resolve)await new Promise(r=>setTimeout(r,0));resolve();await first;assert.equal(await lock.canRead(d1.id),true);
 resolve=null;const second=lock.unlock(d2.id);while(!resolve)await new Promise(r=>setTimeout(r,0));visible=false;lock.background();assert.equal(await lock.canRead(d1.id),false);assert.equal(await lock.canRead(d2.id),false);
 resolve();await new Promise(r=>setTimeout(r,80));assert.equal(await lock.canRead(d2.id),false);visible=true;await second;assert.equal(await lock.canRead(d1.id),false);assert.equal(await lock.canRead(d2.id),true);
 resolve=null;const wrong=lock.unlock(d1.id);while(!resolve)await new Promise(r=>setTimeout(r,0));visible=false;lock.background();resolve();owner='B';visible=true;await assert.rejects(wrong,/changed/);assert.equal(await lock.canRead(d1.id),false);
 owner='A';resolve=null;const cancelled=lock.unlock(d1.id);while(!resolve)await new Promise(r=>setTimeout(r,0));visible=false;lock.background();lock.cancelPending();visible=true;resolve();await assert.rejects(cancelled,/expired/);assert.equal(await lock.canRead(d1.id),false);lock.relock();
});
