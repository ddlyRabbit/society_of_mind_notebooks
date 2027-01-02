import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sheetChanges} from '../web/src/sheet-lasso.js';
import {InkStore} from '../web/src/ink.js';
import 'fake-indexeddb/auto';
const pages=[{id:'first'},{id:'second'}],stroke={page:'first',id:'test',tool:'pencil',color:'#202020',width:.002,points:[{x:.1,y:.75,pressure:.25,tilt:20},{x:.3,y:1,pressure:.75,tilt:40}]};
test('a moved line splits at the boundary with its pressure and tilt',()=>{
 assert.equal(sheetChanges([stroke],pages).size,1);
 const changes=sheetChanges([stroke],pages,{dy:.125});
 assert.deepEqual(changes.get('first').add[0].points.at(-1),{x:.2,y:1,pressure:.5,tilt:30});
 assert.deepEqual(changes.get('second').add[0].points[0],{x:.2,y:0,pressure:.5,tilt:30});
});
test('a stale two-page selection leaves the other page intact',async()=>{
 const store=await InkStore.open(),doc=crypto.randomUUID();
 try{
  const s=await store.addStroke(doc,'first',stroke);
  const changes=sheetChanges([{...s,page:'first'},{...stroke,page:'second'}],pages,{remove:true});
  await assert.rejects(store.changeSelection(doc,changes),/changed/);
  assert.deepEqual(await store.getPage(doc,'first'),[s]);
 }finally{store.close();}
});
test('Drive finds every pending page after restart without opening a cursor',async()=>{
 const doc=crypto.randomUUID(),other=crypto.randomUUID();
 let store=await InkStore.open();
 const bad=()=>{throw Error('Unable to open cursor');},proto=IDBIndex.prototype,old=proto.openKeyCursor;
 try{
  const sent=await store.addStroke(doc,0,stroke);
  await store.markSynced(doc,0,[sent.id]);
  await store.addStrokes(doc,'first',Array(1025).fill(stroke));
  await store.addStroke(doc,'second',stroke);
  await store.addStroke(other,'unrelated',stroke);
  store.close();store=await InkStore.open();
  proto.openKeyCursor=bad;
  assert.deepEqual(await store.pageIds(doc),[0,'first','second']);
  assert.deepEqual((await store.pendingPages()).filter(p=>p.doc===doc),[{doc,page:'first'},{doc,page:'second'}]);
  assert.equal((await store.pending(doc,'first')).length,1025);
  assert.deepEqual(await store.pageIds(crypto.randomUUID()),[]);
 }finally{proto.openKeyCursor=old;store.close();}
});
