'use strict';
// node tests/qa-dec31-ui.cjs. What the check of 31 December 2026 found, tried in the real app: a deleted folder's password in
// Trash, things that seemed to vanish into a locked folder, no page after a typed one, arrows that scrolled instead of moving
// the caret, pictures on top of each other, pages alike in Trash, WebP and GIF, accents in a search, and focus one could not see.
const {chromium}=require(process.env.PLAYWRIGHT||'../desktop/node_modules/playwright-core'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const J=require('./journey.cjs'),web=path.resolve(process.env.WEB||path.join(__dirname,'../web')),TYPES={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.wasm':'application/wasm'};
const server=http.createServer((q,r)=>{const file=path.join(web,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!file.startsWith(web)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){r.writeHead(404).end();return;}r.writeHead(200,{'content-type':TYPES[path.extname(file)]||'application/octet-stream'}).end(fs.readFileSync(file));});
const lib=(page,fn,arg)=>page.evaluate(async({fn,arg})=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{return await (0,eval)('('+fn+')')(l,arg);}finally{l.db.close();}},{fn:String(fn),arg});
const doc=(page,title)=>lib(page,async(l,title)=>{const d=(await l.list({includeTrashed:true})).find(x=>x.title===title);return d&&{id:d.id,folderId:d.folderId||null,trashed:!!d.trashed,pages:d.pages.map(p=>p.id),objects:d.objects.map(o=>({kind:o.kind,mime:o.mime,text:o.text,page:d.pages.findIndex(p=>p.id===o.pageId),x:o.x,y:o.y,w:o.w,h:o.h}))};},title);
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--no-sandbox']}),errors=[],failed=[];let doing='';
 const page=await (await browser.newContext({viewport:{width:1360,height:900}})).newPage(),watchdog=setTimeout(()=>{console.error('Stuck while',doing,errors);process.exit(1);},420000);
 page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));await page.addInitScript(()=>localStorage.setItem('som-notebooks-tour-v2','done'));
 const check=async(what,fn)=>{doing=what;try{await fn();J.log('PASS',what);}catch(e){failed.push(what);J.log('FAIL',what,String(e.message).split('\n').slice(0,8).join(' '));await page.screenshot({path:(process.env.SHOTS||'/tmp')+'/dec31-'+what.replace(/\W+/g,'-')+'.png'}).catch(()=>{});await page.evaluate(()=>{for(const d of document.querySelectorAll('dialog[open]'))d.close();}).catch(()=>{});}};
 const start=async()=>{await page.goto('http://127.0.0.1:'+server.address().port+'/');await page.waitForFunction(()=>Boolean(document.querySelector('#newNotebook')?.onclick));await page.waitForTimeout(800);};
 const folder=name=>page.locator('#folderColumn .folder-row',{hasText:name}),toast=()=>page.locator('#toast').innerText();
 const type=async(fy,words)=>{await J.tab(page,'insert');await page.locator('#insertText').click();await page.evaluate(fy=>{const a=document.querySelector('#pageArea'),f=document.querySelector('#pageFrame').getBoundingClientRect();a.scrollBy({top:f.top+f.height*fy-a.getBoundingClientRect().top-260,behavior:'instant'});},fy);await page.waitForTimeout(300);
  const f=await page.locator('#pageFrame').boundingBox();await page.mouse.click(f.x+f.width*.1,f.y+f.height*fy);await page.locator('.text-box').waitFor();await page.keyboard.type(words);await page.keyboard.press('Escape');await page.locator('.text-box').waitFor({state:'detached'});await page.waitForTimeout(500);};
 const paste=(type,w,h)=>page.evaluate(async({type,w,h})=>{
  const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle='#38b';x.fillRect(0,0,w,h);
  // A browser draws no GIF, so this one is written out: one blue dot.
  const blob=type==='image/gif'?new Blob([Uint8Array.from(atob('R0lGODlhAQABAIAAADOIuwAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw=='),c=>c.charCodeAt(0))],{type}):await new Promise(r=>c.toBlob(r,type,.9));
  const d=new DataTransfer();d.items.add(new File([blob],'picture',{type:blob.type}));document.body.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}));},{type,w,h});
 const openPage=()=>page.locator('#pageLabel').innerText();
 try{
  await start();await J.firstStart(page);
  await check('typing on the last page is followed by another page',async()=>{
   await J.notebook(page,'Typed');const first=(await doc(page,'Typed')).pages.length;for(let n=0;n<2;n++){const was=(await doc(page,'Typed')).pages.length;await page.evaluate(()=>{for(const b of [...document.querySelectorAll('#pageArea [role=button],#pageArea button')].filter(n=>/^Open page/.test(n.getAttribute('aria-label')||'')).slice(-1))b.click();});await page.waitForTimeout(900);await type(.2+n*.1,'words '+n);await page.waitForFunction(async n=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{return (await l.list()).find(d=>d.title==='Typed').pages.length>n;}finally{l.db.close();}},was,{timeout:6000});}
   assert.ok((await doc(page,'Typed')).pages.length>first);
   // Undo and Redo of typed words add no page of their own.
   const now=(await doc(page,'Typed')).pages.length;for(const b of ['undo','redo','undo','redo']){await page.locator('#'+b).click();await page.waitForTimeout(700);}const d=await doc(page,'Typed');assert.equal(d.pages.length,now);assert.ok(d.objects.some(o=>o.text==='words 1'));});
  await check('a full page sends the next picture to a page with room, where Undo takes it back',async()=>{
   await J.notebook(page,'Album');for(let i=0;i<4;i++){const was=(await doc(page,'Album')).objects.length;await paste('image/png',1200,1500);for(let k=0;k<40&&(await doc(page,'Album')).objects.length===was;k++)await page.waitForTimeout(150);await page.waitForTimeout(900);}
   const {objects}=await doc(page,'Album');assert.equal(objects.length,4);for(const a of objects)for(const b of objects)if(a!==b&&a.page===b.page)assert.ok(a.x+a.w<=b.x+.001||b.x+b.w<=a.x+.001||a.y+a.h<=b.y+.001||b.y+b.h<=a.y+.001,'one lies on another');
   const last=Math.max(...objects.map(o=>o.page));assert.ok(last>0);assert.match(await openPage(),RegExp('\\b'+(last+1)+'\\b'));await page.locator('#undo').click();await page.waitForTimeout(900);assert.equal((await doc(page,'Album')).objects.length,3);});
  await check('WebP and GIF pictures can be pasted',async()=>{
   await J.notebook(page,'Web pictures');for(const [n,t] of [[1,'image/webp'],[2,'image/gif']]){await paste(t,300,200);await page.waitForFunction(async n=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{return (await l.list()).find(d=>d.title==='Web pictures').objects.length===n;}finally{l.db.close();}},n,{timeout:8000});await page.waitForTimeout(500);}
   assert.deepEqual((await doc(page,'Web pictures')).objects.map(o=>o.mime),['image/png','image/png']);});
  await check('pages in Trash say which page they were',async()=>{
   await J.notebook(page,'Leaves');await lib(page,async l=>{const d=(await l.list()).find(x=>x.title==='Leaves');while((await l.get(d.id)).pages.length<4)await l.addPage(d.id,'ruled');const {pages}=await l.get(d.id);await l.trashPage(d.id,pages[1].id);await l.trashPage(d.id,pages[2].id);});
   await J.account(page);await page.locator('#trashOpen').click();const box=page.locator('dialog[open]');await box.waitFor();await page.waitForTimeout(500);const rows=(await box.innerText()).split('\n').filter(t=>/^Page/.test(t));assert.equal(rows.length,2);assert.equal(new Set(rows).size,2,rows.join());await page.keyboard.press('Escape');});
  await check('a search finds words with or without their accents',async()=>{
   await J.notebook(page,'Café plans');await type(.2,'a naïve idea');await J.library(page);for(const q of ['cafe','café','naive','naïve']){await page.locator('#search').fill(q);await page.waitForFunction(()=>/Café plans/.test((document.querySelector('#documents')?.innerText||'')+(document.querySelector('#insideResults')?.innerText||'')),null,{timeout:8000});}await page.locator('#search').fill('');});
  await check('the Tab key shows the way through the title and the search box; a click changes nothing',async()=>{
   await J.library(page);const ring=s=>page.locator(s).evaluate(n=>getComputedStyle(n).outlineStyle!=='none'&&parseFloat(getComputedStyle(n).outlineWidth)>=2);
   await page.locator('#search').click();assert.equal(await ring('.search'),false);await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');assert.equal(await page.evaluate(()=>document.activeElement.id),'search');assert.equal(await ring('.search'),true);
   await page.locator('#docName').focus();assert.equal(await ring('#docName'),true);await page.locator('#docName').click();assert.equal(await ring('#docName'),false);await page.keyboard.press('Escape');});
  await check('Left and Right move the caret in a summary',async()=>{
   await lib(page,async l=>{const d=await l.createNotebook('Minutes','ruled'),a={binding:null,lockTokens:[]},full=await l.createSection(d.id,{title:'Meeting',type:'meeting',afterPageId:d.pages.at(-1).id,replacePlaceholder:false},a),s=full.sections.find(x=>x.type==='meeting').id,ID='minutes-recording';
    await l.putSectionRecord(d.id,s,'meetingSessions',ID,{recordingId:ID,deviceKey:'x',state:'stopped',startedAt:1700000000000,elapsedMs:60000,engine:'native-aac',consent:true,mode:'in-person',sources:['microphone'],processing:{state:'complete',origin:'x'}},a);
    await l.putSectionRecord(d.id,s,'meetingSummary',ID,{recordingId:ID,schema:3,language:'en',generatedAt:1700000000000,keyPoints:[{text:'The hotel is booked'}],actions:[],questions:[]},a);});
   await page.reload();await page.waitForFunction(()=>Boolean(document.querySelector('#newNotebook')?.onclick));await page.waitForTimeout(1200);await J.open(page,'Minutes');const li=page.locator('.meeting-part[data-part=keyPoints] .meeting-list li').first();await li.click();await page.keyboard.press('End');
   const at=()=>page.evaluate(()=>getSelection().anchorOffset),top=()=>page.locator('#pageArea').evaluate(n=>Math.round(n.scrollTop)),was=[await at(),await top()];await page.keyboard.press('ArrowLeft');await page.keyboard.press('ArrowLeft');await page.waitForTimeout(400);assert.equal(await at(),was[0]-2);assert.equal(await top(),was[1]);await page.keyboard.press('ArrowRight');assert.equal(await at(),was[0]-1);});
  // A folder with a password, shut again by a restart.
  await lib(page,async l=>{const {makeLock}=await import('./src/folder-lock.js');await l.changeFolder(null,'create',{id:'safe',name:'Safe'});const d=await l.createNotebook('Secret plan','ruled');await l.setDocumentFolder(d.id,'safe',{binding:null,lockTokens:[]});await l.changeFolder(null,'lock',{id:'safe',lock:await makeLock('tide and moon')});});
  await start();
  await check('a notebook made while a locked folder is chosen is in sight, and is said to be in All notes',async()=>{
   await J.library(page);await folder('Safe').click();await page.locator('#folderDoor').waitFor();await page.locator('#newNotebook').click();await page.waitForFunction(()=>/Safe.*locked/.test(document.querySelector('#toast').textContent));await J.ready(page);const made=await lib(page,async l=>(await l.list()).sort((a,b)=>b.updatedAt-a.updatedAt)[0]);assert.ok(!made.folderId);
   await J.library(page);assert.ok(await page.locator('#documents .document',{hasText:made.title}).first().isVisible());});
  await check('dragging onto a locked folder says that it is locked, and moves nothing',async()=>{
   await J.library(page);await folder('All notes').click();const row=page.locator('#documents .document',{hasText:'Leaves'}).first(),a=await row.boundingBox(),b=await folder('Safe').boundingBox();await page.mouse.move(a.x+30,a.y+15);await page.mouse.down();await page.mouse.move(a.x+60,a.y+20,{steps:4});await page.mouse.move(b.x+30,b.y+12,{steps:10});await page.mouse.up();
   await page.waitForFunction(()=>/Safe.*locked/.test(document.querySelector('#toast').textContent),null,{timeout:4000});assert.equal((await doc(page,'Leaves')).folderId,null,await toast());});
  await check('a deleted folder with a password asks for it in Trash, and Restore brings both back',async()=>{
   await lib(page,async l=>{for(const d of await l.list())if(d.folderId==='safe')await l.trashDocument(d.id);await l.changeFolder(null,'delete',{id:'safe'});});await start();await J.account(page);await page.locator('#trashOpen').click();const box=page.locator('dialog[open]');await box.waitFor();await page.waitForTimeout(600);
   assert.ok(!/Secret plan/.test(await box.innerText()),'its name is not shown');const field=box.locator('input[type=password]').first();await field.fill('wrong');await field.press('Enter');await page.waitForTimeout(1200);assert.ok(!/Secret plan/.test(await box.innerText()));
   await field.fill('tide and moon');await field.press('Enter');const mine=page.locator('dialog[open] .storage-row',{hasText:'Secret plan'});await mine.waitFor();await mine.getByRole('button',{name:'Restore'}).click();await page.waitForTimeout(1200);assert.equal((await doc(page,'Secret plan')).trashed,false);
   await start();await J.library(page);await folder('Safe').click();await page.locator('#folderDoor').waitFor();assert.equal(await page.locator('#documents .document',{hasText:'Secret plan'}).count(),0,'after a restart it is locked again');});
  assert.deepEqual(errors,[]);assert.deepEqual(failed,[]);console.log('PASS the findings of 31 December');
 }finally{clearTimeout(watchdog);await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
