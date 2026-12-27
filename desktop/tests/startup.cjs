'use strict';
// node tests/startup.cjs: three bad days in the installed app, on a real screen (Xvfb, a window
// manager and xdotool): a damaged folder list, a page that no longer answers, and a start that fails.
// The questions are Ubuntu's own windows, so they are found and pressed there.
const {_electron:electron}=require('playwright-core'),{execFileSync,spawn}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict'),J=require('../../tests/journey.cjs');
const base=process.env.PROFILE,exe=process.env.SOM_DESKTOP_EXECUTABLE,shots=process.env.SHOTS,wait=ms=>new Promise(r=>setTimeout(r,ms));
const x=(...a)=>{try{return execFileSync('xdotool',a,{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();}catch{return '';}};
const picture=n=>{try{execFileSync('import',['-window','root',path.join(shots,n+'.png')]);}catch{/* a picture is only for looking */}};
async function until(what,fn,ms){const end=Date.now()+ms;for(;;){const v=await fn();if(v)return v;if(Date.now()>end)throw Error('Never happened: '+what);await wait(200);}}
const windowNamed=name=>x('search','--onlyvisible','--name',name).split('\n').filter(Boolean).pop();
const press=async(id,...keys)=>{x('windowactivate','--sync',id);await wait(400);for(const k of keys){x('key',k);await wait(250);}};
const alive=pid=>{try{return !/^State:\s+Z/m.test(fs.readFileSync('/proc/'+pid+'/status','utf8'));}catch{return false;}};
const open=async profile=>{const app=await electron.launch({chromiumSandbox:true,timeout:60000,args:['--som-private-test-profile='+profile],executablePath:exe}),page=await app.firstWindow();page.setDefaultTimeout(20000);await page.waitForSelector('#newNotebook',{state:'attached'});return {app,page,pid:app.process().pid};};
const quit=async app=>{await app.evaluate(({app})=>{app.__closing=true;app.quit();}).catch(()=>{});await app.close().catch(()=>{});};
const cases={
 async damaged(){
  const profile=path.join(base,'damaged'),dir=path.join(profile,'workspace-native');fs.mkdirSync(dir,{recursive:true});
  let {app,page}=await open(profile);await J.firstStart(page);await J.notebook(page,'Kept through the damage');await page.waitForTimeout(1500);await quit(app);
  fs.writeFileSync(path.join(dir,'folder-grants.json'),'{"half":');
  ({app,page}=await open(profile));try{await page.locator('#documents').getByText('Kept through the damage').first().waitFor({state:'attached'});const left=fs.readdirSync(dir).filter(n=>n.startsWith('folder-grants'));assert.equal(left.length,1);assert.match(left[0],/^folder-grants\.json\.damaged-/);assert.equal(fs.readFileSync(path.join(dir,left[0]),'utf8'),'{"half":');await J.shot(page,'startup-damaged-list');}finally{await quit(app);}
  J.log('PASS a damaged folder list: the app opens, the notes are there, the list is set aside');
 },
 async frozen(){
  const profile=path.join(base,'frozen'),{app,page,pid}=await open(profile);try{
   await J.firstStart(page);await J.notebook(page,'Before it froze');await page.waitForTimeout(1500);
   await app.evaluate(({dialog})=>{const ask=dialog.showMessageBox;globalThis.asked=[];dialog.showMessageBox=(w,o)=>{globalThis.asked.push(o.message);return ask.call(dialog,w,o);};});
   const close=()=>app.evaluate(({BrowserWindow})=>{BrowserWindow.getAllWindows()[0].close();}),asked=()=>app.evaluate(()=>globalThis.asked);
   void page.evaluate(()=>{for(;;);}).catch(()=>{});await wait(1000);
   // Pressing close again and again asks once.
   await close();await close();await close();const first=await until('the question',()=>windowNamed('^Close Notebooks'),15000);await wait(600);picture('startup-frozen-question');assert.deepEqual(await asked(),['Notebooks is not answering. Close anyway?']);
   await press(first,'Escape');await until('the question to go',()=>!windowNamed('^Close Notebooks'),5000);await wait(1500);assert.ok(alive(pid),'Keep open keeps it open');J.log('  asked once; Keep open kept it');
   await close();const second=await until('the question again',()=>windowNamed('^Close Notebooks'),15000);await press(second,'Tab','Return');
   if(await until('an answer',()=>!windowNamed('^Close Notebooks'),3000).then(()=>false,()=>true))await press(second,'Right','Return');
   const from=Date.now();await until('the app to end',()=>!alive(pid),30000);J.log('  gone after '+Math.round((Date.now()-from)/1000)+' s');
  }finally{if(alive(pid))process.kill(pid,'SIGKILL');}
  const again=await open(profile);try{await again.page.locator('#documents').getByText('Before it froze').first().waitFor({state:'attached'});}finally{await quit(again.app);}
  J.log('PASS a page that no longer answers: it can be closed, and opens again with its notes');
 },
 async failed(){
  const profile=path.join(base,'failed'),dir=path.join(profile,'workspace-native');fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'transfers'),'not a folder');
  const p=spawn(exe,['--som-private-test-profile='+profile],{stdio:'ignore'});try{
   const id=await until('a window that says so',()=>x('search','--onlyvisible','--pid',String(p.pid)).split('\n').filter(Boolean).pop(),30000);await wait(800);picture('startup-failed');J.log('  window: '+x('getwindowname',id));
   assert.ok(alive(p.pid));await press(id,'Return');await until('the app to end',()=>!alive(p.pid),30000);
  }finally{if(alive(p.pid))p.kill('SIGKILL');}
  // With the cause gone it starts as usual.
  fs.rmSync(path.join(dir,'transfers'));const {app}=await open(profile);await quit(app);
  J.log('PASS a start that fails says so, and ends');
 }
};
(async()=>{fs.mkdirSync(shots,{recursive:true});for(const c of process.argv.length>2?process.argv.slice(2):Object.keys(cases))await cases[c]();})().catch(e=>{picture('startup-stopped-here');console.error(e);process.exitCode=1;});
