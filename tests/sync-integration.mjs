import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
test('two-device IndexedDB-compatible private sync, durable data, lazy originals and account isolation',async()=>{
 const result=await (async()=>{
   const {Library,sha256}=await import('../web/src/library.js');const {SyncEngine,inkDocumentId}=await import('../web/src/sync.js');
   let accountId='account-a';const buckets=new Map();
   function bucket(){if(!buckets.has(accountId))buckets.set(accountId,new Map());return buckets.get(accountId);}
   const adapter={
    listConnections:async()=>[{provider:'google',accountId}],
    listPrivate:async(p,prefix,opts)=>{if(opts.accountId!==accountId)throw Error('wrong account');return [...bucket().entries()].filter(([path])=>path.startsWith(prefix)).map(([path,x])=>({path,hash:x.hash,size:x.bytes.length}));},
    readPrivate:async(p,path,opts)=>{if(opts.accountId!==accountId)throw Error('wrong account');return bucket().get(path)?.bytes||null;},
    uploadPrivate:async(p,path,bytes,opts)=>{if(opts.accountId!==accountId)throw Error('wrong account');const hash=await sha256(bytes),old=bucket().get(path);if(old&&old.hash!==hash)throw Error('overwrite');bucket().set(path,{hash,bytes});return {path,hash};}
   };
   function ink(){const pending=new Map(),remote=[],key=(doc,page)=>doc+'|'+page;return {remote,
    queue(doc,page,op){pending.set(key(doc,page),[op]);},
    pendingPages:async()=>[...pending].filter(([,v])=>v.length).map(([k])=>({doc:k.split('|')[0],page:k.split('|')[1]})),
    pending:async(doc,page)=>pending.get(key(doc,page))||[],
    markSynced:async(doc,page,ids)=>pending.set(key(doc,page),(pending.get(key(doc,page))||[]).filter(x=>!ids.includes(x.id))),
    mergeRemote:async(doc,page,ops)=>remote.push(...ops)
   };}
   const a=await new Library({name:'device-a'}).open(),b=await new Library({name:'device-b'}).open(),ia=ink(),ib=ink(),sa=new SyncEngine(a,ia,{cloudAdapter:adapter}),sb=new SyncEngine(b,ib,{cloudAdapter:adapter});
   let note=await a.createNotebook('Test','grid');await sa.bindDoc(note.id,'google');note=await a.addPage(note.id,'dot',note.pages[0].id);const pdfBytes=new TextEncoder().encode('%PDF-1.7\n%%EOF');const pdf=await a.importPdf('sample.pdf',pdfBytes);await sa.bindDoc(pdf.id,'google');
   const opId=crypto.randomUUID();const p=note.pages[1].id;ia.queue(inkDocumentId(note),p,{id:opId,doc:note.id,page:p,time:Date.now(),kind:'add',stroke:{id:opId,tool:'pen',color:'#112233',width:.01,points:[{x:.1,y:.2,pressure:.5}]}});
   const first=await sa.sync('google');assert.deepEqual(first.changes,{documents:[],inkPages:[],assetPages:[]},'own uploads are not incoming view changes');const incoming=await sb.sync('google');
   assert.deepEqual([...incoming.changes.documents].sort(),[note.id,pdf.id].sort());assert.deepEqual(incoming.changes.inkPages,[{docId:note.id,pageId:p}]);assert.deepEqual(incoming.changes.assetPages,[]);
   assert.deepEqual((await sb.sync('google')).changes,{documents:[],inkPages:[],assetPages:[]},'verified archive retry is not a new view change');
   const copy=await b.get(note.id),lazy=(await b.bytes(pdf.id))===null,imported=await sb.ensurePdf(pdf.id);
   await b.movePage(note.id,p,0);await a.deletePage(note.id,p);await sb.sync('google');await sa.sync('google');await sb.sync('google');
   const same=JSON.stringify((await a.get(note.id)).pages)===JSON.stringify((await b.get(note.id)).pages);
   const reopen=await new Library({name:'device-a'}).open();const persisted=(await reopen.get(note.id)).title;
   accountId='account-b';await sa.sync('google');const accountIsolation=bucket().size===0;
   let rebinding=false;try{await sa.bindDoc(note.id,'google');}catch{rebinding=true;}
   return {first,copyPages:copy.pages.length,lazy,pdfSame:(await sha256(imported))===(await sha256(pdfBytes)),remoteInk:ib.remote.length,same,persisted,accountIsolation,rebinding};
 })();
  assert.equal(result.copyPages,2);assert.equal(result.remoteInk,1);assert.equal(result.lazy,true);assert.equal(result.pdfSame,true);assert.equal(result.same,true);assert.equal(result.persisted,'Test');assert.equal(result.accountIsolation,true);assert.equal(result.rebinding,true);assert.ok(result.first.uploaded>=4);
});

test('native private folder sync requires explicit confirmation and uses immutable safe file names',async()=>{
 const {Library,sha256}=await import('../web/src/library.js');
 const {SyncEngine}=await import('../web/src/sync.js');
 const files=new Map();
 globalThis.Capacitor={Plugins:{WorkspaceNative:{
  listFolder:async()=>({files:[...files].map(([name,base64])=>({name,path:name,isFolder:false,size:base64.length}))}),
  writeFolder:async({path,base64})=>{if(files.has(path)&&files.get(path)!==base64)throw Error('overwrite');if(path.includes('/'))throw Error('unsafe');files.set(path,base64);return {path};},
  readFolder:async({path})=>({base64:files.get(path)})
 }}};
 try{
  const adapter={listConnections:async()=>[]};
  const ink={pendingPages:async()=>[],mergeRemote:async()=>{}};
  const a=await new Library({name:'native-a'}).open(),b=await new Library({name:'native-b'}).open();
  const sa=new SyncEngine(a,ink,{cloudAdapter:adapter}),sb=new SyncEngine(b,ink,{cloudAdapter:adapter});
  const pdf=await a.importPdf('test.pdf',new TextEncoder().encode('%PDF-1.4\n%%EOF'));
  const folder={token:'native-private-folder-token',name:'My private PDFs'};
  await assert.rejects(sa.bindNativeFolder(pdf.id,folder,false),/confirm/i);
  await sa.bindNativeFolder(pdf.id,folder,true);
  const outcomes=await sa.syncAll();assert.equal(outcomes[0].status,'fulfilled');
  assert.ok([...files].every(([name])=>name.startsWith('somws~')&&!name.includes('/')));
  await sb.syncNativeFolder(folder,true);assert.equal((await b.get(pdf.id)).title,'test');
  assert.equal(await sha256(await sb.ensurePdf(pdf.id)),pdf.contentHash);
  await a.remove(pdf.id);await sa.syncAll();await sb.syncNativeFolder(folder,true);
  assert.equal((await b.get(pdf.id)).deleted,true);
  assert.ok(files.size>=4); // originals/events are immutable, tombstone hides without deleting storage
 }finally{delete globalThis.Capacitor;}
});

test('single inventory scan per sync; interrupted upload retains pending local operation',async()=>{
 const {Library,sha256}=await import('../web/src/library.js'),{SyncEngine}=await import('../web/src/sync.js');
 const map=new Map();let fail=true,lists=0;
 const cloudAdapter={listConnections:async()=>[{provider:'google',accountId:'retry'}],
 listPrivate:async(p,prefix)=>{lists++;return [...map].filter(([path])=>path.startsWith(prefix)).map(([path,v])=>({path,hash:v.hash,size:v.bytes.length}));},
 readPrivate:async(p,path)=>map.get(path)?.bytes,
 uploadPrivate:async(p,path,bytes)=>{if(path.startsWith('i/')&&fail){fail=false;throw Error('disconnected');}const hash=await sha256(bytes);map.set(path,{hash,bytes});return {path,hash};}};
 const lib=await new Library({name:'retry-device'}).open(),doc=await lib.createNotebook('Retry'),page=doc.pages[0].id,id=crypto.randomUUID();
 const op={id,doc:doc.id,page,time:Date.now(),kind:'add',stroke:{id,tool:'pen',color:'#112233',width:.01,points:[{x:.1,y:.2,pressure:.5}]}};
 let pending=[op];const ink={pendingPages:async()=>pending.length?[{doc:doc.id,page}]:[],pending:async()=>pending,markSynced:async(d,p,ids)=>{pending=pending.filter(x=>!ids.includes(x.id));},mergeRemote:async()=>{}};
 const sync=new SyncEngine(lib,ink,{cloudAdapter});await sync.bindDoc(doc.id,'google');
 await assert.rejects(sync.sync('google'),/disconnected/);assert.equal(pending.length,1);
 await sync.sync('google');assert.equal(pending.length,0);assert.equal(lists,2);assert.equal([...map.keys()].filter(x=>x.startsWith('i/')).length,1);
});

test('verified immutable cache fast path finds fresh events and rejects changed remote hashes',async()=>{
 const {Library,sha256}=await import('../web/src/library.js'),{SyncEngine}=await import('../web/src/sync.js');
 const files=new Map(),adapter={listConnections:async()=>[{provider:'google',accountId:'verified'}],
 listPrivate:async(p,prefix)=>[...files].filter(([path])=>path.startsWith(prefix)).map(([path,v])=>({path,hash:v.hash,size:v.bytes.length})),readPrivate:async(p,path)=>files.get(path)?.bytes,uploadPrivate:async(p,path,bytes)=>{const hash=await sha256(bytes);files.set(path,{hash,bytes});return{path,hash};}};
 const ink={pendingPages:async()=>[],mergeRemote:async()=>{}},lib=await new Library({name:'immutable-fast-cache'}).open(),sync=new SyncEngine(lib,ink,{cloudAdapter:adapter}),doc=await lib.createNotebook('Initial');await sync.bindDoc(doc.id,'google');await sync.sync('google');
 let runCount=0;const realRun=lib._run.bind(lib);lib._run=(...args)=>{runCount++;return realRun(...args);};
 const noop=await sync.sync('google');assert.equal(noop.uploaded,0);assert.equal(noop.downloaded,0);assert.ok(runCount<10,runCount);
 await lib.update(doc.id,{title:'New event'});const fresh=await sync.sync('google');assert.equal(fresh.uploaded,1);
 const path=[...files.keys()].find(k=>k.startsWith('m/')),row=files.get(path);const bad=new Uint8Array(row.bytes.length);files.set(path,{hash:await sha256(bad),bytes:bad});
 await assert.rejects(sync.sync('google'),/metadata|JSON|identity|Unexpected/);
});
test('account snapshot rechecked after remote metadata read and before applying group',async()=>{
 const {Library,sha256}=await import('../web/src/library.js'),{SyncEngine}=await import('../web/src/sync.js');let accountId='old',flip=false;
 const files=new Map(),adapter={listConnections:async()=>[{provider:'google',accountId}],
 listPrivate:async(p,prefix)=>[...files].filter(([path])=>path.startsWith(prefix)).map(([path,v])=>({path,hash:v.hash,size:v.bytes.length})),
 readPrivate:async(p,path)=>{const bytes=files.get(path)?.bytes;if(flip)accountId='new';return bytes;},
 uploadPrivate:async(p,path,bytes)=>{const hash=await sha256(bytes);files.set(path,{hash,bytes});return{path,hash};}};
 const ink={pendingPages:async()=>[],mergeRemote:async()=>{}},a=await new Library({name:'snapshot-a'}).open(),b=await new Library({name:'snapshot-b'}).open(),sa=new SyncEngine(a,ink,{cloudAdapter:adapter}),sb=new SyncEngine(b,ink,{cloudAdapter:adapter});
 const note=await a.createNotebook('Private old');await sa.bindDoc(note.id,'google');await sa.sync('google');flip=true;
 await assert.rejects(sb.sync('google'),/account changed/);assert.equal(await b.get(note.id),undefined);assert.equal(await sb.bindingFor(note.id),null);
});
