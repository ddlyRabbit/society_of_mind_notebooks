import {workerData,parentPort} from 'node:worker_threads';import {makeIDB} from './idb.mjs';import {pathToFileURL} from 'node:url';
Object.assign(globalThis,makeIDB());const {src}=workerData;let n=0;const wait=new Map(),secrets=new Map();
const rpc=(m,a)=>new Promise((ok,no)=>{const id=++n;wait.set(id,[ok,no]);parentPort.postMessage({rpc:id,m,a});});
globalThis.Capacitor={Plugins:{CapacitorHttp:{request:a=>rpc('drive',a)},WorkspaceNative:{googleAuthorize:async()=>({accessToken:'stand-in',grantedScopes:['https://www.googleapis.com/auth/drive.file']}),getSecret:async({key})=>({value:secrets.get(key)??null}),setSecret:async({key,value})=>{secrets.set(key,value);},deleteSecret:async({key})=>{secrets.delete(key);}}}};
let L,I,S,cloud,mod;const u=f=>pathToFileURL(src+'/web/src/'+f).href;
async function boot(s=src){const v=f=>pathToFileURL(s+'/web/src/'+f).href;const {Library}=await import(v('library.js')),{InkStore}=await import(v('ink.js')),{SyncEngine}=await import(v('sync.js'));cloud=await import(v('cloud.js'));mod={folder:await import(v('folder-model.js')),sec:await import(v('section-model.js'))};L=await new Library().open();I=await InkStore.open();S=new SyncEngine(L,I,{cloudAdapter:cloud});}
await boot();
const auth=async id=>({binding:await L.cacheState('binding:'+id),lockTokens:(await L.get(id)).lockTokens||[]});
const cmds={
 connect:()=>cloud.connect('google','selected',{}),upgrade:s=>boot(s),
 async create(title){const d=await L.createNotebook(title,'ruled');await S.bindDoc(d.id,'google');return d.id;},
 async meeting(id){const d=await L.get(id),last=d.pages.at(-1).id,before=new Set(d.pages.map(p=>p.id));const x=await L.createSection(id,{title:'Meeting',type:'meeting',afterPageId:last,replacePlaceholder:false},await auth(id));return x.pages.find(p=>!before.has(p.id))&&x.sections.find(s=>s.type==='meeting'&&s.pageIds.some(p=>!before.has(p))).id;},
 async record([id,sec,col,rid,val]){const d=await L.get(id);await L.putSectionRecord(id,sec,col,rid,val,await auth(id),mod.sec.recordCurrent(d,sec,col,rid)??null);},
 title:([id,t])=>L.update(id,{title:t}).then(()=>1),
 async sync(){const r=await S.syncAll();const b=await L.cacheState('x');let folders=null;try{const c=(await cloud.listConnections())[0],bind={provider:'google',accountId:c.accountId};folders=await mod.folder.syncFolderCatalog(L,bind,await S._backend(bind));}catch(e){folders='ERR '+e.message;}return r.map(x=>x.status==='fulfilled'?{ok:1,d:x.result.downloaded,u:x.result.uploaded,docs:x.result.changes.documents.length}:{err:x.error});},
 async state(){const out={};for(const d of await L.list({includeDeleted:true})){const e=await L.events(d.id);out[d.title]={id:d.id,n:e.length,ids:e.map(x=>x.id).sort().join().slice(0,9e5),sections:(d.sections||[]).map(s=>({t:s.type,r:Object.fromEntries(Object.entries(s.records).map(([k,v])=>[k,Object.keys(v).length]))}))};}return out;}
};
parentPort.on('message',async m=>{if(m.reply){const [ok,no]=wait.get(m.reply);wait.delete(m.reply);m.error?no(Error(m.error)):ok(m.value);return;}try{parentPort.postMessage({id:m.id,value:await cmds[m.cmd](m.arg)});}catch(e){parentPort.postMessage({id:m.id,error:e.stack||String(e)});}});
parentPort.postMessage({ready:1});
