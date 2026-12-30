// Logging out in the middle of a sync: it ends there and then, at whatever request it was. Nothing written on the
// device is lost, Drive never holds half a file, and the rest goes up after the next sign-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {Library} from '../web/src/library.js';
import {SyncEngine} from '../web/src/sync.js';
import {syncFolderCatalog} from '../web/src/folder-model.js';
import {identityOf} from '../web/src/cloud.js';
const {makeDrive}=createRequire(import.meta.url)('./drive-stand-in.cjs');
const FOLDER='application/vnd.google-apps.folder',ROOT={id:'root-1',name:'Society of Mind Notebooks',mimeType:FOLDER,parents:['my-drive'],appProperties:{soMWorkspacePrivateV1:'1'},modifiedTime:'',data:''};
const scope={provider:'google',accountId:'person-1'},SCOPE='https://www.googleapis.com/auth/drive.file';
const signedIn=()=>JSON.stringify({provider:'google',mode:'selected',accountId:'person-1',folderId:'root-1',accessToken:'stand-in',expiresAt:Date.now()+1e11});
const settled=p=>p.then(()=>'done',e=>e);
/** One device with a signed-in account. at(n, fn) runs fn when request n reaches Drive; hold keeps its answer back. */
async function device(name,{drive=makeDrive([structuredClone(ROOT)])}={}){
 const kept=new Map([['google',signedIn()]]),cloud=await import(`../web/src/cloud.js?logout=${name}`);cloud.configureCloudForTests({});let n=0,when=null,answer=null;
 const which=key=>/google/.test(key)?'google':key;
 const plugins={CapacitorHttp:{request:async r=>{n++;const mine=n;if(when?.n===mine&&!when.after)await when.fn(r);const out=await drive.request(r);if(when?.n===mine&&when.after)await when.fn(r);if(when?.n===mine&&when.hold)await new Promise(done=>{answer=done;});return out;}},
  WorkspaceNative:{getSecret:async({key})=>({value:kept.get(which(key))||null}),setSecret:async({key,value})=>{kept.set(which(key),value);},deleteSecret:async({key})=>{kept.delete(which(key));},googleAuthorize:async()=>({accessToken:'stand-in',grantedScopes:[SCOPE]}),googleDisconnect:async()=>{}}};
 globalThis.Capacitor={Plugins:plugins};
 const library=await new Library({name:'logout-'+name}).open(),strokes=new Map(),sent=new Set();
 const ink={pendingPages:async()=>[...strokes.values()].filter(s=>!sent.has(s.op.id)).map(s=>({doc:s.op.doc,page:s.op.page})),pending:async(doc,page)=>[...strokes.values()].map(s=>s.op).filter(o=>o.doc===doc&&o.page===page&&!sent.has(o.id)),markSynced:async(_d,_p,ids)=>{for(const id of ids)sent.add(id);},mergeRemote:async(_d,_p,ops)=>{for(const op of ops){strokes.set(op.id,{op});sent.add(op.id);}}};
 const engine=new SyncEngine(library,ink,{cloudAdapter:cloud});
 const sync=async()=>{await engine.sync('google');await syncFolderCatalog(library,scope,await engine._backend(scope));};
 return {cloud,library,engine,drive,strokes,sync,write:op=>strokes.set(op.id,{op}),get count(){return n;},at:(k,fn,o={})=>{when={n:n+k,fn,...o};},never:()=>{when=null;},release:()=>answer?.(),
  /** What the app does, in its order. */
  logout:async()=>{engine.stop();cloud.stopTransfers('google');},leave:async()=>{await cloud.disconnect('google');engine.go();},signIn:()=>cloud.connect('google')};
}
/** Every file that is not a folder is whole: its bytes are what its own label says. */
function allWhole(drive){for(const f of drive.files){if(f.mimeType===FOLDER||f.trashed)continue;const is=identityOf(f);assert.ok(is,'a file nobody could name: '+f.name);assert.equal(createHash('sha256').update(Buffer.from(f.data,'base64')).digest('hex'),is.hash,f.name+' is not whole');}}
const stroke=(doc,page,id)=>({id,doc,page,time:1,kind:'add',stroke:{id,tool:'pen',color:'#111111',width:.003,points:[{x:.1,y:.2,pressure:.5},{x:.3,y:.4,pressure:.5}]}});
async function fill(d){
 const pdf=new Uint8Array(5.2*1024*1024|0);pdf.set(new TextEncoder().encode('%PDF-1.4\n'));for(let i=16;i<pdf.length;i+=4099)pdf[i]=i%251;pdf.set(new TextEncoder().encode('\n%%EOF\n'),pdf.length-7);
 const book=await d.library.createNotebook('Physics','ruled'),other=await d.library.createNotebook('Week plan','ruled'),file=await d.library.importPdf('Reader.pdf',pdf);
 await d.library.changeFolder(scope,'create',{name:'Term one'});for(const x of [book,other,file])await d.engine.bindDoc(x.id,'google');
 d.write(stroke(book.id,String(book.pages[0].id),'ink-1'));d.write(stroke(other.id,String(other.pages[0].id),'ink-2'));
 return {book,other,file,pdf};
}
const titles=async d=>(await d.library.list()).map(x=>x.title).sort();
test('logging out at any request of a sync loses nothing and leaves no half file',async()=>{
 const plain=await device('plain');await fill(plain);const from=plain.count;await plain.sync();const steps=plain.count-from;assert.ok(steps>12,'a sync with a large PDF is many requests: '+steps);allWhole(plain.drive);
 for(let k=1;k<=steps;k++)for(const after of [false,true]){
  const d=await device(`step-${k}-${after}`),{file,pdf}=await fill(d);let seen=null;
  d.at(k,async()=>{await d.logout();seen=d.count;},{after});const how=await settled(d.sync());assert.notEqual(seen,null,'request '+k+' came');
  assert.equal(how.name,'AbortError','step '+k+': '+(how.stack||how));assert.ok(d.count<=seen+4,'nothing new is begun after logging out: '+(d.count-seen));
  await d.leave();assert.deepEqual(await d.cloud.listConnections(),[]);const quiet=d.count;await assert.rejects(d.sync());assert.equal(d.count,quiet,'signed out, nothing is asked of Drive');
  allWhole(d.drive);assert.deepEqual(await titles(d),['Physics','Reader','Week plan']);assert.deepEqual(new Uint8Array(await d.library.bytes(file.id)),pdf);
  d.never();await d.library.createNotebook('Written signed out','ruled').then(n=>d.engine.bindDoc(n.id,'google').catch(()=>{}));
  await d.signIn();for(const n of await d.library.list())if(!await d.engine.bindingFor(n.id))await d.engine.bindDoc(n.id,'google');await d.sync();await d.sync();allWhole(d.drive);
  // Another device that signs in finds all of it, once.
  const e=await device(`other-${k}-${after}`,{drive:d.drive});await e.sync();assert.deepEqual(await titles(e),['Physics','Reader','Week plan','Written signed out']);assert.deepEqual(new Uint8Array(await e.engine.ensurePdf(file.id)),pdf);assert.deepEqual([...e.strokes.keys()].sort(),['ink-1','ink-2'],'the handwriting is there');assert.deepEqual((await e.library.folderEvents(scope)).map(x=>x.id),(await d.library.folderEvents(scope)).map(x=>x.id));
  assert.equal(d.drive.files.filter(f=>!f.trashed&&/\.som$/.test(f.name)&&f.name!=='Folder names.som').length,4,'one file for each notebook and the marks of the PDF');
 }
});
test('a request the app cannot take back is not waited for, and what it brought counts next time',async()=>{
 const d=await device('held');await fill(d);const plain=d.count;let reached;const there=new Promise(r=>reached=r);d.at(9,async()=>reached(),{after:true,hold:true});const run=settled(d.sync());await there;assert.ok(d.count>plain);
 await d.logout();assert.equal((await run).name,'AbortError');await d.leave();d.release();allWhole(d.drive);d.never();await d.signIn();await d.sync();allWhole(d.drive);
 const e=await device('held-other',{drive:d.drive});await e.sync();assert.deepEqual(await titles(e),['Physics','Reader','Week plan']);
});
test('a large upload stops between two parts: no more of it is sent and Drive shows no file',async()=>{
 const d=await device('parts'),{file,pdf}=await fill(d),puts=()=>d.drive.calls.filter(c=>c.startsWith('PUT ')).length;
 const request=globalThis.Capacitor.Plugins.CapacitorHttp.request;globalThis.Capacitor.Plugins.CapacitorHttp.request=async r=>{const out=await request(r);if(r.method==='PUT'&&puts()===1)await d.logout();return out;};
 assert.equal((await settled(d.sync())).name,'AbortError');assert.equal(puts(),1);assert.equal(d.drive.files.some(f=>f.name==='Reader.pdf'),false);await d.leave();
 globalThis.Capacitor.Plugins.CapacitorHttp.request=request;await d.signIn();await d.sync();const f=d.drive.files.find(f=>f.name==='Reader.pdf');assert.deepEqual(new Uint8Array(Buffer.from(f.data,'base64')),pdf);allWhole(d.drive);assert.ok(file);
});
test('stopping ends only what was under way: when logging out fails, the account works on',async()=>{
 const d=await device('fails');await fill(d);await d.logout();await assert.rejects(d.engine.sync('google'),{name:'AbortError'});d.engine.go();assert.equal((await d.cloud.listConnections()).length,1);await d.sync();allWhole(d.drive);assert.equal(d.drive.files.some(f=>f.name==='Reader.pdf'),true);
});
