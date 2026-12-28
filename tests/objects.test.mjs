import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {Library,sha256,reduceEvents} from '../web/src/library.js';
import {cleanObject,cleanObjectPatch,imageInfo} from '../web/src/object-model.js';
import {createTextObject,createImageObject,objectAt,updateObjectGeometry,wrapText,landingSpot,scaleObject} from '../web/src/objects.js';
import {SyncEngine} from '../web/src/sync.js';
const imageBytes=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMV0AAAAASUVORK5CYII=','base64'));
async function asset(){const {width,height,mime}=imageInfo(imageBytes);return {name:'screenshot.png',assetHash:await sha256(imageBytes),assetSize:imageBytes.length,pixelWidth:width,pixelHeight:height,mime};}
test('typed text and image manifests validate strict geometry and raster-only input',async()=>{
 const o={id:'textid',pageId:'page',...createTextObject('Learning',{fontFamily:'handwriting',bold:true})};
 assert.equal(cleanObject(o).fontFamily,'handwriting');
 assert.throws(()=>cleanObject({...o,id:undefined}),/object/);
 assert.throws(()=>cleanObject({...o,w:1.5}),/geometry/);
 assert.throws(()=>cleanObject({...o,text:'x'.repeat(16001)}),/typed/);
 assert.throws(()=>cleanObjectPatch({x:.4}),/geometry/);
 assert.throws(()=>cleanObjectPatch({html:'<script>alert(1)</script>'}),/field/);
 assert.throws(()=>imageInfo(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')),/PNG or JPEG/);
 const bogus=imageBytes.slice();new DataView(bogus.buffer).setUint32(16,10000000);new DataView(bogus.buffer).setUint32(20,10000000);
 assert.throws(()=>imageInfo(bogus),/dimensions/);
 const image=cleanObject({id:'imageid',pageId:'page',...createImageObject(await asset())});assert.equal(image.assetHash,await sha256(imageBytes));
});
test('page objects select frontmost, preserve image aspect on resize, wrap long words',async()=>{
 const a={id:'a',...createTextObject('a')}, b={id:'b',...createTextObject('b')};assert.equal(objectAt([a,b],.15,.15).id,'b');assert.equal(objectAt([a,b],.99,.99),null);
 const moved=updateObjectGeometry(a,5,-5);assert.equal(moved.y,0);assert.ok(Math.abs(moved.x+ moved.w-1)<1e-12);
 const image=createImageObject(await asset());const resize=updateObjectGeometry(image,.1,-.03,'resize');assert.ok(Math.abs(resize.w/resize.h-image.w/image.h)<1e-12);
 const lines=wrapText({measureText:t=>({width:t.length})},'Some longword\n\nlast',5);assert.deepEqual(lines,['Some','longw','ord','','last']);
});
test('objects persist, image bytes are separately hashed, page deletion hides all objects',async()=>{
 const lib=await new Library({name:'objects-persist'}).open(),doc=await lib.createNotebook('Notes'),page=doc.pages[0].id;
 let updated=await lib.addObject(doc.id,page,createTextObject('typed'));const text=updated.objects[0];updated=await lib.addObject(doc.id,page,createImageObject(await asset()),{bytes:imageBytes});const image=updated.objects[1];
 assert.equal(updated.objects.length,2);assert.equal(updated.objects[1].bytes,undefined);assert.deepEqual(await lib.asset(doc.id,image.assetHash),imageBytes);
 await lib.updateObject(doc.id,text.id,{text:'edited',bold:true});const reopened=await new Library({name:'objects-persist'}).open();assert.equal((await reopened.get(doc.id)).objects[0].text,'edited');
 await assert.rejects(lib.putAsset(doc.id,image,new Uint8Array(imageBytes.length)),/PNG|type|hash/);
 await lib.addPage(doc.id,'dot',page);await lib.deletePage(doc.id,page);assert.equal((await lib.get(doc.id)).objects.length,0);
});
test('concurrent object edits converge and deletion wins; image uploaded once, no embedded base64',async()=>{
 let accountId='alice';const buckets=new Map();function bucket(){if(!buckets.has(accountId))buckets.set(accountId,new Map());return buckets.get(accountId);}
 const cloud={listConnections:async()=>[{provider:'google',accountId}],listPrivate:async(p,prefix)=>[...bucket()].filter(([path])=>path.startsWith(prefix)).map(([path,v])=>({path,hash:v.hash,size:v.bytes.length})),readPrivate:async(p,path)=>bucket().get(path)?.bytes,uploadPrivate:async(p,path,bytes)=>{const hash=await sha256(bytes),old=bucket().get(path);if(old&&old.hash!==hash)throw Error('overwrite');bucket().set(path,{hash,bytes});return {path,hash};}};
 const ink={pendingPages:async()=>[],mergeRemote:async()=>{}};
 const a=await new Library({name:'objects-a'}).open(),b=await new Library({name:'objects-b'}).open(),sa=new SyncEngine(a,ink,{cloudAdapter:cloud}),sb=new SyncEngine(b,ink,{cloudAdapter:cloud});
 const note=await a.createNotebook('Shared private note'),page=note.pages[0].id;await sa.bindDoc(note.id,'google');let updated=await a.addObject(note.id,page,createTextObject('Note'));const text=updated.objects[0];updated=await a.addObject(note.id,page,createImageObject(await asset()),{bytes:imageBytes});const image=updated.objects[1];
 await sa.sync('google');await sb.sync('google');assert.equal((await b.get(note.id)).objects.length,2);assert.deepEqual(await b.asset(note.id,image.assetHash),imageBytes);
 await a.updateObject(note.id,text.id,{bold:true});await b.updateObject(note.id,text.id,{text:'Rewritten'});await a.updateObject(note.id,image.id,updateObjectGeometry(image,.05,.1));
 await sa.sync('google');await sb.sync('google');await sa.sync('google');assert.deepEqual((await a.get(note.id)).objects,(await b.get(note.id)).objects);assert.equal((await a.get(note.id)).objects[0].bold,true);assert.equal((await a.get(note.id)).objects[0].text,'Rewritten');
 assert.equal([...bucket()].filter(([path])=>path.startsWith('a/')).length,1);
 assert.ok([...bucket()].filter(([path])=>path.startsWith('m/')).every(([,v])=>!new TextDecoder().decode(v.bytes).includes('iVBORw')));
 await a.removeObject(note.id,text.id);await b.updateObject(note.id,text.id,{text:'Offline edit'});await sa.sync('google');await sb.sync('google');await sa.sync('google');assert.deepEqual((await a.get(note.id)).objects,(await b.get(note.id)).objects);assert.equal((await a.get(note.id)).objects.length,1);
 accountId='other';await sa.sync('google');assert.equal(bucket().size,0);
});
test('incoming shared image bytes report every affected page; ordinary uploads do not wake views',async()=>{
 const files=new Map(),cloud={listConnections:async()=>[{provider:'google',accountId:'image-impact'}],listPrivate:async(p,prefix)=>[...files].filter(([k])=>k.startsWith(prefix)).map(([path,v])=>({path,hash:v.hash,size:v.bytes.length})),readPrivate:async(p,path)=>files.get(path)?.bytes,uploadPrivate:async(p,path,bytes)=>{const hash=await sha256(bytes);files.set(path,{bytes,hash});return {path,hash};}};
 const ink={pendingPages:async()=>[],mergeRemote:async()=>{}},a=await new Library({name:'impact-image-a'}).open(),b=await new Library({name:'impact-image-b'}).open(),sa=new SyncEngine(a,ink,{cloudAdapter:cloud}),sb=new SyncEngine(b,ink,{cloudAdapter:cloud});
 let doc=await a.createNotebook('Two page same image');await sa.bindDoc(doc.id,'google');doc=await a.addPage(doc.id,'grid',doc.pages[0].id);
 for(const pg of doc.pages)await a.addObject(doc.id,pg.id,createImageObject(await asset()),{bytes:imageBytes});
 const own=await sa.sync('google');assert.deepEqual(own.changes,{documents:[],inkPages:[],assetPages:[]});
 const incoming=await sb.sync('google');assert.deepEqual(incoming.changes.documents,[doc.id]);assert.deepEqual(incoming.changes.assetPages.map(x=>x.pageId).sort(),doc.pages.map(x=>x.id).sort());assert.ok(incoming.changes.assetPages.every(x=>x.docId===doc.id));
 assert.equal([...files.keys()].filter(k=>k.startsWith('a/')).length,1);
 assert.deepEqual((await sb.sync('google')).changes,{documents:[],inkPages:[],assetPages:[]});
});
test('an item that is let go lands whole on one page, and a picture is scaled around its middle',()=>{
 const page=(id,index,top,start=0,end=1)=>({id,key:id+start,index,start,end,top,h:1000*(end-start),w:700,fullH:1000}),near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,a+' '+b);
 // Two pages, one under the other, on a screen 100 wider than the paper.
 const two=[page('a',0,100),page('b',1,1100)],put=(top,height=200,rows=two)=>landingSpot(rows,800,{left:120,top,width:350,height});
 let s=put(500);assert.equal(s.pageId,'a');near(s.y,.4);near(s.x,.1);near(s.w,.5);near(s.h,.2);
 s=put(950);assert.equal(s.pageId,'a');near(s.y,.8);s=put(1050);assert.equal(s.pageId,'b');near(s.y,0);s=put(5000);assert.equal(s.pageId,'b');near(s.y,.8);s=put(-90);assert.equal(s.pageId,'a');near(s.y,0);
 // A meeting 300 high splits the first page at .4: nothing lands across it while one side has room.
 const split=[page('a',0,100,0,.4),page('a',0,800,.4,1),page('b',1,1400)];s=put(420,200,split);assert.equal(s.pageId,'a');near(s.y,.2);s=put(700,200,split);near(s.y,.4);s=put(820,700,split);assert.equal(s.pageId,'b');
 const o={kind:'image',x:.2,y:.5,w:.4,h:.2},big=scaleObject(o,1.5);near(big.w,.6);near(big.h,.3);near(big.x,.1);near(big.y,.45);const most=scaleObject(o,99);near(most.w,1);near(most.h,.5);const least=scaleObject(o,.001);near(least.w/least.h,2);assert.ok(least.w>=.0599);
});
