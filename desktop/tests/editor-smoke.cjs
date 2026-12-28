'use strict';
const { _electron:electron }=require('playwright-core'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
async function main(){const profile=await fs.mkdtemp(path.join(os.tmpdir(),'som-desktop-editor-'));let app;
 try{
 const exe=process.env.SOM_DESKTOP_EXECUTABLE;const opts={chromiumSandbox:true,args:[`--som-private-test-profile=${profile}`],timeout:100000};
 if(process.env.SOM_DESKTOP_HEADLESS==='1')opts.args.push('--ozone-platform=headless');if(exe)opts.executablePath=exe;else opts.args.unshift(path.resolve(__dirname,'..'));
 app=await electron.launch(opts);const page=await app.firstWindow();const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.waitForSelector('#newNotebook',{state:'attached'});
 const proof=await page.evaluate(async()=>({origin:location.origin,secure:isSecureContext,platform:Capacitor.getPlatform(),node:typeof require,ipc:typeof ipcRenderer,cap:await Capacitor.Plugins.MeetingInferenceNative.probe(),q:await Capacitor.Plugins.MeetingInferenceNative.summaryCapability()}));
 assert(proof.secure);assert.equal(proof.node,'undefined');assert.equal(proof.ipc,'undefined');assert.equal(proof.origin,'som-app://notebooks');assert(['windows','linux'].includes(proof.platform));
 if(exe){assert.equal(proof.cap.runtimeCandidate,true);assert.equal(proof.cap.runtimeBuildVerified,true);assert.equal(proof.q.runtimeCandidate,true);assert.equal(proof.q.runtimeBuildVerified,true);assert.equal((await page.evaluate(()=>Capacitor.Plugins.MeetingInferenceNative.modelStatus({pack:'native-thewhisper-turbo-q5_0'}))).installed,false);}
 // A real first start: the welcome, one choice, and a library to work in. No tour on top of it.
 const hello=page.locator('dialog.hello');await hello.waitFor();await hello.getByRole('button',{name:'Get started'}).click();await hello.locator('[data-persona=founder]').click();await hello.waitFor({state:'detached'});await page.locator('#documents .document',{hasText:'Customer insights'}).waitFor();
 await page.locator('#newNotebook').click();await page.waitForFunction(()=>document.querySelector('#docName')?.value==='Untitled notebook');assert.equal(await page.locator('.tour').count(),0);
 await page.locator('#docName').fill('Private desktop smoke');await page.locator('#docName').press('Enter');
 const canvas=page.locator('#inkCanvas');await canvas.waitFor({state:'visible'});await page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');const b=await canvas.boundingBox();assert(b.width>10&&b.height>10);await page.mouse.move(b.x+b.width*.3,b.y+b.height*.3);await page.mouse.down();await page.mouse.move(b.x+b.width*.5,b.y+b.height*.5,{steps:8});await page.mouse.up();
 await page.waitForTimeout(300);await page.reload();const saved=page.locator('#documents .document',{hasText:'Private desktop smoke'}).first();await saved.waitFor({state:'attached'});await page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');if(!await saved.isVisible())await page.locator('#libraryToggle').click();await saved.click();
 // The line drawn before the reload is still on the page.
 await page.waitForFunction(()=>{const c=document.querySelector('#baseInkCanvas');return document.querySelector('#pageFrame')?.dataset.pageReady==='true'&&c?.width>0&&c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0);});assert.deepEqual(errors,[]);
 const denied=await page.evaluate(async()=>{try{await fetch('https://example.com');return false;}catch{return true;}});assert(denied);
 // BrowserWindow owned by local app, public web pages not admitted.
 const runtime=await app.evaluate(({BrowserWindow})=>({prefs:BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences(),sandboxDisabled:process.argv.includes('--no-sandbox')}));assert.equal(runtime.sandboxDisabled,false);const prefs=runtime.prefs;assert.equal(prefs.nodeIntegration,false);assert.equal(prefs.contextIsolation,true);assert.equal(prefs.sandbox,true);assert.equal(prefs.webSecurity,true);
 console.log(JSON.stringify({ACTUAL_DESKTOP_EDITOR:true,platform:proof.platform,privateProfile:true,localPersistence:true,networkDenied:true,secureRenderer:true,modelCandidate:proof.cap.runtimeCandidate,modelInstalled:false}));
 }finally{if(app)await app.evaluate(({app})=>{app.__closing=true;app.quit();}).catch(()=>{});if(app)await app.close().catch(()=>{});await fs.rm(profile,{recursive:true,force:true,maxRetries:3});}}
main().catch(e=>{console.error(e);process.exitCode=1;});
