import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {Library,sha256} from '../web/src/library.js';
import {SyncEngine,inkDocumentId} from '../web/src/sync.js';
import {canonicalCourseJSON,coursePdfRecord,coursePdfDocumentId,validateCoursePdfManifest,CoursePdfs} from '../web/src/course-pdfs.js';
import {PDFDocument} from '../web/vendor/pdf-lib.mjs';
const enc=new TextEncoder();
async function pdf(text){const doc=await PDFDocument.create();const p=doc.addPage();p.drawText(text);return doc.save();}
async function envelope(name,assets){const authored={title:name,days:[{title:'Lecture'}]},courseHash=await sha256(enc.encode(canonicalCourseJSON({authored,assets:[...assets].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)})));return {schemaVersion:1,courseHash,courseId:'drive-'+courseHash.slice(0,32),courseTitle:name,authored,assets,course:{},quizPack:null};}
async function asset(id,title,bytes){return {id,title,sha256:await sha256(bytes),size:bytes.length,kind:'pdf',pageCount:1};}
const context=(m,a,page=1)=>({courseHash:m.courseHash,assetId:a.id,page});
function fixture(){
 let account='A',online=true,connected=true,reads=new Map(),uploads=new Map(),onRead=null;const files=new Map();
 const bucket=()=>{if(!files.has(account))files.set(account,new Map());return files.get(account);};
 const check=o=>{if(!connected||!online)throw Error('offline');if(o?.accountId!==account)throw Error('account mismatch');};
 const adapter={listConnections:async()=>connected?[{provider:'google',accountId:account}]:[],listPrivate:async(p,prefix,o)=>{check(o);return [...bucket()].filter(([path])=>path.startsWith(prefix)).map(([path,v])=>({path,hash:v.hash,size:v.bytes.length,id:path}));},readPrivate:async(p,path,o)=>{check(o);reads.set(path,(reads.get(path)||0)+1);const value=bucket().get(path)?.bytes;if(onRead)await onRead(path);check(o);return value;},uploadPrivate:async(p,path,bytes,o)=>{check(o);uploads.set(path,(uploads.get(path)||0)+1);const hash=await sha256(bytes),old=bucket().get(path);if(old&&old.hash!==hash)throw Error('immutable conflict');bucket().set(path,{hash,bytes});return {path,hash};}};
 const put=async(path,bytes)=>bucket().set(path,{bytes,hash:await sha256(bytes)});
 const publish=async(m,byId)=>{for(const a of m.assets){const r=await coursePdfRecord(account,a);if(!bucket().has(r.originalPath))await put(r.originalPath,byId.get(a.id));await put(r.eventPath,r.eventBytes);}await put('courses/v1/'+m.courseHash+'/manifest.json',enc.encode(JSON.stringify(m)));};
 return {adapter,bucket,put,publish,reads,uploads,setAccount:v=>account=v,setOnline:v=>online=v,setConnected:v=>connected=v,onRead:f=>onRead=f};
}
function inkFixture(){const pending=[],remote=[];return {queue:o=>pending.push(o),remote,pendingPages:async()=>pending.map(o=>({doc:o.doc,page:o.page})),pending:async(d,p)=>pending.filter(o=>o.doc===d&&o.page===p),markSynced:async(d,p,ids)=>{for(let i=pending.length-1;i>=0;i--)if(ids.includes(pending[i].id))pending.splice(i,1);},mergeRemote:async(d,p,ops)=>{for(const op of ops)if(!remote.some(x=>x.id===op.id))remote.push(op);}};}
async function device(name,s){const library=await new Library({name}).open(),ink=inkFixture(),sync=new SyncEngine(library,ink,{cloudAdapter:s.adapter}),pdfs=new CoursePdfs({library,cloudAdapter:s.adapter,sync});return {library,ink,sync,pdfs};}
test('stable account/content identity, deterministic metadata, canonical manifest and bounds',async()=>{
 const bytes=await pdf('Lecture'),a=await asset('slides','Lecture notes',bytes),r=await coursePdfRecord('A',a),r2=await coursePdfRecord('A',{...a,title:'Other alias'}),other=await coursePdfRecord('B',a);
 assert.deepEqual(r,r2);assert.notEqual(r.docId,other.docId);assert.notEqual(r.event.id,other.event.id);assert.equal(r.docId,await coursePdfDocumentId('A',a.sha256));assert.ok(r.originalPath.length<=135);assert.equal(await sha256(r.eventBytes),r.eventHash);
 const m=await envelope('Robotics',[a]);assert.equal((await validateCoursePdfManifest(m,m.courseHash)).assets[0].pageCount,1);
 await assert.rejects(validateCoursePdfManifest({...m,courseTitle:'Misleading title'},m.courseHash),/manifest/);
 await assert.rejects(validateCoursePdfManifest({...m,assets:[{...a,title:'Modified'}]},m.courseHash),/identity/);
 await assert.rejects(validateCoursePdfManifest({...m,assets:[a,a]},m.courseHash),/duplicate/);
 await assert.rejects(validateCoursePdfManifest({...m,assets:[{...a,pageCount:0}]},m.courseHash),/asset/);
 await assert.rejects(validateCoursePdfManifest({...m,courseId:'wrong'},m.courseHash),/manifest/);
});
test('same bytes in several courses use one canonical original and annotations, name collisions do not',async()=>{
 const s=fixture(),bytes=await pdf('A'),different=await pdf('B'),a=await asset('lecture','Slides',bytes),b=await asset('lecture','Slides',different),c=await asset('renamed','Lecture alias',bytes);
 const m1=await envelope('Course A',[a]),m2=await envelope('Course B',[b]),m3=await envelope('Course C',[c]);
 await s.publish(m1,new Map([[a.id,bytes]]));await s.publish(m2,new Map([[b.id,different]]));await s.publish(m3,new Map([[c.id,bytes]]));
 assert.equal([...s.bucket().keys()].filter(p=>p.startsWith('p/')).length,2);
 const x=await device('pdf-device-x',s),y=await device('pdf-device-y',s);
 const [r1,r3]=await Promise.all([x.pdfs.open(context(m1,a)),y.pdfs.open(context(m3,c))]);
 assert.equal(r1.document.id,r3.document.id);assert.equal(inkDocumentId(r1.document),inkDocumentId(r3.document));assert.deepEqual(r1.bytes,bytes);
 const r2=await x.pdfs.open(context(m2,b));assert.notEqual(r1.document.id,r2.document.id);
 const id=r1.document.id;await x.library.update(id,{pages:[{id:'pdf-1'}]});const strokeId=crypto.randomUUID();
 x.ink.queue({id:strokeId,doc:inkDocumentId(r1.document),page:'pdf-1',time:Date.now(),kind:'add',stroke:{id:strokeId,tool:'pen',color:'#123456',width:.01,points:[{x:.1,y:.2,pressure:.7}]}});
 await x.sync.sync('google');await y.sync.sync('google');
 assert.equal(y.ink.remote.length,1);assert.equal(y.ink.remote[0].id,strokeId);assert.deepEqual((await y.library.get(id)).pages,[{id:'pdf-1',template:'blank'}]);
 const record=await coursePdfRecord('A',a),readCount=s.reads.get(record.originalPath);s.setOnline(false);
 assert.equal((await x.pdfs.open(context(m3,c),{online:false})).document.id,id);assert.equal(s.reads.get(record.originalPath),readCount);
 await x.library.evictPdfBytes(id);await assert.rejects(x.pdfs.open(context(m1,a),{online:false}),/not been downloaded/);
 s.setOnline(true);await x.pdfs.open(context(m1,a));assert.equal(s.reads.get(record.originalPath),readCount+1);
 assert.equal(s.uploads.get(record.originalPath)||0,0);await assert.rejects(x.library.remove(id),/Remove the private course/);
 await assert.rejects(x.pdfs.open(context(m1,a,2)),/outside/);
 s.setAccount('B');assert.deepEqual(await x.pdfs.list(),[]);await assert.rejects(x.pdfs.open(context(m1,a),{online:false}),/unavailable/);await assert.rejects(x.sync.ensurePdf(id),/account/);
 await x.sync.sync('google');assert.equal(s.bucket().size,0);s.setAccount('A');s.setConnected(false);assert.deepEqual(await x.pdfs.list(),[]);
});
test('tombstone and missing original prevent reopening or resurrection while another course retains same PDF',async()=>{
 const s=fixture(),bytes=await pdf('Shared'),a=await asset('x','Slides',bytes),m=await envelope('Old',[a]),other=await envelope('Other',[a]);
 await s.publish(m,new Map([[a.id,bytes]]));await s.publish(other,new Map([[a.id,bytes]]));const d=await device('pdf-remove',s),r=await d.pdfs.open(context(m,a)),record=await coursePdfRecord('A',a);
 await s.put('courses/v1/'+m.courseHash+'/removed.json',enc.encode('invalid tombstone content is still a tombstone'));
 await d.sync.sync('google');await assert.rejects(d.pdfs.open(context(m,a),{online:false}),/unavailable/);
 assert.equal((await d.pdfs.open(context(other,a),{online:false})).document.id,r.document.id);
 s.bucket().delete(record.originalPath);await d.sync.sync('google');
 await assert.rejects(d.pdfs.open(context(other,a),{online:false}),/unavailable/);
 await assert.rejects(d.sync.ensurePdf(record.docId),/removed or unavailable/);assert.ok(!s.bucket().has(record.originalPath));assert.deepEqual(await d.library.bytes(record.docId),bytes);
 // Preserve annotation/cache history. No accidental re-upload despite local bytes.
 assert.equal(s.uploads.get(record.originalPath)||0,0);
});
test('manifest corruption isolated, wrong account mid-read never exposes or uploads, binary integrity checked',async()=>{
 const s=fixture(),bytes=await pdf('Private'),a=await asset('pdf','PDF',bytes),m=await envelope('Good',[a]),bad=await envelope('Bad',[a]);
 await s.publish(m,new Map([[a.id,bytes]]));await s.publish(bad,new Map([[a.id,bytes]]));
 await s.put('courses/v1/'+bad.courseHash+'/manifest.json',enc.encode(JSON.stringify({...bad,assets:[{...a,sha256:'0'.repeat(64)}]})));
 const d=await device('pdf-integrity',s);await d.sync.sync('google');assert.deepEqual((await d.pdfs.list()).map(c=>c.courseTitle),['Good']);
 const record=await coursePdfRecord('A',a);s.onRead(async path=>{if(path===record.originalPath)s.setAccount('B');});
 await assert.rejects(d.pdfs.open(context(m,a)),/account mismatch|changed/);assert.deepEqual(await d.pdfs.list(),[]);assert.ok(!await d.library.bytes(record.docId));assert.equal(s.bucket().size,0);
 s.setAccount('A');s.onRead(null);const entry=s.bucket().get(record.originalPath);entry.bytes=new Uint8Array([...entry.bytes]);entry.bytes[entry.bytes.length-2]^=1;
 await assert.rejects(d.pdfs.open(context(m,a)),/hash|version/);assert.ok(!await d.library.bytes(record.docId));
});
test('temporary provider failure preserves same-account offline cache, known revocation hides it until recovery',async()=>{
 const s=fixture(),bytes=await pdf('Cached'),a=await asset('x','Cached PDF',bytes),m=await envelope('Revocation',[a]);await s.publish(m,new Map([[a.id,bytes]]));
 let fault=null;const wrapper={...s,adapter:{...s.adapter,listPrivate:async(...args)=>{if(fault)throw fault;return s.adapter.listPrivate(...args);}}};
 const d=await device('pdf-revoke',wrapper),opened=await d.pdfs.open(context(m,a));assert.equal((await d.pdfs.visibleCatalog()).length,1);
 fault=Error('Temporary network outage');await assert.rejects(d.sync.sync('google'),/network/);assert.equal((await d.pdfs.open(context(m,a),{online:false})).document.id,opened.document.id);
 fault=Error('Your connected private workspace is no longer visible. Restore access to the original folder; no replacement was created.');await assert.rejects(d.sync.sync('google'),/no longer visible/);assert.deepEqual(await d.pdfs.visibleCatalog(),[]);await assert.rejects(d.pdfs.open(context(m,a),{online:false}),/unavailable/);
 fault=null;await d.sync.sync('google');assert.equal((await d.pdfs.open(context(m,a),{online:false})).document.id,opened.document.id);
});
// With the app's own Drive code, where a PDF's records are packed into one file and an unchanged one is not listed again.
test('a course PDF stays through syncs that change nothing, and notes written on it reach the other device',async()=>{
 const {createRequire}=await import('node:module'),{makeDrive}=createRequire(import.meta.url)('./drive-stand-in.cjs'),before=globalThis.Capacitor;
 const root={id:'root-1',name:'Society of Mind Notebooks',mimeType:'application/vnd.google-apps.folder',parents:['my-drive'],appProperties:{soMWorkspacePrivateV1:'1'},modifiedTime:'',data:''},saved={provider:'google',mode:'selected',accountId:'person-1',folderId:'root-1',accessToken:'stand-in',expiresAt:Date.now()+1e11},drive=makeDrive([root]);
 globalThis.Capacitor={Plugins:{CapacitorHttp:{request:drive.request},WorkspaceNative:{getSecret:async({key})=>({value:/google/.test(key)?JSON.stringify(saved):null}),setSecret:async()=>{},deleteSecret:async()=>{}}}};
 try{
  const make=async name=>{const cloud=await import(`../web/src/cloud.js?course=${name}`);cloud.configureCloudForTests({});return {...await device('course-stays-'+name,{adapter:cloud}),cloud};};
  const x=await make('x'),y=await make('y'),bytes=await pdf('Lecture'),a=await asset('slides','Lecture notes',bytes),m=await envelope('Robotics',[a]),record=await coursePdfRecord('person-1',a),options={accountId:'person-1'};
  await x.cloud.uploadPrivate('google',record.originalPath,bytes,options);await x.cloud.uploadPrivate('google',record.eventPath,record.eventBytes,options);await x.cloud.uploadPrivate('google','courses/v1/'+m.courseHash+'/manifest.json',enc.encode(JSON.stringify(m)),options);
  for(let i=1;i<=4;i++)for(const [n,d] of [['x',x],['y',y]]){await d.sync.sync('google');assert.deepEqual((await d.pdfs.visibleCatalog()).map(c=>[c.courseTitle,c.assets.length]),[['Robotics',1]],n+' after sync '+i);}
  const opened=await x.pdfs.open(context(m,a)),strokeId=crypto.randomUUID();assert.deepEqual(opened.bytes,bytes);
  x.ink.queue({id:strokeId,doc:inkDocumentId(opened.document),page:'pdf-1',time:Date.now(),kind:'add',stroke:{id:strokeId,tool:'pen',color:'#123456',width:.01,points:[{x:.1,y:.2,pressure:.7}]}});
  await x.library.update(record.docId,{pages:[{id:'pdf-1'}]});
  for(let i=0;i<2;i++)for(const d of [x,y])await d.sync.sync('google');
  assert.equal((await x.ink.pendingPages()).length,0,'nothing waits any more');assert.deepEqual(y.ink.remote.map(o=>o.id),[strokeId]);assert.equal((await y.library.get(record.docId)).pages.length,1);
  for(const d of [x,y]){await d.sync.sync('google');assert.equal((await d.pdfs.visibleCatalog()).length,1);}
  // Removed in Learn, it still goes.
  await x.cloud.uploadPrivate('google','courses/v1/'+m.courseHash+'/removed.json',enc.encode('{}'),options);
  for(const d of [x,y]){await d.sync.sync('google');assert.deepEqual(await d.pdfs.visibleCatalog(),[]);}
 }finally{globalThis.Capacitor=before;}
});
