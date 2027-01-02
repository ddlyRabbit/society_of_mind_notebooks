import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {ordered,moveVisible} from '../web/src/library-order.js';
import {Library} from '../web/src/library.js';
test('manual sorting works both ways and preserves slots outside the folder',()=>{
 const saved=['a','other','b','c'],shown=['a','b','c'];
 const next=moveVisible(saved,shown,'c','a');
 assert.deepEqual(next,['c','other','a','b']);
 assert.deepEqual(moveVisible(next,['c','a','b'],'c','b'),saved);
 assert.deepEqual(ordered(['new','b','c','a'].map(id=>({id})),next).map(x=>x.id),['c','a','b','new']);
 assert.equal(moveVisible(saved,shown,'a','other'),saved);
});
test('Empty Trash cannot remove a notebook restored and trashed again during confirmation',async()=>{
 const l=await new Library({name:'trash-confirm'}).open();
 const {id}=await l.createNotebook('Draft','ruled');
 const observed=(await l.trashDocument(id)).trashTokens.document;
 await l.restoreTrash(id);const next=await l.trashDocument(id);
 await assert.rejects(l.purgeTrash(id,'document',null,'DELETE PERMANENTLY',observed),/Trash has changed/);
 assert.equal((await l.get(id)).trashed,true);
 await l.purgeTrash(id,'document',null,'DELETE PERMANENTLY',next.trashTokens.document);
 assert.ok((await l.get(id)).deleted);l.db.close();
});
