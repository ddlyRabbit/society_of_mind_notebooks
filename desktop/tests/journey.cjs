'use strict';
// node tests/journey.cjs seed|kept|handwriting|meeting|offline … on the installed app.
// PROFILE keeps the notes between runs; AUDIO is the recording to import.
const {_electron:electron}=require('playwright-core'),path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const J=require('../../tests/journey.cjs'),profile=process.env.PROFILE,steps=process.argv.slice(2),memo=path.join(profile,'journey-seed.json');
(async()=>{
 fs.mkdirSync(profile,{recursive:true});fs.writeFileSync(path.join(profile,'microphone-allowed'),'1');/* the question before first use of the microphone is the system's own window */const exe=process.env.SOM_DESKTOP_EXECUTABLE,args=[`--som-private-test-profile=${profile}`,...(/record/.test(steps.join())?['--use-fake-device-for-media-stream',`--use-file-for-fake-audio-capture=${process.env.AUDIO}%noloop`]:[]),...(process.env.SOM_DESKTOP_HEADLESS==='1'?['--ozone-platform=headless']:[])];
 const app=await electron.launch({chromiumSandbox:true,timeout:100000,args:exe?args:[path.resolve(__dirname,'..'),...args],...(exe?{executablePath:exe}:{})});
 let failed;try{
  const page=await app.firstWindow(),errors=[];page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));await page.waitForSelector('#newNotebook',{state:'attached'});
  for(const step of steps){
   J.log('—',step);
   if(step==='seed')fs.writeFileSync(memo,JSON.stringify(await J.seed(page)));
   else if(step==='first')await J.firstStart(page);
   else if(step==='kept')await J.kept(page,JSON.parse(fs.readFileSync(memo,'utf8')));
   else if(step==='handwriting')await J.handwriting(page);
   else if(step==='handwriting-again')await J.handwriting(page,{name:'Shop list, no internet'});
   else if(step==='meeting')await J.meeting(page,async page=>{await page.locator('.meeting-bar input[type=file]').first().setInputFiles(process.env.AUDIO);});
   // The microphone hears the sound file, once from its start.
   else if(step==='record'||step==='record-again')await J.meeting(page,async page=>{
     const bar=page.locator('.meeting-bar').first();await bar.getByRole('button',{name:/^● /}).first().click();await bar.locator('.meeting-live').waitFor();J.log('  recording');await page.waitForTimeout(1000*Number(process.env.SECONDS||48));await J.shot(page,step);await bar.getByRole('button',{name:'Stop'}).click();
    },{name:step==='record'?'Harbor cafe, recorded':'Harbor cafe, recorded without internet'});
   else if(step==='reopen'){await page.reload();await page.waitForSelector('#newNotebook',{state:'attached'});await J.open(page,'Harbor cafe meetings');const s=await page.locator('.meeting-bar').first().waitFor().then(()=>page.locator('body').textContent());assert.match(s,/bank/i);J.log('PASS the meeting is still here');}
   else throw Error('Unknown step '+step);
  }
  assert.deepEqual(errors,[]);
 }catch(e){failed=e;const page=app.windows()[0];if(page)await J.shot(page,'failed');}
 finally{await app.evaluate(({app})=>{app.__closing=true;app.quit();}).catch(()=>{});await app.close().catch(()=>{});}
 if(failed)throw failed;
})().catch(e=>{console.error(e);process.exitCode=1;});
