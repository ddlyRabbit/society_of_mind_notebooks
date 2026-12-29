// Google Drive is connected, and the terms are still open: nothing is fetched or sent, the notebooks stay as they are and
// the question stays there, whatever else goes on. A phone that is switched off meanwhile asks again. No means no.
// CHROMIUM names the browser; PLAYWRIGHT the package, when it is not beside the tests.
const {chromium}=require(process.env.PLAYWRIGHT||'../desktop/node_modules/playwright-core'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{makeDrive}=require('./drive-stand-in.cjs');
const root=path.resolve(__dirname,'../web'),types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/json','.wasm':'application/wasm'};
const server=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!f.startsWith(root)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
const UA='Mozilla/5.0 (Linux; Android 16; CPH2653) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',phone={viewport:{width:393,height:852},isMobile:true,hasTouch:true,userAgent:UA};
function pretend(){
 const key=k=>'secret:'+k;globalThis.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'android',Plugins:{CapacitorHttp:{request:a=>/\/api\/places$/.test(a.url)?globalThis.askPlaces(a.method,JSON.stringify(a.data??null)):globalThis.askDrive(a)},GemmaNative:{addListener:async()=>({remove(){}}),probe:async()=>({available:false}),keepAwake:async()=>{}},WorkspaceNative:{addListener:async()=>({remove(){}}),takeIncomingShare:async()=>({}),stylusSupport:async()=>({supported:false}),
  googleReady:async()=>({ready:true}),googleAuthorize:async()=>{globalThis.signIns=(globalThis.signIns||0)+1;return {accessToken:'stand-in',grantedScopes:['https://www.googleapis.com/auth/drive.file']};},googleDisconnect:async()=>{globalThis.signOuts=(globalThis.signOuts||0)+1;return {};},getSecret:async({key:k})=>({value:localStorage.getItem(key(k))}),setSecret:async({key:k,value})=>{localStorage.setItem(key(k),value);return {ok:true};},deleteSecret:async({key:k})=>{localStorage.removeItem(key(k));return {ok:true};}}}};
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),args:['--no-sandbox']}),url='http://127.0.0.1:'+server.address().port+'/';
 async function open({files,places=()=>({open:true})}={}){
  const asked=[],drive=makeDrive(files||JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/web-meetings.json'),'utf8'))),context=await browser.newContext({...phone,serviceWorkers:'block'}),page=await context.newPage(),errors=[];page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));let sent=0;
  await page.exposeFunction('askDrive',async a=>{if(!/^GET$/i.test(a.method||'GET')&&!/accepted/.test(JSON.stringify(a.data??a.url)))sent++;return drive.request(a);});await page.exposeFunction('askPlaces',(method,data)=>{asked.push(method+' '+data);return {status:200,data:places()};});await page.addInitScript(pretend);await page.goto(url);
  // Six notebooks for a student, none of them touched.
  await page.getByRole('button',{name:'Get started'}).click();await page.locator('[data-persona=student]').click();await page.locator('dialog.hello').waitFor({state:'detached'});await page.waitForTimeout(700);
  const read=()=>page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{return (await l.list()).map(d=>d.title).sort();}finally{l.db.close();}}),boxes=page.locator('.agreement input');
  const connect=async(wait=true)=>{const menu=page.locator('#accountsMenu');if(!await menu.isVisible())await page.locator('#libraryToggle').click();await menu.waitFor();if(!await page.locator('#library.in-accounts').count())await menu.click();sent=0;await page.locator('#storagePanel').getByRole('button',{name:'Google Drive'}).click();if(wait)await boxes.first().waitFor();};
  // What a sync does by itself every now and then: the network came back, someone looks at the app again, the button.
  const nudge=async()=>{for(let i=0;i<4;i++){await page.evaluate(()=>{window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'));document.querySelector('#networkState').click();});await page.waitForTimeout(700);}};
  return {page,read,boxes,connect,nudge,asked,drive,sent:()=>sent,end:async()=>{assert.deepEqual(errors,[]);await context.close();}};
 }
 const parts={
  waits:async()=>{
   const t=await open(),was=await t.read();assert.equal(was.length,9);await t.connect();await t.nudge();assert.ok(await t.boxes.first().isVisible(),'the question is still there');assert.deepEqual(await t.read(),was,'the notebooks are as they were');assert.equal(t.sent(),0,'nothing was sent');
   // The app is closed with the question open, and asks it again.
   await t.page.reload();await t.boxes.first().waitFor();await t.nudge();assert.ok(await t.boxes.first().isVisible());assert.equal(t.sent(),0);assert.equal(await t.page.locator('dialog.hello').count(),0,'no welcome over it');
   for(let i=0;i<2;i++)await t.boxes.nth(i).click();await t.page.locator('#storagePanel',{hasText:'Saved in Google Drive'}).waitFor({state:'attached'});await t.page.waitForFunction(()=>/^Synced/.test(document.querySelector('#networkState').textContent),null,{timeout:20000});assert.ok((await t.read()).some(n=>/^Meeting from/.test(n)),'then the notebooks from Drive come');assert.ok(!t.asked.some(a=>/^GET/.test(a)),'whoever has notebooks in Drive is never asked for a place');
   await t.page.reload();await t.page.waitForTimeout(1500);assert.equal(await t.boxes.count(),0,'and it is not asked again');await t.end();console.log('PASS nothing moves until the terms are answered, also after the app was closed');
  },
  full:async()=>{
   // All places are taken: a new person reads so, nothing is made in their Drive, and the notebooks stay. Another try works once there is a place.
   let left=false;const t=await open({files:[],places:()=>({open:left})}),was=await t.read();await t.connect(false);await t.page.locator('#toast.show',{hasText:'Signups are full. Notebooks works without signing in.'}).waitFor();assert.equal(t.sent(),0,'nothing was made in Drive');assert.deepEqual(t.asked,['GET null']);assert.deepEqual(await t.page.evaluate(()=>[globalThis.signIns,globalThis.signOuts]),[1,1],'Google asks once, and no sign-in is kept');assert.deepEqual(await t.read(),was);
   const go=t.page.locator('#storagePanel').getByRole('button',{name:'Google Drive'});await go.waitFor();left=true;await go.click();await t.boxes.first().waitFor();assert.deepEqual(t.asked,['GET null','GET null'],'counted only after the yes');for(let i=0;i<2;i++)await t.boxes.nth(i).click();await t.page.locator('#storagePanel',{hasText:'Saved in Google Drive'}).waitFor({state:'attached'});
   await t.page.waitForTimeout(500);assert.deepEqual(t.asked.slice(2),['POST {}'],'one more, and nothing about who');await t.end();console.log('PASS signups stop when they are full, and a new one is counted once');
  },
  down:async()=>{
   // Our server doesn't answer: people get in.
   const t=await open({files:[],places:()=>{throw Error('no answer');}});await t.connect();assert.equal(t.asked.length,1);for(let i=0;i<2;i++)await t.boxes.nth(i).click();await t.page.locator('#storagePanel',{hasText:'Saved in Google Drive'}).waitFor({state:'attached'});await t.end();console.log('PASS without an answer from our server people get in');
  },
  early:async()=>{
   // Someone connects while the app is still opening the last notebook: one question, and yes stays yes.
   const t=await open();let slow=true;await t.page.route(/\/fonts\//,async r=>{if(slow)await new Promise(ok=>setTimeout(ok,2500));await r.continue();});await t.page.reload();await t.page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);await t.connect();await t.page.evaluate(()=>{globalThis.first=document.querySelector('.agreement');});
   await t.page.waitForTimeout(3500);slow=false;assert.ok(await t.page.evaluate(()=>globalThis.first.isConnected),'the same question, not a second one');for(let i=0;i<2;i++)await t.boxes.nth(i).click();await t.page.locator('#storagePanel',{hasText:'Saved in Google Drive'}).waitFor({state:'attached'});await t.page.waitForTimeout(1200);
   assert.ok(await t.page.locator('#storagePanel',{hasText:'Saved in Google Drive'}).count(),'still connected');await t.end();console.log('PASS connecting while the app is still starting asks once');
  },
  no:async()=>{
   const t=await open(),was=await t.read();await t.connect();await t.nudge();await t.page.locator('#dialogClose').click();await t.page.locator('#toast.show',{hasText:'Not signed in.'}).waitFor();await t.nudge();assert.deepEqual(await t.read(),was,'every notebook is still here');assert.equal(t.sent(),0);assert.equal(await t.page.locator('dialog.hello').count(),0);
   await t.page.reload();await t.page.waitForTimeout(1500);assert.equal(await t.page.locator('dialog[open]').count(),0,'no question and no welcome the next time');assert.deepEqual(await t.read(),was);await t.end();console.log('PASS no means no, and the notebooks stay');
  }
 };
 try{const failed=[];await Promise.all(Object.entries(parts).map(([n,p])=>p().catch(e=>failed.push(n+': '+e.message))));if(failed.length)throw Error(failed.join('\n'));}finally{await browser.close();server.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
