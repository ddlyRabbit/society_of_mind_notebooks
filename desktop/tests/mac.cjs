'use strict';
// node tests/mac.cjs on a Mac, with the installed app: its window, menu bar, Dock, files from Finder, and quitting.
const {_electron:electron}=require('playwright-core'),{execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict'),J=require('../../tests/journey.cjs');
const exe=process.env.SOM_DESKTOP_EXECUTABLE,bundle=exe.replace(/\/Contents\/MacOS\/.*/,''),profile=process.env.PROFILE,shots=process.env.SHOTS,wait=ms=>new Promise(r=>setTimeout(r,ms));
const sh=(...a)=>{try{return execFileSync(a[0],a.slice(1),{encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']}).trim();}catch(e){J.log('  '+a[0]+': '+String(e.stderr||e.message).trim().slice(0,160));return null;}};
// The whole screen, so with the window's own buttons, the menu bar and the Dock.
const screen=n=>sh('/usr/sbin/screencapture','-x',path.join(shots,n+'.png'));
async function until(what,fn,ms=15000){const end=Date.now()+ms;for(;;){const v=await fn();if(v)return v;if(Date.now()>end)throw Error('Never happened: '+what);await wait(200);}}
const open=async()=>{const app=await electron.launch({chromiumSandbox:true,timeout:100000,args:['--som-private-test-profile='+profile],executablePath:exe}),page=await app.firstWindow();page.setDefaultTimeout(20000);page.on('pageerror',e=>{throw e;});await page.waitForSelector('#newNotebook',{state:'attached'});return {app,page};};
const win=(app,what)=>app.evaluate(({BrowserWindow},what)=>{const w=BrowserWindow.getAllWindows()[0];return what==='bounds'?w.getBounds():what==='full'?w.isFullScreen():w.isVisible();},what);
const menu=(app,...names)=>app.evaluate(({Menu},names)=>{let items=Menu.getApplicationMenu().items,it;for(const n of names){it=items.find(i=>i.label===n);if(!it)throw Error('No menu item '+n);items=it.submenu?.items||[];}if(!it.enabled)return 'off';it.click();return 'on';},names);
const titles=page=>page.evaluate(async()=>{const {Library}=await import('./src/library.js');return (await (await new Library().open()).list()).map(d=>d.title);});
(async()=>{
 fs.mkdirSync(shots,{recursive:true});fs.mkdirSync(profile,{recursive:true});let {app,page}=await open();
 J.log('  notes are kept in',await app.evaluate(({app})=>app.getPath('appData')+'/'+app.getName()),'version',await app.evaluate(({app})=>app.getVersion()));
 await J.firstStart(page);await wait(1200);screen('mac-library');
 const look=await page.evaluate(()=>({mac:document.documentElement.classList.contains('mac'),bold:document.querySelector('#textBold').title,room:getComputedStyle(document.querySelector('#library')).paddingTop}));assert.deepEqual(look,{mac:true,bold:'Bold (⌘B)',room:'42px'});J.log('PASS one surface with the window’s buttons in it');
 const before=(await titles(page)).length;assert.equal(await menu(app,'File','New Notebook'),'on');await until('a new notebook',async()=>(await titles(page)).length===before+1);await J.ready(page);
 assert.equal(await menu(app,'Tools','Marker'),'on');await until('the marker',()=>page.locator('#highlighter[aria-pressed=true]').count());
 assert.equal(await menu(app,'View','Hide Library'),'on');await until('no library',async()=>!await page.locator('#library.open').count());await wait(2500);screen('mac-library-hidden');await until('its other name',()=>app.evaluate(({Menu})=>Menu.getApplicationMenu().items.find(i=>i.label==='View').submenu.items.some(i=>i.label==='Show Library')));await menu(app,'View','Show Library');
 assert.equal(await menu(app,'Notebooks','Settings…'),'on');await page.locator('#accountView').waitFor();await wait(400);screen('mac-settings');await page.locator('#accountClose').click();J.log('PASS the menu bar works the app');
 // Really pressed, where this Mac lets a test press keys.
 const keys=sh('/usr/bin/osascript','-e','tell application "System Events" to keystroke "n" using command down');if(keys!==null){const made=await until('⌘N',async()=>(await titles(page)).length===before+2,8000).catch(()=>false);J.log(made?'PASS ⌘N from the keyboard':'  ⌘N did not reach the app on this test Mac');}
 // The red button puts the window away; the app, and what it does, goes on.
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close());await until('no window',async()=>!await win(app));await wait(1500);assert.equal(await page.evaluate(()=>1+1),2);assert.equal(await page.evaluate(()=>document.visibilityState),'visible');
 await app.evaluate(({app})=>{app.emit('activate');});await until('the window again',()=>win(app));J.log('PASS closed and opened again from the Dock');
 // A PDF from Finder.
 const pdf=path.join(profile,'Course outline.pdf');fs.copyFileSync(path.join(__dirname,'../../tests/fixtures/course-outline.pdf'),pdf);
 sh('/usr/bin/open','-a',bundle,pdf);let from='Finder';if(!await until('the PDF',async()=>(await titles(page)).includes('Course outline'),20000).catch(()=>false)){from='the app’s own event';await app.evaluate(({app},pdf)=>{app.emit('open-file',{preventDefault(){}},pdf);},pdf);await until('the PDF',async()=>(await titles(page)).includes('Course outline'));}
 await wait(1500);screen('mac-pdf');J.log('PASS a PDF opened through '+from);
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setFullScreen(true));await until('full screen',()=>page.evaluate(()=>document.documentElement.classList.contains('mac-full')));await wait(1200);assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('#library')).paddingTop),'14px');screen('mac-full-screen');
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setFullScreen(false));await until('a window',async()=>!await win(app,'full')&&page.evaluate(()=>!document.documentElement.classList.contains('mac-full')));J.log('PASS full screen');
 // Quit asks once while something is being recorded, and Keep open keeps it.
 await wait(1500);await app.evaluate(({dialog})=>{globalThis.asked=[];globalThis.say=0;dialog.showMessageBox=async(_w,o)=>{globalThis.asked.push(o.message);return {response:globalThis.say};};});await page.evaluate(()=>{globalThis.wasBusy=globalThis.notebooksBusy;globalThis.notebooksBusy=()=>true;});await wait(2500);
 await app.evaluate(({app})=>{app.quit();});await until('the question',()=>app.evaluate(()=>globalThis.asked.length===1));assert.match((await app.evaluate(()=>globalThis.asked))[0],/Quit anyway/);await wait(800);assert.equal(await win(app),true);
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close());await until('put away',async()=>!await win(app));await page.evaluate(()=>{globalThis.notebooksBusy=globalThis.wasBusy;});await app.evaluate(({app})=>{app.emit('activate');});await until('back',()=>win(app));J.log('PASS quitting asks while something is being recorded');
 const place={x:60,y:80,width:820,height:560};await app.evaluate(({BrowserWindow},b)=>BrowserWindow.getAllWindows()[0].setBounds(b),place);await wait(1200);const was=await win(app,'bounds');
 const gone=new Promise(r=>app.process().once('exit',r));await app.evaluate(({app})=>{app.quit();}).catch(()=>{});assert.ok(await Promise.race([gone.then(()=>true),wait(15000)]),'Quit ends it');J.log('PASS Quit ends the app');
 ({app,page}=await open());assert.deepEqual(await win(app,'bounds'),was);assert.ok((await titles(page)).includes('Course outline'));J.log('PASS the window is where it was, with its notes',JSON.stringify(was));
 await app.evaluate(({app})=>{app.__closing=true;app.quit();}).catch(()=>{});await app.close().catch(()=>{});
})().catch(e=>{screen('mac-stopped-here');console.error(e);process.exit(1);});
