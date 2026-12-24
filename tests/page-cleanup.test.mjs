import test from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import {buildPageCleanup,planTextRegions,acceptedText,projectPageCleanup} from '../web/src/page-cleanup.js';
import {Library,sha256} from '../web/src/library.js';
import {InkStore,encodeOps,decodeOps} from '../web/src/ink.js';
import {ObjectHistory} from '../web/src/object-history.js';
import {SyncEngine} from '../web/src/sync.js';
const stroke=(id,x,y,tool='pen',props={})=>({id,tool,width:.003,color:'#123456',points:[{x,y,pressure:.5},{x:x+.01,y:y+.019,pressure:.5},{x:x+.019,y:y+.003,pressure:.5}],...props});
const text=[stroke('s1',.1,.15),stroke('s2',.13,.15),stroke('s3',.16,.15),stroke('s4',.19,.15)];
const line={id:'line',tool:'pen',width:.004,color:'#123456',points:[{x:.1,y:.4,pressure:.5},{x:.7,y:.4,pressure:.5}]};
const marks=[line,stroke('h',.1,.5,'highlighter'),stroke('shape',.3,.7,'pen',{nonHandwriting:true})];
test('page segmentation excludes shapes/highlight/long diagram lines and leaves blank/ambiguous/failure intact',async()=>{
 const regions=planTextRegions([...text,...marks]);assert.equal(regions.length,1);assert.deepEqual(regions[0].ids,['s1','s2','s3','s4']);
 assert.equal((await buildPageCleanup([],{recognize:async()=>({text:'fake',confidence:1})})).object,null);
 assert.equal(acceptedText({text:'hello',confidence:.5}),null);assert.equal(acceptedText({text:'hello',scores:[null,null]}),null);assert.equal(acceptedText({text:'hello',scores:[.5,.6]}),null);assert.equal(acceptedText({text:'hello',scores:[.1,4]}),'hello');for(const value of ['F = ma','x^2 + y^2','∑ x','a+b','123','x2','v → w','3 + 4'])assert.equal(acceptedText({text:value,confidence:.99}),null,value);assert.equal(acceptedText({text:'Robot dynamics and control',confidence:.99}),'Robot dynamics and control');
 assert.equal((await buildPageCleanup(text,{recognize:async()=>({text:'uncertain',confidence:.4})})).object,null);
 const failed=await buildPageCleanup(text,{recognize:async()=>{throw Error('failed')}});assert.equal(failed.object,null);assert.equal(failed.failed,1);
 assert.equal((await buildPageCleanup(text,{recognize:async()=>({text:'fake',confidence:1}),objects:[{x:.09,y:.13,w:.3,h:.1}]})).object,null);
});
test('one-click cleanup reversible and original exact IDs unchanged; undo/redo/shape codec',async()=>{
 const lib=await new Library({name:'clean-page'}).open(),ink=await InkStore.open(),doc=await lib.createNotebook('Ink'),page=doc.pages[0];
 const originals=[];for(const s of [...text,...marks])originals.push(await ink.addStroke(doc.id,page.id,s));
 const result=await buildPageCleanup(originals,{recognize:async()=>({text:'Hello world',confidence:.94})});assert.equal(result.accepted,1);
 const added=await lib.addCleanupObject(doc.id,page.id,result.object),updated=added.document,object=added.object,history=new ObjectHistory(lib);history.record(doc.id,page.id,null,object);
 const projection=projectPageCleanup(updated.objects,originals);assert.equal(projection.visible.length,3);assert.equal((await ink.getPage(doc.id,page.id)).length,7);
 const duplicated=projectPageCleanup([...updated.objects,{...object,id:'another'}],originals);assert.equal(duplicated.lines.get('another').length,0);
 const missing=originals.filter(s=>s.id!==object.cleanup.lines[0].ids[0]);assert.equal(projectPageCleanup(updated.objects,missing).visible.length,missing.length);
 const restored=await history.undo(doc.id,page.id);assert.deepEqual(projectPageCleanup(restored.objects,originals).visible.map(s=>s.id),originals.map(s=>s.id));
 const redo=await history.redo(doc.id,page.id);assert.equal(projectPageCleanup(redo.objects,originals).visible.length,3);assert.notEqual(redo.objects[0].id,object.id);
 const changed={...object,text:'Old client edit'};assert.equal(projectPageCleanup([changed],originals).visible.length,7);
 const ops=await ink.getOperations(doc.id,page.id),encoded=await encodeOps(ops),decoded=await decodeOps(encoded);assert.equal(decoded.find(o=>o.stroke?.nonHandwriting)?.stroke.nonHandwriting,true);
});
test('page switch during recognition aborts before creating object',async()=>{let same=true;const r=await buildPageCleanup(text,{recognize:async()=>{same=false;return{text:'Hello world',confidence:.99}},check:()=>same});assert.equal(r.cancelled,true);assert.equal(r.object,null);});
test('two isolated devices deterministic cleanup/tombstones and remote ink erasure wins without resurrection',async()=>{
 const remote=new Map(),adapter={listConnections:async()=>[{provider:'google',accountId:'synthetic-cleanup'}],listPrivate:async(p,prefix)=>[...remote].filter(([path])=>path.startsWith(prefix)).map(([path,v])=>({path,hash:v.hash,size:v.bytes.length})),readPrivate:async(p,path)=>remote.get(path)?.bytes,uploadPrivate:async(p,path,bytes)=>{const hash=await sha256(bytes),prev=remote.get(path);if(prev)assert.equal(prev.hash,hash);remote.set(path,{hash,bytes});return{path,hash};}};
 const device=async()=>{globalThis.indexedDB=new IDBFactory();const library=await new Library().open(),ink=await InkStore.open(),sync=new SyncEngine(library,ink,{cloudAdapter:adapter});return{library,ink,sync};};
 const a=await device(),b=await device(),doc=await a.library.createNotebook('Concurrent handwriting'),page=doc.pages[0];await a.sync.bindDoc(doc.id,'google');
 const originals=[];for(const s of [...text,...marks])originals.push(await a.ink.addStroke(doc.id,page.id,s));await a.sync.sync('google');await b.sync.sync('google');
 async function clean(client,value='Hello world'){const raw=await client.ink.getPage(doc.id,page.id),candidate=await buildPageCleanup(raw,{recognize:async()=>({text:value,confidence:.98})});assert.ok(candidate.object);return client.library.addCleanupObject(doc.id,page.id,candidate.object);}
 const [ac,bc]=await Promise.all([clean(a),clean(b,'Hello World')]);assert.equal(ac.object.id,bc.object.id);
 await a.sync.sync('google');await b.sync.sync('google');await a.sync.sync('google');
 let ad=await a.library.get(doc.id),bd=await b.library.get(doc.id);assert.equal(ad.objects.length,1);assert.deepEqual(ad.objects,bd.objects);
 let raw=await a.ink.getPage(doc.id,page.id);assert.equal(projectPageCleanup(ad.objects,raw).visible.length,3);
 const erased=ad.objects[0].cleanup.lines[0].ids[0];await b.ink.erase(doc.id,page.id,[erased]);await b.sync.sync('google');await a.sync.sync('google');
 raw=await a.ink.getPage(doc.id,page.id);assert.equal(raw.length,6);assert.equal(projectPageCleanup(ad.objects,raw).visible.length,6);
 await a.library.removeCleanupObjects(doc.id,page.id,[ad.objects[0].id]);await a.sync.sync('google');await b.sync.sync('google');assert.equal((await a.library.get(doc.id)).objects.length,0);
 const second=await clean(a);await a.sync.sync('google');await b.sync.sync('google');assert.notEqual(second.object.id,ac.object.id);
 await b.library.removeCleanupObjects(doc.id,page.id,[second.object.id]);await b.sync.sync('google');await a.sync.sync('google');
 const [thirdA,thirdB]=await Promise.all([clean(a),clean(b)]);assert.equal(thirdA.object.id,thirdB.object.id);assert.notEqual(thirdA.object.id,second.object.id);
 await a.sync.sync('google');await b.sync.sync('google');await a.sync.sync('google');const current=await a.library.get(doc.id);assert.equal(current.objects.length,1);assert.deepEqual(current.objects,(await b.library.get(doc.id)).objects);
 const history=new ObjectHistory(a.library);history.record(doc.id,page.id,null,current.objects[0]);await history.undo(doc.id,page.id);await a.sync.sync('google');await b.sync.sync('google');
 assert.equal((await b.library.get(doc.id)).objects.length,0);assert.deepEqual((await b.ink.getPage(doc.id,page.id)).map(s=>s.id).sort(),originals.filter(s=>s.id!==erased).map(s=>s.id).sort());
});

test('cleanup metadata never appears in legacy object-patch vocabulary',async()=>{const {cleanObjectPatch}=await import('../web/src/object-model.js');assert.throws(()=>cleanObjectPatch({cleanup:{version:1,lines:[]}}),/Unknown page object field/);assert.deepEqual(cleanObjectPatch({text:'Ordinary correction'}),{text:'Ordinary correction'});});
