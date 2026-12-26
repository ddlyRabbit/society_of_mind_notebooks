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
 }catch(e){await page.screenshot({path:(process.env.SHOTS||'/tmp')+'/web-meetings-failed.png'}).catch(()=>{});console.error(errors);throw e;}finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
