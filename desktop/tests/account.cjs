'use strict';
// node tests/account.cjs: the account button in the real app, signed out, signed in with a stand-in
// Google and a made-up person, and signed out again. PROFILE is a new folder; SHOTS takes the pictures.
const {_electron:electron}=require('playwright-core'),path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict'),J=require('../../tests/journey.cjs');
const profile=process.env.PROFILE,exe=process.env.SOM_DESKTOP_EXECUTABLE,FACE=fs.readFileSync(path.join(__dirname,'../../site-src/app/check/asha.png'));
(async()=>{
 fs.mkdirSync(profile,{recursive:true});fs.writeFileSync(path.join(profile,'google-client.json'),JSON.stringify({installed:{client_id:'stand-in-for-tests.apps.googleusercontent.com',client_secret:'stand-in-for-tests'}}));
 const args=['--som-private-test-profile='+profile],app=await electron.launch({chromiumSandbox:true,timeout:100000,args:exe?args:[path.resolve(__dirname,'..'),...args],...(exe?{executablePath:exe}:{})});let failed;
 try{
  const page=await app.firstWindow(),errors=[],sees=q=>page.locator(q).isVisible(),says=()=>page.locator('#accountButton').getAttribute('aria-label'),shot=n=>J.shot(page,n);page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(/content security policy/i.test(m.text()))errors.push(m.text());});
  await page.waitForSelector('#newNotebook',{state:'attached'});await J.firstStart(page);await J.notebook(page,'Moon notes');await J.notebook(page,'Reading list');
  assert.equal(await says(),'Account');for(const q of ['#storagePanel','#localAIPanel','#trashOpen','#languageOpen','#updatesOpen','#networkState'])assert.ok(!await sees(q),q);await shot('ubuntu-1-signed-out');J.log('PASS signed out: one plain button, nothing below the notebooks');
  await J.account(page);assert.ok(await page.getByRole('button',{name:'Google Drive'}).isVisible());for(const q of ['#localAIPanel','#trashOpen','#languageOpen','#tourOpen','#exportAll','#importObsidian','#accountOpen','#updatesOpen','#networkState'])assert.ok(await sees(q),q);assert.ok(!await sees('#documents'));await shot('ubuntu-2-signed-out-open');J.log('PASS it opens every option and the way to sign in');
  const drive=path.join(profile,'drive.json');await require('../../tests/drive-stand-in.cjs').onComputer(app,drive);
  await app.evaluate((_,face)=>{const cache=process.mainModule.require('node:module')._cache,{GoogleDrive}=Object.entries(cache).find(([k])=>/[\\/]google-drive\.cjs$/.test(k))[1].exports,P=GoogleDrive.prototype,ask=P.request,photo=P.googlePhoto;globalThis.photos=[];
   P.request=async a=>{const r=await ask(a);if(new URL(a.url).pathname==='/drive/v3/about'){const v=JSON.parse(r.data);Object.assign(v.user,{displayName:'Asha Rao',photoLink:'https://lh3.googleusercontent.com/a/ACg8ocInvented_person=s64'});r.data=JSON.stringify(v);}return r;};
   P.googlePhoto=function(a){this.fetcher=async(u,o)=>{globalThis.photos.push([String(u),Boolean(o.headers)]);return new Response(Buffer.from(face,'base64'),{headers:{'content-type':'image/png'}});};return photo.call(this,a);};},FACE.toString('base64'));
  await J.connectDrive(page,{empty:true});await page.locator('#accountView .account-face img').waitFor();assert.equal(await says(),'Account · Asha Rao');assert.deepEqual(await app.evaluate(()=>globalThis.photos),[['https://lh3.googleusercontent.com/a/ACg8ocInvented_person=s96-c',false]]);await page.waitForTimeout(5000);await shot('ubuntu-3-open');J.log('PASS signed in: the photo and the name');
  await J.library(page);assert.ok(await page.locator('#accountButton img').isVisible());await shot('ubuntu-4-closed');
  await page.emulateMedia({colorScheme:'dark'});await shot('ubuntu-5-closed-dark');await J.account(page);await shot('ubuntu-6-open-dark');await page.emulateMedia({colorScheme:'light'});
  // A narrow window: the drawer lies over the page.
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(420,760));await page.waitForTimeout(600);await J.account(page);assert.ok(await page.locator('#accountView').evaluate(e=>e.scrollWidth<=e.clientWidth&&e.getBoundingClientRect().right<=innerWidth));await shot('ubuntu-7-narrow');await page.locator('#accountClose').click();assert.ok(await sees('#documents'));J.log('PASS a narrow window');
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1250,850));await page.waitForTimeout(600);await J.account(page);await page.getByRole('button',{name:'Logout'}).click();await page.locator('#storagePanel').getByRole('button',{name:'Google Drive'}).waitFor();assert.equal(await says(),'Account');assert.equal(await page.evaluate(()=>localStorage.getItem('som-account-photo')),null);assert.equal(await page.locator('.account-face img').count(),0);J.log('PASS signing out removes the photo');
  assert.deepEqual(errors,[]);
 }catch(e){failed=e;const page=app.windows()[0];if(page)await J.shot(page,'ubuntu-failed');}
 finally{await app.evaluate(({app})=>{app.__closing=true;app.quit();}).catch(()=>{});await app.close().catch(()=>{});}
 if(failed)throw failed;
})().catch(e=>{console.error(e);process.exitCode=1;});
