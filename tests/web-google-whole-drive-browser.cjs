// Actual standalone app entry point, no live OAuth, no Google account/files. See web-drive-fixture.cjs.
// The app no longer offers access to a whole Drive. However the site is configured, no one can
// choose it, only the limited permission is ever asked for, and a broader one is not accepted.
const assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require('playwright');
const F=require('./web-drive-fixture.cjs');
const WEB=path.resolve(__dirname,'../web');
(async()=>{
 const originals=await F.twoPages(WEB);
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',headless:true,args:['--no-sandbox']});
 try{
  const results=[];
  for(const profile of [{width:1100,height:800,dark:false,full:true},{width:390,height:844,dark:true,full:true},{width:390,height:844,dark:false,full:false}]){
   const t=await F.open(browser,{web:WEB,profile,google:{...F.config,wholeDriveEnabled:true,wholeDriveVerified:profile.full},originals}),{page}=t;await t.start();
   const panel=await t.storage(),go=panel.getByRole('button',{name:'Google Drive',exact:true}),only=async()=>{assert.equal(await page.getByText(/whole.drive/i).count(),0,'whole-drive access is not offered');};
   await go.waitFor();assert.equal(await panel.getByRole('button').count(),1);await only();assert.equal((await t.oauth()).length,0);assert.equal(t.requests.length,0);
   // Google answers with the permission for the whole Drive: refused, before anything is asked or sent with it.
   await page.waitForFunction(()=>window.google?.accounts?.oauth2);await page.evaluate(full=>{window.__fixtureScope=full;},F.FULL);await go.click();
   await page.locator('#toast',{hasText:'Google did not return exactly the limited Drive.file permission.'}).waitFor();await go.waitFor();assert.equal(t.requests.length,0);assert.equal(await panel.getByText('Saved in Google Drive').count(),0);await page.evaluate(()=>{delete window.__fixtureScope;});
   await t.connect('A');await only();let calls=await t.oauth();assert.equal(calls.length,2);
   await t.importPdf('A');assert.equal(t.drives.B.files.length,0);
   await t.logout();await t.connect('B');await only();assert.deepEqual(await t.documents(),[]);await t.importPdf('B');
   calls=await t.oauth();assert.equal(calls.length,3);assert.ok(calls.every(c=>c.scope===F.SCOPE&&c.prompt==='select_account'&&c.include===false),JSON.stringify(calls));
   assert.ok(!t.stored('B').some(f=>Buffer.from(f.data,'base64').equals(originals.A))&&!t.stored('A').some(f=>Buffer.from(f.data,'base64').equals(originals.B)));
   const proof=await t.kept();assert.deepEqual(proof.titles,['Private PDF A','Private PDF B']);assert.deepEqual(proof.bindings,{'Private PDF A':'user_A','Private PDF B':'user_B'});assert.ok(!F.SECRETS.test(proof.text));
   await page.reload();await page.waitForFunction(()=>Boolean(document.querySelector('#newNotebook')?.onclick));await (await t.storage()).getByRole('button',{name:'Google Drive',exact:true}).waitFor();await only();assert.deepEqual(await t.documents(),[]);assert.equal((await t.oauth()).length,0);
   assert.deepEqual([t.errors,t.unexpected],[[],[]]);results.push({profile:profile.width,verified:profile.full,wholeDriveOffered:false,broaderGrantRefused:true,accountIsolation:true,tokenPersistence:false,privateCopies:true,requests:t.requests.length});await t.context.close();
  }
  console.log(JSON.stringify({ok:true,results}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
