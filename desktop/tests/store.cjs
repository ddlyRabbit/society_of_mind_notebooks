'use strict';
// node tests/store.cjs on Windows, with the Store's package installed and, before it, the copy from
// the website with a notebook in it (tests/windows.cjs place). The app is started as Windows starts a
// Store app. No test tool can take part in that, so this looks through Chromium's own debugging door.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict'),J=require('../../tests/journey.cjs');
const shots=process.env.SHOTS,PORT=9333,NAME='SocietyofMind.SoMNotebooks',wait=ms=>new Promise(r=>setTimeout(r,ms));
const ps=code=>execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',code],{encoding:'utf8',timeout:90000,windowsHide:true}).trim();
const screen=n=>{try{ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing;$b=[Windows.Forms.Screen]::PrimaryScreen.Bounds;$i=New-Object Drawing.Bitmap $b.Width,$b.Height;[Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size);$i.Save('${path.join(shots,n+'.png')}')`);}catch{}};
const run=()=>{const p=JSON.parse(ps(`Get-AppxPackage ${NAME}|Select-Object PackageFamilyName,InstallLocation|ConvertTo-Json`)),exe=path.join(p.InstallLocation,'app','Notebooks.exe');
 ps(`Invoke-CommandInDesktopPackage -PackageFamilyName '${p.PackageFamilyName}' -AppId Notebooks -Command '${exe}' -Args '--remote-debugging-port=${PORT}'`);return p;};
const stop=()=>{try{ps(`Get-Process Notebooks -ErrorAction SilentlyContinue|Where-Object {$_.MainWindowHandle -ne 0}|ForEach-Object {[void]$_.CloseMainWindow()}`);}catch{}};
async function look(){for(let i=0;;i++)try{const b=await chromium.connectOverCDP('http://127.0.0.1:'+PORT),page=b.contexts()[0].pages().find(p=>p.url().startsWith('som-app://'));if(page){page.setDefaultTimeout(20000);await page.waitForSelector('#newNotebook',{state:'attached'});return {b,page};}throw Error('No page yet');}catch(e){if(i>40)throw e;await wait(1500);}}
(async()=>{
 fs.mkdirSync(shots,{recursive:true});let p=run(),{b,page}=await look();
 await page.locator('#documents').getByText('Kept on this computer').first().waitFor({state:'attached'});await wait(1500);screen('store-library');J.log('PASS the notes of the copy from the website are here');
 const update=await page.evaluate(()=>Capacitor.Plugins.DesktopUpdateNative.check());J.log('  updates say '+JSON.stringify(update));assert.equal(update.channel,'microsoft-store');
 await J.notebook(page,'Made in the Store’s copy');await J.speechArrives(page);
 // Its models are in the folder Windows deletes with the app, and not in the one of the other copy.
 const own=path.join(process.env.LOCALAPPDATA,'Packages',p.PackageFamilyName,'LocalCache','Local','Society of Mind','Notebooks','meeting-models-v1');J.log('  models: '+(fs.existsSync(own)?fs.readdirSync(own).join(' '):'not in '+own));assert.ok(fs.existsSync(own));
 await b.close().catch(()=>{});stop();await wait(6000);J.log('  still running after closing: '+ps(`(Get-Process Notebooks,som-desktop* -ErrorAction SilentlyContinue).Count`));
 run();({b,page}=await look());await page.locator('#documents').getByText('Made in the Store’s copy').first().waitFor({state:'attached'});await J.speechArrives(page,{minutes:2});screen('store-again');J.log('PASS closed and opened again');
 await b.close().catch(()=>{});stop();await wait(5000);
 ps(`Get-AppxPackage ${NAME}|Remove-AppxPackage`);assert.ok(!fs.existsSync(own));assert.ok(fs.existsSync(path.join(process.env.USERPROFILE,'.societyofmind','notebooks','IndexedDB')));J.log('PASS removing it takes the models and leaves the notes');process.exit(0);
})().catch(e=>{screen('store-stopped-here');console.error(e);process.exit(1);});
