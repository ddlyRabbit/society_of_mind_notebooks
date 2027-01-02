// The notes import without a screen: the folder rule, the zip reader, and real OneNote and Samsung Notes files through
// the worker's own code into our sheets. The wizard itself is in tests/notes-import-browser.cjs.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {deflateRawSync} from 'node:zlib';
import {placeNotes,tellApart} from '../web/src/notes-import-folders.js';import {openZip} from '../web/src/notes-import-zip.js';
import {oneNoteSheets,samsungSheets,wordsOf,oneNoteText} from '../web/src/notes-import-blocks.js';
import {validateOp} from '../web/src/ink.js';import {cleanObject} from '../web/src/object-model.js';
const at=f=>new URL('fixtures/notes-import/'+f,import.meta.url),file=f=>new Blob([readFileSync(at(f))]),p=s=>{const q=s.split('/');return {title:q.pop(),path:q};},show=rows=>rows.map(r=>(r.folder||'-')+' | '+r.title);
// The worker, in this process.
const waiting=new Map();let n=0;globalThis.fetch=async u=>new Response(readFileSync(new URL(u)));globalThis.self={postMessage:m=>{const w=waiting.get(m.id);waiting.delete(m.id);'result' in m?w.ok(m.result):w.no(Object.assign(Error(m.error),m));}};
await import('../web/src/notes-import-worker.js');const ask=(op,d={})=>new Promise((ok,no)=>{const id=++n;waiting.set(id,{ok,no});self.onmessage({data:{id,op,limit:5e8,...d}});});
const ctx={measureText:t=>({width:t.length*7})};
async function sheets(kind,name,index=0){
 await ask('list',{kind,name,file:file(name)});const got=await ask('read',{index}),seen=[],picture=async b=>{let d;try{d=await ask('blob',{blob:b});}catch{return null;}seen.push(d);return {bytes:d,assetHash:seen.length.toString(16).padStart(64,'0'),assetSize:d.length,mime:'image/png',pixelWidth:400,pixelHeight:300,name:'p'};};
 const made=kind==='onenote'?await oneNoteSheets(ctx,got.section,{picture,pdf:async()=>true}):await samsungSheets(ctx,got.note,{picture});
 // Everything must be something the app itself would save.
 for(const s of made.sheets){for(const o of s.objects)cleanObject({...o,id:'x',pageId:'p'});for(const k of s.strokes)validateOp({id:'a',doc:'d',page:'p',time:1,kind:'add',stroke:{id:'a',...k}});}
 return {...made,words:wordsOf(made.sheets),ink:made.sheets.reduce((a,s)=>a+s.strokes.length,0),seen};
}
test('every note goes into the folder that held it, same names are told apart, and what was chosen only holds the others',()=>{
 assert.deepEqual(show(placeNotes(['Work/Budget','Work/2026/Offsite','Work/2026/Q1/Plan','Home/Recipes','Loose'].map(p),{root:'Samsung'})),['Work | Budget','2026 | Offsite','Q1 | Plan','Home | Recipes','- | Loose']);
 assert.deepEqual(show(placeNotes(['Budget','Offsite'].map(p),{root:'Work'})),['Work | Budget','Work | Offsite']);
 assert.deepEqual(show(placeNotes(['Export/Work/A','Export/Home/B'].map(p),{root:'Export.zip',zip:true})),['Work | A','Home | B']);
 assert.deepEqual(show(placeNotes(['Work/A','Work/2026/B'].map(p),{root:'Export.zip',zip:true})),['Work | A','2026 | B']);
 assert.deepEqual(show(placeNotes(['Work/A','Work/B'].map(p),{root:'Work.zip',zip:true})),['Work | A','Work | B']);
 assert.deepEqual(show(placeNotes([{...p('Work/A'),account:'iCloud'},{...p('Work/B'),account:'On My Mac'}])),['Work (iCloud) | A','Work (On My Mac) | B']);
 // The same name in two places keeps the folder above it; the same name under the same folder keeps a number.
 assert.deepEqual(show(placeNotes(['Work/2026/A','Home/2026/B','Work/2026/C','College/Year 1/Notes/D','College/Year 2/Notes/E','College/Maths/F'].map(p))),['2026 (Work) | A','2026 (Home) | B','2026 (Work) | C','Notes (Year 1) | D','Notes (Year 2) | E','Maths | F']);
 assert.deepEqual(show(placeNotes(['A/2026/Q1/x','B/2026/Q1/y'].map(p))),['Q1 (2026) | x','Q1 (2026) 2 | y']);
 assert.deepEqual(show(placeNotes([{...p('Notes/A'),account:'iCloud'},{...p('Notes/B'),account:'On My Mac'},{...p('Notes/Old/C'),account:'iCloud'}])),['Notes (iCloud) | A','Notes (On My Mac) | B','Old | C']);
 const long=placeNotes([('x'.repeat(90)+'1/A'),('x'.repeat(90)+'2/B')].map(p));assert.notEqual(long[0].folder,long[1].folder);assert.ok(long.every(r=>r.folder.length<=80)&&long[1].folder.endsWith(' 2'));
 const deep=placeNotes([('a'.repeat(90)+'/Notes/A'),('b'.repeat(90)+'/Notes/B')].map(p));assert.notEqual(deep[0].folder,deep[1].folder);assert.ok(deep.every(r=>r.folder.length<=80&&r.folder.startsWith('Notes (')));
 assert.deepEqual(tellApart(['Plan','Plan','Notes','Plan']),['Plan','Plan 2','Notes','Plan 3']);
});
function zip(entries){const parts=[],central=[];let at=0;for(const {name,data=Buffer.from('x'),method=8,size=data.length,flag=0x800} of entries){const n=Buffer.from(name),body=method?deflateRawSync(data):data,l=Buffer.alloc(30),c=Buffer.alloc(46);l.writeUInt32LE(0x04034b50);l.writeUInt16LE(n.length,26);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(flag,8);c.writeUInt16LE(method,10);c.writeUInt32LE(body.length,20);c.writeUInt32LE(size,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(at,42);parts.push(l,n,body);central.push(c,n);at+=30+n.length+body.length;}const d=Buffer.concat(central),e=Buffer.alloc(22);e.writeUInt32LE(0x06054b50);e.writeUInt16LE(entries.length,10);e.writeUInt32LE(d.length,12);e.writeUInt32LE(at,16);return new Blob([...parts,d,e]);}
test('a zip is read with its folders, and a hostile one is refused before it is unpacked',async()=>{
 const z=await openZip(zip([{name:'Work/é/a.sdocx',data:Buffer.from('hello')},{name:'b.txt',method:0,data:Buffer.from('plain')},{name:'__MACOSX/c'},{name:'d/'},{name:'s.sdocx',flag:0x801}]));
 assert.deepEqual(z.map(e=>[e.path.join('/'),e.name,e.locked]),[['Work/é','a.sdocx',false],['','b.txt',false],['','s.sdocx',true]]);assert.equal(new TextDecoder().decode(await z[0].read()),'hello');assert.equal(new TextDecoder().decode(await z[1].read()),'plain');
 await assert.rejects(openZip(zip([{name:'../../x'}])),/damaged/);await assert.rejects(openZip(new Blob(['not a zip at all, not at all'])),/damaged/);await assert.rejects(openZip(zip(Array.from({length:30},(_,i)=>({name:'f'+i}))),{entries:20,one:9,all:99,ratio:9}),/too many/);
 await assert.rejects(openZip(zip([{name:'a',size:2e9},{name:'b',size:2e9},{name:'c',size:2e9}])),/too large/);
 // It says it is small and is not, or says it is larger than it can be.
 await assert.rejects((await openZip(zip([{name:'a',data:Buffer.alloc(9e5),size:10}])))[0].read(),/damaged/);await assert.rejects((await openZip(zip([{name:'a',size:9e8}])))[0].read(),/too large/);
});
test('OneNote packages and zips keep their notebook as the folder, with section groups taken out',async()=>{
 const rows=await ask('list',{kind:'onenote',name:'test.onepkg',file:file('test.onepkg')});assert.deepEqual(rows.map(r=>[r.path[0],r.group,r.title]),[['test','','Another section'],['test','Section group','A'],['test','Section group','B'],['test','','Tést!'],['test','','⅀⸨ Unicode ⸩']]);
 const deep=await ask('list',{kind:'onenote',name:'subsections.zip',file:file('subsections.zip')});assert.deepEqual(deep.map(r=>r.path[0]+' | '+r.title).sort(),['Second | Subsection 1','Second | Subsection 2','Second | Subsection 3']);
 assert.equal((await ask('check',{index:0})).hash,(await ask('check',{index:0})).hash);
});
test('OneNote text, lists, ticks, tables, links, pictures and ink arrive',async()=>{
 const a=await sheets('onenote','first.one');assert.match(a.words,/^# Test Page\nTuesday, 27\. October 2020 · 11:47\n/);assert.match(a.words,/- \[ \] ABCDEF\n- \[x\] ABCDEFG/);assert.match(a.words,/\*\*Lorem\*\* ipsum dolor sit <u>amet<\/u>/);assert.match(a.words,/\n- Lorem.*\n {2}- Lorem.*\n {4}- Lorem/);assert.match(a.words,/A\tB\tC\n1\t2\t3/);assert.equal(a.ink,1);assert.equal(a.seen.length,1);
 const b=await sheets('onenote','checkboxes_and_unicode.one');assert.match(b.words,/1\. Entrée 1\n {2}1\. Entrée 1\.1\n2\. Entrée 2\n3\. Entrée 3\n {2}1\. Entrée 3\.1\n {2}2\. Entrée 3\.2\n {4}1\. Entrée 3\.2\.1\n4\. Entrée 4/);assert.match(b.words,/- \[x\] Rédiger.*\n- \[ \] Transmettre.*\n {2}- \[x\] Exporter/);assert.equal(b.seen.length,2);
 const c=await sheets('onenote','desktop_missing_ink.one');assert.equal(c.ink,252);assert.equal(c.left.pictures,0);
 const d=await sheets('onenote','table_cell_outline_group.one');assert.match(d.words,/書誌URL：選択/);
 const e=await sheets('onenote','with-file.one');assert.deepEqual(e.left.files,['testing.docx']);assert.match(e.words,/\[testing\.docx · left out\]/);
});
test('an equation keeps its meaning in one line',async()=>{const m=await sheets('onenote','Math.one');assert.match(m.words,/𝑎\^2\+𝑏\^2=𝑐\^2/u);assert.match(m.words,/𝑥ⅆ𝑥=1\/2/u);assert.match(m.words,/\(𝑓\(𝑧\)\)\/\(𝑧−𝑥\)/u);assert.doesNotMatch(m.words,/[\ufdd0-\ufdef]/);});
test('words that only look like a list stay words, and links are written out',()=>{const t=(s,more={})=>oneNoteText({s,runs:[[-1,0,22,'']],...more});assert.equal(t('see this now',{links:[[4,8,'https://a.co/x']]}),'see this (https://a.co/x) now');assert.equal(t('a **b** c'),'a \\**b\\** c');assert.equal(t('one\u000btwo'),'one\ntwo');});
test('broken files are refused, and the reader goes on working',async()=>{
 for(const f of ['truncated.one','file-node-list-cycle.one','transaction-log-cycle.one']){await ask('list',{kind:'onenote',name:f,file:file(f)});await assert.rejects(ask('check',{index:0}),f);}
 await assert.rejects(ask('list',{kind:'onenote',name:'x.onepkg',file:new Blob(['MSCF and then nothing'])}));await assert.rejects(ask('list',{kind:'onenote',name:'first.one',file:file('first.one'),limit:1000}),/too large/);
 const whole=readFileSync(at('04-marker4-highlighter.sdocx'));for(const cut of [10,2000,whole.length-4000]){await assert.rejects(async()=>{await ask('list',{kind:'samsung',name:'a.sdocx',file:new Blob([whole.subarray(0,cut)])});await ask('check',{index:0});});}
 assert.ok((await sheets('onenote','onenote_desktop.one')).words.includes('This notebook should have three pages.'));
});
test('Samsung notes keep their text, tables, code and pictures, and pages keep their ink where it was',async()=>{
 const a=await sheets('samsung','01-basic-formatting.sdocx');assert.match(a.words,/\*\*This phrase should be bold\.\*\*\nThis phrase should be italic\.\n<u>This phrase should be underlined\.<\/u>/);assert.match(a.words,/- Unordered list item \n {2}- Nested unordered list item\n1\. Ordered list item\n2\. Second/);assert.match(a.words,/Example link \(https:\/\/example\.com\/markdown-test\)/);assert.match(a.words,/Alpha\tBeta/);assert.match(a.words,/println!\("Markdown code fence"\)/);assert.match(a.words,/東京 \/ 北京 \/ 서울/);assert.match(a.words,/quick brown fox jumps over the lazy dog\.$/);
 const b=await sheets('samsung','02-shapes-and-dot-calibration.sdocx');assert.equal(b.sheets.length,1);assert.equal(b.ink,83);const c=await sheets('samsung','03-image-placement.sdocx');assert.equal(c.sheets.flatMap(s=>s.objects).filter(o=>o.kind==='image').length,7);
 const d=await sheets('samsung','04-marker4-highlighter.sdocx'),k=d.sheets.flatMap(s=>s.strokes);assert.ok(k.some(s=>s.tool==='highlighter')&&k.some(s=>s.tool==='pen')&&new Set(k.map(s=>s.color)).size>2);assert.ok(k.findIndex(s=>s.tool==='pen')>k.findLastIndex(s=>s.tool==='highlighter'),'markers lie under the pen');
 // A stroke stands where it stood on the page, which has our shape.
 await ask('list',{kind:'samsung',name:'02-shapes-and-dot-calibration.sdocx',file:file('02-shapes-and-dot-calibration.sdocx')});const {note}=await ask('read',{index:0}),pg=note.drawings[0],q=pg.strokes[0].points[0],got=b.sheets[0].strokes.map(s=>s.points[0]);assert.ok(got.some(g=>Math.abs(g.x-q.x/pg.width)<1e-6&&Math.abs(g.y-q.y/pg.width*595.28/841.89)<1e-6));
});
// Apple Notes: a library built the way Notes keeps one, through the Mac app's own code.
import {createRequire} from 'node:module';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {AppleLibrary,MarkdownReader,markdownFiles,readNote,readTable} from '../web/src/apple-notes-reader.js';import {appleSheets,markdownSheets} from '../web/src/notes-import-blocks.js';
const require=createRequire(import.meta.url),{build,zip:plainZip,packed,table}=require('./apple-notes-library.cjs'),{AppleNotes}=require('../desktop/src/apple-notes.cjs');
async function onMac(work,{open}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'apple-')),group=path.join(dir,'group'),made=build(group),mac=new AppleNotes({dir,folder:group,window:()=>null,dialog:{showOpenDialog:async(_w,o)=>open?open(dir):{canceled:false,filePaths:[o.defaultPath]}}});
 try{await work(mac,{dir,group,made});}finally{await mac.close();made.close();fs.rmSync(dir,{recursive:true,force:true});}
}
async function appleNote(lib,i){const {apple}=await lib.ask('read',{index:i}),seen=[],pdfs=[],made=await appleSheets(ctx,apple,{picture:async(blob,name)=>{const d=await lib.ask('blob',{blob}).catch(()=>null);if(!d)return null;seen.push([blob,name]);return {bytes:d,assetHash:seen.length.toString(16).padStart(64,'0'),assetSize:d.length,mime:'image/png',pixelWidth:80,pixelHeight:60,name};},pdf:async(blob,name)=>{pdfs.push(name);return true;}});for(const s of made.sheets)for(const o of s.objects)cleanObject({...o,id:'x',pageId:'p'});return {...made,words:wordsOf(made.sheets),seen,pdfs};}
test('Apple Notes: folders, accounts, text, tables, pictures and files arrive; locked and deleted notes do not',()=>onMac(async(mac,{dir})=>{
 const lib=new AppleLibrary(mac,await mac.open()),rows=await lib.ask('list');
 assert.deepEqual(rows.map(r=>[r.path.join('/'),r.account,r.title,r.locked]),[['Notes','iCloud','Shopping for the new ho…',false],['Work/Clients/Acme','iCloud','Plan',false],['Work','iCloud','Pictures',false],['Work','On My Mac','Plan',false],['Work','iCloud','Secret',true],['Work','iCloud','Damaged',false]]);
 assert.equal((await lib.ask('check',{index:0})).title,'Shopping for the new house');assert.equal((await lib.ask('check',{index:1})).hash,(await lib.ask('check',{index:1})).hash);await assert.rejects(lib.ask('check',{index:5}),/damaged/);
 assert.equal((await appleNote(lib,0)).words,'# Shopping for the new house\nBefore Friday \nor Saturday\n- [x] Milk\n- [ ] Eggs\n  - [ ] Brown\nTagged #house');
 assert.equal((await appleNote(lib,1)).words,'# Plan\n## This week\nCall **Ada** about <u>the door</u>, see the page (https://example.org/door).\n- One\n  - Two\n1. First\n2. Second\nlet a = 1;\n  a += 1;\n # not a heading\nRoom\tFloor\tSize\nKitchen\tOak\t12\nHall\t\t4\nThe end 😀 of it');
 const p=await appleNote(lib,2);assert.deepEqual(p.seen,[['PHOTO','Garden.png'],['DRAWING','FallbackImage.png'],['scan:PAGE-1','page.jpg'],['scan:PAGE-2','page.jpg']]);assert.deepEqual(p.pdfs,['Lease.pdf']);assert.deepEqual(p.left,{files:['Call with Ada'],pictures:1});assert.match(p.words,/A page \(https:\/\/example\.org\/a\)/);
 // A scanned page is the cut one, where there is one.
 assert.ok((await lib.ask('blob',{blob:'scan:PAGE-1'})).length!==(await lib.ask('blob',{blob:'PAGE-1'})).length);
 assert.ok(fs.existsSync(mac.dir));await mac.close();assert.equal(fs.existsSync(mac.dir),false);await assert.rejects(mac.note({id:1}),/Choose your Notes folder/);
}));
test('Apple Notes: another folder is refused, nothing outside the chosen one is read, and the library is left alone',async()=>{
 await onMac(async mac=>assert.deepEqual(await mac.open(),{wrong:true}),{open:dir=>({canceled:false,filePaths:[dir]})});if(process.getuid?.()!==0)await onMac(async(mac,{group})=>{fs.chmodSync(path.join(group,'NoteStore.sqlite'),0);assert.deepEqual(await mac.open(),{refused:true});fs.chmodSync(path.join(group,'NoteStore.sqlite'),0o600);});await onMac(async mac=>assert.deepEqual(await mac.open(),{cancelled:true}),{open:()=>({canceled:true,filePaths:[]})});
 await onMac(async(mac,{dir,group,made})=>{
  fs.writeFileSync(path.join(dir,'private.png'),'private');made.db.prepare("UPDATE ZICCLOUDSYNCINGOBJECT SET ZFILENAME='../../../../../private.png' WHERE ZIDENTIFIER='M-PHOTO'").run();fs.rmSync(path.join(group,'Accounts/ACCOUNT-1/Media/M-PAPER/1_GEN/Lease.pdf'));fs.symlinkSync(path.join(dir,'private.png'),path.join(group,'Accounts/ACCOUNT-1/Media/M-PAPER/1_GEN/Lease.pdf'));
  const all=()=>fs.readdirSync(group,{recursive:true}).filter(f=>!/-shm$/.test(f)).sort().map(f=>{const s=fs.statSync(path.join(group,f));return [f,s.size,s.mtimeMs,s.isFile()?fs.readFileSync(path.join(group,f)).toString('base64'):''];}),before=all();
  await mac.open();assert.equal(await mac.file({key:'PHOTO'}),null);assert.equal(await mac.file({key:'PAPER'}),null);assert.equal(await mac.file({key:'../x'}),null);assert.ok(await mac.file({key:'DRAWING'}));await mac.close();assert.deepEqual(all(),before);
 });
});
test('Apple Notes: a damaged note or table stops itself and nothing else',async()=>{
 const {gunzipSync}=await import('node:zlib'),whole=new Uint8Array(gunzipSync(packed([['title',{},'Hello'],['todo',{done:true},'there']]))),grid=new Uint8Array(gunzipSync(table([['a','b'],['c','d']])));assert.equal(readNote(whole).text,'Hello\nthere');assert.deepEqual(readTable(grid).map(r=>r.map(c=>c.text)),[['a','b'],['c','d']]);
 for(const [b,read] of [[whole,readNote],[grid,readTable]])for(let i=0;i<b.length;i++){try{read(b.subarray(0,i));}catch(e){assert.match(e.message,/damaged/);}const c=b.slice();c[i]^=0xff;try{read(c);}catch(e){assert.match(e.message,/damaged/);}}
});
test('Apple Notes as Markdown: files from a folder or a zip, with pictures, in the top folder',async()=>{
 const f=(p,b)=>({path:p,read:async()=>new File([b],p.split('/').pop())}),{files,root,zip:z}=await markdownFiles([f('Notes.zip',plainZip([['Notes/Work/Deep/Plan.md','# Plan\n\n- [x] Paint\n\n![](a%20b.png)'],['Notes/Work/Deep/a b.png','x'],['Notes/Home/B.md','B'],['__MACOSX/Home/B.md','no']]))]);
 assert.deepEqual([files.map(x=>x.path),root,z],[['Notes/Work/Deep/Plan.md','Notes/Work/Deep/a b.png','Notes/Home/B.md'],'Notes.zip',true]);
 const r=new MarkdownReader(files),[row]=await r.ask('list',{path:files[0].path,file:await files[0].read()});assert.deepEqual([row.path,row.title],[['Notes','Work','Deep'],'Plan']);const got=await r.ask('read'),made=await markdownSheets(ctx,got.markdown,{picture:async b=>({bytes:await r.ask('blob',{blob:b}),assetHash:'1'.padStart(64,'0'),assetSize:1,mime:'image/png',pixelWidth:8,pixelHeight:6,name:''})});
 assert.equal(wordsOf(made.sheets),'# Plan\n\n- [x] Paint');assert.equal(made.sheets[0].objects.at(-1).kind,'image');
});
