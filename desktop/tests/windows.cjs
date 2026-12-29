'use strict';
// node tests/windows.cjs on Windows, with the installed app: where it keeps things, its window, a second
// start, and three bad days: a damaged folder list, a page that no longer answers, a start that fails.
const {_electron:electron}=require('playwright-core'),{execFileSync,spawn}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict'),J=require('../../tests/journey.cjs');
const exe=process.env.SOM_DESKTOP_EXECUTABLE,base=process.env.PROFILE,shots=process.env.SHOTS,store=process.env.STORE==='1',wait=ms=>new Promise(r=>setTimeout(r,ms));
const ps=code=>{try{return execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',code],{encoding:'utf8',timeout:60000,windowsHide:true,stdio:['ignore','pipe','pipe']}).trim();}catch(e){J.log('  PowerShell: '+String(e.stderr||e.message).trim().slice(0,200));return '';}};
// The whole screen, so with the window's own bar, the taskbar and any question of Windows.
const screen=n=>ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing;$b=[Windows.Forms.Screen]::PrimaryScreen.Bounds;$i=New-Object Drawing.Bitmap $b.Width,$b.Height;[Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size);$i.Save('${path.join(shots,n+'.png')}')`);
async function until(what,fn,ms=20000){const end=Date.now()+ms;for(;;){const v=await fn();if(v)return v;if(Date.now()>end)throw Error('Never happened: '+what);await wait(250);}}
const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
const open=async(profile,wantsPage=true)=>{const app=await electron.launch({chromiumSandbox:true,timeout:100000,args:profile?['--som-private-test-profile='+profile]:[],executablePath:exe}),page=await app.firstWindow();page.setDefaultTimeout(20000);if(wantsPage)await page.waitForSelector('#newNotebook',{state:'attached'});return {app,page,pid:app.process().pid};};
const quit=async app=>{await app.evaluate(({app})=>{app.__closing=true;app.quit();}).catch(()=>{});await app.close().catch(()=>{});};
const listed=(page,name)=>page.locator('#documents').getByText(name).first().waitFor({state:'attached'});
const cases={
 // As a person starts it, with no test folder.
 async place(){
  let {app,page}=await open();try{
   const at=await app.evaluate(({app})=>({data:app.getPath('userData'),version:app.getVersion(),store:process.windowsStore===true,arch:process.arch}));J.log('  '+JSON.stringify(at));assert.equal(at.store,store);
   assert.equal(at.arch,process.env.PROCESSOR_ARCHITECTURE==='ARM64'?'arm64':'x64','made for this processor');assert.equal(at.data,path.join(process.env.USERPROFILE,'.societyofmind','notebooks'));
   await J.firstStart(page);await J.notebook(page,'Kept on this computer');await wait(1500);screen('windows-library');
   const update=await page.evaluate(()=>Capacitor.Plugins.DesktopUpdateNative.check()).catch(e=>String(e));J.log('  updates say '+JSON.stringify(update));
   // A second start shows the window that is there.
   await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].minimize());await wait(800);const second=spawn(exe,[],{stdio:'ignore'}),gone=new Promise(r=>second.once('exit',()=>r(true)));assert.ok(await Promise.race([gone,wait(20000)]),'the second start ends');
   await until('the window comes back',()=>app.evaluate(({BrowserWindow})=>!BrowserWindow.getAllWindows()[0].isMinimized()));
  }finally{await quit(app);}
  ({app,page}=await open());try{await listed(page,'Kept on this computer');}finally{await quit(app);}
  if(!store){const menu=path.join(process.env.APPDATA,'Microsoft/Windows/Start Menu/Programs/Notebooks.lnk');assert.ok(fs.existsSync(menu),'in the Start menu');}
  J.log('PASS notes stay in the person’s own folder, one window, and it opens again');
 },
 async damaged(){
  const profile=path.join(base,'damaged'),dir=path.join(profile,'workspace-native');fs.mkdirSync(dir,{recursive:true});
  let {app,page}=await open(profile);await J.firstStart(page);await J.notebook(page,'Kept through the damage');await wait(1500);await quit(app);fs.writeFileSync(path.join(dir,'folder-grants.json'),'{"half":');
  ({app,page}=await open(profile));try{await listed(page,'Kept through the damage');const left=fs.readdirSync(dir).filter(n=>n.startsWith('folder-grants'));assert.equal(left.length,1);assert.match(left[0],/^folder-grants\.json\.damaged-/);}finally{await quit(app);}
  J.log('PASS a damaged folder list: the app opens, the notes are there, the list is set aside');
 },
 async frozen(){
  const profile=path.join(base,'frozen'),{app,page,pid}=await open(profile);try{
   await J.firstStart(page);await J.notebook(page,'Before it froze');await wait(1500);
   await app.evaluate(({dialog})=>{globalThis.asked=[];globalThis.say=0;dialog.showMessageBox=async(_w,o)=>{globalThis.asked.push(o.message);await new Promise(r=>setTimeout(r,500));return {response:globalThis.say};};});
   const close=()=>app.evaluate(({BrowserWindow})=>{BrowserWindow.getAllWindows()[0].close();}),asked=()=>app.evaluate(()=>globalThis.asked);
   void page.evaluate(()=>{for(;;);}).catch(()=>{});await wait(1000);await close();await close();await close();await until('the question',async()=>(await asked()).length);await wait(1500);assert.deepEqual(await asked(),['Notebooks is not answering. Close anyway?']);assert.ok(alive(pid));J.log('  asked once; Keep open kept it');
   await app.evaluate(()=>{globalThis.say=1;});await close();const from=Date.now();await until('the app to end',()=>!alive(pid),40000);J.log('  gone after '+Math.round((Date.now()-from)/1000)+' s');
  }finally{if(alive(pid))process.kill(pid);}
  const again=await open(profile);try{await listed(again.page,'Before it froze');}finally{await quit(again.app);}
  J.log('PASS a page that no longer answers: it can be closed, and opens again with its notes');
 },
 async failed(){
  const profile=path.join(base,'failed'),dir=path.join(profile,'workspace-native');fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'transfers'),'not a folder');
  const p=spawn(exe,['--som-private-test-profile='+profile],{stdio:'ignore'});try{
   await until('a window that says so',()=>{const t=ps(`(Get-Process -Id ${p.pid}).MainWindowTitle`);if(t)J.log('  window: '+t);return t;},60000);screen('windows-start-failed');assert.ok(alive(p.pid));
   ps(`$w=New-Object -ComObject WScript.Shell;[void]$w.AppActivate(${p.pid});Start-Sleep -Milliseconds 500;$w.SendKeys('{ENTER}')`);for(let i=0;i<5&&alive(p.pid);i++){await wait(1500);if(alive(p.pid))ps(`[void](Get-Process -Id ${p.pid}).CloseMainWindow()`);}await until('the app to end',()=>!alive(p.pid),30000);
  }finally{if(alive(p.pid))p.kill();}
  fs.rmSync(path.join(dir,'transfers'));const {app}=await open(profile);await quit(app);J.log('PASS a start that fails says so, and ends');
 }
};
// After another version was installed over it.
const again=async()=>{const {app,page}=await open();try{await listed(page,'Kept on this computer');}finally{await quit(app);}J.log('PASS the notes are there after an update');};
(async()=>{fs.mkdirSync(shots,{recursive:true});const failed=[];for(const c of process.argv.length>2?process.argv.slice(2):Object.keys(cases))try{await (c==='again'?again():cases[c]());}catch(e){screen('windows-stopped-at-'+c);console.error('FAIL',c,e);failed.push(c);}if(failed.length)throw Error('These failed: '+failed.join(', '));})().then(()=>process.exit(0),e=>{console.error(e.message);process.exit(1);});
