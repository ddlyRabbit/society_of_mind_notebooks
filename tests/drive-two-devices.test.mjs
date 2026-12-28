// Two devices that each remember what they saw in Drive, and change notebooks as it comes. Whatever the order,
// in the end both hold the same, every change is there, and Drive has one file for each notebook. (A sync asks once what is new.)
import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {createRequire} from 'node:module';
import {Library} from '../web/src/library.js';
import {SyncEngine} from '../web/src/sync.js';
import {syncFolderCatalog} from '../web/src/folder-model.js';
const {makeDrive}=createRequire(import.meta.url)('./drive-stand-in.cjs');
const ROOT={id:'root-1',name:'Society of Mind Notebooks',mimeType:'application/vnd.google-apps.folder',parents:['my-drive'],appProperties:{soMWorkspacePrivateV1:'1'},modifiedTime:'',data:''};
const ink={pendingPages:async()=>[],pending:async()=>[],markSynced:async()=>{},mergeRemote:async()=>{}},scope={provider:'google',accountId:'person-1'};
const c={provider:'google',mode:'selected',accountId:'person-1',folderId:'root-1',accessToken:'stand-in',expiresAt:Date.now()+1e11};
for(const seed of [1,2,3,4,5,6])test('two devices, forty changes in any order, number '+seed,async()=>{
 const at=Date.now;let t=at(),r=seed*7919;Date.now=()=>t;const dice=n=>{r=(r*48271)%2147483647;return r%n;};
 try{
  const d=makeDrive([structuredClone(ROOT)]);globalThis.Capacitor={Plugins:{CapacitorHttp:{request:d.request},WorkspaceNative:{getSecret:async({key})=>({value:/google/.test(key)?JSON.stringify(c):null}),setSecret:async()=>{},deleteSecret:async()=>{}}}};
  // Its own copy of the cloud code, as on another device: nothing remembered is shared.
  const device=async name=>{const cloud=await import(`../web/src/cloud.js?device=${name}-${seed}`);cloud.configureCloudForTests({});const library=await new Library({name:`two-${name}-${seed}`}).open(),engine=new SyncEngine(library,ink,{cloudAdapter:cloud});
   return {name,cloud,library,sync:async()=>{await engine.sync('google');await syncFolderCatalog(library,scope,await engine._backend(scope));},bind:id=>engine.bindDoc(id,'google')};};
  const both=[await device('a'),await device('b')],titles=new Map();let made=0;
  for(let i=0;i<40;i++){
   const x=both[dice(2)],docs=(await x.library.list()).filter(n=>!n.trashed),what=dice(8);t+=dice(4)*1000;
   if(what<2||!docs.length){const n=await x.library.createNotebook('Note '+(++made),'ruled');await x.bind(n.id);titles.set(n.id,[...(titles.get(n.id)||[]),'Note '+made]);}
   else if(what<5){const n=docs[dice(docs.length)],title='Name '+i+x.name;await x.library.update(n.id,{title});titles.set(n.id,[...(titles.get(n.id)||[]),title]);}
   else if(what===5){await x.library.changeFolder(scope,'create',{name:'Folder '+i});}
   if(dice(3)){await x.sync();}
   if(!dice(4))t+=dice(3)*20000;
  }
  for(let i=0;i<3;i++)for(const x of both){t+=31000;await x.sync();}
  const [a,b]=await Promise.all(both.map(async x=>({docs:(await x.library.list()).map(n=>[n.id,n.title]).sort(),folders:(await x.library.folderEvents(scope)).map(e=>JSON.stringify(e)).sort()})));
  assert.deepEqual(a.docs,b.docs,'the same notebooks with the same names');assert.deepEqual(a.folders,b.folders);assert.equal(a.docs.length,made,'none is lost');for(const [id,title] of a.docs)assert(titles.get(id).includes(title));
  const live=d.files.filter(f=>!f.trashed&&/\.som$/.test(f.name)&&f.name!=='Folder names.som');assert.equal(live.length,made,'one file for each: '+live.map(f=>f.name));
  // The folder goes to the bin a second after a sync: the next one must not go on writing into it.
  const [x]=both,bin=d.files.find(f=>f.id==='root-1');await x.sync();t+=1000;bin.trashed=true;const n=d.files.length;await x.library.update((await x.library.list())[0].id,{title:'Too late'});await assert.rejects(x.sync());assert.equal(d.files.length,n,'nothing was put into a deleted folder');bin.trashed=false;t+=31000;for(let i=0;i<2;i++)for(const y of both){t+=31000;await y.sync();}
  // And then it is quiet: one small question for each look and each sync, and nothing listed.
  const before=d.calls.length;t+=31000;for(const x of both)assert.equal(await x.cloud.anyNews('google',{accountId:'person-1'}),false);for(const x of both)await x.sync();const quiet=d.calls.slice(before);assert(quiet.length===4&&quiet.every(q=>q==='GET /drive/v3/changes'),'quiet: '+quiet.join(', '));
 }finally{Date.now=at;}
});
