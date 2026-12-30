// Actual Chromium local application entry point, with synthetic browser prompt
// objects ONLY for deterministic gesture/outcome testing. No real account.
// The app itself has no install button: browsers offer the install on their own, from the
// manifest and the worker checked here. The button's code is still among the app's files, so
// it is given a button on the app's own page.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../web');
let offline=false;
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json','.ttf':'font/ttf','.txt':'text/plain','.md':'text/plain'};
const server=http.createServer((req,res)=>{
 if(offline){res.destroy();return}
 const u=new URL(req.url,'http://127.0.0.1');
 if(u.pathname==='/non-shell'){res.writeHead(200,{'Content-Type':'text/plain'}).end('private-fixture');return;}
 if(u.pathname==='/frame'){res.writeHead(200,{'Content-Type':'text/html'}).end('<iframe src="/index.html?embed=1" style="width:900px;height:700px"></iframe>');return;}
 const target=path.join(root,u.pathname==='/'?'index.html':u.pathname);
 if(!target.startsWith(root+path.sep)||!fs.existsSync(target)||!fs.statSync(target).isFile()){res.writeHead(404).end();return;}
 res.writeHead(200,{'Content-Type':types[path.extname(target)]||'application/octet-stream'});fs.createReadStream(target).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 const launch={headless:true,executablePath:process.env.CHROMIUM_PATH||process.env.CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox','--disable-dev-shm-usage']};
 const browser=await chromium.launch(launch),profile=fs.mkdtempSync(path.join(os.tmpdir(),'som-pwa-installability-'));let persistent=null;
 const init=(kind='fallback')=>async context=>{
  await context.addInitScript(kind=>{
   if(location.protocol.startsWith('http')){globalThis.notebooksQuiet=true;localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done');};
   window.promptCalls=0;window.testNativeCalls=[];
   // Block a genuine browser-generated event in deterministic capability
   // fixture tests; leave our synthetic later dispatch unaffected.
   window.addEventListener('beforeinstallprompt',e=>{if(e.isTrusted)e.stopImmediatePropagation()},true);
   Object.defineProperty(navigator,'install',{configurable:true,value:kind==='api'?function(){
     if(!navigator.userActivation.isActive)throw Error('No genuine click');window.promptCalls++;return Promise.resolve({});
   }:undefined});
   if(kind==='standalone'){const real=matchMedia.bind(window);window.matchMedia=q=>q==='(display-mode: standalone)'?{matches:true,addEventListener(){}}:real(q);}
   if(kind==='native'){window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'android',Plugins:{WorkspaceNative:{openExternalLink:async x=>window.testNativeCalls.push(x.url)}}};}
  },kind);
  await context.route(/https:\/\/(?!127\.0\.0\.1)/,r=>r.abort());
 };
 // A button of our own beside New notebook, wired by the app's module.
 const mount=async page=>{await page.waitForFunction(()=>Boolean(document.querySelector('#newNotebook')?.onclick));assert.equal(await page.locator('#installNotebooksApp').count(),0);
  await page.evaluate(async()=>{const {mountWebInstall}=await import('/src/pwa-install.js'),b=document.createElement('button');b.id='installNotebooksApp';b.type='button';b.textContent='Install app';document.querySelector('#library .create').append(b);mountWebInstall(b,'Notebooks');});return page.locator('#installNotebooksApp');};
 try{
  // CDP installability must run in an ordinary temporary browser profile,
  // not Playwright's off-the-record context (Chromium correctly rejects PWA
  // installation in incognito). The exact empty-error assertion stays.
  const context=persistent=await chromium.launchPersistentContext(profile,{...launch,viewport:{width:360,height:780}});await init()(context);
  const page=await context.newPage();page.setDefaultTimeout(12000);await page.goto(base+'/');
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  for(const width of [320,360,800,1366]){
   await page.setViewportSize({width,height:780});
   await page.waitForTimeout(400);
   assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('#library button')].filter(b=>b.checkVisibility()).map(b=>[b.id||b.textContent,b.getBoundingClientRect()]).filter(([,r])=>r.width&&(r.left<0||r.right>innerWidth+1)).map(([n])=>n)),[],'every button is on the screen at '+width);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'nothing hides sideways at '+width);
  }
  const install=await mount(page);await install.waitFor({state:'visible'});
  // Explicit click with no browser install capability: show manual instructions;
  // closing them leaves the button accessible and never changes install state.
  await install.click();assert.match(await page.locator('dialog.pwa-install-help').innerText(),/Chrome menu/);
  await page.getByRole('button',{name:'Done',exact:true}).click();await install.waitFor({state:'visible'});
  const manifest=await page.evaluate(async()=>({manifest:await (await fetch(document.querySelector('link[rel=manifest]').href)).json(),urls:await Promise.all([...document.querySelectorAll('link[rel=manifest]')].map(x=>fetch(x.href).then(r=>r.status)))}));
  assert.equal(manifest.manifest.display,'standalone');assert.equal(manifest.manifest.start_url,'./index.html');assert.deepEqual(manifest.manifest.icons.map(x=>x.sizes),['192x192','512x512']);assert.deepEqual(manifest.urls,[200]);
  const protocol=await context.newCDPSession(page);
  const errors=await protocol.send('Page.getInstallabilityErrors');assert.deepEqual(errors.installabilityErrors,[]);
  const manifestCDP=await protocol.send('Page.getAppManifest');assert.ok(manifestCDP.url.endsWith('/notebooks.webmanifest'));assert.equal(manifestCDP.errors.filter(x=>x.critical).length,0);
  await page.evaluate(()=>fetch('/non-shell').then(r=>r.text()));
  assert.equal(await page.evaluate(async()=>!!await caches.match('/non-shell')),false);
  assert.ok(await page.evaluate(async()=>!!await caches.match('/index.html')));
  // The old alternate ONNX speech runtime is no longer selected. Browser GGML
  // is deliberately disabled pending performance/receipt proof. The pinned
  // public Qwen and MSAL dependencies remain lazy, not install-time resources.
  const runtimes=['/vendor/meeting-qwen/index.js','/vendor/msal-browser-5.32.0.mjs'].filter(p=>fs.existsSync(path.join(root,p)));
  for(const runtime of runtimes){
   assert.equal(await page.evaluate(async p=>!!await caches.match(p),runtime),false,'Optional public runtime must not pre-cache');
   assert.ok(await page.evaluate(async p=>(await fetch(p)).ok,runtime),'Public runtime must load on request');
   assert.ok(await page.evaluate(async p=>!!await caches.match(p),runtime),'Explicit-use public runtime must be available offline');
  }
  const retired='/vendor/meeting-asr/ort-wasm-simd-threaded.jsep.mjs';
  if(fs.existsSync(path.join(root,retired))){assert.ok(await page.evaluate(async p=>(await fetch(p)).ok,retired));assert.equal(await page.evaluate(async p=>!!await caches.match(p),retired),false,'Retired alternate speech runtime must not enter selected shell cache');}
  assert.equal(await page.evaluate(async()=>!!await caches.match('/vendor/meeting-ggml/som-selected-speech.wasm')),false,'Unverified browser speech runtime must not install or pre-cache');
  assert.equal(await page.evaluate(async()=>!!await caches.match('/microsoft-auth-redirect.html')),false,'OAuth redirect page must not be cached');
  // A real click opens a synthetic one-shot browser prompt, dismissed once,
  // then a new offered event can be accepted. No repeated prompt on its own.
  const offer=outcome=>page.evaluate(outcome=>{
   const e=new Event('beforeinstallprompt',{cancelable:true});
   Object.defineProperty(e,'prompt',{value:async()=>{if(!navigator.userActivation.isActive)throw Error('No genuine click');window.promptCalls++;return {outcome}}});
   window.dispatchEvent(e);if(!e.defaultPrevented)throw Error('Install event was not retained');
  },outcome);
  await offer('dismissed');await install.click();await page.waitForFunction(()=>promptCalls===1);assert.ok(await install.isVisible());
  await offer('accepted');await install.click();await install.waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>promptCalls),2);
  // Actual offline cold reload through worker, then actual notebook open proves
  // the shell was installed, without claiming a real OS app installation.
  offline=true;await context.setOffline(true);await page.reload();await page.waitForFunction(()=>!!navigator.serviceWorker.controller&&Boolean(document.querySelector('#newNotebook')?.onclick));
  for(const runtime of runtimes)assert.ok(await page.evaluate(async p=>(await fetch(p)).ok,runtime),'Public runtime cached after explicit use');
  await page.locator('#newNotebook').waitFor({state:'visible'});await page.locator('#newNotebook').click();
  await page.locator('#editor').waitFor({state:'visible'});await page.waitForFunction(()=>document.querySelector('#pageFrame').dataset.pageReady==='true');
  offline=false;await context.setOffline(false);await context.close();persistent=null;
  for(const kind of ['api','standalone','native','installed-event','safari','edge','android','ios']){
   const options={viewport:{width:390,height:800}};
   if(kind==='safari')options.userAgent='Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15';
   if(kind==='edge')options.userAgent='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0';
   if(kind==='android')options.userAgent='Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/141.0.0.0 Mobile Safari/537.36';
   if(kind==='ios')options.userAgent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1';
   const c=await browser.newContext(options);await init(kind)(c);
   const p=await c.newPage();await p.goto(base+'/');const b=await mount(p);
   if(kind==='native'||kind==='standalone'){await b.waitFor({state:'hidden'});if(kind==='native'){
     assert.deepEqual(await p.evaluate(()=>testNativeCalls),[]);
     assert.equal(await p.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration())),false);
   }} else {
    await b.waitFor({state:'visible'});
    if(kind==='api'){await b.click();await b.waitFor({state:'hidden'});assert.equal(await p.evaluate(()=>promptCalls),1)}
    else if(kind==='installed-event'){await p.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));await b.waitFor({state:'hidden'})}
    else{await b.click();const text=await p.locator('dialog.pwa-install-help').innerText();assert.match(text,{safari:/Add to Dock/,edge:/Edge menu/,android:/Add to Home screen/,ios:/Add to Home Screen/}[kind]);}
   }
   await c.close();
  }
  const frameContext=await browser.newContext();await init()(frameContext);const framePage=await frameContext.newPage();
  await framePage.goto(base+'/frame');const inner=framePage.frameLocator('iframe').locator('#library');await inner.waitFor({state:'attached'});
  const frame=framePage.frames().find(f=>/embed=1/.test(f.url()));assert.equal(await frame.evaluate(async()=>{const {mountWebInstall}=await import('/src/pwa-install.js'),b=document.createElement('button');document.body.append(b);mountWebInstall(b,'Notebooks');return b.hidden;}),true,'no install inside another page');
  assert.equal(await frame.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration())),false);
  await frameContext.close();
  console.log('PASS: Notebooks actual Chromium home/editor, real installability manifest+SW/offline reopen, 4 viewport sizes, prompt fixture acceptance/dismissal, feature-detected install fixture, installed/native/embedded suppression and 4 manual browser instructions.');
 }finally{await persistent?.close();await browser.close();fs.rmSync(profile,{recursive:true,force:true});server.close()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
