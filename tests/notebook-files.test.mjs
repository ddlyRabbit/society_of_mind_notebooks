// One file per notebook in Drive: old small files are joined without losing anything, two
// devices never overwrite each other, and an interrupted sync is finished by the next one.
import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {Library,sha256} from '../web/src/library.js';
import {SyncEngine,inkDocumentId} from '../web/src/sync.js';
import {InkStore,materialize} from '../web/src/ink.js';
import {pack,unpack,notebookOf} from '../web/src/notebook-files.js';
import {syncFolderCatalog} from '../web/src/folder-model.js';
// A Drive that keeps every file ever made, says what was deleted, and can fail on request.
function drive({packs=true}={}){
 const files=new Map(),d={files,trash:[],deleted:[],reads:0,writes:0,fail:null,n:0,account:'one'};const live=()=>[...files.values()];
 const step=async(what,path)=>{await new Promise(r=>setTimeout(r,0));if(d.fail?.(what,path))throw Error('disconnected');};
 d.adapter={listConnections:async()=>[{provider:'google',accountId:d.account}],
  listPrivate:async(p,prefix)=>{await step('list',prefix);const seen=new Map();for(const f of live())if(f.path.startsWith(prefix)){const o=seen.get(f.path);assert(!o||o.hash===f.hash,'two versions of '+f.path);seen.set(f.path,f);}return [...seen.values()].map(({path,hash,id,bytes})=>({path,hash,id,size:bytes.length}));},
  readPrivate:async(p,path,o)=>{await step('read',path);d.reads++;const f=o.entry?files.get(o.entry.id):live().find(x=>x.path===path);if(!f){if(o.entry)throw Object.assign(Error('gone'),{status:404});return null;}return f.bytes;},
  uploadPrivate:async(p,path,bytes)=>{await step('upload',path);const hash=await sha256(bytes),id='f'+(++d.n);files.set(id,{id,path,hash,bytes:bytes.slice()});d.writes++;return {path,hash,id,size:bytes.length};}};
 if(packs)d.adapter.removePrivate=async(p,{keep,replaced,small})=>{const k=files.get(keep.id);assert(k&&k.hash===keep.hash,'the new file is there before anything goes');for(const [list,into] of [[replaced,d.deleted],[small,d.trash]])for(const f of list){await step('remove',f.path);if(files.has(f.id)){into.push(files.get(f.id));files.delete(f.id);}}};
 d.paths=()=>live().map(f=>f.path);return d;
}
let n=0;const DB=IDBFactory;
/** A device: its own notes, its own ink, its own shelf. */
async function device(d){const name='device-'+(++n)+'-'+Math.random().toString(36).slice(2),library=await new Library({name}).open();
 // InkStore has one database name, so each device keeps its strokes in memory here with the same rules.
 const rows=new Map(),key=(a,b)=>a+'|'+b,ink={ops:(doc,page)=>[...(rows.get(key(doc,page))?.values()||[])].map(r=>r.op),draw(doc,page,x=.1){const id=crypto.randomUUID(),op={id,doc,page,time:Date.now()+n,kind:'add',stroke:{id,tool:'pen',color:'#112233',width:.01,points:[{x,y:.2,pressure:.5},{x:x+.1,y:.3,pressure:.6}]}};this.put(doc,page,op,1);return id;},
  put(doc,page,op,pending){const k=key(doc,page);if(!rows.has(k))rows.set(k,new Map());if(!rows.get(k).has(op.id))rows.get(k).set(op.id,{op,pending});},
  pendingPages:async()=>[...rows].filter(([,m])=>[...m.values()].some(r=>r.pending)).map(([k])=>({doc:k.split('|')[0],page:k.split('|')[1]})),pending:async(doc,page)=>[...rows.get(key(doc,page)).values()].filter(r=>r.pending).map(r=>r.op),
  markSynced:async(doc,page,ids)=>{for(const id of ids)rows.get(key(doc,page)).get(id).pending=0;},mergeRemote:async(doc,page,ops)=>{for(const op of ops)ink.put(doc,page,op,0);}};
 const engine=new SyncEngine(library,ink,{cloudAdapter:d.adapter});return {library,ink,engine,sync:()=>engine.sync('google'),strokes:(doc,page)=>materialize(ink.ops(doc,page)).length};}
const notebookFilesOf=(d,id)=>d.paths().filter(p=>p.startsWith('n/'+id+'/'));
test('a file holds exactly its records, and a damaged one is refused',async()=>{
 const records=new Map([['m/doc/a.json',new TextEncoder().encode('{"é":1}')],['i/doc/page/'+'a'.repeat(32)+'.bin',crypto.getRandomValues(new Uint8Array(5000))]]),bytes=await pack(records),back=await unpack(bytes,'doc');
 assert.deepEqual([...back.keys()].sort(),[...records.keys()].sort());for(const [k,v] of records)assert.deepEqual([...back.get(k)],[...v]);
 for(const i of [0,4,bytes.length>>1,bytes.length-3]){const b=bytes.slice();b[i]^=1;await assert.rejects(unpack(b,'doc'));}await assert.rejects(unpack(bytes.subarray(0,bytes.length-9),'doc'));await assert.rejects(unpack(bytes,'other'));
 assert.equal(notebookOf('p/doc/x.pdf'),null);assert.equal(notebookOf('r/scope/id/0001.bin'),null);assert.equal(notebookOf('f/v1/a/b.json'),'folders');
});
test('many edits, one file; another device reads it with one download',async()=>{
 const d=drive(),a=await device(d),b=await device(d);let note=await a.library.createNotebook('Trip','ruled');await a.engine.bindDoc(note.id,'google');const page=note.pages[0].id;
 for(let i=0;i<12;i++){a.ink.draw(note.id,page,i/20);await a.library.update(note.id,{title:'Trip '+i});await a.sync();assert.equal(notebookFilesOf(d,note.id).length,1);}
 assert.deepEqual(d.paths().filter(p=>/^[mi]\//.test(p)),[],'no small files');assert.equal(d.trash.length,0);
 d.reads=0;await b.sync();assert.equal(d.reads,1);assert.equal((await b.library.get(note.id)).title,'Trip 11');assert.equal(b.strokes(note.id,page),12);
 const w=d.writes;d.reads=0;await a.sync();await b.sync();assert.equal(d.writes,w,'nothing new, nothing written');assert.equal(d.reads,0,'and nothing read again');
});
test('a large original PDF still uses one small annotation file across pages and devices',async()=>{
 const {PDFDocument}=await import('../web/vendor/pdf-lib.mjs');
 const pdf=await PDFDocument.create();pdf.addPage();pdf.addPage();
 pdf.context.register(pdf.context.stream(new Uint8Array(2*1024*1024)));
 const bytes=await pdf.save();assert(bytes.length>1024*1024);
 const d=drive(),a=await device(d),b=await device(d),binding={provider:'google',accountId:d.account};
 const destination={binding,check:async()=>assert.equal(d.account,binding.accountId)};
 const doc=await a.library.importPdf('Handouts.pdf',bytes,{destination,pageCount:2}),key=inkDocumentId(doc);
 assert.deepEqual(await a.library.cacheState('binding:'+doc.id),binding);
 assert.deepEqual(doc.pages.map(p=>p.id),['pdf-1','pdf-2']);
 a.ink.draw(key,'pdf-1');await a.sync();
 const original=[...d.files.values()].find(f=>f.path.startsWith('p/'+doc.id+'/'));
 assert.deepEqual(original.bytes,bytes);
 a.ink.draw(key,'pdf-2');await a.sync();await b.sync();
 assert.equal(b.strokes(key,'pdf-1'),1);assert.equal(b.strokes(key,'pdf-2'),1);
 b.ink.draw(key,'pdf-2',.5);await b.sync();await a.sync();
 assert.equal(a.strokes(key,'pdf-2'),2);
 assert(d.files.has(original.id));assert.equal(d.paths().filter(p=>p.startsWith('p/')).length,1);
 const packs=notebookFilesOf(d,doc.id);assert.equal(packs.length,1);
 assert([...d.files.values()].find(f=>f.path===packs[0]).bytes.length<8192);
 assert(!d.paths().some(p=>/^[mi]\//.test(p)));
});
test('the small files of an older version are joined, checked, then moved to Trash',async()=>{
 const old=drive({packs:false}),before=await device(old);let note=await before.library.createNotebook('Old','grid');await before.engine.bindDoc(note.id,'google');const page=note.pages[0].id;
 for(let i=0;i<30;i++){before.ink.draw(note.id,page,i/50);await before.library.update(note.id,{title:'Old '+i});await before.sync();}
 const scope={provider:'google',accountId:'one'};await before.library.changeFolder(scope,'create',{name:'Work'});await syncFolderCatalog(before.library,scope,await before.engine._backend(scope));
 const small=old.paths().length;assert(small>60,'it was '+small+' files');
 const d=drive();for(const [k,v] of old.files)d.files.set(k,v);d.n=1000;const now=await device(d);await now.sync();await syncFolderCatalog(now.library,scope,await now.engine._backend(scope));
 assert.deepEqual(d.paths().map(p=>p.split('/').slice(0,2).join('/')).sort(),['n/'+note.id,'n/folders'].sort(),'one file for the notebook, one for the folders');assert.equal(d.trash.length,small);assert.equal(d.deleted.filter(f=>!f.path.startsWith('n/')).length,0,'nothing of the old version is deleted for good');
 assert.equal((await now.library.get(note.id)).title,'Old 29');assert.equal(now.strokes(note.id,page),30);assert.equal((await now.library.folderEvents(scope)).length,1);
 // The device that wrote them, once updated, finds everything there and sends nothing again.
 before.engine.cloud=d.adapter;const w=d.writes;await before.sync();assert.equal(d.writes,w);assert.equal(before.strokes(note.id,page),30);
});
test('two devices saving at the same moment both keep everything',async()=>{
 const d=drive(),a=await device(d),b=await device(d);const note=await a.library.createNotebook('Shared','ruled');await a.engine.bindDoc(note.id,'google');const page=note.pages[0].id;await a.sync();await b.sync();
 for(let round=0;round<8;round++){a.ink.draw(note.id,page,round/20);b.ink.draw(note.id,page,.5+round/20);await b.library.addPage(note.id,'ruled');const r=await Promise.allSettled([a.sync(),b.sync()]);assert(r.some(x=>x.status==='fulfilled')||round<8);}
 for(let i=0;i<3;i++){await a.sync();await b.sync();}
 assert.equal(a.strokes(note.id,page),16);assert.equal(b.strokes(note.id,page),16);assert.equal((await a.library.get(note.id)).pages.length,9);assert.deepEqual((await a.library.get(note.id)).pages,(await b.library.get(note.id)).pages);assert.equal(notebookFilesOf(d,note.id).length,1,'and it is one file again');
});
test('a connection lost at any step loses nothing',async()=>{
 for(const what of ['upload','remove','read','list'])for(const at of [1,2,3]){
  const d=drive(),a=await device(d);const note=await a.library.createNotebook('Train','ruled');await a.engine.bindDoc(note.id,'google');const page=note.pages[0].id;a.ink.draw(note.id,page,.1);await a.sync();
  a.ink.draw(note.id,page,.3);let k=0;d.fail=w=>w===what&&++k===at;await a.sync().catch(()=>{});a.ink.draw(note.id,page,.5);d.fail=null;await a.sync();
  const b=await device(d);await b.sync();assert.equal(b.strokes(note.id,page),3,what+' '+at);assert.equal(notebookFilesOf(d,note.id).length,1);}
});
test('a notebook file removed from Drive by hand comes back from a device that has it',async()=>{
 const d=drive(),a=await device(d);const note=await a.library.createNotebook('Kept','ruled');await a.engine.bindDoc(note.id,'google');const page=note.pages[0].id;a.ink.draw(note.id,page,.1);await a.sync();
 for(const [k,f] of d.files)if(f.path.startsWith('n/'))d.files.delete(k);await a.sync();const b=await device(d);await b.sync();assert.equal(b.strokes(note.id,page),1);assert.equal((await b.library.get(note.id)).title,'Kept');
});
test('a replaced file that Drive still lists for a while does not stop the sync, and nothing is lost',async()=>{
 for(const lag of [1,3,9]){const d=drive(),a=await device(d);const note=await a.library.createNotebook('Echo','ruled');await a.engine.bindDoc(note.id,'google');const page=note.pages[0].id;await a.sync();
  const list=d.adapter.listPrivate,remove=d.adapter.removePrivate,ghosts=[];d.adapter.removePrivate=async(p,c)=>{for(const f of c.replaced)ghosts.push({path:f.path,hash:f.hash,id:f.id,size:f.size,left:lag});return remove(p,c);};
  d.adapter.listPrivate=async(p,prefix)=>[...await list(p,prefix),...ghosts.filter(g=>g.path.startsWith(prefix)&&g.left-->0).map(({left,...g})=>g)];
  for(let i=0;i<8;i++){a.ink.draw(note.id,page,i/20);await a.sync();}d.adapter.listPrivate=list;await a.sync();
  const b=await device(d);await b.sync();assert.equal(b.strokes(note.id,page),8);assert.equal(notebookFilesOf(d,note.id).length,1);}
});
test('an older app still writing small files is understood, and tidied up again',async()=>{
 const d=drive(),a=await device(d);const note=await a.library.createNotebook('Mixed','ruled');await a.engine.bindDoc(note.id,'google');const page=note.pages[0].id;a.ink.draw(note.id,page,.1);await a.sync();
 const olderAdapter={...d.adapter};delete olderAdapter.removePrivate;const o=await device(d);await a.library.events(note.id).then(e=>o.library.mergeEvents(e));await o.library.setCacheState('binding:'+note.id,{provider:'google',accountId:'one'});o.engine.cloud=olderAdapter;o.ink.draw(note.id,page,.7);await o.sync();
 assert(d.paths().some(p=>p.startsWith('i/')));await a.sync();assert.equal(a.strokes(note.id,page),2);assert.deepEqual(d.paths().filter(p=>/^[mi]\//.test(p)),[]);assert.equal(notebookFilesOf(d,note.id).length,1);
});
test('a heavy notebook is not sent again for every stroke: never more than two files',async()=>{
 const d=drive(),a=await device(d),b=await device(d);const note=await a.library.createNotebook('Thesis','ruled');await a.engine.bindDoc(note.id,'google');const page=note.pages[0].id,noise=()=>{const id=crypto.randomUUID();a.ink.put(note.id,page,{id,doc:note.id,page,time:Date.now(),kind:'add',stroke:{id,tool:'pen',color:'#112233',width:.01,points:Array.from({length:4000},()=>({x:Math.random(),y:Math.random(),pressure:.5}))}},1);};
 for(let i=0;i<24;i++)noise();await a.sync();const main=notebookFilesOf(d,note.id);assert.equal(main.length,1);let most=0,strokes=24;
 for(let i=0;i<20;i++){a.ink.draw(note.id,page,i/40);strokes++;const before=new Set(d.files.keys());await a.sync();const added=[...d.files].filter(([k])=>!before.has(k)).reduce((x,[,f])=>x+f.bytes.length,0);most=Math.max(most,added);assert(notebookFilesOf(d,note.id).length<=2);assert(notebookFilesOf(d,note.id).includes(main[0]),'the large file stays as it is');}
 assert(most<20000,'one stroke sends '+most+' bytes');for(let i=0;i<9;i++){noise();strokes++;await a.sync();assert(notebookFilesOf(d,note.id).length<=2);}assert(!notebookFilesOf(d,note.id).includes(main[0]),'enough changes are folded in');
 await b.sync();assert.equal(b.strokes(note.id,page),strokes);
});
/** What a phone keeps about one meeting: first the recording, then what it heard and the summary. */
const meetingRecords=heavy=>{const recordingId=crypto.randomUUID(),session={recordingId,state:'stopped',startedAt:1,elapsedMs:60000,syncAudio:true,engine:'native-aac',processing:{state:'running',origin:'phone'}},each=f=>Array.from({length:4},(_,i)=>f(i,recordingId+'-'+i)),pad=()=>heavy?Buffer.from(crypto.getRandomValues(new Uint8Array(45000))).toString('base64'):'';
 return {recordingId,recording:[['meetingSessions',recordingId,session],...each((i,k)=>['meetingChunks',k,{recordingId,index:i}])],
  notes:[...Array.from({length:heavy?27:4},(_,i)=>['meetingTranscriptState',recordingId+'-'+i,{recordingId,complete:true,pad:pad()}]),...each((i,k)=>['meetingText',k,{recordingId,index:i,text:'Part '+i}]),['meetingSummary',recordingId,{recordingId,schema:3,keyPoints:[{text:'One'}]}],['meetingSessions',recordingId,{...session,processing:{state:'complete',origin:'phone'}}]]};};
test('notes written after the recording was already synced reach every device, whoever writes them',async()=>{
 for(const [heavy,step] of [[false,1],[false,5],[false,100],[true,9]]){
  const d=drive(),phone=await device(d),computer=await device(d),start=await computer.library.createNotebook('Meetings','ruled');await computer.engine.bindDoc(start.id,'google');await computer.sync();await phone.sync();
  for(const [from,to] of [[phone,computer],[computer,phone]]){
   const auth=async()=>({binding:await from.library.cacheState('binding:'+start.id),lockTokens:[]}),now=await from.library.get(start.id),known=new Set((now.sections||[]).map(s=>s.id)),made=await from.library.createSection(start.id,{title:'Meeting',type:'meeting',afterPageId:now.pages.at(-1).id,replacePlaceholder:false},await auth()),id=made.sections.find(s=>s.type==='meeting'&&!known.has(s.id)).id;
   const m=meetingRecords(heavy),put=async rows=>{for(let i=0;i<rows.length;i+=step){for(const r of rows.slice(i,i+step))await from.library.putSectionRecord(start.id,id,...r,await auth());await from.sync();await to.sync();}},there=async()=>(await to.library.get(start.id)).sections.find(s=>s.id===id).records;
   await put(m.recording);assert.equal((await there()).meetingSummary,undefined);await put(m.notes);const got=await there();
   assert.equal(got.meetingSummary[m.recordingId].keyPoints[0].text,'One');assert.equal(Object.keys(got.meetingText).length,4);assert.equal(got.meetingSessions[m.recordingId].processing.state,'complete');
  }
  assert.deepEqual((await phone.library.events(start.id)).map(e=>e.id).sort(),(await computer.library.events(start.id)).map(e=>e.id).sort(),'both hold every record');assert(notebookFilesOf(d,start.id).length<=2);
 }
});
test('a missing PDF waits without blocking other notebooks and a settled peer repairs it',async()=>{
 const {PDFDocument}=await import('../web/vendor/pdf-lib.mjs');
 const pdf=await PDFDocument.create();pdf.addPage();const bytes=await pdf.save();
 const d=drive(),a=await device(d),b=await device(d),binding={provider:'google',accountId:d.account};
 const doc=await a.library.importPdf('Handouts.pdf',bytes,{destination:{binding,check:async()=>{}},pageCount:1});
 await a.sync();await a.sync();
 const original=[...d.files.values()].find(f=>f.path.startsWith('p/'+doc.id+'/'));
 d.files.delete(original.id);
 assert.equal((await b.sync()).pendingPdfs,1);
 const note=await b.library.createNotebook('Another notebook','ruled');
 await b.engine.bindDoc(note.id,'google');
 const key=inkDocumentId(doc);b.ink.draw(key,'pdf-1');
 assert.equal((await b.sync()).pendingPdfs,1);
 assert.equal(notebookFilesOf(d,note.id).length,1);
 assert.equal((await b.ink.pending(key,'pdf-1')).length,1);
 assert.equal(d.paths().filter(p=>p===original.path).length,0);
 // No edits to the PDF on the importing device since the original upload.
 await a.sync();assert.equal((await a.library.get(note.id)).title,'Another notebook');
 assert.equal(d.paths().filter(p=>p===original.path).length,1);
 assert.equal((await b.sync()).pendingPdfs,undefined);
 assert.deepEqual(await b.engine.ensurePdf(doc.id),bytes);
 await a.sync();assert.equal(a.strokes(key,'pdf-1'),1);
 assert.equal(d.paths().filter(p=>p===original.path).length,1);
});
