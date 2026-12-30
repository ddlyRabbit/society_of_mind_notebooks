import test from 'node:test';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {createRequire} from 'node:module';
import {fileName,planExport,exportEverything,ZipStream} from '../web/src/bulk-export.js';const {Workspace}=createRequire(import.meta.url)('../desktop/src/workspace.cjs');
const F={w:{id:'w',name:'Work: 2026/7'},x:{id:'x',name:'work 2026 7'}},doc=(title,folder=null,type='notebook')=>({id:title+folder,title,folder,type,updatedAt:Date.UTC(2026,11,26,6)}),where=d=>d.folder?F[d.folder]:null;
test('names are safe everywhere and never collide',()=>{assert.equal(fileName('a/b:c*?. '),'a b c');assert.equal(fileName('CON'),'_CON');assert.equal(fileName('...'),'Untitled');assert.equal(fileName('../../etc'),'etc');assert.equal(fileName('हिंदी नोट'),'हिंदी नोट'.normalize('NFC'));
 assert.deepEqual(planExport([doc('A'),doc('a'),doc('A','w'),doc('B','x')],where).map(p=>p.path),['A.pdf','a (2).pdf','Work 2026 7/A.pdf','work 2026 7 (2)/B.pdf']);});
test('the desktop saves a standard zip with folders, exact bytes and any failures reported',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bulk-')),out=path.join(dir,'out.zip');try{const native=new Workspace({dir:path.join(dir,'ws'),dialog:{showSaveDialog:async()=>({filePath:out})},shell:{},window:()=>null});await native.init();
  const big=new Uint8Array(2_500_000).map((_,i)=>i*7),r=await exportEverything({docs:[doc('Ünï ✓','w'),doc('Big'),doc('Broken'),doc('Marked','w','pdf')],folderName:where,native,name:'Notebooks.zip',render:async d=>{if(['Broken','Marked'].includes(d.title))throw Error('x');return d.title==='Big'?big:new TextEncoder().encode('%PDF '+d.title);},original:async d=>d.type==='pdf'?new TextEncoder().encode('orig'):null});
  assert.deepEqual([r.saved,r.count,r.failed,r.unmarked],[true,3,['Broken'],['Marked']]);
  const seen=JSON.parse(execFileSync('python3',['-I','-c','import zipfile,sys,json,hashlib;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(json.dumps([[i.filename,i.file_size,i.date_time[0]] for i in z.infolist()]))',out],{encoding:'utf8'}));assert.deepEqual(seen,[['Work 2026 7/Ünï ✓.pdf',14,2026],['Big.pdf',2500000,2026],['Work 2026 7/Marked.pdf',4,2026]]);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}});
test('stopping leaves nothing behind, and an oversized export is refused clearly',async()=>{let aborted=0;const c=new AbortController(),native={beginBulkExport:async()=>({token:'t'}),appendBulkExport:async()=>({}),abortBulkExport:async()=>{aborted++;},finishBulkExport:async()=>assert.fail('saved')};await assert.rejects(exportEverything({docs:[doc('A'),doc('B')],folderName:where,native,signal:c.signal,name:'x.zip',render:async()=>{c.abort();return new Uint8Array(3);},original:async()=>null}),{name:'AbortError'});assert.equal(aborted,1);await assert.rejects(new ZipStream(async()=>{},100).add('a',new Uint8Array(90)),{name:'TooLargeError'});});
/** An export into memory, as the desktop writes it. Tells which files a finished zip holds; null when none was saved. */
const trial=async(docs,options)=>{let parts=[],saved=null;const native={beginBulkExport:async()=>{parts=[];return {token:'t'};},appendBulkExport:async({base64})=>{parts.push(Buffer.from(base64,'base64'));options.onWrite?.();},abortBulkExport:async()=>{parts=[];},finishBulkExport:async()=>({}),presentBulkExport:async()=>{saved=Buffer.concat(parts).toString('latin1');return {saved:true};}};
 const r=await exportEverything({docs,folderName:where,native,name:'x.zip',original:async d=>d.type==='pdf'?new TextEncoder().encode('secret '+d.title):null,render:async d=>new TextEncoder().encode('page '+d.title),...options}).catch(e=>({error:e.message}));return {...r,zip:saved};};
test('a PDF that locks during the export is not in the zip, whenever that happens',async()=>{
 const A=doc('Open',null,'pdf'),B=doc('Diary',null,'pdf'),docs=[A,B];
 for(const when of ['before its turn','while it is prepared','after it went in']){
  const locked=new Set(),r=await trial(docs,{mayExport:async d=>!locked.has(d.id),
   render:async d=>{if(when==='before its turn'&&d===A)locked.add(B.id);if(when==='while it is prepared'&&d===B)locked.add(B.id);if(locked.has(d.id))throw Error('Notebook is locked or was removed.');return new TextEncoder().encode('page '+d.title);},
   onWrite:()=>{if(when==='after it went in'&&docs[0]===A)locked.add(B.id);}});
  assert.ok(r.zip.includes('Open.pdf'),when);assert.ok(!r.zip.includes('Diary'),when);assert.deepEqual([r.count,r.leftOut,r.failed,r.unmarked],[1,1,[],[]],when);
 }
 // The first one in is the one that locks: the zip is made again without it.
 let once=false;const locked=new Set(),r=await trial(docs,{mayExport:async d=>!locked.has(d.id),render:async d=>{if(d===B&&!once){once=true;locked.add(A.id);}return new TextEncoder().encode('page '+d.title);}});
 assert.ok(r.zip.includes('Diary.pdf')&&!r.zip.includes('Open'));assert.deepEqual([r.count,r.leftOut],[1,1]);
});
test('when all of them lock, nothing is saved, and a failure is still told after a second go',async()=>{
 const A=doc('Open',null,'pdf'),B=doc('Diary',null,'pdf'),C=doc('Broken'),locked=new Set();
 const none=await trial([A],{mayExport:async()=>false});assert.equal(none.zip,null);assert.match(none.error,/Nothing could be exported/);
 const r=await trial([A,C,B],{mayExport:async d=>!locked.has(d.id),render:async d=>{if(d===C)throw Error('x');if(d===B)locked.add(A.id);return new TextEncoder().encode('page '+d.title);}});assert.deepEqual([r.count,r.leftOut,r.failed],[1,1,['Broken']]);
});
