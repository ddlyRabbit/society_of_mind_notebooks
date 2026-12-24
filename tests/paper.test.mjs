import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {Library} from '../web/src/library.js';
test('page styles change per page, survive synchronization, and do not change page identity',async()=>{
 const a=new Library({name:'paper-test-a'}),b=new Library({name:'paper-test-b'});
 const created=await a.createNotebook('Paper','ruled');const id=created.id,first=created.pages[0].id;
 const second=await a.addPage(id,'isometric',first);const secondId=second.pages[1].id;
 await a.setPageTemplate(id,first,'dot');await a.setPageTemplate(id,secondId,'cornell');
 await b.mergeEvents(await a.events(id));const restored=await b.get(id);
 assert.deepEqual(restored.pages,[{id:first,template:'dot'},{id:secondId,template:'cornell'}]);
 await assert.rejects(()=>a.setPageTemplate(id,first,'untrusted'));
 await assert.rejects(()=>a.setPageTemplate(id,'missing','grid'));
});
