'use strict';
// node tests/notes-arrive-ui.cjs. A meeting is recorded and written up on one device while another
// one, connected to the same Drive, has the app open. The notes must show there by themselves,
// whatever the person is doing. Two real pages of the app; the account is tests/drive-stand-in.cjs.
const {chromium}=require('../desktop/node_modules/playwright-core'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const J=require('./journey.cjs'),{makeDrive}=require('./drive-stand-in.cjs'),web=path.resolve(process.env.WEB||path.join(__dirname,'../web')),TYPES={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.wasm':'application/wasm'};
const server=http.createServer((q,r)=>{const file=path.join(web,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!file.startsWith(web)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){r.writeHead(404).end();return;}r.writeHead(200,{'content-type':TYPES[path.extname(file)]||'application/octet-stream'}).end(fs.readFileSync(file));});
function pretend(){
 const secrets=new Map();globalThis.somDesktop={native:true,cloudConfigured:true,cloudProviders:['google']};
 globalThis.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'linux',Plugins:{CapacitorHttp:{request:a=>globalThis.askDrive(a)},WorkspaceNative:{googleAuthorize:async()=>({accessToken:'stand-in',grantedScopes:['https://www.googleapis.com/auth/drive.file']}),googleStatus:async()=>({signedIn:true}),googleDisconnect:async()=>({}),
  getSecret:async({key})=>({value:secrets.get(key)??null}),setSecret:async({key,value})=>{secrets.set(key,value);return {ok:true};},deleteSecret:async({key})=>{secrets.delete(key);return {ok:true};}}}};
}
/** Everything one meeting leaves behind: the recording, and the notes made from it. */
function meeting(word){
 const recordingId=crypto.randomUUID(),device=crypto.randomUUID(),session={recordingId,deviceKey:device,state:'stopped',startedAt:Date.now()-60000,elapsedMs:60000,syncAudio:true,engine:'native-aac',consent:true,mode:'in-person',sources:['microphone'],processing:{state:'running',pack:'native-thewhisper-turbo-q5_0',language:'auto',includeNotes:true,origin:device}},each=f=>Array.from({length:4},(_,i)=>f(i,recordingId+'-'+i));
 return {recording:[['meetingSessions',recordingId,session],...each((i,k)=>['meetingChunks',k,{recordingId,index:i,startMs:i*15000,durationMs:15000,mime:'audio/mp4',source:'microphone',size:9,sha256:'a'.repeat(64)}])],
  notes:[...each((i,k)=>['meetingText',k,{recordingId,index:i,startMs:i*15000,endMs:i*15000+9000,text:'Transcript '+word+' '+i,language:'en'}]),['meetingSummary',recordingId,{recordingId,schema:3,language:'en',generatedAt:Date.now(),keyPoints:[{text:'Summary '+word}],actions:[],questions:[]}],['meetingSessions',recordingId,{...session,processing:{...session.processing,state:'complete'}}]]};
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--no-sandbox']}),drive=makeDrive([]),errors=[],failed=[];
 async function device(name,agreed=false){
  const page=await (await browser.newContext({viewport:{width:1360,height:900}})).newPage(),d={name,page,hold:null};both[name]=page;page.on('pageerror',e=>errors.push(name+': '+e.message));page.setDefaultTimeout(20000);
  await page.exposeFunction('askDrive',async a=>{if(d.hold?.on)await d.hold.wait;const r=await drive.request(a);if(d.hold&&/alt=media/.test(a.url))d.hold.on=true;return r;});await page.addInitScript(pretend);
  await page.goto('http://127.0.0.1:'+server.address().port+'/');await page.waitForSelector('#newNotebook',{state:'attached'});J.log(name,'opened');await J.firstStart(page);await J.connectDrive(page,{agreed,empty:!agreed});
  /** Records saved the way the processing queue saves them, then sent. */
  d.put=async(title,rows)=>{await page.evaluate(async({title,rows})=>{const {Library}=await import('./src/library.js'),l=await new Library().open(),doc=(await l.list()).find(x=>x.title===title),s=doc.sections.find(x=>x.type==='meeting'),a={binding:await l.cacheState('binding:'+doc.id),lockTokens:[]};for(const r of rows)await l.putSectionRecord(doc.id,s.id,...r,a);},{title,rows});await d.sync();};
  d.make=async title=>{await page.evaluate(async title=>{const {Library}=await import('./src/library.js'),l=await new Library().open(),c={provider:'google',accountId:'person-1'},doc=await l.createBoundNotebook(title,'ruled',c);await l.createSection(doc.id,{title:'Meeting',type:'meeting',afterPageId:doc.pages.at(-1).id,replacePlaceholder:false},{binding:c,lockTokens:[]});},title);await d.sync();};
  d.ask=()=>page.evaluate(()=>document.querySelector('#networkState').click());d.sync=async()=>{await d.ask();await page.waitForFunction(()=>/^Synced/.test(document.querySelector('#networkState').textContent),null,{timeout:30000,polling:50});await page.waitForTimeout(150);};
  d.open=async title=>{await J.open(page,title);await page.locator('.meeting-bar').first().waitFor();await page.waitForTimeout(400);};
  d.shows=async(word,ms=5000)=>{const end=Date.now()+ms;for(;;){const t=await page.evaluate(()=>[...document.querySelectorAll('.meeting-body')].map(x=>x.textContent).join(' ')),got={summary:t.includes('Summary '+word),transcript:t.includes('Transcript '+word)};if(got.summary&&got.transcript||Date.now()>end)return got;await page.waitForTimeout(200);}};
  return d;
 }
 // A test that hangs says where, with a picture of both devices.
 let doing='signing in';const both={},watchdog=setTimeout(async()=>{console.error('Stuck while',doing,errors);for(const [n,p] of Object.entries(both))await p.screenshot({path:(process.env.SHOTS||'/tmp')+'/stuck-'+n+'.png',timeout:5000}).catch(()=>{});process.exit(1);},150000);
 const phone=await device('phone'),computer=await device('computer',true),all={summary:true,transcript:true},check=async(what,fn)=>{doing=what;try{await fn();J.log('PASS',what);}catch(e){failed.push(what);J.log('FAIL',what,String(e.message).split('\n').slice(0,6).join(' '));await computer.page.screenshot({path:(process.env.SHOTS||'/tmp')+'/'+what.replace(/\W+/g,'-')+'.png'}).catch(()=>{});}finally{computer.hold=null;}};
 /** The recording has already come over, and its notebook is open there. */
 const waiting=async(word,from=phone,to=computer)=>{const m=meeting(word);await from.make(word);await from.put(word,m.recording);await to.sync();await to.open(word);assert.deepEqual(await to.shows(word,0),{summary:false,transcript:false});return m;};
 const page=computer.page,box=page.locator('.text-box .text-lines'),openBox=async()=>{const tab=page.locator('.bar-tabs [data-show=insert]');if(await tab.isVisible())await tab.click();await page.locator('#insertText').click();const r=await page.locator('#inkCanvas').boundingBox();await page.mouse.click(r.x+r.width*.3,r.y+Math.min(r.height*.3,250));await box.waitFor();};
 try{
  await check('with the notebook open',async()=>{const m=await waiting('Alpha');await phone.put('Alpha',m.notes);await computer.sync();assert.deepEqual(await computer.shows('Alpha'),all);});
  await check('the other way round',async()=>{const m=await waiting('Bravo',computer,phone);await computer.put('Bravo',m.notes);await phone.sync();assert.deepEqual(await phone.shows('Bravo'),all);});
  await check('with the notebook closed',async()=>{const m=await waiting('Charlie');await computer.open('Alpha');await phone.put('Charlie',m.notes);await computer.sync();await computer.open('Charlie');assert.deepEqual(await computer.shows('Charlie'),all);});
  await check('while a text box is open, which stays as it is',async()=>{
   const m=await waiting('Delta');await openBox();await page.keyboard.type('My own');await page.waitForTimeout(1500);const before=(await box.boundingBox()).y;await phone.put('Delta',m.notes);await computer.sync();assert.deepEqual(await computer.shows('Delta'),all);
   await page.waitForTimeout(300);assert.ok(Math.abs((await box.boundingBox()).y-before)<4,'the line being typed stays in place');await page.keyboard.type(' words');assert.equal(await box.textContent(),'My own words');await page.keyboard.press('Escape');await box.waitFor({state:'detached'});
   await computer.sync();assert.deepEqual((await J.state(page,'Delta')).objects,['My own words']);assert.deepEqual(await computer.shows('Delta'),all);});
  await check('a text box closed without a word lets the page catch up',async()=>{
   await waiting('Echo');await openBox();await phone.page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open();await l.update((await l.list()).find(d=>d.title==='Echo').id,{title:'Echo renamed'});});await phone.sync();await computer.sync();await page.keyboard.press('Escape');await page.waitForFunction(()=>document.querySelector('#docName').value==='Echo renamed',null,{timeout:4000});});
  await check('while the transcript is being edited, as soon as that ends',async()=>{
   const m=await waiting('Foxtrot');await phone.put('Foxtrot',m.notes.slice(0,4));await computer.sync();await page.locator('.meeting-detail summary',{hasText:'Transcript'}).first().click();const line=page.locator('.meeting-line p').first();await line.click();await page.keyboard.press('End');await page.keyboard.type(' mine');
   await phone.put('Foxtrot',m.notes.slice(4));await computer.sync();await page.waitForTimeout(2500);assert.match(await line.textContent(),/ mine$/);assert.equal(await line.evaluate(x=>x===document.activeElement),true,'the line keeps the cursor');
   await page.evaluate(()=>document.activeElement.blur());assert.deepEqual(await computer.shows('Foxtrot'),all);assert.match(await page.locator('.meeting-line p').first().textContent(),/ mine$/);});
  await check('when something is saved here in the same moment',async()=>{
   const m=await waiting('Golf');await phone.put('Golf',m.notes);let go;computer.hold={on:false,wait:new Promise(r=>go=r)};await computer.ask();
   await page.waitForFunction(async()=>{const {Library}=await import('./src/library.js');return Object.keys((await (await new Library().open()).list()).find(d=>d.title==='Golf').sections.find(s=>s.type==='meeting').records.meetingSummary||{}).length>0;});
   await page.locator('.meeting-pad input').first().fill('Weekly');await page.waitForTimeout(1200);computer.hold.on=false;go();await computer.sync();assert.deepEqual(await computer.shows('Golf'),all);assert.equal(await page.locator('.meeting-pad input').first().inputValue(),'Weekly');});
  // Someone starts over on an installed app: everything in Trash, signed out, and the welcome is there at once.
  await check('starting over',async()=>{const {page}=computer;await page.keyboard.press('Escape');await J.library(page);for(let left=await page.locator('#documents .document').count();left;left--){await page.locator('#documents .document-row').getByRole('button',{name:/^Move .* to Trash$/}).first().click();await page.waitForFunction(n=>document.querySelectorAll('#documents .document').length===n,left-1);}
   assert.equal(await page.locator('dialog.hello').count(),0,'not while signed in');await computer.sync();await J.account(page);await page.getByRole('button',{name:'Logout',exact:true}).click();await J.firstStart(page,'personal');});
  assert.deepEqual(errors,[]);assert.deepEqual(failed,[]);console.log('PASS notes arrive');
 }finally{clearTimeout(watchdog);await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
