'use strict';
// node tests/sound-travels-ui.cjs. An hour is recorded on one device, and another one with the same Drive wants to hear
// it. The sound must be there soon, be counted while it comes, and never hold up the notes. Two real pages of the app;
// the account is tests/drive-stand-in.cjs, which answers as slowly as Google does.
const {chromium}=require(process.env.PLAYWRIGHT||'../desktop/node_modules/playwright-core'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const J=require('./journey.cjs'),{makeDrive}=require('./drive-stand-in.cjs'),web=path.resolve(__dirname,'../web'),TYPES={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.wasm':'application/wasm'},PIECES=240,LAG=Number(process.env.LAG||250);
const server=http.createServer((q,r)=>{const file=path.join(web,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!file.startsWith(web)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){r.writeHead(404).end();return;}r.writeHead(200,{'content-type':TYPES[path.extname(file)]||'application/octet-stream'}).end(fs.readFileSync(file));});
function pretend(){
 const secrets=new Map();globalThis.somDesktop={native:true,cloudConfigured:true,cloudProviders:['google']};
 globalThis.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'linux',Plugins:{CapacitorHttp:{request:a=>globalThis.askDrive(a)},WorkspaceNative:{googleAuthorize:async()=>({accessToken:'stand-in',grantedScopes:['https://www.googleapis.com/auth/drive.file']}),googleStatus:async()=>({signedIn:true}),googleDisconnect:async()=>({}),
  getSecret:async({key})=>({value:secrets.get(key)??null}),setSecret:async({key,value})=>{secrets.set(key,value);return {ok:true};},deleteSecret:async({key})=>{secrets.delete(key);return {ok:true};}}}};
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']}),drive=makeDrive([]),errors=[];
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 async function device(name,agreed){
  const page=await (await browser.newContext({viewport:{width:1360,height:900}})).newPage(),d={name,page,asked:0};page.on('pageerror',e=>errors.push(name+': '+e.message));page.setDefaultTimeout(30000);
  await page.exposeFunction('askDrive',async a=>{d.asked++;await wait(LAG);return drive.request(a);});await page.addInitScript(pretend);
  await page.goto('http://127.0.0.1:'+server.address().port+'/');await page.waitForSelector('#newNotebook',{state:'attached'});await J.firstStart(page);await J.connectDrive(page,{agreed,empty:!agreed});
  d.sync=async()=>{await page.evaluate(()=>document.querySelector('#networkState').click());await page.waitForFunction(()=>/^Synced/.test(document.querySelector('#networkState').textContent),null,{timeout:30000,polling:50});await wait(150);};return d;
 }
 const watchdog=setTimeout(()=>{console.error('Stuck',errors);process.exit(1);},170000);
 try{
  const phone=await device('phone',false),tablet=await device('tablet',true);
  // An hour that has just ended on the phone: 240 pieces in its own store, and their list in the notebook.
  await phone.page.evaluate(async PIECES=>{
   const {Library,sha256}=await import('./src/library.js'),{MeetingStorage}=await import('./src/meeting-storage.js'),{scopeHash}=await import('./src/meeting-model.js'),{pcmWav}=await import('./src/audio.js'),l=await new Library().open(),c={provider:'google',accountId:'person-1'},doc=await l.createBoundNotebook('Long meeting','ruled',c),made=await l.createSection(doc.id,{title:'Meeting',type:'meeting',afterPageId:doc.pages.at(-1).id,replacePlaceholder:false},{binding:c,lockTokens:[]}),s=made.sections.find(x=>x.type==='meeting'),a={binding:c,lockTokens:[]},scope=await scopeHash({docId:doc.id,sectionId:s.id,binding:c}),store=new MeetingStorage(),mine=localStorage.getItem('som-meeting-device')||(localStorage.setItem('som-meeting-device','phone-1'),'phone-1');
   const wav=pcmWav(Float32Array.from({length:1600},(_,i)=>Math.sin(i/9)*.2)),sum=await sha256(wav),rows=[];
   for(let i=0;i<PIECES;i++){const rec={recordingId:'hour',index:i,startMs:i*15000,durationMs:15000,mime:'audio/wav',size:wav.length,sha256:sum};await store.put(scope,'hour',rec,wav);rows.push({collection:'meetingChunks',id:'hour-'+String(i).padStart(4,'0'),value:rec,expected:null});}
   rows.push({collection:'meetingSessions',id:'hour',value:{recordingId:'hour',deviceKey:mine,state:'stopped',startedAt:Date.now()-3600000,elapsedMs:PIECES*15000,syncAudio:true,consent:true,mode:'in-person',sources:['microphone'],processing:{state:'complete',origin:mine}},expected:null});
   for(let i=0;i<rows.length;i+=60)await l.putSectionRecords(doc.id,s.id,rows.slice(i,i+60),a);l.db.close();
  },PIECES);
  const before=phone.asked,began=Date.now();await phone.sync();const synced=Date.now()-began;assert.ok(synced<15000,'the notes were there after '+synced+' ms, the sound still on its way');
  const inDrive=()=>JSON.stringify(drive.files||drive).split('wk1-').length;
  await tablet.sync();await J.open(tablet.page,'Long meeting');await tablet.page.locator('.meeting-bar').first().waitFor();const line=tablet.page.locator('.meeting-audio');
  const have=()=>tablet.page.evaluate(async()=>{const {MeetingStorage}=await import('./src/meeting-storage.js'),s=new MeetingStorage();return s.run(['chunks'],'readonly',t=>new Promise(ok=>{const r=t.objectStore('chunks').count();r.onsuccess=()=>ok(r.result);}));});
  let counted=new Set(),n=0;while((n=await have())<PIECES&&Date.now()-began<150000){if(await line.isVisible())counted.add(await line.innerText());await wait(400);}
  assert.equal(n,PIECES,'all of it arrived');const took=Date.now()-began;assert.ok([...counted].some(t=>/^Audio is on its way · \d+ of 240$/.test(t)),[...counted].join());await line.waitFor({state:'hidden'});
  const asked=phone.asked-before;assert.ok(asked<PIECES*2,'requests on the phone: '+asked);assert.ok(took<120000,'an hour of sound took '+took+' ms');
  await tablet.page.getByRole('button',{name:/Play/}).first().click();await tablet.page.waitForFunction(()=>{const a=document.querySelector('.meeting-recording audio');return a&&(a.currentTime>0||a.ended||a.duration>0);});
  assert.deepEqual(errors,[]);console.log('PASS an hour of sound reached the other device in '+Math.round(took/1000)+' s with '+asked+' + '+tablet.asked+' requests; the notes were there after '+(synced/1000).toFixed(1)+' s');
 }finally{clearTimeout(watchdog);await browser.close();server.close();}
})().catch(e=>{console.error(e.message);process.exit(1);});
