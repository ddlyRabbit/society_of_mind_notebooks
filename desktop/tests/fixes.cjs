'use strict';
// node tests/fixes.cjs [part ...], with the installed app: what page tests cannot show, since it goes through the
// app itself: large photos, a voice note from a phone, an Obsidian vault, Google Drive before the terms
// are answered, and a computer that is shut down. VOICE names a voice note as a phone records it.
const {windowOfTheApp}=require('./in-app.cjs'),{onComputer}=require('../../tests/drive-stand-in.cjs'),J=require('../../tests/journey.cjs'),{execFileSync}=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const shots=process.env.SHOTS,wait=ms=>new Promise(r=>setTimeout(r,ms));
async function start(){
 const c=await windowOfTheApp([],{viewport:{width:1280,height:860}}),page=await c.newPage(),errors=[];page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
 await c.addInitScript(()=>{globalThis.notebooksQuiet=true;localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done');});await page.reload();await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);
 const ready=()=>page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');
 const read=()=>page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{return (await l.list()).map(d=>({title:d.title,objects:d.objects||[]}));}finally{l.db.close();}});
 const made=async()=>{if(!await page.locator('#newNotebook').isVisible())await page.locator('#libraryToggle').click();await page.locator('#newNotebook').click();await ready();await wait(400);await page.locator('[data-show=insert]').click().catch(()=>{});};
 return {...c,page,errors,ready,read,made,shot:n=>shots?page.screenshot({path:path.join(shots,'fixes-'+n+'.png')}):null,end:async()=>{assert.deepEqual(errors,[]);await c.close();}};
}
const parts={
 async photo(){
  const t=await start(),p=t.page;try{await t.made();
   const jpeg=Buffer.from(await p.evaluate(async()=>{const c=document.createElement('canvas');c.width=8160;c.height=6120;const x=c.getContext('2d');x.fillStyle='#2a7';x.fillRect(0,0,8160,6120);const u=new Uint8Array(await (await new Promise(r=>c.toBlob(r,'image/jpeg',.6))).arrayBuffer());let s='';for(let i=0;i<u.length;i+=30000)s+=String.fromCharCode(...u.subarray(i,i+30000));return btoa(s);}),'base64');
   const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.locator('#insertImage').click()]);await chooser.setFiles({name:'IMG_1.jpg',mimeType:'image/jpeg',buffer:jpeg});await p.locator('.object-selection').waitFor();
   const [d]=await t.read();assert.equal(d.objects[0].pixelWidth,2400);await t.shot('photo');J.log('PASS a 50 megapixel photo fits, made smaller');
  }finally{await t.end();}
 },
 async phoneVoice(){
  const t=await start(),p=t.page;try{
   await p.evaluate(async data=>{const {Library}=await import('./src/library.js'),{createAudioObject}=await import('./src/objects.js'),{sha256}=await import('./src/library.js'),l=await new Library().open(),bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0)),d=await l.createNotebook('From the phone');await l.addObject(d.id,d.pages[0].id,{...createAudioObject({bytes,assetHash:await sha256(bytes),mime:'audio/mp4',durationMs:40*60_000}),y:.3},{bytes});l.db.close();},fs.readFileSync(process.env.VOICE).toString('base64'));
   await p.reload();await t.ready();await wait(700);const [o]=(await t.read())[0].objects;assert.ok(o.longMs===40*60_000,JSON.stringify(o));
   if(!await p.locator('#insertText').isVisible())await p.locator('[data-show=insert]').click();await p.locator('#insertText').click();const at=await p.evaluate(o=>{const h=document.querySelector('#pageFrame').getBoundingClientRect();return [h.left+(o.x+o.w/2)*h.width,h.top+(o.y+o.h/2)*h.height];},o);await p.mouse.click(...at);
   await p.getByRole('button',{name:'Play',exact:true}).click();await p.waitForFunction(()=>{const a=document.querySelector('.voice-player audio');return a?.currentTime>.3&&a.duration>5;});await t.shot('phone-voice');J.log('PASS a long voice note from a phone plays here');
  }finally{await t.end();}
 },
 async obsidian(){
  const vault=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'vault-')),'My vault é');for(const [f,text] of [['Ideas.md','# Ideas\r\nA boat with a garden'],['Trips/Lisbon.md','- [ ] Tram 28\n- [x] Tickets'],['.obsidian/app.json','{}']]){fs.mkdirSync(path.dirname(path.join(vault,f)),{recursive:true});fs.writeFileSync(path.join(vault,f),text);}
  const t=await start(),p=t.page;try{
   await p.evaluate(()=>document.querySelector('#importObsidian').click());await p.locator('.vault-stage').waitFor();await t.shot('obsidian');
   const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.getByRole('button',{name:'Choose folder',exact:true}).click()]);await chooser.setFiles(vault);await p.waitForFunction(()=>/^Imported 2 notes/.test(document.querySelector('#importStatus').textContent));assert.deepEqual((await t.read()).map(d=>d.title).sort(),['Ideas','Lisbon']);J.log('PASS Obsidian: the sheet shows the way, and a folder of this computer arrives');
  }finally{await t.end();}
 },
 async terms(){
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'notebooks-terms-'));fs.writeFileSync(path.join(profile,'google-client.json'),JSON.stringify({installed:{client_id:'stand-in-for-tests.apps.googleusercontent.com',client_secret:'stand-in-for-tests'}}));
  const {_electron}=require('playwright-core'),app=await _electron.launch({executablePath:process.env.SOM_DESKTOP_EXECUTABLE,chromiumSandbox:true,timeout:100000,args:['--som-private-test-profile='+profile],env:{...process.env,SOM_TEST_MEMORY:'4000000000'}}),p=await app.firstWindow();p.setDefaultTimeout(20000);
  try{
   await onComputer(app,path.join(profile,'drive.json'));await J.firstStart(p);const read=()=>p.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{return (await l.list()).map(d=>d.title).sort();}finally{l.db.close();}}),was=await read(),boxes=p.locator('.agreement input'),kept=()=>app.evaluate(()=>globalThis.standInDrive.files.length);
   const nudge=async()=>{for(let i=0;i<4;i++){await p.evaluate(()=>{window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'));document.querySelector('#networkState').click();});await wait(700);}};
   await J.account(p);await p.locator('#storagePanel').getByRole('button',{name:'Google Drive'}).click();await boxes.first().waitFor();await nudge();assert.ok(await boxes.first().isVisible());assert.deepEqual(await read(),was);const early=await kept();
   await p.reload();await boxes.first().waitFor();await nudge();assert.deepEqual(await read(),was);assert.equal(await kept(),early);J.log('  in Drive before the answer: '+early+' files');
   assert.equal(await app.evaluate(()=>globalThis.standInDrive.files.filter(f=>/\.som$/.test(f.name)).length),0,'no notebook was sent');for(let i=0;i<2;i++)await boxes.nth(i).click();await p.locator('#storagePanel',{hasText:'Saved in Google Drive'}).waitFor({state:'attached'});await J.synced(p);assert.ok(await kept()>early);J.log('PASS nothing is synced until the terms are answered, also after a restart of the page');
  }finally{await app.evaluate(({app})=>{app.__closing=true;app.quit();}).catch(()=>{});await app.close().catch(()=>{});}
 },
 // Windows asks every window before it shuts down or restarts, and ends an app that takes long to answer.
 async shutdown(){
  if(process.platform!=='win32')return;const t=await start(),p=t.page;await t.made();await p.keyboard.type('Before the restart');await wait(1500);const hwnd=await t.app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].getNativeWindowHandle().readBigUInt64LE().toString()),pid=t.app.process().pid;
  const out=execFileSync('powershell.exe',['-NoProfile','-Command',`Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr h,uint m,IntPtr w,IntPtr l,uint f,uint t,out IntPtr r);';$r=[IntPtr]::Zero;$s=Get-Date;[void][W.U]::SendMessageTimeout([IntPtr]${hwnd},0x11,[IntPtr]::Zero,[IntPtr]::Zero,2,5000,[ref]$r);"$r $([int]((Get-Date)-$s).TotalMilliseconds)";[void][W.U]::SendMessageTimeout([IntPtr]${hwnd},0x16,[IntPtr]1,[IntPtr]::Zero,2,5000,[ref]$r)`],{encoding:'utf8',timeout:60000}).trim();
  const [yes,ms]=out.split(' ').map(Number);J.log('  the app answered '+yes+' in '+ms+' ms');assert.equal(yes,1,'it does not hold up a restart');assert.ok(ms<2000);
  for(let i=0;;i++){try{process.kill(pid,0);}catch{break;}if(i>=20){J.log('  still open 10 s after the end was announced; Windows would end it now');break;}await wait(500);}
  await t.close();J.log('PASS it answers at once when Windows shuts down');
 }
};
(async()=>{const only=process.argv.slice(2),failed=[];for(const [n,run] of Object.entries(parts))if(!only.length||only.includes(n))await run().catch(e=>{failed.push(n);console.error('FAIL '+n,e);});if(failed.length){console.error('Failed: '+failed.join(', '));process.exit(1);}process.exit(0);})();
