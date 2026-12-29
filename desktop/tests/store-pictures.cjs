'use strict';
// node tests/store-pictures.cjs: the pictures for the Microsoft Store, from the installed app with the
// website's sample notes. AUDIO is a recording that the app itself turns into a transcript and notes.
const {_electron:electron}=require('playwright-core'),fs=require('node:fs'),path=require('node:path');
process.env.OUT=process.env.SHOTS;const L=require('../../site-src/capture/lib.cjs'),J=require('../../tests/journey.cjs');
(async()=>{
 const profile=process.env.PROFILE;fs.mkdirSync(profile,{recursive:true});
 const app=await electron.launch({executablePath:process.env.SOM_DESKTOP_EXECUTABLE,timeout:100000,chromiumSandbox:true,args:['--som-private-test-profile='+profile,'--force-device-scale-factor=1.5']}),page=await app.firstWindow();page.setDefaultTimeout(30000);
 try{
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].maximize());await page.waitForSelector('#newNotebook',{state:'attached'});await L.prime(page);await J.firstStart(page);await L.seed(page);await page.reload();await page.waitForSelector('#documents .document',{state:'attached'});L.log('window',await page.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio]));
  await page.emulateMedia({colorScheme:'light'});
  await L.openDoc(page,'Backyard telescope');await L.drawer(page,true);await L.shot(page,'1-notebook');await L.drawer(page,false);await L.scroll(page,360);await L.shot(page,'2-handwriting');
  await L.openDoc(page,'Observing the Moon');await L.drawer(page,false);await L.sleep(1500);await L.shot(page,'3-pdf');
  // At 150%, as here, a page that just fits brings no sideways scrollbar.
  const bar=await page.locator('#pageArea').evaluate(n=>n.offsetHeight-n.clientHeight);if(bar>2)throw Error('A sideways scrollbar, '+bar);
  await page.emulateMedia({colorScheme:'dark'});await L.openDoc(page,'Backyard telescope');await L.drawer(page,false);await L.scroll(page,0);await L.shot(page,'6-dark');await page.emulateMedia({colorScheme:'light'});
  if(process.env.AUDIO){
   await J.speechArrives(page);await J.meeting(page,async page=>{await page.locator('.meeting-bar input[type=file]').first().setInputFiles(process.env.AUDIO);},{name:'Harbor cafe meetings'});await page.locator('.meeting-bar').first().evaluate(n=>n.scrollIntoView({block:'start'}));await L.sleep(3000);await L.shot(page,'4-meeting');
   await J.account(page);await L.sleep(800);await L.shot(page,'5-local-ai');
  }
 }catch(e){await page.screenshot({path:path.join(process.env.SHOTS,'stopped-here.png')}).catch(()=>{});throw e;}
 finally{await app.evaluate(({app})=>{app.__closing=true;app.quit();}).catch(()=>{});await app.close().catch(()=>{});}
})().then(()=>process.exit(0),e=>{console.error(e);process.exit(1);});
