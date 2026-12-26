'use strict';
// node tests/ios-journey.cjs seed|update|kept|speech|install|handwriting|meeting|restart|reopen …
// The shared journey on the app that tests/ios-journey.sh built, in the booted Simulator.
const {execFileSync}=require('node:child_process'),fs=require('node:fs'),assert=require('node:assert/strict');
process.env.SHOTS??='/tmp/shots';const J=require('./journey.cjs'),{Page,files}=require('./ios-page.cjs'),APP='co.societyofmind.notebooks',MEMO='/tmp/journey-seed.json',BUILT='/tmp/notebooks-ios/Build/Products/Debug-iphonesimulator/App.app',SIM=process.env.SIM||'booted';
const sim=(...a)=>execFileSync('xcrun',['simctl',...a],{encoding:'utf8',timeout:180000}).trim(),sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 fs.mkdirSync(process.env.SHOTS,{recursive:true});const picture=async f=>{sim('io',SIM,'screenshot',f);};let page;
 const start=async()=>{try{sim('terminate',SIM,APP);}catch{}const ask=files('/tmp/notebooks-journey');sim('launch',SIM,APP);page=new Page(ask,picture);await page.waitForSelector('#newNotebook',{state:'attached',timeout:90000});await sleep(1500);
  await page.evaluate(()=>{globalThis.journeyErrors=[];addEventListener('error',e=>journeyErrors.push(e.message));addEventListener('unhandledrejection',e=>journeyErrors.push(String(e.reason?.message||e.reason)));});};
 try{await start();
  for(const step of process.argv.slice(2)){J.log('—',step);
   if(step==='seed')fs.writeFileSync(MEMO,JSON.stringify(await J.seed(page)));
   else if(step==='update'){sim('terminate',SIM,APP);sim('install',SIM,BUILT);await start();}
   else if(step==='kept')await J.kept(page,JSON.parse(fs.readFileSync(MEMO,'utf8')));
   else if(step==='restart')await start();
   else if(step==='install'){
    await page.evaluate(async()=>{const m=await import('./src/phone-gemma.js'),p=await m.probePhoneGemma();if(!p.available)throw Error('Gemma is not offered here: '+p.reason);const g=globalThis.journeyGemma={at:0};m.installPhoneGemma({progress:p=>{g.at=Math.floor(p.loaded/p.total*100);}}).then(r=>{g.done=r||true;},e=>{g.error=String(e?.message||e);});});
    const t=Date.now();for(let last=-1;;){const g=await page.evaluate(()=>globalThis.journeyGemma);if(g.at-last>=10){last=g.at;J.log('  Gemma 4 '+g.at+'%');}if(g.error)throw Error('Gemma: '+g.error);if(g.done){J.log('PASS Gemma 4 downloaded, checked and tried on both jobs',JSON.stringify(g.done),Math.round((Date.now()-t)/1000)+' s');break;}await sleep(2000);}
   }
   else if(step==='handwriting')await J.handwriting(page);
   else if(step==='meeting')await J.meeting(page,p=>p.locator('.meeting-bar input[type=file]').first().setInputFiles(process.env.AUDIO));
   else if(step==='reopen'){await J.open(page,'Harbor cafe meetings');assert.match(await page.locator('body').textContent(),/bank/i);J.log('PASS the meeting is still here');}
   else throw Error('Unknown step '+step);
   assert.deepEqual(await page.evaluate(()=>globalThis.journeyErrors||[]),[]);
  }
 }catch(e){try{await picture(process.env.SHOTS+'/failed.png');fs.writeFileSync(process.env.SHOTS+'/log.txt',sim('spawn',SIM,'log','show','--last','3m','--style','compact','--predicate','eventMessage CONTAINS "co.societyofmind.notebooks" OR process == "App"').slice(-200000));}catch{}throw e;}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{/* another simulator must not answer for this one */try{sim('terminate',SIM,APP);}catch{}process.exit();});
