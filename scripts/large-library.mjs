// How long a very large library takes: node scripts/large-library.mjs [notebooks] [changes in each]
import 'fake-indexeddb/auto';
import {Library,sha256} from '../web/src/library.js';
import {SyncEngine} from '../web/src/sync.js';
const [N=1000,E=100]=process.argv.slice(2).map(Number),files=new Map();let n=0,calls=0,moved=0;
const adapter={listConnections:async()=>[{provider:'google',accountId:'one'}],listPrivate:async(p,prefix)=>{calls++;return [...files.values()].filter(f=>f.path.startsWith(prefix)).map(({path,hash,id,bytes})=>({path,hash,id,size:bytes.length}));},
 readPrivate:async(p,path,o)=>{calls++;const f=o.entry?files.get(o.entry.id):[...files.values()].find(x=>x.path===path);moved+=f?.bytes.length||0;return f?.bytes||null;},uploadPrivate:async(p,path,bytes)=>{calls++;moved+=bytes.length;const id='f'+(++n);files.set(id,{id,path,hash:await sha256(bytes),bytes});return {path,id,hash:files.get(id).hash,size:bytes.length};},
 removePrivate:async(p,{replaced,small})=>{for(const f of [...replaced,...small]){calls++;files.delete(f.id);}}};
const ink={pendingPages:async()=>[],pending:async()=>[],markSynced:async()=>{},mergeRemote:async()=>{}};
const time=async(what,fn)=>{const c=calls,m=moved,t=performance.now(),r=await fn();console.log(what.padEnd(44),Math.round(performance.now()-t)+' ms',calls-c+' requests',((moved-m)/1e6).toFixed(1)+' MB');return r;};
const a=await new Library({name:'large-a'}).open(),A=new SyncEngine(a,ink,{cloudAdapter:adapter}),notes=[];
await time(`make ${N} notebooks`,async()=>{for(let i=0;i<N;i++){const d=await a.createNotebook('Notebook '+i,'ruled');await a.setCacheState('binding:'+d.id,{provider:'google',accountId:'one'});notes.push(d);}});
// The history of an old notebook, written straight into the store: only its size matters here.
await a._run(['events'],'readwrite',t=>{const s=t.objectStore('events');for(const d of notes)for(let k=0;k<E;k++)s.put({id:crypto.randomUUID(),docId:d.id,kind:'patch',clock:1000+k,payload:{title:d.title+' '+k}});});
await time('first sync, everything',()=>A.sync('google'));
await time('sync with nothing new',()=>A.sync('google'));
await time('sync after one title change',async()=>{await a.update(notes[0].id,{title:'Changed'});await A.sync('google');});
await time('list the library',()=>a.list());await time('open one notebook',()=>a.get(notes[N>>1].id));
const b=await new Library({name:'large-b'}).open(),B=new SyncEngine(b,ink,{cloudAdapter:adapter});
await time('a new device gets everything',()=>B.sync('google'));await time('and syncs with nothing new',()=>B.sync('google'));
console.log('files in Drive',files.size,'for',N,'notebooks;',((await b.list()).length===N&&(await b.get(notes[0].id)).title==='Changed')?'all there':'MISSING');process.exit(0);
