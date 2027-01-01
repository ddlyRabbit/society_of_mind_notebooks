import test from 'node:test';import assert from 'node:assert/strict';import 'fake-indexeddb/auto';
import {FolderLocks,makeLock,cleanLock} from '../web/src/folder-lock.js';import {reduceFolders,mergeFolderEvents,cleanFolderEvent} from '../web/src/folder-model.js';import {Library} from '../web/src/library.js';import {NotebookLock} from '../web/src/notebook-lock.js';
test('a folder opens only with its password, and closes again',async()=>{const lock=await makeLock('пароль 1',100000),l=new FolderLocks();assert.ok(!JSON.stringify(lock).includes('пароль'));l.update([{id:'f',lock},{id:'g'}]);assert.equal(l.locked('f'),true);assert.equal(l.locked('g'),false);assert.equal(l.locked(undefined),false);assert.equal(await l.unlock('f','wrong'),false);assert.equal(l.locked('f'),true);assert.equal(await l.unlock('f','пароль 1'),true);assert.equal(l.locked('f'),false);l.close('f');assert.equal(l.locked('f'),true);
 await l.unlock('f','пароль 1');l.update([{id:'f',lock:await makeLock('other',100000)}]);assert.equal(l.locked('f'),true,'a changed password locks it again');await assert.rejects(makeLock('abc'),/at least 4/);});
test('the password record syncs like any folder change and survives a rename',async()=>{const lib=await new Library({name:'fl'}).open(),f=await lib.changeFolder(null,'create',{name:'Private'}),lock=await makeLock('secret',100000);await lib.changeFolder(null,'lock',{id:f.id,lock});const g=await lib.changeFolder(null,'rename',{id:f.id,name:'Mine'});assert.deepEqual(g.lock,lock);
 const other=mergeFolderEvents([],JSON.parse(JSON.stringify(await lib.folderEvents(null))));assert.deepEqual(reduceFolders(other)[0].lock,lock);const off=await lib.changeFolder(null,'lock',{id:f.id,lock:null});assert.equal(off.lock,undefined);
 for(const bad of [{},{...lock,rounds:1},{...lock,hash:'x'}])assert.throws(()=>cleanLock(bad));assert.throws(()=>cleanFolderEvent({v:1,id:'a',folderId:'b',clock:1,op:'lock',lock:'x'}));});
test('nothing in a locked folder can be read',async()=>{const lib=await new Library({name:'fl2'}).open(),d=await lib.createNotebook('N'),f=await lib.changeFolder(null,'create',{name:'P'});await lib.setDocumentFolder(d.id,f.id,{binding:null,lockTokens:[]});let shut=true;const n=new NotebookLock({library:lib,owner:async()=>'o',folderLocked:x=>shut&&x.folderId===f.id});assert.equal(await n.canRead(d.id),false);shut=false;assert.equal(await n.canRead(d.id),true);});
test('a deleted folder with a password still shuts what went to Trash with it, and its password opens it',async()=>{
 const l=new FolderLocks(),lock=await makeLock('lamp1234',100000),inside={folderId:'f',trashed:true};l.update([{id:'f',name:'Harbour',lock,deleted:true},{id:'g',name:'Plain',deleted:true}]);
 assert.equal(l.shutInTrash(inside).name,'Harbour');assert.equal(l.shutInTrash({folderId:'g',trashed:true}),null);assert.equal(l.shutInTrash({trashed:true}),null);assert.equal(l.shutInTrash(null),null);
 // A notebook that is not in Trash, though its folder is gone, was always readable and still is.
 assert.equal(l.shutInTrash({folderId:'f'}),null);assert.equal(l.locked('f'),false);
 assert.equal(await l.unlock('f','wrong'),false);assert.ok(l.shutInTrash(inside));assert.equal(await l.unlock('f','lamp1234'),true);assert.equal(l.shutInTrash(inside),null);assert.equal(await l.unlock('g','lamp1234'),false);
 // Deleted while it was open: no second question in the same session.
 const m=new FolderLocks();m.opened('f',lock);m.update([{id:'f',name:'Harbour',lock,deleted:true}]);assert.equal(m.shutInTrash(inside),null);
});
test('a folder that stands in two lists has the account’s password, also in Trash',async()=>{
 const before=await makeLock('first words'),after=await makeLock('second words'),L=new FolderLocks();L.update([{id:'f',name:'Mine',lock:before,deleted:false},{id:'f',name:'Mine',lock:after,deleted:true}]);
 const doc={trashed:true,folderId:'f'};assert.equal(L.locked('f'),false);assert.ok(L.shutInTrash(doc));assert.equal(await L.unlock('f','first words'),false);assert.equal(await L.unlock('f','second words'),true);assert.equal(L.shutInTrash(doc),null);
 const M=new FolderLocks();M.update([{id:'f',lock:before},{id:'f',lock:after}]);assert.equal(await M.unlock('f','second words'),true);assert.equal(M.locked('f'),false);
 // A password that only one list knows still shuts the folder.
 const N=new FolderLocks();N.update([{id:'f',lock:before},{id:'f',deleted:true}]);assert.equal(N.locked('f'),true);N.update([{id:'f',lock:before},{id:'f'}]);assert.equal(N.locked('f'),true);
});
