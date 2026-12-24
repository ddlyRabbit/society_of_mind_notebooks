import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
let playwright;
try{playwright=await import('playwright');}catch{
 try{playwright=await import('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');}catch{}
}
const browserAvailable=!!playwright&&(!!process.env.CHROMIUM_EXECUTABLE||existsSync('/usr/lib/chromium/chromium')||existsSync(playwright.chromium.executablePath()));
const src=fileURLToPath(new URL('../web/src/',import.meta.url));
test('browser: two-device immutable private sync, durable data, lazy originals, account isolation', {skip:!browserAvailable}, async()=>{
 const server=createServer(async(req,res)=>{try{if(req.url==='/'){res.setHeader('content-type','text/html');res.end('<title>Sync test</title>');return;}if(!/^\/[\w.-]+\.js$/.test(req.url))throw new Error();res.setHeader('content-type','text/javascript');res.end(await readFile(join(src,req.url.slice(1))));}catch{res.statusCode=404;res.end();}});
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));let browser;
 try{
  browser=await playwright.chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||(existsSync('/usr/lib/chromium/chromium')?'/usr/bin/chromium':undefined),args:['--no-sandbox']});
  const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port);
  const result=await page.evaluate(async()=>{
   const {Library,sha256}=await import('/library.js');const {SyncEngine,inkDocumentId}=await import('/sync.js');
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
   const first=await sa.sync('google');await sb.sync('google');
   const copy=await b.get(note.id),lazy=(await b.bytes(pdf.id))===null,imported=await sb.ensurePdf(pdf.id);
   await b.movePage(note.id,p,0);await a.deletePage(note.id,p);await sb.sync('google');await sa.sync('google');await sb.sync('google');
   const same=JSON.stringify((await a.get(note.id)).pages)===JSON.stringify((await b.get(note.id)).pages);
   const reopen=await new Library({name:'device-a'}).open();const persisted=(await reopen.get(note.id)).title;
   accountId='account-b';await sa.sync('google');const accountIsolation=bucket().size===0;
   let rebinding=false;try{await sa.bindDoc(note.id,'google');}catch{rebinding=true;}
   return {first,copyPages:copy.pages.length,lazy,pdfSame:(await sha256(imported))===(await sha256(pdfBytes)),remoteInk:ib.remote.length,same,persisted,accountIsolation,rebinding};
  });
  assert.equal(result.copyPages,2);assert.equal(result.remoteInk,1);assert.equal(result.lazy,true);assert.equal(result.pdfSame,true);assert.equal(result.same,true);assert.equal(result.persisted,'Test');assert.equal(result.accountIsolation,true);assert.equal(result.rebinding,true);assert.ok(result.first.uploaded>=4);
 }finally{await browser?.close();server.close();}
});
