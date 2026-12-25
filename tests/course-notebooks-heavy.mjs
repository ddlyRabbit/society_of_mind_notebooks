import test from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import {Library,sha256} from '../web/src/library.js';
import {InkStore,encodeOps} from '../web/src/ink.js';
import {CourseNotebooks} from '../web/src/course-notebooks.js';
import {SyncEngine} from '../web/src/sync.js';
test('300 annotated pages / 15,000 real packed ink strokes, two isolated local stores, page-local reads and offline erase',async()=>{
 const remote=new Map();let blocked=false,lists=0;
 const adapter={listConnections:async()=>[{provider:'google',accountId:'heavy-fixture'}],
 listPrivate:async(p,prefix)=>{lists++;if(blocked)throw Error('offline');return [...remote].filter(([path])=>path.startsWith(prefix)).map(([path,v])=>({path,hash:v.hash,size:v.bytes.length}));},
 readPrivate:async(p,path)=>{if(blocked)throw Error('offline');return remote.get(path)?.bytes;},
 uploadPrivate:async(p,path,bytes)=>{if(blocked)throw Error('offline');const hash=await sha256(bytes);const old=remote.get(path);if(old)assert.equal(old.hash,hash);remote.set(path,{hash,bytes});return{path,hash};}};
 globalThis.indexedDB=new IDBFactory();
 const aLib=await new Library().open(),aInk=await InkStore.open(),a=new CourseNotebooks({library:aLib,ink:aInk,cloudAdapter:adapter});
 const sections=Array.from({length:300},(_,i)=>({dayId:'d-'+i,dayTitle:'Day '+(i+1)}));
 const ctx={courseId:'heavy-course',courseTitle:'Heavy course notes',...sections[0],sections};
 const opened=await a.open(ctx,{online:false}),doc=opened.document;
 await a.sync.sync('google');
 let encodedBytes=0;const start=performance.now();
 for(const [i,page] of doc.pages.entries()){
  const ops=Array.from({length:50},(_,j)=>{const id='stroke-'+i+'-'+j;return {id,doc:doc.id,page:page.id,time:i*50+j,kind:'add',stroke:{id,tool:'pen',color:'#112233',width:.003,points:Array.from({length:20},(_,k)=>({x:(j+k)/100,y:(i%50+k)/100,pressure:.2+(k%10)*.05}))}};});
  const bytes=await encodeOps(ops),hash=await sha256(bytes);encodedBytes+=bytes.length;remote.set('i/'+doc.id+'/'+page.id+'/'+hash.slice(0,32)+'.bin',{bytes,hash});
 }
 globalThis.indexedDB=new IDBFactory();
 const bLib=await new Library().open(),bInk=await InkStore.open(),b=new CourseNotebooks({library:bLib,ink:bInk,cloudAdapter:adapter});
 const syncTime=performance.now();await b.sync.sync('google');const syncMs=performance.now()-syncTime;
 assert.equal((await bLib.get(doc.id)).pages.length,300);
 for(const page of doc.pages)assert.equal((await bInk.getPage(doc.id,page.id)).length,50);
 const reads=[];for(const i of [0,299,149,257,37,210,5,199,73,88,280,12,163,231,54,90,112,250,22,9]){
  const t=performance.now();assert.equal((await bInk.getPage(doc.id,doc.pages[i].id)).length,50);reads.push(performance.now()-t);
 }
 reads.sort((a,b)=>a-b);
 const cachedLists=lists,openStart=performance.now();await b.open({...ctx,...sections[250],sections});const cachedOpenMs=performance.now()-openStart;assert.equal(lists,cachedLists);
 // Offline erase writes actual page journal; reconnect sends only the dirty page operation.
 const page=doc.pages[250],stroke=(await bInk.getPage(doc.id,page.id))[0];blocked=true;await bInk.erase(doc.id,page.id,[stroke.id]);assert.equal((await bInk.getPage(doc.id,page.id)).length,49);assert.equal((await bInk.pendingPages()).length,1);await assert.rejects(b.sync.sync('google'),/offline/);
 blocked=false;await b.sync.sync('google');assert.equal((await bInk.pendingPages()).length,0);await a.sync.sync('google');assert.equal((await aInk.getPage(doc.id,page.id)).length,49);
 assert.equal((await aInk.getPage(doc.id,doc.pages[249].id)).length,50);
 console.log(JSON.stringify({pages:300,strokes:15000,encodedBytes,seedMs:Math.round(syncTime-start),mockDownloadMergeMs:Math.round(syncMs),cachedOpenMs:Math.round(cachedOpenMs),medianPageReadMs:Number(reads[10].toFixed(2)),p95PageReadMs:Number(reads[18].toFixed(2))}));
 aInk.close();bInk.close();
});
