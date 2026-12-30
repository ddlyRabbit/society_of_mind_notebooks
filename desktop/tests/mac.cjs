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
const menu=(app,label)=>app.evaluate(({Menu},label)=>{const it=Menu.getApplicationMenu().items[0].submenu.items.find(i=>i.label===label);if(!it)throw Error('No menu item '+label);if(!it.enabled)return 'off';it.click();return 'on';},label);
// Real keys, where this Mac lets a test press them.
const key=(k,mods='command')=>sh('/usr/bin/osascript','-e','tell application "System Events" to '+(/^\d{2,}$/.test(k)?'key code '+k:'keystroke "'+k+'"')+' using {'+mods.split('+').map(m=>m+' down').join(', ')+'}');
const titles=page=>page.evaluate(async()=>{const {Library}=await import('./src/library.js');return (await (await new Library().open()).list()).map(d=>d.title);});
(async()=>{
 fs.mkdirSync(shots,{recursive:true});fs.mkdirSync(profile,{recursive:true});let {app,page}=await open();
 J.log('  notes are kept in',await app.evaluate(({app})=>app.getPath('appData')+'/'+app.getName()),'version',await app.evaluate(({app})=>app.getVersion()));
 await J.firstStart(page);await wait(1200);screen('mac-library');
 const look=await page.evaluate(()=>({mac:document.documentElement.classList.contains('mac'),bold:document.querySelector('#textBold').title,room:getComputedStyle(document.querySelector('#library')).paddingTop}));assert.deepEqual(look,{mac:true,bold:'Bold (⌘B)',room:'42px'});J.log('PASS one surface with the window’s buttons in it');
 const before=(await titles(page)).length;assert.equal(await menu(app,'New Notebook'),'on');await until('a new notebook',async()=>(await titles(page)).length===before+1);await J.ready(page);
 await page.locator('#libraryToggle').click();await until('no library',async()=>!await page.locator('#library.open').count());await wait(2500);screen('mac-library-hidden');await page.locator('#libraryToggle').click();
 assert.equal(await menu(app,'Settings…'),'on');await page.locator('#accountView').waitFor();await wait(400);screen('mac-settings');await page.locator('#accountClose').click();
 // One menu is seen, and every shortcut of the ones that are not works from the keyboard.
 const shown=sh('/usr/bin/osascript','-e','tell application "System Events" to tell (first process whose frontmost is true) to get name of every menu bar item of menu bar 1');J.log('  in the menu bar:',shown);if(shown!==null)assert.equal(shown,'Apple, Notebooks');
 const pressed=key('n');assert.ok(pressed!==null||!process.env.CI,'this Mac does not let the test press keys');
 if(pressed!==null){
  // Each key is tried, so that one run tells about all of them.
  const silent=[],press=async(what,k,mods,seen)=>{key(k,mods);try{await until(what,seen,8000);J.log('  '+what);return true;}catch{silent.push(what);J.log('  NOT '+what,await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];return JSON.stringify({focused:w.isFocused(),visible:w.isVisible(),full:w.isFullScreen()});}));return false;}};
  await until('⌘N',async()=>(await titles(page)).length===before+2);await J.ready(page);const on=id=>()=>page.locator(id+'[aria-pressed=true]').count();
  await press('⌘3, the marker','3','command',on('#highlighter'));await press('⌘1, the pen','1','command',on('#pen'));
  await press('⌃⌘S, no library','s','control+command',async()=>!await page.locator('#library.open').count());await press('⌃⌘S, the library','s','control+command',()=>page.locator('#library.open').count());
  await press('⇧⌘F','f','command+shift',()=>page.evaluate(()=>document.activeElement?.id==='search'));const typed=()=>page.locator('#search').inputValue();
  await page.locator('#search').fill('harbor');key('a');await wait(300);key('c');await wait(300);await press('⌘A and ⌘X','x','command',async()=>await typed()==='');await press('⌘V','v','command',async()=>await typed()==='harbor');await press('⌘C and ⌘V','v','command',async()=>await typed()==='harborharbor');await press('⌘Z','z','command',async()=>await typed()!=='harborharbor');await page.locator('#search').fill('');
  if(await press('⌃⌘F, full screen','f','control+command',()=>win(app,'full'))){await wait(1500);await press('⌃⌘F, a window','f','control+command',async()=>!await win(app,'full'));await wait(1500);}
  // Find is a bar above the page, not a dialog.
  await press('⌘F, the find bar','f','command',()=>page.locator('#findBar:not([hidden]) input').count());key('f');await wait(700);assert.equal(await page.locator('#findBar:not([hidden])').count(),1,'⌘F again keeps it open');await page.keyboard.press('Escape');await until('no find bar',async()=>!await page.locator('#findBar:not([hidden])').count());
  await press('⌘M, into the Dock','m','command',()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isMinimized()));await app.evaluate(({app})=>{app.emit('activate');});await until('out of the Dock',()=>win(app));await wait(1200);
  await press('⌘W puts the window away','w','command',async()=>!await win(app));await app.evaluate(({app})=>{app.emit('activate');});await until('the window again',()=>win(app));await wait(800);
  await press('⌘3 after the window came back','3','command',on('#highlighter'));
  // The pencil has no button on a Mac, so no key picks it up unseen.
  key('2');await wait(600);assert.equal(await page.locator('#highlighter[aria-pressed=true]').count(),1,'⌘2 changes nothing');
  assert.deepEqual(silent,[],'these keys do nothing');
  J.log('PASS one menu, and ⌘N ⌘1 ⌘3 ⌃⌘S ⇧⌘F ⌘A ⌘C ⌘X ⌘V ⌘Z ⌘M ⌘W ⌃⌘F ⌘F from the keyboard');
 }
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
 const gone=new Promise(r=>app.process().once('exit',r));if(key('q')===null)await app.evaluate(({app})=>{app.quit();}).catch(()=>{});assert.ok(await Promise.race([gone.then(()=>true),wait(15000)]),'Quit ends it');J.log('PASS Quit ends the app');
 ({app,page}=await open());assert.deepEqual(await win(app,'bounds'),was);assert.ok((await titles(page)).includes('Course outline'));J.log('PASS the window is where it was, with its notes',JSON.stringify(was));
 await app.evaluate(({app})=>{app.__closing=true;app.quit();}).catch(()=>{});await app.close().catch(()=>{});
})().catch(e=>{screen('mac-stopped-here');console.error(e);process.exit(1);});
