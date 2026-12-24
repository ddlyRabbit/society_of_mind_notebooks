import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {ObjectHistory} from '../web/src/object-history.js';
import {Library,sha256} from '../web/src/library.js';
import {createTextObject,createAudioObject} from '../web/src/objects.js';
import {pcmWav} from '../web/src/audio.js';
test('object undo/redo walks insertion, edit, move and deletion with fresh IDs and no stale aliases',async()=>{
 const lib=await new Library({name:'history-a'}).open(),doc=await lib.createNotebook('History'),page=doc.pages[0].id,h=new ObjectHistory(lib);
 let d=await lib.addObject(doc.id,page,createTextObject('a')),a=d.objects[0];h.record(doc.id,page,null,a);
 d=await lib.updateObject(doc.id,a.id,{text:'b'});let b=d.objects[0];h.record(doc.id,page,a,b);
 d=await lib.updateObject(doc.id,b.id,{x:.15,y:.12,w:b.w,h:b.h});let c=d.objects[0];h.record(doc.id,page,b,c);
 d=await lib.removeObject(doc.id,c.id);h.record(doc.id,page,c,null);
 d=await h.undo(doc.id,page);let restored=d.objects[0];assert.notEqual(restored.id,a.id);assert.equal(restored.x,.15);
 d=await h.undo(doc.id,page);assert.equal(d.objects[0].x,b.x);assert.equal(d.objects[0].text,'b');
 d=await h.undo(doc.id,page);assert.equal(d.objects[0].text,'a');d=await h.undo(doc.id,page);assert.equal(d.objects.length,0);
 d=await h.redo(doc.id,page);assert.notEqual(d.objects[0].id,restored.id);assert.equal(d.objects[0].text,'a');
 d=await h.redo(doc.id,page);assert.equal(d.objects[0].text,'b');d=await h.redo(doc.id,page);assert.equal(d.objects[0].x,.15);d=await h.redo(doc.id,page);assert.equal(d.objects.length,0);
 assert.equal(await h.redo(doc.id,page),null);
});
test('undo restores deleted media bytes and does not overwrite remote object edits',async()=>{
 const lib=await new Library({name:'history-b'}).open(),doc=await lib.createNotebook('History'),page=doc.pages[0].id,h=new ObjectHistory(lib),bytes=pcmWav(new Float32Array(100)),audio={bytes,assetHash:await sha256(bytes),mime:'audio/wav',durationMs:10};
 let d=await lib.addObject(doc.id,page,createAudioObject(audio),{bytes}),clip=d.objects[0];h.record(doc.id,page,null,clip);d=await h.undo(doc.id,page);assert.equal(d.objects.length,0);d=await h.redo(doc.id,page);assert.notEqual(d.objects[0].id,clip.id);assert.deepEqual(await lib.asset(doc.id,clip.assetHash),bytes);
 let current=d.objects[0];await lib.updateObject(doc.id,current.id,{x:.15,y:.1,w:current.w,h:current.h});await assert.rejects(h.undo(doc.id,page),/another device/);assert.equal((await lib.get(doc.id)).objects[0].x,.15);
});
