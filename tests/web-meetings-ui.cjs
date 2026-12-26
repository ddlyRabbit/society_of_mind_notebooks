'use strict';
// node tests/web-meetings-ui.cjs. A meeting recorded in the web app reaches an installed app
// through Drive and is transcribed there by itself. The page, the Drive code and the sound
// are real; the account is tests/drive-stand-in.cjs and the transcription model is made up.
const {chromium}=require('../desktop/node_modules/playwright-core'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const J=require('./journey.cjs'),{makeDrive}=require('./drive-stand-in.cjs'),web=path.join(__dirname,'../web'),TYPES={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.wasm':'application/wasm'};
const server=http.createServer((q,r)=>{const file=path.join(web,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!file.startsWith(web)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){r.writeHead(404).end();return;}r.writeHead(200,{'content-type':TYPES[path.extname(file)]||'application/octet-stream'}).end(fs.readFileSync(file));});
function pretend({make,files}){
 const drive=globalThis.standInDrive=(0,eval)('('+make+')')(files),PACK='native-thewhisper-turbo-q5_0',VAD='2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987',ok={installed:true,verified:true,vadVerified:true,runtimeVerified:true,backend:'native-cpu',modelId:PACK,vadVersion:'6.2.0',vadModelSHA256:VAD},secrets=new Map(),heard=globalThis.heard=[];
 const inference={probe:async()=>({speechAvailable:true,packs:[PACK],runtimeCandidate:true,runtimeBuildVerified:true,runtime:'desktop-native-cpu',vadVersion:'6.2.0',vadModelSHA256:VAD}),modelStatus:async()=>ok,installModel:async()=>ok,cancel:async()=>({}),releaseEngine:async()=>({}),addListener:async()=>({remove:async()=>{}}),
  summaryCapability:async()=>({compiled:false}),
  transcribePCM:async({pcmBase64})=>{const raw=Uint8Array.from(atob(pcmBase64),c=>c.charCodeAt(0)),x=new Float32Array(raw.buffer),seconds=x.length/16000,rms=Math.sqrt(x.reduce((n,v)=>n+v*v,0)/x.length);heard.push({seconds,rms});
   return {...ok,silence:false,qualityAvailable:true,languageCode:'en',languageConfidence:.99,meanTokenPosterior:.9,noSpeechProbability:.01,tokenCount:9,vadProbabilities:[],segments:[{start:0,end:Math.min(1,seconds),text:'Telescope, astronomy club, principal and chocolate, part '+heard.length+'.'}]};}};
 globalThis.somDesktop={native:true,cloudConfigured:true,cloudProviders:['google'],handwriting:'trocr'};
 globalThis.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'linux',Plugins:{MeetingInferenceNative:inference,CapacitorHttp:{request:drive.request},WorkspaceNative:{googleAuthorize:async()=>({accessToken:'stand-in',grantedScopes:['https://www.googleapis.com/auth/drive.file']}),googleStatus:async()=>({signedIn:true}),googleDisconnect:async()=>({}),
  getSecret:async({key})=>({value:secrets.get(key)??null}),setSecret:async({key,value})=>{secrets.set(key,value);return {ok:true};},deleteSecret:async({key})=>{secrets.delete(key);return {ok:true};}}}};
}
// One bar for the whole meeting. The pieces are what Chrome really wrote, with no length inside.
async function playback(page){
 const at=()=>page.evaluate(()=>{const i=document.querySelector('.meeting-player input');return i?{v:Number(i.value),max:Number(i.max),on:document.querySelector('.meeting-play').getAttribute('aria-label')==='Pause',text:document.querySelector('.meeting-player-time').textContent}:null;}),until=(f,arg)=>page.waitForFunction(f,arg,{timeout:15000}),seek=s=>page.locator('.meeting-player input').evaluate((i,s)=>{i.value=String(s);i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));},s),past=s=>until(s=>Number(document.querySelector('.meeting-player input').value)>s,s),press=()=>page.locator('.meeting-play').click(),redraw=()=>page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open(),d=(await l.list()).find(d=>d.title==='Meeting from Firefox'),s=d.sections.find(s=>s.type==='meeting');dispatchEvent(new CustomEvent('som-meeting-processing',{detail:{docId:d.id,sectionId:s.id,stage:''}}));document.querySelector('.meeting-recording').dataset.old='1';});
 const pieces=await page.evaluate(async()=>{const {Library}=await import('./src/library.js'),{CHUNKS}=await import('./src/meeting-model.js'),l=await new Library().open(),d=(await l.list()).find(d=>d.title==='Meeting from Firefox'),r=d.sections.find(s=>s.type==='meeting').records;return Object.values(r[CHUNKS]).sort((a,b)=>a.startMs-b.startMs).map(c=>({at:c.startMs/1000,long:c.durationMs/1000}));}),total=pieces.reduce((n,c)=>n+c.long,0);assert.ok(pieces.length>2);
 await page.getByRole('button',{name:'▶ Play'}).click();await past(.3);let x=await at();assert.ok(Math.abs(x.max-total)<.2&&x.v<total/4&&x.on,'the bar starts at the start and covers the meeting: '+JSON.stringify(x)+' of '+total);
 await seek(pieces[0].long-1);await past(pieces[0].long+.5);assert.ok((await at()).on,'runs on from one piece to the next');
 // An update arrives while it plays: the sound goes on, with one player.
 await redraw();await page.waitForTimeout(900);assert.equal(await page.locator('.meeting-player').count(),1);assert.ok((await at()).on,'plays on through an update');
 await seek(total*.7);await past(total*.7+.3);x=await at();assert.ok(x.v<total*.7+5&&x.on,'starts anywhere '+JSON.stringify(x));
 await press();x=await at();await page.waitForTimeout(700);assert.ok(!(await at()).on&&Math.abs((await at()).v-x.v)<.3,'pauses');
 // Updates redraw the meeting; a paused player stays where it was put.
 await redraw();
 await until(()=>document.querySelector('.meeting-recording')&&!document.querySelector('.meeting-recording').dataset.old);let y=await at();assert.ok(y&&Math.abs(y.v-x.v)<.3,'kept after a redraw '+JSON.stringify(y));assert.equal(await page.locator('.meeting-player').count(),1);assert.ok(!await page.getByRole('button',{name:'▶ Play'}).isVisible());
 await press();await seek(total-1);await until(()=>document.querySelector('.meeting-play').getAttribute('aria-label')==='Play');x=await at();assert.ok(x.v>=x.max-.15,'stops at the end '+JSON.stringify(x));
 await press();await until(()=>{const v=Number(document.querySelector('.meeting-player input').value);return v>0&&v<3;});await press();
 // A time in the transcript starts there.
 await page.evaluate(()=>{for(const d of document.querySelectorAll('.meeting-detail'))d.open=true;});const line=page.locator('.meeting-time').last(),said=await line.textContent();await line.click();await until(()=>document.querySelector('.meeting-play').getAttribute('aria-label')==='Pause');await page.waitForTimeout(600);// Times in the text are the meeting's; the bar counts the sound, which has small gaps.
 const when=said.split(':').reduce((n,p)=>n*60+Number(p),0),part=pieces.findIndex(c=>c.at+c.long>when),want=pieces.slice(0,part).reduce((n,c)=>n+c.long,0)+Math.max(0,when-pieces[part].at);x=await at();assert.ok(Math.abs(x.v-want)<3,'starts at the time that was pressed: '+said+' '+JSON.stringify(x));await press();
 console.log('PASS one playback bar',x.text);
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--no-sandbox']}),page=await (await browser.newContext({viewport:{width:1360,height:900}})).newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(20000);await page.addInitScript(pretend,{make:makeDrive.toString(),files:JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/web-meetings.json'),'utf8'))});
 try{
  await page.goto('http://127.0.0.1:'+server.address().port+'/');await page.waitForSelector('#newNotebook',{state:'attached'});await J.firstStart(page);
  await J.connectDrive(page);await J.webMeetings(page,{minutes:1});
  const heard=await page.evaluate(()=>globalThis.heard),total=heard.reduce((n,h)=>n+h.seconds,0);console.log('heard',heard.map(h=>h.seconds.toFixed(1)+' s '+h.rms.toFixed(3)).join(', '));
  assert.ok(total>120,'the whole sound of both meetings is decoded');assert.ok(heard.every(h=>h.rms>.005),'every piece holds sound');assert.deepEqual(errors,[]);
  // It is done once, and the transcript goes back to Drive for the other devices.
  const n=heard.length;await J.synced(page);await page.waitForTimeout(3000);assert.equal(await page.evaluate(()=>globalThis.heard.length),n,'nothing is transcribed twice');console.log('PASS web meetings');
  await playback(page);assert.deepEqual(errors,[]);
 }catch(e){await page.screenshot({path:(process.env.SHOTS||'/tmp')+'/web-meetings-failed.png'}).catch(()=>{});console.error(errors);throw e;}finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
