// Share in the Android and iPhone apps: one press hands the whole notebook, as a flattened PDF, to the phone's share menu. In a browser,
// also one on a phone, and on a computer it is still Export. The phone's own side is a stand-in here; the real menu is
// opened on an emulator by tests/android-journey.cjs. CHROMIUM names the browser; PLAYWRIGHT the package.
const {chromium}=require(process.env.PLAYWRIGHT||'playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../web'),types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/json','.wasm':'application/wasm'};
const server=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!f.startsWith(root)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
const shots=process.env.SHOTS,UA='Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
const phone={viewport:{width:393,height:852},isMobile:true,hasTouch:true,userAgent:UA,deviceScaleFactor:2},tablet={viewport:{width:1280,height:800},isMobile:true,hasTouch:true,userAgent:UA},computer={viewport:{width:1360,height:860}};
// What WorkspaceNative does with a file, and what it was asked to show.
function android(platform){
 const files=new Map(),ready=new Map();globalThis.asked=[];let n=0;
 globalThis.Capacitor={isNativePlatform:()=>true,getPlatform:()=>platform,Plugins:{WorkspaceNative:{addListener:async()=>({remove(){}}),takeIncomingShare:async()=>({}),getSecret:async()=>({value:null}),setSecret:async()=>({ok:true}),deleteSecret:async()=>({ok:true}),
  createTransfer:async({name,size})=>{const token='t'+ ++n;files.set(token,{name,bytes:new Uint8Array(size)});return {token};},writeChunk:async({token,offset,base64})=>{files.get(token).bytes.set(Uint8Array.from(atob(base64),c=>c.charCodeAt(0)),offset);},
  prepareTransferExport:async({token,name,mimeType,scope})=>{const key='p'+ ++n;ready.set(key,{...files.get(token),name,mimeType,scope});return {token:key};},
  presentTransferExport:async({token,mode,scope})=>{const p=ready.get(token);if(p.scope!==scope)throw Error('wrong scope');ready.delete(token);if(globalThis.refuse)throw Error('Export picker unavailable');globalThis.asked.push({mode,name:p.name,mime:p.mimeType,text:new TextDecoder('latin1').decode(p.bytes)});globalThis.shared=p.bytes;return {presented:true};},
  discardTransferExport:async({token})=>{ready.delete(token);},releaseTransfer:async({token})=>{files.delete(token);}}}};globalThis.left=()=>files.size+ready.size;
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/',browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),args:['--no-sandbox']});
 async function open(device,app){
  const context=await browser.newContext({...device,serviceWorkers:'block'});await context.addInitScript(()=>{globalThis.notebooksQuiet=true;localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done');});if(app)await context.addInitScript(android,app);
  const page=await context.newPage(),errors=[];page.setDefaultTimeout(9000);page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);
  if(!await page.locator('#newNotebook').isVisible())await page.locator('#libraryToggle').click();await page.locator('#newNotebook').click();await page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await page.waitForTimeout(400);
  await page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open(),d=(await l.list())[0];await l.update(d.id,{title:'Tide tables: May'});let p=d.pages[0];for(let i=0;i<3;i++){await l.addObject(d.id,p.id,{kind:'text',x:.08,y:.1,w:.8,h:.1,text:'Words on page '+(i+1),color:'#000000',fontSize:.0165,fontFamily:'calibri',bold:false,italic:false,align:'left'});if(i<2){const next=await l.addPage(d.id,'ruled',p.id);p=next.pages[next.pages.findIndex(x=>x.id===p.id)+1];}}l.db.close();});
  await page.reload();await page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await page.waitForTimeout(400);
  const tab=page.locator('[data-show=page]');if(await tab.isVisible())await tab.click();return {context,page,errors,press:page.locator('#exportPDF')};
 }
 const parts={
  app:async()=>{for(const [name,device,platform] of [['phone',phone,'android'],['tablet',tablet,'android'],['iPhone',{...phone,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15'},'ios']]){
   const {context,page,errors,press}=await open(device,platform);await press.waitFor();assert.equal((await press.innerText()).trim(),'Share',name);assert.equal(await page.getByRole('button',{name:'Export',exact:true}).count(),0,'Share takes the place of Export');if(shots)await page.screenshot({path:path.join(shots,'share-'+name+'.png')});
   await press.click();await page.waitForFunction(()=>globalThis.asked.length===1);const [a]=await page.evaluate(()=>globalThis.asked);assert.deepEqual([a.mode,a.name,a.mime],['share','Tide tables_ May.pdf','application/pdf']);assert.ok(a.text.startsWith('%PDF-')&&!/\/Annots|\/Ink\b|\/FreeText/.test(a.text),'flattened');
   // Every page with something on it, and not the empty one kept ready after them.
   const pages=await page.evaluate(async()=>{const {PDFDocument}=await import('./vendor/pdf-lib.mjs');return (await PDFDocument.load(globalThis.shared)).getPageCount();});assert.equal(pages,3);
   await page.waitForFunction(()=>!document.querySelector('dialog[open]')&&!document.querySelector('#exportPDF').disabled);assert.equal(await page.evaluate(()=>globalThis.left()),0,'no copy stays behind');assert.equal(await page.locator('#toast.show').count(),0);
   // Again, and when Android has nothing to show it says so and the button works afterwards.
   await page.evaluate(()=>{globalThis.refuse=true;});await press.click();await page.locator('#toast.show').waitFor();await page.evaluate(()=>{globalThis.refuse=false;if(document.querySelector('#dialog').open)document.querySelector('#dialogClose').click();});await press.click();await page.waitForFunction(()=>globalThis.asked.length===2);
   assert.deepEqual(errors,[]);await context.close();}console.log('PASS Share in the Android and iPhone apps: one press, the whole notebook as a flattened PDF, then the phone’s own menu');},
  elsewhere:async()=>{for(const [name,device] of [['browser on a phone',phone],['computer',computer]]){const {context,page,errors,press}=await open(device,false);await press.waitFor();assert.equal((await press.innerText()).trim(),'Export',name);await press.click();await page.getByRole('heading',{name:'Export PDF'}).waitFor();assert.deepEqual(errors,[]);await context.close();}console.log('PASS in a browser and on a computer it is still Export');}
 };
 const done=await Promise.allSettled(Object.entries(parts).filter(([n])=>!process.env.PART||process.env.PART===n).map(([,run])=>run()));await browser.close();server.close();const failed=done.filter(d=>d.status==='rejected');for(const f of failed)console.error(f.reason);process.exit(failed.length?1:0);
})();
