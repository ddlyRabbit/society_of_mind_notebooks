import test from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {Library,reduceEvents} from '../web/src/library.js';
import {cleanPaper,cleanPageMeta,pageGeometry,NOTE_SIZE} from '../web/src/paper.js';
import {continuousLayout,viewportRows,scrollAnchor,anchorPosition} from '../web/src/continuous-pages.js';
globalThis.indexedDB=new IDBFactory();
const paper={width:792,height:612,spacing:20,margin:25,color:'#fffef0',name:'Landscape engineering'};
test('custom paper, bookmarks, outlines sync through existing patch events and retain normalized page IDs',async()=>{
 const a=new Library({name:'pages-a'}),b=new Library({name:'pages-b'});
 let doc=await a.createNotebook('Custom','grid',{paper});const p=doc.pages[0].id;
 assert.deepEqual(doc.pages[0].paper,paper);
 doc=await a.setPageMeta(doc.id,p,{bookmarked:true,outlineTitle:'Coordinates'});
 doc=await a.addPage(doc.id,'ruled',p,{paper:{...paper,width:612,height:792}});
 const q=doc.pages[1].id;
 await b.mergeEvents(await a.events(doc.id));let other=await b.get(doc.id);assert.deepEqual(other.pages,doc.pages);
 await b.setPageMeta(doc.id,p,{outlineTitle:'Transforms'});
 await a.setPageMeta(doc.id,p,{bookmarked:false});
 await a.mergeEvents(await b.events(doc.id));await b.mergeEvents(await a.events(doc.id));
 const final=await a.get(doc.id);assert.deepEqual(final.pages,(await b.get(doc.id)).pages);assert.equal(final.pages[0].id,p);assert.equal(final.pages[0].outlineTitle,'Transforms');assert.equal(final.pages[0].bookmarked,undefined);
 assert.deepEqual(pageGeometry(final.pages[0]),{width:792,height:612});assert.deepEqual(pageGeometry(final.pages[1]),{width:612,height:792});
 await a.movePage(doc.id,q,0);await a.deletePage(doc.id,p);await b.mergeEvents(await a.events(doc.id));assert.deepEqual((await b.get(doc.id)).pages.map(x=>x.id),[q]);
 assert.deepEqual(pageGeometry({}),NOTE_SIZE);a.db.close();b.db.close();
});
test('invalid and hostile page metadata are rejected; PDF paper geometry cannot be edited',()=>{
 assert.throws(()=>cleanPaper({...paper,width:100000}),/Invalid/);
 assert.throws(()=>cleanPaper({...paper,spacing:0}),/Invalid/);
 assert.throws(()=>cleanPaper({...paper,color:'url(https://bad.invalid)'}),/Invalid/);
 assert.throws(()=>cleanPageMeta({id:'page',outlineTitle:'bad\u0000'}),/Invalid/);
 assert.throws(()=>cleanPageMeta({id:'page',bookmark:1}),/Unknown/);
 const e={id:'create',docId:'pdf',clock:1,kind:'create',payload:{title:'PDF',type:'pdf',size:100,contentHash:'a'.repeat(64),pages:[{id:'pdf-1'}]}};
 const d=reduceEvents([e,{id:'patch-1',docId:'pdf',clock:2,kind:'patch',payload:{pageMeta:{id:'pdf-1',paper,bookmarked:true,outlineTitle:'Read'}}}]);
 assert.equal(d.pages[0].paper,undefined);assert.equal(d.pages[0].bookmarked,true);assert.equal(d.pages[0].outlineTitle,'Read');
});
test('1000 mixed-size pages use bounded viewport rows and stable anchor across geometry and reorder',()=>{
 const pages=Array.from({length:1000},(_,i)=>({id:'page-'+i,...(i%3===0?{paper}:{} )}));
 const d=new Map();let l=continuousLayout(pages,d,{width:360,zoom:1});
 for(const i of [0,300,500,999]){const r=l.rows[i],rows=viewportRows(l.rows,r.top+r.h*.2,700);assert.ok(rows.length<=8);assert.ok(rows.some(x=>x.id===r.id));}
 const r=l.rows[500],old=scrollAnchor(l.rows,r.top+20);d.set('page-7',{width:1200,height:200});l=continuousLayout(pages,d,{width:400,zoom:2});assert.equal(scrollAnchor(l.rows,anchorPosition(l.rows,old))?.id,old.id);
 pages.reverse();l=continuousLayout(pages,d,{width:400,zoom:2});assert.equal(scrollAnchor(l.rows,anchorPosition(l.rows,old))?.id,old.id);
});

test('Quick Note native request is idempotent and cannot cross account binding or resurrect deletion',async()=>{
 const l=new Library({name:'quick-notes'});
 const binding={provider:'google',accountId:'account-a'};
 const a=await l.createQuickNote('tap-001','Quick note',{binding});
 const b=await l.createQuickNote('tap-001','different title',{binding});
 assert.equal(a.id,b.id);assert.equal((await l.list()).length,1);
 await assert.rejects(l.createQuickNote('tap-001','Wrong account',{binding:{...binding,accountId:'account-b'}}),/request already used/);
 await assert.rejects(l.createQuickNote('tap-001','Local'),/request already used/);
 await l.remove(a.id);await assert.rejects(l.createQuickNote('tap-001','Resurrect',{binding}),/already used/);
 const c=await l.createQuickNote('tap-002','Offline local');assert.equal(c.provider,null);
 const d=await l.createQuickNote('tap-003','Private OneDrive',{binding:{provider:'microsoft',accountId:'m-account'}});assert.equal(d.provider,'microsoft');assert.deepEqual(await l.cacheState('binding:'+d.id),{provider:'microsoft',accountId:'m-account'});
 l.db.close();
});
test('concurrent paper background choices converge without old backgrounds obscuring content',async()=>{
 const {sha256}=await import('../web/src/library.js');
 const a=new Library({name:'background-a'}),b=new Library({name:'background-b'});
 const doc=await a.createNotebook('Paper','blank'),page=doc.pages[0].id;
 await b.mergeEvents(await a.events(doc.id));
 const png=new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1S8AAAAASUVORK5CYII=','base64'));
 const object={kind:'image',assetHash:await sha256(png),assetSize:png.length,mime:'image/png',pixelWidth:1,pixelHeight:1,name:'Synthetic paper'};
 const asset={object,bytes:png};
 await a.setPaperBackground(doc.id,page,paper,asset,'blank');await b.setPaperBackground(doc.id,page,paper,asset,'blank');
 await a.mergeEvents(await b.events(doc.id));await b.mergeEvents(await a.events(doc.id));
 const x=await a.get(doc.id),y=await b.get(doc.id);assert.deepEqual(x.pages,y.pages);assert.equal(x.objects.length,1);assert.equal(y.objects.length,1);assert.equal(x.objects[0].id,x.pages[0].paper.backgroundId);assert.equal(x.objects[0].paperBackground,true);
 await assert.rejects(a.updateObject(doc.id,x.objects[0].id,{x:0,y:0,w:.5,h:.5}),/locked/);
 await a.setPaperBackground(doc.id,page,paper,null);await b.mergeEvents(await a.events(doc.id));assert.equal((await b.get(doc.id)).objects.length,0);assert.equal((await b.get(doc.id)).pages[0].paper.backgroundId,undefined);
 assert.equal((await b.events(doc.id)).filter(e=>e.kind==='object-add').length,2,'old source events retained, not destroyed');
 a.db.close();b.db.close();
});
test('pages sit on whole screen dots, and a computer draws every one of them',async()=>{
 const {fitContinuous,pageRatio}=await import('../web/src/continuous-pages.js'),whole=v=>assert.ok(Math.abs(v-Math.round(v))<1e-6,String(v)),before=globalThis.window,shell=globalThis.Capacitor;
 try{
  for(const dpr of [1,1.25,1.5,2,2.625]){
   const g=fitContinuous(595.28,841.89,1333,1,dpr);whole(g.w*dpr);whole(g.h*dpr);
   const pages=[{id:'a'},{id:'b'},{id:'c'}],l=continuousLayout(pages,new Map(),{width:1333,gap:0,dpr,blocks:id=>id==='b'?[{y:.31,height:77}]:[]});
   for(const r of l.rows){whole(r.top*dpr);whole(r.h*dpr);}
   assert.ok(Math.abs(l.rows.filter(r=>r.id==='b').reduce((n,r)=>n+r.h,0)-g.h)<1e-6,'slices add up to the page');
  }
  globalThis.window={devicePixelRatio:2};globalThis.Capacitor={getPlatform:()=>'linux'};assert.equal(pageRatio(1500,2121),2);assert.equal(pageRatio(1500,2121,true),2);assert.ok(pageRatio(4000,5656)<2,'a zoomed page stays within memory');
  globalThis.Capacitor={getPlatform:()=>'android'};assert.ok(pageRatio(1280,1810,true)<2);assert.equal(pageRatio(400,566,true),2);
 }finally{globalThis.window=before;globalThis.Capacitor=shell;}
});

test('one notebook paper choice covers existing, concurrent, section and future pages, with one image asset',async()=>{
 const {sha256}=await import('../web/src/library.js');
 const a=new Library({name:'whole-paper-a'}),b=new Library({name:'whole-paper-b'});
 const {id,pages}=await a.createNotebook('Field notes','ruled'),first=pages[0].id;
 await a.addPage(id,'blank',first);
 await a.setPageMeta(id,first,{bookmarked:true,outlineTitle:'Field tests'});
 await b.mergeEvents(await a.events(id));
 await b.addPage(id,'dot',first);
 const bytes=new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1S8AAAAASUVORK5CYII=','base64'));
 const object={kind:'image',assetHash:await sha256(bytes),assetSize:bytes.length,mime:'image/png',pixelWidth:1,pixelHeight:1,name:'Synthetic'};
 await a.setNotebookPaper(id,'blank',paper,{object,bytes});
 await a.createSection(id,{title:'Meeting',type:'meeting',afterPageId:first,replacePlaceholder:false},{binding:null,lockTokens:[]});
 await a.mergeEvents(await b.events(id));
 const doc=await a.addPage(id,'grid',first);
 assert.equal(doc.pages.length,5);
 assert.equal(doc.pages[0].outlineTitle,'Field tests');assert.ok(doc.pages[0].bookmarked);
 assert.equal(doc.objects.length,5);
 for(const pg of doc.pages){
  assert.equal(pg.template,'blank');
  const image=doc.objects.find(o=>o.id===pg.paper.backgroundId);
  assert.equal(image.pageId,pg.id);assert.equal(image.assetHash,object.assetHash);
 }
 assert.deepEqual(await a.asset(id,object.assetHash),bytes);
 const updated=await a.setNotebookPaper(id,'blank',{...doc.pages[0].paper,spacing:11});
 await b.mergeEvents(await a.events(id));
 assert.deepEqual((await b.get(id)).pages,updated.pages);
 assert.ok(updated.pages.every(pg=>pg.paper.spacing===11&&pg.paper.backgroundId));
 const {InkStore}=await import('../web/src/ink.js');
 const {createEditableArchive,importEditableArchive}=await import('../web/src/editable-archive.js');
 const opts={library:a,ink:await InkStore.open()};
 const copy=await importEditableArchive(await createEditableArchive(updated,opts),opts);
 const more=await a.addPage(copy.id,'dot',copy.pages[0].id);
 assert.ok(more.pages.every(pg=>pg.template==='blank'&&pg.paper.spacing===11&&pg.paper.backgroundId));
 assert.equal(more.objects.length,6);
 const cleared=await a.setNotebookPaper(id,'grid',paper);
 assert.equal(cleared.objects.length,0);
 assert.ok(cleared.pages.every(pg=>pg.template==='grid'&&pg.paper.width===792&&!pg.paper.backgroundId));
 a.db.close();b.db.close();
});
