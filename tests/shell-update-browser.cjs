// The web app moves to a new version by itself, even with another tab left open on the old one, and a page
// that is being typed in keeps the version it started with. CHROMIUM names the browser, PLAYWRIGHT the package.
const {chromium}=require(process.env.PLAYWRIGHT||'playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../web'),types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/json','.wasm':'application/wasm'};
let version=0;
const server=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!f.startsWith(root)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);r.end();return;}let body=fs.readFileSync(f);
 const name=path.basename(f),change=run=>{const was=body.toString(),now=run(was);assert.notEqual(now,was,name);body=now;};
 if(name==='notebooks-sw-assets.js')change(s=>s.replace(/SHELL_VERSION="[^"]+"/,'SHELL_VERSION="v'+version+'"'));if(name==='index.html')change(s=>s.replace('<head>','<head><meta name="v" content="'+version+'">'));if(name==='page-space.js')body='// version '+version+'\n'+body;
 // Version 0 is how it was before: the new one waits until every tab is closed, and pages never move.
 if(!version&&name==='notebooks-sw.js')change(s=>s.replace('await self.skipWaiting();',''));if(!version&&name==='notebooks-home.js')change(s=>s.replace("'controllerchange'","'never'"));
 r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream','Cache-Control':'no-cache'});r.end(body);});
const until=async(page,test)=>{for(let i=0;i<60;i++){if(await page.evaluate(test).catch(()=>false))return;await page.waitForTimeout(250);}throw Error('Not in time: '+test);};
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/',browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),args:['--no-sandbox']});
 try{
  const context=await browser.newContext({viewport:{width:1200,height:850}});await context.addInitScript(()=>{globalThis.notebooksQuiet=true;localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done');});
  const shows=page=>page.evaluate(()=>document.querySelector('meta[name=v]').content),upTo=(page,v)=>page.waitForFunction(v=>document.querySelector('meta[name=v]')?.content===String(v)&&document.querySelector('#newNotebook')?.onclick,v,{timeout:20000}),visit=async()=>{const p=await context.newPage();p.setDefaultTimeout(20000);await p.goto(url);await p.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);return p;};
  const left=await visit();await left.evaluate(()=>navigator.serviceWorker.ready);await left.reload();await left.waitForFunction(()=>!!navigator.serviceWorker.controller);assert.equal(await shows(left),'0');
  // 1. An old tab stays open. Opening the app fetches the new version; the next visit has it, and the old tab is whole.
  version=1;const next=await visit();await until(next,async()=>{const r=await navigator.serviceWorker.getRegistration();return (await caches.keys()).some(k=>k.endsWith('-v1'))&&r.active?.state==='activated'&&!r.waiting&&!r.installing;});
  await next.reload();await upTo(next,1);assert.equal(await shows(left),'0');assert.match(await left.evaluate(()=>fetch('./src/page-space.js').then(r=>r.text())),/^\/\/ version 0/,'an open page keeps its own files');assert.match(await next.evaluate(()=>fetch('./src/page-space.js').then(r=>r.text())),/^\/\/ version 1/);await left.close();
  // 2. From now on it needs nobody: a page that is typed in waits, one just opened moves.
  await next.locator('#newNotebook').click();await next.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await next.locator('#docName').fill('Half a na');
  version=2;const fresh=await visit();await upTo(fresh,2);assert.equal(await shows(next),'1','typing is not interrupted');assert.equal(await next.locator('#docName').inputValue(),'Half a na');assert.match(await next.evaluate(()=>fetch('./src/page-space.js').then(r=>r.text())),/^\/\/ version 1/);
  await next.close();await fresh.reload();await upTo(fresh,2);await until(fresh,async()=>(await caches.keys()).filter(k=>k.startsWith('som-notebooks-shell-')).length===1);
  console.log('PASS a new version arrives by itself, one open tab holds nothing back, and no page mixes two versions');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
