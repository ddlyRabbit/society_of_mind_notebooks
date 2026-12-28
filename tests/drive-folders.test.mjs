// What a person sees in their Drive: their own folders and titles, kept in step with the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {createRequire} from 'node:module';
import {Library} from '../web/src/library.js';
import {SyncEngine} from '../web/src/sync.js';
import {syncFolderCatalog} from '../web/src/folder-model.js';
import * as cloud from '../web/src/cloud.js';
const {makeDrive}=createRequire(import.meta.url)('./drive-stand-in.cjs');
const ROOT={id:'root-1',name:'Workspace private files',mimeType:'application/vnd.google-apps.folder',parents:['my-drive'],appProperties:{soMWorkspacePrivateV1:'1'},modifiedTime:'',data:''};
const ink={pendingPages:async()=>[],pending:async()=>[],markSynced:async()=>{},mergeRemote:async()=>{}},scope={provider:'google',accountId:'person-1'};
function connect(drive){cloud.configureCloudForTests({});const c={provider:'google',mode:'selected',accountId:'person-1',folderId:'root-1',accessToken:'stand-in',expiresAt:Date.now()+1e7};globalThis.Capacitor={Plugins:{CapacitorHttp:{request:drive.request},WorkspaceNative:{getSecret:async({key})=>({value:/google/.test(key)?JSON.stringify(c):null}),setSecret:async()=>({}),deleteSecret:async()=>({})}}};}
/** Every file with the folders above it, as Drive shows them. */
const tree=d=>{const by=new Map(d.files.map(f=>[f.id,f])),path=f=>{const p=by.get(f.parents[0]);return (p?path(p)+'/':'')+f.name;};return d.files.filter(f=>!f.trashed&&!f.mimeType.endsWith('folder')).map(path).sort();};
let n=0;const device=async()=>{/* another device has seen nothing yet */cloud.lookAfresh('google');const library=await new Library({name:'folders-'+(++n)}).open(),engine=new SyncEngine(library,ink,{cloudAdapter:cloud});return {library,engine,sync:async()=>{await engine.sync('google');await syncFolderCatalog(library,scope,await engine._backend(scope));await engine.sync('google');}};};
const pdf=new TextEncoder().encode('%PDF-1.7\n%%EOF'),TOP='Society of Mind Notebooks/';
test('titles and folders as in the app; renaming, moving and Trash follow',async()=>{
 const d=makeDrive([structuredClone(ROOT)]);connect(d);const a=await device(),b=await device();
 const work=await a.library.changeFolder(scope,'create',{name:'Work'}),note=await a.library.createNotebook('Big notebook','ruled'),loose=await a.library.createNotebook('Shopping: a/b','ruled'),file=await a.library.importPdf('Contract.pdf',pdf);for(const x of [note,loose,file])await a.engine.bindDoc(x.id,'google');
 await a.library.setDocumentsFolder([note,file].map(x=>({id:x.id,binding:scope,lockTokens:[]})),work.id);await a.sync();
 assert.deepEqual(tree(d),['Annotations/Contract.som','Annotations/Folder names.som','Notebooks/Shopping: a/b.som','Notebooks/Work/Big notebook.som','Notebooks/Work/Contract.pdf'].map(x=>TOP+x).sort());
 await a.library.update(note.id,{title:'Bigger'});await a.library.setDocumentsFolder([{id:file.id,binding:scope,lockTokens:[]}],null);await a.library.changeFolder(scope,'rename',{id:work.id,name:'Office'});await a.sync();
 assert.deepEqual(tree(d),['Annotations/Contract.som','Annotations/Folder names.som','Notebooks/Contract.pdf','Notebooks/Office/Bigger.som','Notebooks/Shopping: a/b.som'].map(x=>TOP+x).sort());
 await b.sync();assert.deepEqual((await b.library.list()).map(x=>x.title).sort(),['Bigger','Contract','Shopping: a/b']);assert.deepEqual([...await b.engine.ensurePdf(file.id)],[...pdf]);const before=d.calls.length;await b.sync();await a.sync();const quiet=d.calls.slice(before);assert(!quiet.some(x=>/^(PATCH|POST|DELETE)/.test(x)),'nothing new changes nothing: '+quiet);
 await b.library.update(loose.id,{title:'Groceries'});await b.sync();await a.sync();assert(tree(d).includes(TOP+'Notebooks/Groceries.som'));assert.equal((await a.library.get(loose.id)).title,'Groceries');
 for(const f of d.files)if(f.name==='Bigger.som'||f.name==='Office')f.shared=true;await a.library.update(note.id,{title:'Shared one'});await a.sync();assert(tree(d).includes(TOP+'Notebooks/Office/Shared one.som'),'sharing a notebook from Drive does not stop it syncing');
 await a.library.trashChange(loose.id,'document',null,'trash');await a.sync();assert(tree(d).includes(TOP+'Annotations/Groceries.som'));assert.equal(d.files.filter(f=>f.mimeType.endsWith('folder')&&f.name==='Notebooks').length,1);
});
test('files of an earlier version get their names and places without being sent again; a name changed in Drive loses nothing',async()=>{
 const d=makeDrive([structuredClone(ROOT)]);connect(d);const a=await device(),older={...cloud,arrangePrivate:undefined,removePrivate:undefined};a.engine.cloud=older;
 const upload=cloud.uploadPrivate;older.uploadPrivate=(p,path,bytes,o)=>upload(p,path,bytes,o);const note=await a.library.createNotebook('Old','ruled'),file=await a.library.importPdf('Paper.pdf',pdf);for(const x of [note,file])await a.engine.bindDoc(x.id,'google');await a.engine.sync('google');
 for(const f of d.files)if(f.name.startsWith('wk1-'))f.parents=['root-1'];d.files.splice(0,d.files.length,...d.files.filter(f=>!f.appProperties?.somFolder));cloud.configureCloudForTests({});assert(tree(d).every(x=>/\/wk1-/.test(x)));const original=d.files.find(f=>f.name.startsWith('wk1-'+Buffer.from('p/').toString('base64url').slice(0,2)))?.id;
 const b=await device();await b.sync();assert.deepEqual(tree(d),['Annotations/Paper.som','Notebooks/Old.som','Notebooks/Paper.pdf'].map(x=>TOP+x));assert(original&&d.files.find(f=>f.id===original)?.name==='Paper.pdf','the PDF was named and moved, not sent again');
 d.files.find(f=>f.name==='Old.som').name='My own name.som';const c=await device();await c.sync();assert.deepEqual((await c.library.list()).map(x=>x.title).sort(),['Old','Paper']);assert(tree(d).includes(TOP+'Notebooks/Old.som'));
});
