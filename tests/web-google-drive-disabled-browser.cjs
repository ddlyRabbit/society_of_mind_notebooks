// Actual standalone app entry point, no live OAuth, no Google account/files. See web-drive-fixture.cjs.
// Notebooks and folders stay with the account they were made in, and a sign-in is not kept. The
// web app has no Meeting AI: a meeting is recorded, its sound goes to that account, and nothing
// is downloaded, transcribed or sent anywhere else.
const assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require('playwright');
const F=require('./web-drive-fixture.cjs');
const WEB=path.resolve(process.argv[2]||'.','web');
(async()=>{
 const originals=await F.twoPages(WEB);
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',headless:true,args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 try{
  const results=[];
  for(const profile of [{width:1100,height:800,dark:false,configured:true},{width:390,height:844,dark:true,configured:true},{width:390,height:844,dark:false,configured:false}]){
   const t=await F.open(browser,{web:WEB,profile,google:profile.configured?F.config:null,originals}),{page}=t;await t.start();
   const panel=await t.storage();assert.equal((await t.oauth()).length,0);assert.equal(t.requests.length,0,'nothing is asked of Google by itself');
   if(!profile.configured){
    await panel.getByText('Saved on this device',{exact:true}).waitFor();assert.equal(await panel.getByRole('button').count(),0,'no sign-in is offered');assert.equal(t.count.sdk,0);assert.deepEqual([t.errors,t.unexpected],[[],[]]);
    console.log('PASS unconfigured: no sign-in, no Google script, no request');results.push({profile:profile.width,configured:false,sdkLoads:0,requests:0});await t.context.close();continue;
   }
   await t.connect('A');assert.equal(t.count.sdk,1);assert.ok((await t.oauth()).every(x=>x.scope===F.SCOPE&&x.prompt==='select_account'&&x.include===false));
   await t.importPdf('A');assert.equal(await page.evaluate(async()=>{const {Library}=await import('/src/library.js'),l=await new Library().open();try{return (await l.list())[0].pages.length;}finally{l.db.close();}}),2);
   // A folder and what is filed in it sync to A, and to nobody else.
   await t.library();await page.locator('.folder-new').click();const name=page.locator('#folderHead input');await name.fill('A synced folder');await name.press('Enter');
   const folder=page.locator('#folderColumn .folder-row',{hasText:'A synced folder'});await folder.waitFor();await page.locator('#folderColumn .folder-row',{hasText:'All notes'}).click();
   await page.locator('#documents .document',{hasText:'Private PDF A'}).click({button:'right'});await page.getByRole('menuitem',{name:'A synced folder'}).click();await folder.filter({hasText:'1'}).waitFor();
   await F.until(()=>t.paths('A').some(p=>p.startsWith('n/folders/')),()=>'the folder is in A: '+t.paths('A').join(', '));assert.equal(t.drives.B.files.length,0,'No writes to B before separate authorization');
   const mine=['Private PDF A'];
   if(profile.width===1100){
    // A meeting in the web app: no model is offered and nothing is recorded until someone presses Record.
    await folder.click();await page.locator('#newNotebook').click();await F.opened(page,'Untitled notebook');await page.locator('#docName').fill('Client notes');await page.locator('#docName').press('Enter');mine.push('Client notes');
    await page.locator('.bar-tabs [data-show=insert]').click();await page.locator('#addMeeting').click();const bar=page.locator('.meeting-bar').first(),record=bar.getByRole('button',{name:'● Record',exact:true});await record.waitFor();
    await bar.locator('.meeting-notice').waitFor();assert.equal(await page.getByRole('button',{name:/Download|Transcribe|Create notes|Update summary|Try now/}).count(),0,'no Meeting AI on the web');
    await page.waitForTimeout(1500);assert.ok(!t.paths('A').some(p=>p.startsWith('r/')),'no sound before a recording');
    await record.click();await bar.getByText('● Recording',{exact:true}).waitFor();await page.waitForTimeout(1800);await bar.getByRole('button',{name:'Stop',exact:true}).click();await page.getByRole('button',{name:/Play/}).first().waitFor();
    await F.until(()=>t.paths('A').some(p=>p.startsWith('r/')&&p.endsWith('.bin')),()=>'the sound is in A: '+t.paths('A').join(', '));assert.equal(t.drives.B.files.length,0);
    assert.equal(await page.getByRole('button',{name:/Download|Transcribe|Create notes|Update summary|Try now/}).count(),0,'and none after it');
   }
   await t.logout();
   await t.connect('B');assert.deepEqual(await t.documents(),[]);assert.equal(await folder.count(),0,'A folder must not leak into B');
   const before=t.drives.A.files.length;await t.importPdf('B');assert.ok(!t.stored('B').some(f=>Buffer.from(f.data,'base64').equals(originals.A)),'nothing of A in B');assert.equal(t.drives.A.files.length,before,'and nothing more in A');
   // Read raw local metadata, not page text or a second mock: originals and
   // account bindings are durable; no OAuth token/secret is persisted.
   const durable=await t.kept();assert.deepEqual(durable.titles,[...mine,'Private PDF B'].sort());assert.deepEqual(durable.bindings,{...Object.fromEntries(mine.map(n=>[n,'user_A'])),'Private PDF B':'user_B'});assert.equal(F.SECRETS.test(durable.text),false);
   await page.reload();await page.waitForFunction(()=>Boolean(document.querySelector('#newNotebook')?.onclick));await (await t.storage()).getByRole('button',{name:'Google Drive',exact:true}).waitFor();
   assert.deepEqual(await t.documents(),[],'Reload does not persist OAuth session or reveal old private title');assert.equal((await t.oauth()).length,0);
   await t.connect('A',{terms:false});await t.library();await page.locator('#documents .document',{hasText:'Private PDF A'}).waitFor();
   assert.deepEqual((await t.documents()).map(x=>x.trim()).sort(),[...mine].sort());assert.equal(await folder.count(),1,'Original A folder recovered');
   assert.deepEqual([t.errors,t.unexpected],[[],[]]);
   console.log('PASS actual configured profile',profile.width);results.push({profile:profile.width,configured:true,sdkLoads:t.count.sdk,requests:t.requests.length,filesA:t.drives.A.files.length,filesB:t.drives.B.files.length,accountIsolation:true,privateCopies:true,reconnect:true,tokenPersistence:false,meetingAI:false,recordingStaysInAccount:profile.width===1100});
   await t.context.close();
  }
  console.log(JSON.stringify({ok:true,results}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
