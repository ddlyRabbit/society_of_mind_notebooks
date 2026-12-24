import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {Library,sha256} from '../web/src/library.js';
import {CourseNotebooks,courseNotebookId,courseSectionPageId,pagesFor} from '../web/src/course-notebooks.js';
import {SyncEngine} from '../web/src/sync.js';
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
 await assert.rejects(d.courses.addPage(opened.document.id,{...context,courseId:'other'}),/match/);
 await assert.rejects(d.courses.open({...context,sourceUrl:'javascript:alert(1)'}),/HTTPS/);
 assert.equal(pagesFor(opened.document,'day-2').length,2);
});
