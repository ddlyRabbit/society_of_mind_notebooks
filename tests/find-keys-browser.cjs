// Ctrl F and ⌘F open the find bar. ⌃⌘F is full screen on a Mac: the page leaves that key alone, open bar or not.
// CHROMIUM names the browser; PLAYWRIGHT the package.
const {chromium}=require(process.env.PLAYWRIGHT||'playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../web'),types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/json','.wasm':'application/wasm'};
const server=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!f.startsWith(root)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),args:['--no-sandbox']}),context=await browser.newContext({viewport:{width:1280,height:860},serviceWorkers:'block'});let failed;
 try{
  await context.addInitScript(()=>{globalThis.notebooksQuiet=true;localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done');});const page=await context.newPage(),errors=[];page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port+'/');await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);
  if(!await page.locator('#newNotebook').isVisible())await page.locator('#libraryToggle').click();await page.locator('#newNotebook').click();await page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await page.waitForTimeout(400);
  // On the page, not in the title that a new notebook asks for first.
  await page.evaluate(()=>document.activeElement?.blur());
  // What the page does with a key: whether it took it, and whether the bar is open afterwards.
  const press=keys=>page.evaluate(keys=>{const e=new KeyboardEvent('keydown',{key:'f',code:'KeyF',bubbles:true,cancelable:true,...keys});(document.activeElement||document.body).dispatchEvent(e);return [e.defaultPrevented,!document.querySelector('#findBar').hidden];},keys),shut=async()=>{await page.locator('[data-find=close]').click();await page.evaluate(()=>document.activeElement?.blur());};
  assert.deepEqual(await press({ctrlKey:true,metaKey:true}),[false,false],'⌃⌘F is not the page’s');for(const keys of [{ctrlKey:true},{metaKey:true}]){assert.deepEqual(await press(keys),[true,true]);assert.deepEqual(await press({ctrlKey:true,metaKey:true}),[false,true],'also with the bar open');await shut();}
  assert.deepEqual(await press({metaKey:true,shiftKey:true}),[false,false]);assert.deepEqual(errors,[]);console.log('PASS Ctrl F and ⌘F find; ⌃⌘F is left to the Mac');
 }catch(e){failed=e;console.error(e);}
 await browser.close();server.close();process.exit(failed?1:0);
})();
