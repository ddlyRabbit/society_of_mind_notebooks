'use strict';
// node tests/journey.cjs seed|kept|handwriting|meeting|offline … on the installed app.
// PROFILE keeps the notes between runs; AUDIO is the recording to import.
const {_electron:electron}=require('playwright-core'),path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
// A computer with less than 12 GB of memory, or a Mac with less than 8, records and transcribes, and says so.
const notes=(Number(process.env.SOM_TEST_MEMORY)||require('node:os').totalmem())>=(process.platform==='darwin'?8e9:12e9);
const J=require('../../tests/journey.cjs'),profile=process.env.PROFILE,steps=process.argv.slice(2),memo=path.join(profile,'journey-seed.json');
(async()=>{
 fs.mkdirSync(profile,{recursive:true});
 // The stand-in microphone reads its file inside the audio service, which macOS and Windows shut off from files.
 // DRIVE names a file with the contents of a stand-in Google Drive; no real account is used.
 const drive=process.env.DRIVE,emptyDrive=drive&&!fs.existsSync(drive);if(drive)fs.writeFileSync(path.join(profile,'google-client.json'),JSON.stringify({installed:{client_id:'stand-in-for-tests.apps.googleusercontent.com',client_secret:'stand-in-for-tests'}}));
 const exe=process.env.SOM_DESKTOP_EXECUTABLE,args=[`--som-private-test-profile=${profile}`,...(/record/.test(steps.join())?['--use-fake-device-for-media-stream',`--use-file-for-fake-audio-capture=${process.env.AUDIO}%noloop`,...(process.platform!=='linux'?['--disable-features=AudioServiceSandbox']:[])]:[]),...(process.env.SOM_DESKTOP_HEADLESS==='1'?['--ozone-platform=headless']:[])];
 const app=await electron.launch({chromiumSandbox:true,timeout:100000,args:exe?args:[path.resolve(__dirname,'..'),...args],...(exe?{executablePath:exe}:{})});
 let failed,keepDrive;try{
  const page=await app.firstWindow(),errors=[];page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));await page.waitForSelector('#newNotebook',{state:'attached'});
  for(const step of steps){
   J.log('—',step);
   if(step==='drive'||step==='drive-agreed'){keepDrive=await require('../../tests/drive-stand-in.cjs').onComputer(app,drive);await J.connectDrive(page,{agreed:step==='drive-agreed',empty:emptyDrive});}
   else if(step==='web-meetings')await J.webMeetings(page);
   // Words that change while someone has them open. The news is written beside the open page, as in tests/android-journey.cjs.
   else if(step==='edits-meet'){const E=require('../../tests/edits-meet.cjs'),name='Edits that meet',bad=[];await E.makeHere(page,name);
    // The card looks for news all the time instead of every other second, so that it does in the very moment something is saved.
    await page.addInitScript(()=>{const every=window.setInterval;window.setInterval=(f,ms,...x)=>every(f,ms===1800?4:ms,...x);});await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);await page.waitForTimeout(1500);await page.reload();await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);await J.open(page,name);await page.locator('.meeting-bar').first().waitFor();await page.waitForTimeout(1000);
    await E.editsMeet(page,name,async(what,test)=>{try{await test();J.log('PASS',what);}catch(e){bad.push(what);J.log('FAIL',what,String(e.message).split('\n').slice(0,6).join(' '));await J.shot(page,what.replace(/\W+/g,'-').slice(0,60));}},E.putHere(page,name));assert.deepEqual(bad,[]);}
   else if(step==='sync'){await J.synced(page);J.log('files in Drive',(await keepDrive()).length);}
   else if(step==='create-notes'){await J.createNotes(page);await keepDrive();}
   else if(step==='seed')fs.writeFileSync(memo,JSON.stringify(await J.seed(page)));
   else if(step==='first')await J.firstStart(page);
   else if(step==='kept')await J.kept(page,JSON.parse(fs.readFileSync(memo,'utf8')));
   else if(step==='speech')await J.speechArrives(page);
   // SOM_TEST_NEURAL=1: the Neural Engine is tried soon, and used if it hears the same words. A
   // test Mac has none, so Core ML answers on its processor; only the words count there.
   else if(step==='neural'){
    const file=path.join(profile,'meeting-models-v1','speech-chip-v1.json');let n;for(const from=Date.now();!n;){n=JSON.parse(fs.readFileSync(file,'utf8')).neural;if(!n){if(Date.now()-from>1500000)throw Error('The Neural Engine was never tried');await page.waitForTimeout(3000);}}
    J.log('  tried:',JSON.stringify(n));assert.equal(n.same,true);assert.equal(n.use,true);await page.reload();await J.speechArrives(page);J.log('PASS the Neural Engine’s model was made here and heard the same words');
   }
   else if(step==='meeting-neural'){
    let seen=false;const {execFileSync,spawn}=require('node:child_process'),win=process.platform==='win32',look=win?null:setInterval(()=>{try{seen=seen||/speech-metal.*encoder\.mlmodelc/.test(execFileSync('/bin/ps',['-axww','-o','args='],{encoding:'utf8'}));}catch{}},1000);
    const list=win&&spawn('powershell.exe',['-NoProfile','-Command',"while(1){(Get-CimInstance Win32_Process -Filter \"Name like 'som-desktop-speech%'\").CommandLine;Start-Sleep 1}"],{stdio:['ignore','pipe','ignore'],windowsHide:true});if(list)list.stdout.on('data',x=>{seen=seen||/meeting-models-v1\\neural"?\s*$/m.test(String(x));});
    try{await J.meeting(page,async page=>{await page.locator('.meeting-bar input[type=file]').first().setInputFiles(process.env.AUDIO);},{name:'Harbor cafe, Neural Engine',notes});}finally{clearInterval(look);if(list)list.kill();}assert.equal(seen,true);J.log('PASS transcribed that way');
   }
   else if(step==='local-ai-off')await J.localAIOff(page,async()=>{const left=fs.readdirSync(path.join(profile,'meeting-models-v1'));J.log('  on the disk:',left.join(' '));assert.ok(!left.some(f=>/gguf|trocr|handwriting|gemma|qwen/i.test(f)));assert.ok(left.some(f=>/whisper/.test(f)));});
   else if(step==='local-ai-on')await J.localAIOn(page);
   else if(step==='install')await J.installAI(page);
   else if(step==='handwriting-too-small'){assert.equal(notes,false);await J.handwritingElsewhere(page);}
   else if(step==='handwriting')await J.handwriting(page,{elsewhere:true});
   else if(step==='handwriting-again')await J.handwriting(page,{name:'Shop list, no internet'});
   else if(step==='meeting')await J.meeting(page,async page=>{await page.locator('.meeting-bar input[type=file]').first().setInputFiles(process.env.AUDIO);},{notes});
   // The same with the window minimised from a moment after the press until the notes are there. The computer must not fall asleep meanwhile.
   else if(step==='meeting-minimised'){const win=()=>app.evaluate(({BrowserWindow,powerSaveBlocker})=>{const w=BrowserWindow.getAllWindows()[0];let awake=false;for(let i=0;i<50;i++)awake=awake||powerSaveBlocker.isStarted(i);return {away:w.isMinimized(),awake};});
    await J.meeting(page,async page=>{await page.locator('.meeting-bar input[type=file]').first().setInputFiles(process.env.AUDIO);await page.waitForTimeout(3000);await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].minimize());await page.waitForTimeout(8000);
     assert.deepEqual(await win(),{away:true,awake:true});if(process.platform==='win32'){const asked=require('node:child_process').execFileSync('powercfg',['/requests'],{encoding:'utf8'});assert.match(asked,/Notebooks\.exe/);J.log('  Windows holds off sleep for',/[^\\\s]*Notebooks\.exe/.exec(asked)[0]);}
     const from=Date.now();for(let s;;){s=await J.meetingState(page,'Harbor cafe meetings');if(notes?s.summary:s.sessions.some(x=>x[1]==='complete'))break;if(s.sessions.some(x=>x[1]==='failed'))throw Error('Notes failed: '+JSON.stringify(s.sessions));if(Date.now()-from>55*60000)throw Error('Notes took too long');await page.waitForTimeout(2000);}
     await page.waitForTimeout(12000);assert.deepEqual(await win(),{away:true,awake:false});await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].restore());J.log('PASS made with the window minimised, in',Math.round((Date.now()-from)/1000),'s; the computer may sleep again');},{notes});}
   else if(step==='two-languages')await J.twoLanguages(page,async page=>{await page.locator('.meeting-bar input[type=file]').first().setInputFiles(process.env.AUDIO.replace(/\.wav$/,'-two-languages.wav'));},{notes});
   // The microphone hears the sound file, once from its start.
   // On a Mac the window can be put away while the recording goes on.
   else if(step==='record-hidden')await J.meeting(page,async page=>{
     const bar=page.locator('.meeting-bar').first(),shown=()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isVisible());await bar.getByRole('button',{name:/^● /}).first().click();await bar.locator('.meeting-live').waitFor();await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close());await page.waitForTimeout(1000*Number(process.env.SECONDS||48));assert.equal(await shown(),false);
     await app.evaluate(({app})=>{app.emit('activate');});await page.waitForTimeout(800);assert.equal(await shown(),true);await J.shot(page,step);await bar.getByRole('button',{name:'Stop'}).click();J.log('PASS recorded with the window put away');
    },{name:'Harbor cafe, window away',notes});
   else if(step==='record'||step==='record-again')await J.meeting(page,async page=>{
     const bar=page.locator('.meeting-bar').first();await bar.getByRole('button',{name:/^● /}).first().click();await bar.locator('.meeting-live').waitFor();J.log('  recording');await page.waitForTimeout(1000*Number(process.env.SECONDS||48));await J.shot(page,step);await bar.getByRole('button',{name:'Stop'}).click();
    },{name:step==='record'?'Harbor cafe, recorded':'Harbor cafe, recorded without internet',notes});
   // Gemma is in memory only while it works.
   else if(step==='at-rest'){
    if(process.platform!=='win32')throw Error('For Windows');const there=()=>require('node:child_process').execFileSync('tasklist.exe',['/fo','csv','/nh'],{encoding:'utf8',windowsHide:true}).split('\n').filter(l=>/som-desktop-text/i.test(l));
    let left;for(let i=0;i<20;i++){left=there();if(!left.length)break;await page.waitForTimeout(1500);}assert.deepEqual(left,[]);J.log('PASS Gemma has left the memory');
   }
   else if(step==='reopen'){
    // Only once the app is open, as for a person: nothing in it reloads the page in the first moments. A reload over the
    // debugging port at that point freezes or ends Electron, in the released versions as well.
    await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);await page.waitForTimeout(1500);await page.reload();await page.waitForSelector('#newNotebook',{state:'attached'});await J.reopened(page);}
   else throw Error('Unknown step '+step);
  }
  assert.deepEqual(errors,[]);
 }catch(e){failed=e;const page=app.windows()[0];if(page)await J.shot(page,'failed');}
 finally{await app.evaluate(({app})=>{app.__closing=true;app.quit();}).catch(()=>{});await app.close().catch(()=>{});}
 if(failed)throw failed;
})().catch(e=>{console.error(e);process.exitCode=1;});
