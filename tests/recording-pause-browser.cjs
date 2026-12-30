'use strict';
// The timer stands still during a pause, with a real recorder: node tests/recording-pause-browser.cjs [web|online|old|desktop].
// Several pauses, one of them right before Stop. The time on the card, the saved length and the pieces of sound must agree.
// CHROMIUM names the browser and PLAYWRIGHT the package, when it is not beside the tests. "desktop" runs the desktop app of
// this folder, or the one SOM_DESKTOP_EXECUTABLE names, with PROFILE as its new folder.
const {chromium,_electron}=require(process.env.PLAYWRIGHT||'playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../web'),types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/json','.wasm':'application/wasm'},media=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream'];
const server=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!f.startsWith(root)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
const secs=t=>{const p=t.trim().split(':').map(Number);assert.ok(p.length>1&&p.every(Number.isFinite),'a time: '+t);return p.reduce((n,x)=>n*60+x,0);};
// The recording as it is saved in the notebook.
const saved=page=>page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{const s=(await l.list()).flatMap(d=>d.sections||[]).find(s=>s.type==='meeting');return {sessions:Object.values(s.records.meetingSessions||{}),pieces:Object.values(s.records.meetingChunks||{}).sort((a,b)=>a.startMs-b.startMs||a.index-b.index)};}finally{l.db.close();}});
async function begin(page){
 await page.locator('#addMeeting').waitFor({state:'attached'});await page.evaluate(()=>document.querySelector('#addMeeting').click());const bar=page.locator('.meeting-bar').first();await bar.waitFor();return bar;
}
async function pauses(page,bar,name,record='● Record'){
 const press=async n=>{const b=bar.getByRole('button',{name:n,exact:true});await b.waitFor();await b.click();},timer=async()=>secs(await bar.locator('.meeting-timer').innerText()),inner=()=>page.evaluate(async()=>(await import('./src/meeting-capture.js')).activeCapture().capture.status());
 await press(record);await bar.locator('.meeting-live').waitFor();let heard=0,seen=[];
 for(const [say,rest] of [[4,6],[17,4],[2,3]]){
  if(heard){await press('Resume');await bar.getByRole('button',{name:'Pause',exact:true}).waitFor();}
  await page.waitForTimeout(say*1000);heard+=say;await press('Pause');await bar.getByRole('button',{name:'Resume',exact:true}).waitFor();await page.waitForTimeout(600);
  const at=await timer(),exact=(await inner()).elapsedMs;await page.waitForTimeout(rest*1000);const later=await timer(),now=(await inner()).elapsedMs;seen.push([at,later]);
  if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,'pause-'+name+'-'+seen.length+'.png')});
  console.log(`info ${name}: ${heard} s recorded, timer ${at} s at the pause and ${later} s after ${rest} more seconds`);
  assert.equal(later,at,name+': the timer went on during a pause');assert.equal(now,exact);assert.ok(Math.abs(at-heard)<=2,name+': '+at+' s for '+heard+' s of recording');
  const top=page.locator('#recordingIndicator');if(await top.isVisible())assert.equal(secs((/[\d:]+\d/.exec(await top.innerText())||[''])[0]),at,name+': the time at the top is the same');
 }
 await press('Stop');for(let i=0;i<60&&(await saved(page)).sessions[0].state!=='stopped';i++)await page.waitForTimeout(250);await page.waitForTimeout(800);
 const {sessions:[s],pieces}=await saved(page);assert.equal(s.state,'stopped');console.log(`info ${name}: saved ${s.elapsedMs} ms, pieces ${pieces.map(p=>(p.source||'')+' '+p.startMs+'+'+p.durationMs).join(', ')}`);
 assert.ok(Math.abs(s.elapsedMs/1000-seen.at(-1)[1])<1.1,name+': the saved length is what the timer showed');
 for(const source of new Set(pieces.map(p=>p.source))){const row=pieces.filter(p=>p.source===source);assert.ok(row.length>=4);
  row.slice(1).forEach((p,i)=>{const gap=p.startMs-row[i].startMs-row[i].durationMs;assert.ok(gap>-200&&gap<400,`${name}: ${gap} ms between pieces`);});assert.ok(Math.abs(row.at(-1).startMs+row.at(-1).durationMs-s.elapsedMs)<400,name+': the sound ends with the recording');}
 console.log('PASS '+name+': the timer stands still through three pauses, and the saved length and the sound agree with it');
}
const parts={
 web:async browser=>{const t=await open(browser);await pauses(t.page,await begin(t.page),'web');await t.end();},
 online:async browser=>{
  // The meeting that is shared: a picture nobody records, and a tone.
  const t=await open(browser,()=>{navigator.mediaDevices.getDisplayMedia=async()=>{const c=document.createElement('canvas');c.getContext('2d').fillRect(0,0,9,9);const x=new AudioContext(),o=x.createOscillator(),d=x.createMediaStreamDestination();o.connect(d);o.start();void x.resume();return new MediaStream([...c.captureStream(5).getVideoTracks(),...d.stream.getAudioTracks()]);};});
  await pauses(t.page,await begin(t.page),'online','Record online meeting');const starts=s=>saved(t.page).then(x=>x.pieces.filter(p=>p.source===s).map(p=>p.startMs)),[a,b]=[await starts('microphone'),await starts('remote')];assert.equal(a.length,b.length);a.forEach((at,i)=>assert.ok(Math.abs(at-b[i])<150,'both sources stay together: '+a+' and '+b));await t.end();
 },
 // A recording from before: a minute of pause is inside its times. It keeps them, and plays without the silence as it did.
 old:async browser=>{
  const t=await open(browser);await begin(t.page);await t.page.evaluate(async()=>{
   const {Library,sha256}=await import('./src/library.js'),{MeetingStorage}=await import('./src/meeting-storage.js'),{scopeHash}=await import('./src/meeting-model.js'),{pcmWav}=await import('./src/audio.js'),l=await new Library().open(),d=(await l.list()).find(d=>d.sections?.some(s=>s.type==='meeting')),s=d.sections.find(s=>s.type==='meeting'),a={binding:null,lockTokens:[]},store=new MeetingStorage(),scope=await scopeHash({...a,binding:l.bindingOf?.(d)??null,docId:d.id,sectionId:s.id}),wav=pcmWav(Float32Array.from({length:160000},(_,i)=>Math.sin(i/9)*.2)),sum=await sha256(wav),id=crypto.randomUUID();
   for(const [index,startMs] of [[0,0],[1,70000]]){const rec={recordingId:id,index,startMs,durationMs:10000,mime:'audio/wav',size:wav.length,sha256:sum};await store.put(scope,id,rec,wav);await l.putSectionRecord(d.id,s.id,'meetingChunks',id+'-'+String(index).padStart(4,'0'),rec,a);}
   await l.putSectionRecord(d.id,s.id,'meetingSessions',id,{recordingId:id,deviceKey:localStorage.getItem('som-meeting-device'),state:'stopped',startedAt:Date.now()-90000,elapsedMs:80000,consent:true,mode:'in-person',sources:['microphone'],processing:{state:'complete'}},a);await l.putSectionRecord(d.id,s.id,'meetingText',id+'-0001-0',{recordingId:id,chunkIndex:1,startMs:71000,endMs:74000,text:'Said after the pause.',speaker:'Unknown speaker'},a);l.db.close();});
  await t.page.reload();await t.page.locator('.meeting-bar').first().waitFor();await t.page.waitForTimeout(1200);const text=await t.page.locator('.meeting-workspace').innerText();assert.match(text,/1:20/,'its length stays: '+text);
  await t.page.getByRole('button',{name:/^(▶ )?Play$/}).first().click();await t.page.waitForFunction(()=>Number(document.querySelector('.meeting-player input')?.value)>.3);assert.equal(await t.page.locator('.meeting-player input').getAttribute('max'),'20.0');assert.equal((await saved(t.page)).sessions[0].elapsedMs,80000);await t.end();console.log('PASS a recording from before keeps its times and plays');
 },
 desktop:async()=>{
  const J=require('./journey.cjs'),profile=process.env.PROFILE,exe=process.env.SOM_DESKTOP_EXECUTABLE;assert.ok(profile,'PROFILE');fs.mkdirSync(profile,{recursive:true});const args=['--som-private-test-profile='+profile,...media],app=await _electron.launch({chromiumSandbox:true,timeout:100000,args:exe?args:[path.resolve(__dirname,'../desktop'),...args],...(exe?{executablePath:exe}:{})});
  try{const page=await app.firstWindow(),errors=[];page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));await page.waitForSelector('#newNotebook',{state:'attached'});await J.firstStart(page);await J.notebook(page,'Team meeting');await pauses(page,await begin(page),'desktop');assert.deepEqual(errors,[]);}catch(e){/* it asks before it closes on a recording */app.process().kill('SIGKILL');throw e;}await app.close();
 }
};
async function open(browser,before=()=>{}){
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1280,height:900},permissions:['microphone']});await context.addInitScript(()=>{globalThis.notebooksQuiet=true;localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done');});await context.addInitScript(before);
 const page=await context.newPage(),errors=[];page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port+'/');await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);if(!await page.locator('#newNotebook').isVisible())await page.locator('#libraryToggle').click();await page.locator('#newNotebook').click();await page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await page.waitForTimeout(400);
 return {page,end:async()=>{assert.deepEqual(errors,[]);await context.close();}};
}
(async()=>{
 const want=process.argv.slice(2),names=want.length?want:['web','online','old'];await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=names.some(n=>n!=='desktop')?await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),args:['--no-sandbox','--autoplay-policy=no-user-gesture-required',...media]}):null;
 try{const failed=[];await Promise.all(names.map(n=>parts[n](browser).catch(e=>failed.push(n+': '+e.message))));if(failed.length)throw Error(failed.join('\n'));}finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
