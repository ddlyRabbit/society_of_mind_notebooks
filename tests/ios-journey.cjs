'use strict';
// node tests/ios-journey.cjs seed|update|kept|speech|install|handwriting|meeting|restart|reopen …
// The shared journey on the app that tests/ios-journey.sh built, in the booted Simulator.
const {execFileSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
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
   else if(step==='speech')await J.speechArrives(page);
   else if(step==='install')await J.installAI(page);
   else if(step==='local-ai-off')await J.localAIOff(page,async()=>{const home=sim('get_app_container',SIM,APP,'data'),kept=()=>execFileSync('find',[home,'-type','f','-size','+1000k'],{encoding:'utf8'});const left=kept();J.log('  on the device:',left.replaceAll(home,'').trim().replace(/\n/g,' '));assert.doesNotMatch(left,/gemma/i);assert.match(left,/whisper/i);});
   else if(step==='local-ai-on')await J.localAIOn(page);
   else if(step==='handwriting')await J.handwriting(page);
   else if(step==='meeting')await J.meeting(page,p=>p.locator('.meeting-bar input[type=file]').first().setInputFiles(process.env.AUDIO));
   else if(step==='drive-without-ai'){const drive='/tmp/shots/drive.json',Drive=require('./drive-stand-in.cjs');fs.copyFileSync(path.join(__dirname,'fixtures/web-meetings.json'),drive);const keep=await Drive.onPhone(page,drive);await J.connectDrive(page);await J.webMeetings(page);await J.driveWithoutAI(page,p=>p.locator('.meeting-bar input[type=file]').first().setInputFiles(process.env.AUDIO),keep);}
   else if(step==='reopen')await J.reopened(page);
   else throw Error('Unknown step '+step);
   assert.deepEqual(await page.evaluate(()=>globalThis.journeyErrors||[]),[]);
  }
 }catch(e){try{await picture(process.env.SHOTS+'/failed.png');fs.writeFileSync(process.env.SHOTS+'/log.txt',sim('spawn',SIM,'log','show','--last','3m','--style','compact','--predicate','eventMessage CONTAINS "co.societyofmind.notebooks" OR process == "App"').slice(-200000));}catch{}throw e;}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{/* another simulator must not answer for this one */try{sim('terminate',SIM,APP);}catch{}process.exit();});
