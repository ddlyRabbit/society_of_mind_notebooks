import test from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {MeetingStorage,MeetingCloud,audioPath,deletionPath,deletionBytes} from '../web/src/meeting-storage.js';
import {scopeHash,sha256,extractSummary,summarizeMeetingSources,matchingDigitalEcho,timelineGap,chunkRecord,transcriptSegment} from '../web/src/meeting-model.js';
import {configureCloudForTests,physicalName,deletePrivateAudioSession} from '../web/src/cloud.js';
const id='6f4d0cb0-8232-4af6-b38c-7fc8c460e937',id2='5f4d0cb0-8232-4af6-b38c-7fc8c460e937';
const authority={docId:'doc1',sectionId:'sec1',binding:{provider:'google',accountId:'account1'}},bytes=Uint8Array.from([1,2,3,4,5,6]);
async function fixture(i=0){return chunkRecord({recordingId:id,index:i,startMs:15000*i,durationMs:1000,mime:'audio/mp4',size:bytes.length,sha256:await sha256(bytes)});}
test('scoped durable chunk writes, immutable conflict, digest rejection, permanent deletion cannot resurrect',async()=>{
 const db=new MeetingStorage(new IDBFactory()),scope=await scopeHash(authority),other=await scopeHash({...authority,binding:{provider:'google',accountId:'account2'}}),rec=await fixture();
 await db.put(scope,id,rec,bytes);assert.deepEqual(await db.read(scope,id,0),bytes);assert.equal(await db.read(other,id,0),null);assert.equal(await db.read(scope,id2,0),null);
 await assert.rejects(()=>db.put(scope,id,rec,Uint8Array.from([0,0,0,0,0,0])),/integrity/);
 const wrong=Uint8Array.from([6,5,4,3,2,1]);await assert.rejects(async()=>db.put(scope,id,{...rec,sha256:await sha256(wrong)},wrong),/conflicting/i);
 await db.purge(scope,id);assert.deepEqual(await db.list(scope,id),[]);await assert.rejects(()=>db.put(scope,id,rec,bytes),/permanently removed/);
 assert.deepEqual(timelineGap([rec,{...rec,index:1,startMs:2500,durationMs:500}],3500),[{fromMs:1000,toMs:2500},{fromMs:3000,toMs:3500}]);
});
test('two-device private audio convergence, permanent scoped tombstone and stale peer upload blocked',async()=>{
 const a=new MeetingStorage(new IDBFactory()),b=new MeetingStorage(new IDBFactory()),scope=await scopeHash(authority),rec=await fixture(),files=new Map(),remote={
  async listPrivate(provider,path,{accountId}){assert.equal(accountId,'account1');return [...files].filter(([key])=>key.startsWith(path)).map(([path,x])=>({path,hash:x.hash}));},
  async uploadPrivate(provider,path,bytes,{accountId}){assert.equal(accountId,'account1');const hash=await sha256(bytes),previous=files.get(path);if(previous)assert.equal(previous.hash,hash);else files.set(path,{hash,bytes:new Uint8Array(bytes)});},
  async readPrivate(provider,path,{accountId}){assert.equal(accountId,'account1');return files.get(path)?.bytes??null;},
  async deletePrivateAudioSession(provider,{scope,id},{accountId}){assert.equal(accountId,'account1');assert.ok(files.has(deletionPath(scope,id)));for(const k of [...files.keys()])if(k.startsWith('r/'+scope+'/'+id+'/')&&k.endsWith('.bin'))files.delete(k);}
 };
 const owner=async()=>({...authority,scope}),aa=new MeetingCloud({cloud:remote,authority:owner,scope,storage:a}),bb=new MeetingCloud({cloud:remote,authority:owner,scope,storage:b});
 files.set('p/other/original.pdf',{hash:'a'.repeat(64),bytes});files.set(audioPath(scope,id2,0),{hash:'b'.repeat(64),bytes});
 await a.put(scope,id,rec,bytes);assert.equal(await aa.upload(id,rec,bytes),true);const downloaded=await bb.read(id,rec);await b.put(scope,id,rec,downloaded);assert.deepEqual(await b.read(scope,id,0),bytes);
 const next=await fixture(1);
 await a.put(scope,id,next,bytes);
 assert.equal(await bb.reconcile(id,[rec,next]),'pending');
 assert.equal(await aa.reconcile(id,[rec,next],{origin:true}),'synced');
 assert.equal(await bb.reconcile(id,[rec,next]),'synced');
 assert.deepEqual(await b.read(scope,id,1),bytes);
 await assert.rejects(()=>bb.reconcile(id,[{...next,sha256:'a'.repeat(64)}]),/integrity/);
 await aa.erase(id);
 assert.equal(await bb.reconcile(id,[rec,next]),'deleted');assert.equal(await aa.storage.deleted(scope,id),true);assert.equal(await bb.upload(id,rec,bytes),false);assert.equal(await b.read(scope,id,0),null);
 assert.ok(files.has(deletionPath(scope,id))&&!files.has(audioPath(scope,id,0)));assert.ok(files.has('p/other/original.pdf')&&files.has(audioPath(scope,id2,0)));
});
test('an hour of audio costs one look at the list and one request a piece, several at a time',async()=>{
 const scope=await scopeHash(authority),owner=async()=>({...authority,scope}),files=new Map(),N=240,recs=await Promise.all(Array.from({length:N},(_,i)=>fixture(i)));let calls={list:0,up:0,down:0},now=0,most=0,cut=null;
 const slow=async f=>{most=Math.max(most,++now);await new Promise(r=>setTimeout(r,1));try{return await f();}finally{now--;}};
 const remote={listPrivate:async(p,path)=>{calls.list++;return [...files].filter(([k])=>k.startsWith(path)).map(([path,x])=>({path,hash:x.hash,id:'f'+path}));},
  uploadPrivate:async(p,path,b,options)=>slow(async()=>{calls.up++;if(!path.endsWith('deleted.json'))assert.equal(options.knownAbsent,true);if(cut&&calls.up===cut)files.set(deletionPath(scope,id),{hash:await sha256(deletionBytes(scope,id)),bytes:deletionBytes(scope,id)});files.set(path,{hash:await sha256(b),bytes:new Uint8Array(b)});return {path,hash:await sha256(b)};}),
  readPrivate:async(p,path,options)=>slow(async()=>{calls.down++;if(path.endsWith('.bin'))assert.equal(options.entry.path,path);return files.get(path)?.bytes??null;}),
  deletePrivateAudioSession:async()=>{for(const k of [...files.keys()])if(k.endsWith('.bin'))files.delete(k);}};
 const device=()=>{const storage=new MeetingStorage(new IDBFactory());return {storage,cloud:new MeetingCloud({cloud:remote,authority:owner,scope,storage})};},phone=device(),tablet=device(),seen=[];for(const r of recs)await phone.storage.put(scope,id,r,bytes);
 // Nothing is there yet: the tablet says how much is missing and does not give up.
 assert.equal(await tablet.cloud.reconcile(id,recs,{onProgress:p=>seen.push(p.done+'/'+p.total)}),'pending');assert.equal(seen.at(-1),'0/240');
 calls={list:0,up:0,down:0};assert.equal(await phone.cloud.reconcile(id,recs,{origin:true}),'synced');assert.equal(calls.up,N);assert.ok(calls.list<=3,'looked at the list '+calls.list+' times');assert.equal(calls.down,0);assert.ok(most>1&&most<=4,'at a time: '+most);
 // Half of it is on the tablet already; only the rest is fetched, and it counts up to the whole.
 for(const r of recs.slice(0,N/2))await tablet.storage.put(scope,id,r,bytes);seen.length=0;calls={list:0,up:0,down:0};assert.equal(await tablet.cloud.reconcile(id,recs,{onProgress:p=>seen.push(p.done)}),'synced');assert.equal(calls.down,N/2);assert.ok(calls.list<=3);assert.equal(seen.at(-1),N);assert.equal((await tablet.storage.have(scope,id)).size,N);
 // Listening on a third device: a piece is one request, the list is not asked again each time.
 const third=device();calls={list:0,up:0,down:0};for(const r of recs.slice(0,20))assert.deepEqual(await third.cloud.read(id,r),bytes);assert.equal(calls.down,20);assert.ok(calls.list<=1);
 // One piece that Drive lost: the rest arrives, and it says so.
 files.delete(audioPath(scope,id,7));const fourth=device();assert.equal(await fourth.cloud.reconcile(id,recs),'pending');assert.equal((await fourth.storage.have(scope,id)).size,N-1);
 // The web app sends without fetching anything.
 files.clear();const web=device();for(const r of recs.slice(0,3))await web.storage.put(scope,id,r,bytes);calls={list:0,up:0,down:0};assert.equal(await web.cloud.reconcile(id,recs.slice(0,3),{origin:true,fetch:false}),'synced');assert.deepEqual([calls.up,calls.down],[3,0]);
 // Deleted for good on another device while it is being sent: nothing of it stays.
 files.clear();calls={list:0,up:0,down:0};cut=30;assert.equal(await phone.cloud.reconcile(id,recs,{origin:true}),'deleted');cut=null;assert.equal([...files.keys()].filter(k=>k.endsWith('.bin')).length,0);assert.equal(await phone.storage.deleted(scope,id),true);
});
test('provider deletion checks exact private root, immutable tombstone, owner, complete metadata, and every duplicate target only',async()=>{
 configureCloudForTests({});const scope=await scopeHash(authority);const expected=deletionBytes(scope,id);const digest=await sha256(expected),recHash=await sha256(bytes),targetName=physicalName(audioPath(scope,id,0),recHash),tombstoneName=physicalName(deletionPath(scope,id),digest),otherName=physicalName(audioPath(scope,id2,0),recHash);
 const conn={provider:'google',mode:'selected',accountId:'account1',folderId:'folder',accessToken:'mock-token',expiresAt:Date.now()+100000};
 globalThis.Capacitor={Plugins:{WorkspaceNative:{getSecret:async()=>({value:JSON.stringify(conn)}),setSecret:async()=>{},deleteSecret:async()=>{}}}};
 const mk=(id,name,data,parents=['folder'])=>({id,name,size:String(data.length),mimeType:'application/octet-stream',ownedByMe:true,shared:false,trashed:false,parents,data});
 const rows=new Map([['marker',mk('marker',tombstoneName,expected)],['a',mk('a',targetName,bytes)],['b',mk('b',targetName,bytes,['marks'])],['other',mk('other',otherName,bytes)],['pdf',mk('pdf',physicalName('p/other/original.pdf',recHash),bytes)]]);
 const deleted=[];let moved=false;const json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{'Content-Type':'application/json'}});
 globalThis.fetch=async(raw,init)=>{const u=new URL(raw),method=init.method||'GET';assert.equal(init.headers.Authorization,'Bearer mock-token');
  if(u.pathname==='/drive/v3/files'&&method==='GET'){const q=u.searchParams.get('q'),place=/'([^']+)' in parents/.exec(q)?.[1];if(q.includes('soMWorkspacePrivateV1'))return json({files:[{id:'folder',name:'private',ownedByMe:true,shared:false}]});if(q.includes("key='somFolder'"))return json({files:[{id:'marks',name:'Annotations',parents:['folder'],ownedByMe:true,shared:false,appProperties:{somFolder:'1',somKey:'annotations'}}]});return json({files:[...rows.values()].filter(x=>!place||x.parents.includes(place)).map(({data,...x})=>x)});}
  const key=u.pathname.split('/').at(-1),row=rows.get(key);if(!row)return json({},404);
  if(method==='DELETE'){deleted.push(key);rows.delete(key);return new Response(null,{status:204});}
  if(u.searchParams.get('alt')==='media')return new Response(row.data);
  if(moved&&key==='a')return json({...row,parents:['outside']});
  return json(row);
 };
 await assert.rejects(()=>deletePrivateAudioSession('google',{scope,id},{accountId:'wrong'}),/account mismatch/);assert.equal(deleted.length,0);
 moved=true;await assert.rejects(()=>deletePrivateAudioSession('google',{scope,id},{accountId:'account1'}),/outside/);assert.equal(deleted.length,0);
 moved=false;await deletePrivateAudioSession('google',{scope,id},{accountId:'account1'});assert.deepEqual(deleted.sort(),['a','b']);assert.ok(rows.has('marker')&&rows.has('other')&&rows.has('pdf'));
});
test('extractive meeting summary spans later material and never invents action assignment/time',()=>{
 const segments=[{id:'first',startMs:1,text:'Good morning everyone.'},{id:'middle',startMs:900000,text:'We decided to launch the prototype.'},{id:'action',startMs:1800000,text:'Alice will send the report by Friday.'},{id:'unknown',startMs:1900000,text:'We need to review the safety report.'}];
 const x=extractSummary(segments);assert.equal(x.decisions[0].id,'middle');assert.deepEqual(x.actions.map(x=>[x.id,x.owner,x.deadline]),[['action','Alice','by Friday'],['unknown','Unknown','Unknown']]);assert.ok(x.overview.some(x=>x.id==='unknown'));assert.ok(x.overview.every(x=>segments.some(s=>s.id===x.id&&s.text===x.quote)));
 assert.equal(transcriptSegment({recordingId:id,chunkIndex:0,startMs:0,endMs:10,text:'hi'}).speaker,'Unknown speaker');
});

test('mixed-source summary keeps conflicting note and transcript evidence separate, omits uncertain OCR',()=>{
 const segments=[{id:'audio1',startMs:500,text:'We decided to launch on Monday.'},{id:'audio2',startMs:1000,text:'Alice will send the report by Friday.'},{id:'audio3',startMs:2000,text:'No decision was made on the budget.'}];
 const notes={items:[{id:'typed1',pageId:'p1',type:'typed',text:'We decided not to launch on Monday.'},{id:'ink1',pageId:'p2',type:'handwritten',text:'Bob will send the report by Tuesday.',confidence:.91,startMs:800},{id:'ink2',pageId:'p2',type:'handwritten',text:'We decided to cancel the report.',confidence:.2},{id:'ink3',pageId:'p3',type:'handwritten',text:'An unscored OCR guess.'},{id:'ink4',pageId:'p3',type:'handwritten',text:'Reviewed note about a test.',reviewed:true},{id:'ink5',pageId:'p3',type:'handwritten',text:'Prior cleanup of another note.',acceptedCleanup:true}],omittedUnprocessed:1};
 const before=JSON.stringify({segments,notes}),out=summarizeMeetingSources(segments,notes);
 assert.deepEqual(out.decisions.map(x=>x.id),['audio1']);assert.equal(out.decisions[0].source,'transcript');
 assert.deepEqual(out.actions.map(x=>[x.owner,x.deadline]),[['Alice','by Friday']]);
 assert.equal(out.noteDecisions[0].quote,'We decided not to launch on Monday.');assert.equal(out.noteDecisions[0].source,'typed-note');assert.equal(out.noteDecisions[0].startMs,null);
 assert.deepEqual(out.noteActions.map(x=>[x.owner,x.deadline,x.startMs]),[['Bob','by Tuesday',800]]);
 assert.equal(out.noteActions[0].source,'handwritten-note');assert.equal(out.noteActions[0].pageId,'p2');
 assert.deepEqual(out.noteCoverage,{included:4,omittedUncertain:2,omittedUnprocessed:1});assert.equal(JSON.stringify({segments,notes}),before);
 assert.ok(!JSON.stringify(out).includes('cancel the report')&&!JSON.stringify(out).includes('unscored OCR guess'));
});

test('digital echo suppression is exact long text + overlapping different sources only',()=>{
 const remote={id:'remote1',source:'remote',startMs:1000,endMs:3800,text:'Alice will send the report by Friday.'};
 const mic={source:'microphone',startMs:1200,endMs:4000,text:'Alice will send the report by Friday!'};
 assert.equal(matchingDigitalEcho([remote],mic),'remote1');assert.equal(matchingDigitalEcho([remote],{...mic,startMs:6000,endMs:8500}),null);assert.equal(matchingDigitalEcho([remote],{...mic,source:'remote'}),null);assert.equal(matchingDigitalEcho([remote],{...mic,source:'imported-recording'}),null);assert.equal(matchingDigitalEcho([{...remote,text:'Yes.'}],{...mic,text:'Yes.'}),null);assert.equal(matchingDigitalEcho([{...remote,engine:'manual'}],mic),null);
 assert.equal(transcriptSegment({recordingId:id,chunkIndex:1,source:'remote',startMs:0,endMs:1000,text:'hello'}).source,'remote');
});
