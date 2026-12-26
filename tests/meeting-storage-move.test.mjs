import 'fake-indexeddb/auto';import test from 'node:test';import assert from 'node:assert/strict';
import {MeetingStorage} from '../web/src/meeting-storage.js';import {scopeHash,sha256} from '../web/src/meeting-model.js';
test('recorded audio follows its notebook into a storage account, and removed audio stays removed',async()=>{
 const store=new MeetingStorage(),scope=binding=>scopeHash({docId:'d1',sectionId:'s1',binding}),local=await scope(null),drive=await scope({provider:'google',accountId:'a1'}),bytes=new Uint8Array([1,2,3]);
 const put=async id=>store.put(local,id,{recordingId:id,index:0,startMs:0,durationMs:10,mime:'audio/webm',size:3,sha256:await sha256(bytes)},bytes);
 await put('r1');await store.move(local,drive,'r1');assert.deepEqual([...await store.read(drive,'r1',0)],[1,2,3]);assert.equal(await store.read(local,'r1',0),null);await store.move(local,drive,'r1');assert.equal((await store.list(drive,'r1')).length,1);
 await put('r2');await store.purge(local,'r2');await store.move(local,drive,'r2');assert.equal(await store.deleted(drive,'r2'),true);assert.equal(await store.read(drive,'r2',0),null);
});
