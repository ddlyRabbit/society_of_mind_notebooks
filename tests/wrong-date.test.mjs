// One device's date is far ahead. It alone stops syncing and says why; the others go on; when its date is right again,
// what it wrote meanwhile arrives. Changes that an older app already put into Drive with such a date wait there and stop nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {createRequire} from 'node:module';
import {Library} from '../web/src/library.js';
import {SyncEngine} from '../web/src/sync.js';
import {syncFolderCatalog,reduceFolders} from '../web/src/folder-model.js';
const {makeDrive}=createRequire(import.meta.url)('./drive-stand-in.cjs'),DAY=86400000;
const ROOT={id:'root-1',name:'Society of Mind Notebooks',mimeType:'application/vnd.google-apps.folder',parents:['my-drive'],appProperties:{soMWorkspacePrivateV1:'1'},modifiedTime:'',data:''};
const ink={pendingPages:async()=>[],pending:async()=>[],markSynced:async()=>{},mergeRemote:async()=>{}},scope={provider:'google',accountId:'person-1'},look={color:'#000000',fontSize:.02,fontFamily:'sans',bold:false,italic:false,align:'left'};
const c={provider:'google',mode:'selected',accountId:'person-1',folderId:'root-1',accessToken:'stand-in',expiresAt:Date.now()+1e13};
let world=0;
async function devices(run){
 const real=Date.now,n=++world;let t=real(),on=null;Date.now=()=>t+(on?.ahead||0);const d=makeDrive([structuredClone(ROOT)]);d.date=()=>t;
 globalThis.Capacitor={Plugins:{CapacitorHttp:{request:d.request},WorkspaceNative:{getSecret:async({key})=>({value:/google/.test(key)?JSON.stringify(c):null}),setSecret:async()=>{},deleteSecret:async()=>{}}}};
 const device=async(name,{old=false}={})=>{const cloud=await import(`../web/src/cloud.js?wrong-date=${name}-${n}`);cloud.configureCloudForTests({});const library=await new Library({name:`date-${name}-${n}`}).open(),engine=new SyncEngine(library,ink,{cloudAdapter:cloud});
  if(old){engine.today=()=>Date.now();}
  const x={name,ahead:0,library,as:async f=>{on=x;try{return await f(library);}finally{on=null;}},sync:()=>x.as(async()=>{t+=31000;const s=await engine.sync('google'),f=await syncFolderCatalog(library,scope,await engine._backend(scope),{now:engine.today(scope)});return {late:Math.max(s.late||0,f.late||0)};}),
   note:title=>x.as(async()=>{const doc=await library.createNotebook(title,'ruled');await engine.bindDoc(doc.id,'google');return doc;}),titles:async()=>(await library.list()).map(v=>v.title).sort(),folders:async()=>reduceFolders(await library.folderEvents(scope)).filter(f=>!f.deleted).map(f=>f.name).sort()};return x;};
 try{await run({device,pass:ms=>{t+=ms;},now:()=>t,d});}finally{Date.now=real;}
}
test('a device a year ahead sends nothing and names its date; the others go on; then all of it arrives',()=>devices(async({device,now})=>{
 const a=await device('a'),b=await device('b'),w=await device('w'),first=await a.note('Shared');await a.sync();await w.sync();
 w.ahead=365*DAY;const text=(await w.as(l=>l.addObject(first.id,first.pages[0].id,{kind:'text',x:.1,y:.1,w:.5,h:.05,text:'one',...look}))).objects[0];await w.as(l=>l.updateObject(first.id,text.id,{text:'one two'}));
 const own=await w.note('Written far ahead');await w.as(l=>l.changeFolder(scope,'create',{name:'Folder far ahead'}));
 await assert.rejects(w.sync(),/date is wrong \(.*\d{4}\)\. Set the right date to sync/);
 const n=await b.note('From b');await b.sync();await a.sync();await a.as(l=>l.update(n.id,{title:'From b, renamed'}));await a.sync();assert.equal((await b.sync()).late,0);assert.deepEqual(await b.titles(),['From b, renamed','Shared']);
 w.ahead=0;await w.as(l=>l.update(own.id,{title:'Written far ahead, then renamed'}));await w.sync();await a.sync();await b.sync();
 for(const x of [a,b,w]){assert.deepEqual(await x.titles(),['From b, renamed','Shared','Written far ahead, then renamed'],x.name);assert.equal((await x.library.get(first.id)).objects[0].text,'one two');assert.deepEqual(await x.folders(),['Folder far ahead']);assert.ok((await x.library.events()).every(e=>e.clock<now()+DAY),'no date far ahead is left');}
}));
test('what an older app put into Drive with such a date stops nothing, stays there untouched, and is told',()=>devices(async({device,now,pass,d})=>{
 const a=await device('a'),b=await device('b'),w=await device('w',{old:true}),shared=await a.note('Shared');await a.sync();await w.sync();w.ahead=30*DAY;
 await w.as(l=>l.update(shared.id,{title:'Shared, far ahead'}));await w.note('New far ahead');await w.as(l=>l.changeFolder(scope,'create',{name:'Later'}));await w.sync();
 await a.as(l=>l.update(shared.id,{title:'Shared, today'}));const other=await b.note('Other');
 for(let i=0;i<3;i++)for(const x of [b,a]){const {late}=await x.sync();assert.ok(late>now()+29*DAY,'it is told, with the date');}
 for(const x of [a,b]){assert.deepEqual(await x.titles(),['Other','Shared, today']);assert.deepEqual(await x.folders(),[]);}
 await a.as(l=>l.update(other.id,{title:'Other, again'}));await a.sync();await b.sync();assert.ok((await b.titles()).includes('Other, again'));
 // Nothing of it was thrown away: when that day has come, it is there.
 pass(31*DAY);w.ahead=0;for(let i=0;i<2;i++)for(const x of [a,b,w])assert.equal((await x.sync()).late,0);for(const x of [a,b,w]){assert.deepEqual(await x.titles(),['New far ahead','Other, again','Shared, far ahead'],x.name);assert.deepEqual(await x.folders(),['Later']);}
}));
test('dates that already left this device are not touched',()=>devices(async({device})=>{
 const w=await device('w',{old:true}),doc=await w.note('One');w.ahead=30*DAY;await w.as(l=>l.update(doc.id,{title:'Two'}));await w.sync();w.ahead=0;const before=JSON.stringify(await w.library.events(doc.id));await w.as(l=>l.update(doc.id,{title:'Three'}));const all=await w.library.events(doc.id);await w.sync();assert.equal(JSON.stringify(await w.library.events(doc.id)),JSON.stringify(all));assert.ok(JSON.stringify(all).includes(before.slice(1,40)));
}));
test('a device whose date is behind takes in what is new, as it should',()=>devices(async({device})=>{
 const a=await device('a'),b=await device('b');await a.note('Today');await a.sync();b.ahead=-400*DAY;assert.equal((await b.sync()).late,0);assert.deepEqual(await b.titles(),['Today']);const n=await b.note('From behind');await b.sync();await a.sync();assert.deepEqual(await a.titles(),['From behind','Today']);await b.as(l=>l.update(n.id,{title:'From behind 2'}));await b.sync();await a.sync();assert.ok((await a.titles()).includes('From behind 2'));
}));
test('a few days ahead is as it was',()=>devices(async({device})=>{const a=await device('a'),b=await device('b');a.ahead=6*DAY;await a.note('Six days');await a.sync();await b.sync();assert.deepEqual(await b.titles(),['Six days']);}));
test('folders on this device still open after its date was wrong',()=>devices(async({device})=>{const w=await device('w');w.ahead=400*DAY;const f=await w.as(l=>l.changeFolder(null,'create',{name:'Mine'}));w.ahead=0;assert.equal(reduceFolders(await w.library.folderEvents(null))[0].name,'Mine');await w.as(l=>l.changeFolder(null,'rename',{id:f.id,name:'Mine 2'}));assert.equal(reduceFolders(await w.library.folderEvents(null))[0].name,'Mine 2');}));
test('a folder made before signing in is in two lists, and still syncs once the date is right',()=>devices(async({device})=>{
 const w=await device('w'),a=await device('a');w.ahead=365*DAY;const f=await w.as(l=>l.changeFolder(null,'create',{name:'Before'}));await w.as(l=>l.changeFolder(null,'rename',{id:f.id,name:'Before signing in'}));
 const join=()=>w.as(async l=>l.mergeFolderEvents(scope,await l.folderEvents(null)));await join();await assert.rejects(w.sync(),/date is wrong/);w.ahead=0;
 for(let i=0;i<3;i++){await w.sync();await join();}await a.sync();assert.deepEqual(await a.folders(),['Before signing in']);assert.deepEqual(await w.folders(),['Before signing in']);
}));
