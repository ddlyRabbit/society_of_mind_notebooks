import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {Library} from '../web/src/library.js';
test('idempotent native Quick Note never reopens or recreates trashed receipt, even when active',async()=>{
 const library=await new Library({name:'quick-trash-review'}).open(),requestId='fixture-quick-1',d=await library.createQuickNote(requestId,'Original quick note');
 await library.trashDocument(d.id);
 await assert.rejects(library.createQuickNote(requestId,'Duplicate',{authorizeCreate:()=>true}),/used|Trash|trashed|unavailable/);
 await assert.rejects(library.createQuickNote(requestId,'Duplicate',{authorizeCreate:()=>false}),/used|Trash|trashed|unavailable/);
 const all=await library.list({includeTrashed:true,includeDeleted:true});assert.equal(all.length,1);assert.equal(all[0].trashed,true);assert.equal(all[0].id,d.id);
 await library.restoreTrash(d.id);
 assert.equal((await library.createQuickNote(requestId,'Duplicate',{authorizeCreate:()=>false})).id,d.id);
 await library.trashDocument(d.id);await library.purgeTrash(d.id,'document',null,'DELETE PERMANENTLY');
 await assert.rejects(library.createQuickNote(requestId,'Duplicate'),/used|permanent|unavailable/);assert.equal((await library.list({includeDeleted:true})).length,1);
});
