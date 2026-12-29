// What came up when the app was used for an hour as a person would: a name that search hid, PDFs that don't open, a new
// notebook out of sight in the list, a page that jumped, and sound that was lost where a recording goes on in its next piece.
// PART picks one: search, pdf, list, bar, signin, closed or joins. CHROMIUM names the browser.
const {chromium}=require(process.env.PLAYWRIGHT||'playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../web'),types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/json','.wasm':'application/wasm','.woff2':'font/woff2'},shots=process.env.SHOTS;
const server=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!f.startsWith(root)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
// A PDF of one page that asks for a password, made with Ghostscript, and the start of one that was cut off.
const LOCKED=path.join(__dirname,'fixtures/locked.pdf');
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/',browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
 async function open(before=()=>{}){
  const context=await browser.newContext({viewport:{width:1280,height:860},serviceWorkers:'block'}),page=await context.newPage(),errors=[];page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
  await context.addInitScript(()=>{globalThis.notebooksQuiet=true;localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done');});await context.addInitScript(before);
  await page.goto(url);await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);
  const make=(rows)=>page.evaluate(async rows=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{for(const [title,text] of rows){const d=await l.createNotebook(title,'ruled');if(text)await l.addObject(d.id,d.pages[0].id,{kind:'text',text,x:.06,y:.1,w:.8,h:.05,color:'#000000',fontSize:.03,fontFamily:'calibri',bold:false,italic:false,align:'left'});}}finally{l.db.close();}},rows);
  return {page,make,again:async()=>{await page.reload();await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);await page.waitForTimeout(400);},shot:n=>shots?page.screenshot({path:path.join(shots,'use-'+n+'.png')}):null,end:async()=>{assert.deepEqual(errors,[]);await context.close();}};
 }
 const parts={
  search:async()=>{
   const t=await open(),p=t.page;await t.make([['Garden',''],...Array.from({length:14},(_,i)=>['Plan '+i,'The garden needs water on day '+i+', and so does the greenhouse behind the old garden wall.'])]);await t.again();
   const card=p.locator('#documents .document',{hasText:'Garden'}),inside=p.locator('#insideResults');await p.locator('#search').fill('Garden');await inside.locator('.content-search-result').nth(13).waitFor();
   const box=await card.boundingBox(),first=await inside.boundingBox();assert.ok(box.height>20&&box.y+box.height<=first.y+1,'the notebook of that name stands above what is inside others');await t.shot('search0');assert.ok(await card.evaluate(e=>{const r=e.getBoundingClientRect(),o=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return e===o||e.contains(o);}),'and nothing covers it');
   assert.equal(await inside.getByText('Name or folder').count(),0,'it is not said twice');await t.shot('search');await card.click();await p.waitForFunction(()=>document.querySelector('#documents [aria-current=true]')?.innerText.trim()==='Garden');
   await p.locator('#search').fill('greenhouse');await inside.locator('.content-search-result').nth(13).waitFor();assert.ok(!/Nothing found/.test(await p.locator('#library').innerText()),'nothing says that nothing was found');
   for(const none of ['zebra','Handwritten']){await p.locator('#search').fill(none);await p.getByText('Nothing found.').waitFor();await p.locator('#search').fill('');await p.getByText('Nothing found.').waitFor({state:'hidden'});}await p.locator('#search').fill('zebra');await p.getByText('Nothing found.').waitFor();assert.equal(await p.getByText('Nothing found.').count(),1);await p.locator('#search').fill('');await p.waitForTimeout(500);assert.ok(await p.locator('#documents').evaluate(e=>e.scrollHeight>e.clientHeight),'the list scrolls by itself again');
   await t.end();console.log('PASS search shows notebooks of that name first, then what is inside');
  },
  pdf:async()=>{
   const t=await open(),p=t.page,said=async(name,buffer)=>{await p.locator('#pdfInput').setInputFiles({name,mimeType:'application/pdf',buffer});await p.waitForFunction(n=>document.querySelector('#toast.show')&&document.querySelector('#toast').textContent!==n,await p.locator('#toast').textContent());return p.locator('#toast').textContent();},locked=fs.readFileSync(LOCKED);
   assert.match(await said('locked.pdf',locked),/protected with a password/);await p.waitForTimeout(300);assert.match(await said('cut.pdf',Buffer.from('%PDF-1.7\n1 0 obj\n<</Type/Catalog/Pages 2 0 R')),/damaged/);assert.equal(await p.locator('#documents .document').count(),0);await t.end();console.log('PASS a PDF with a password and a damaged one say what is wrong');
  },
  list:async()=>{
   const t=await open(),p=t.page;await t.make(Array.from({length:30},(_,i)=>['Older '+i,'']));await t.again();await p.locator('#documents').evaluate(e=>{e.scrollTop=700;});await p.locator('#newNotebook').click();await p.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await p.waitForTimeout(300);
   const seen=()=>p.evaluate(()=>{const l=document.querySelector('#documents').getBoundingClientRect(),c=document.querySelector('#documents [aria-current=true]').getBoundingClientRect();return c.top>=l.top-1&&c.bottom<=l.bottom+1;});assert.ok(await seen(),'the new notebook is in sight');await t.end();console.log('PASS a new notebook is in sight in a long list');
  },
  bar:async()=>{
   const t=await open(),p=t.page;await p.locator('#newNotebook').click();await p.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');for(const width of [1250,1700,900]){await p.setViewportSize({width,height:860});await p.waitForTimeout(250);const at=[];for(const tab of ['draw','insert','page']){const b=p.locator('[data-show='+tab+']');if(!await b.isVisible())continue;await b.click();await p.waitForTimeout(200);at.push(await p.evaluate(()=>{const bar=document.querySelector('.bar'),n=new Set([...bar.querySelectorAll('button,input')].filter(e=>e.offsetWidth).map(e=>{const r=e.getBoundingClientRect();return Math.round((r.top+r.height/2)/20);})).size;return [n,Math.round(bar.getBoundingClientRect().height*2)/2];}));}
    for(const [rows,height] of at)for(const [r,h] of at)if(r===rows)assert.equal(height,h,'at '+width+' wide a tab has another height: '+JSON.stringify(at));}
   await t.end();console.log('PASS the page stays where it is from tab to tab');
  },
  signin:async()=>{
   // A computer's sign-in is a page in the browser. Here nobody answers it.
   const t=await open(()=>{let no=null;const w={addListener:async()=>({remove(){}}),takeIncomingShare:async()=>({}),getSecret:async()=>({value:null}),setSecret:async()=>({ok:true}),deleteSecret:async()=>({ok:true}),googleStatus:async()=>({signedIn:false}),googleAuthorize:()=>{globalThis.asked=(globalThis.asked||0)+1;return new Promise((_,n)=>{no=n;});},googleCancel:async()=>{no?.(Error('Google sign-in was cancelled.'));return {ok:true};}};globalThis.Capacitor={getPlatform:()=>'linux',isNativePlatform:()=>true,Plugins:{WorkspaceNative:w}};globalThis.somDesktop={native:true,cloudConfigured:true,cloudProviders:['google']};}),p=t.page,panel=p.locator('#storagePanel'),go=panel.getByRole('button',{name:'Google Drive'});
   await p.locator('#accountButton').click();await go.click();await panel.getByText('Finish signing in to Google in your browser.').waitFor({timeout:1500});await t.shot('signin');await panel.getByRole('button',{name:'Cancel'}).click();await p.waitForFunction(()=>document.querySelector('#toast').textContent==='Google sign-in was cancelled.');
   await go.click();await panel.getByRole('button',{name:'Cancel'}).click();await go.waitFor();assert.equal(await p.evaluate(()=>globalThis.asked),2,'it can be started again at once');await t.end();console.log('PASS a sign-in says what to do at once, and can be cancelled');
  },
  closed:async()=>{
   // The browser closes the databases under the open page. Nobody has to reload it to go on.
   const t=await open(),p=t.page,cdp=await p.context().newCDPSession(p),shut=async()=>{await cdp.send('Storage.clearDataForOrigin',{origin:new URL(url).origin,storageTypes:'indexeddb'});await p.waitForTimeout(400);},folder=async name=>{await p.locator('.folder-new').click();const f=p.locator('#folderHead input');await p.waitForFunction(()=>/^New folder/.test(document.querySelector('#folderHead input')?.value||''),null,{timeout:4000});await f.fill(name);await f.press('Enter');await p.locator('#folderColumn',{hasText:name}).waitFor({timeout:4000});};
   await folder('Before');await shut();await folder('Research');await p.locator('#newNotebook').click();await p.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await shut();
   await p.locator('#newNotebook').click();await p.waitForFunction(()=>document.querySelectorAll('#documents .document').length===1);await p.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');
   const b=await p.locator('#inkCanvas').boundingBox();await p.mouse.move(b.x+90,b.y+260);await p.mouse.down();await p.mouse.move(b.x+260,b.y+290,{steps:8});await p.mouse.up();await p.waitForFunction(async()=>{const {Library}=await import('./src/library.js'),{InkStore}=await import('./src/ink.js'),l=await new Library().open(),i=await InkStore.open(),[d]=await l.list();try{return d&&(await i.operationIds(d.id,d.pages[0].id)).length===1;}finally{l.db.close();i.close();}});
   await t.end();console.log('PASS a database that the browser closed is opened again');
  },
  joins:async()=>{
   // The microphone is a sound that is different at every moment, so a recorded piece says where in it it begins and ends.
   const t=await open(()=>{
    const RATE=16000,noise=new Float32Array(RATE*60);let s=7,low=0;for(let i=0;i<noise.length;i++){s=(s*16807)%2147483647;low+=.35*((s/1073741823.5-1)-low);noise[i]=low*.6*(.6+.4*Math.sin(i/2100));}globalThis.told=noise;
    const real=navigator.mediaDevices;Object.defineProperty(navigator,'mediaDevices',{value:Object.assign(Object.create(real),{enumerateDevices:async()=>[],getUserMedia:async()=>{const c=new AudioContext(),b=c.createBuffer(1,noise.length,RATE);b.copyToChannel(noise,0);const n=c.createBufferSource(),to=c.createMediaStreamDestination();n.buffer=b;n.connect(to);await c.resume();n.start();return to.stream;}})});
   }),p=t.page;
   await p.locator('#newNotebook').click();await p.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await p.locator('[data-show=insert]').click().catch(()=>{});await p.locator('#addMeeting').click();const bar=p.locator('.meeting-bar').first();await bar.getByRole('button',{name:/^● /}).first().click();const ask=p.locator('.ask-dialog button').first();if(await ask.isVisible().catch(()=>false))await ask.click();
   await bar.getByRole('button',{name:'Stop',exact:true}).waitFor();await p.waitForTimeout(33000);await bar.getByRole('button',{name:'Stop',exact:true}).click();await p.waitForTimeout(1500);
   const found=await p.evaluate(async()=>{
    const db=await new Promise(o=>{const r=indexedDB.open('som-meeting-audio-v1');r.onsuccess=()=>o(r.result);}),rows=await new Promise(o=>{const q=db.transaction('chunks').objectStore('chunks').getAll();q.onsuccess=()=>o(q.result);});db.close();rows.sort((a,b)=>a.index-b.index);const c=new OfflineAudioContext(1,1,16000),told=globalThis.told,out=[];
    // Where a fifth of a second of a piece is in what was played.
    const find=(x,from,near)=>{let best=-1,at=0;for(let lag=Math.max(0,near-16000);lag<near+16000;lag++){let a=0,b=0,d=0;for(let i=0;i<3200;i+=2){const u=x[from+i],v=told[lag+i];a+=u*v;b+=v*v;d+=u*u;}const r=a/Math.sqrt(b*d+1e-9);if(r>best){best=r;at=lag;}}return {best,at};};
    let near=0;for(const row of rows){const raw=row.bytes||row.data||row.blob,bytes=raw instanceof Blob?await raw.arrayBuffer():(raw.buffer||raw).slice(0),x=(await c.decodeAudioData(bytes)).getChannelData(0),a=find(x,1600,near+1600),b=find(x,x.length-4000,near+x.length-4000);out.push({startMs:row.startMs,durationMs:row.durationMs,from:(a.at-1600)/16,to:(b.at+4000)/16,sure:Math.min(a.best,b.best)});near=Math.round((b.at+4000)-1500);}
    const {meetingWindowPlans}=await import('./src/meeting-asr-window.js');return {out,together:meetingWindowPlans('recording',rows).map(w=>w.clips.map(x=>x.index))};
   });
   console.log(JSON.stringify(found));assert.equal(found.out.length,3);for(const x of found.out)assert.ok(x.sure>.8,'the piece was recognised');for(let i=1;i<3;i++){const shared=found.out[i-1].to-found.out[i].from;assert.ok(shared>=0&&shared<400,'nothing is missing between two pieces, and little is there twice: '+shared+' ms');}
   assert.deepEqual(found.together,[[0,1],[2]],'two pieces are heard together');await t.end();console.log('PASS no sound is lost from one piece of a recording to the next');
  }};
 const only=process.env.PART,done=await Promise.allSettled(Object.entries(parts).filter(([n])=>!only||n===only).map(([,run])=>run()));await browser.close();server.close();const failed=done.filter(d=>d.status==='rejected');for(const f of failed)console.error(f.reason);process.exit(failed.length?1:0);
})();
