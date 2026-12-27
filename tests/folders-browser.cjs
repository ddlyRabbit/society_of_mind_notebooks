// Folders as people use them, in the real app on a computer and on a phone: make one, name it,
// write in it, find it, lock it, keep it through a restart, export it, and delete it.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../web'),TYPES={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.webmanifest':'application/json','.svg':'image/svg+xml'};
const server=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!f.startsWith(root)||!fs.existsSync(f)){r.writeHead(404).end();return;}r.writeHead(200,{'content-type':TYPES[path.extname(f)]||'application/octet-stream'}).end(fs.readFileSync(f));});
(async()=>{await new Promise(k=>server.listen(0,'127.0.0.1',k));const url=`http://127.0.0.1:${server.address().port}/`,browser=await chromium.launch({executablePath:process.env.CHROMIUM||process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 await Promise.all([['computer',{viewport:{width:1280,height:920}}],['phone',{viewport:{width:393,height:852},hasTouch:true,isMobile:true,deviceScaleFactor:2,colorScheme:'dark'}]].map(async([name,options])=>{
  const context=await browser.newContext({...options,acceptDownloads:true}),page=await context.newPage(),errors=[],asked=[];page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>{asked.push(d.message());void d.accept();});
  await context.addInitScript(()=>{localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done');});
  const ready=()=>page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true'),library=async()=>{if(!await page.locator('#library').evaluate(e=>{const r=e.getBoundingClientRect();return r.right>40&&r.left>=0;}))await page.locator('#libraryToggle').click();await page.waitForTimeout(400);};
  const folder=n=>page.locator('#folderColumn .folder-row',{hasText:n}),docs=()=>page.locator('#documents .document').allInnerTexts();
  await page.goto(url);await page.waitForFunction(()=>Boolean(document.querySelector('#newNotebook')?.onclick));await library();
  // One press makes a folder; its name is typed where it stands.
  await page.locator('.folder-new').click();const field=page.locator('#folderHead input');await field.fill('Research');await field.press('Enter');await folder('Research').waitFor();
  await page.locator('#newNotebook').click();await ready();assert(!await page.locator('#dialog').isVisible(),'a new notebook asks nothing');await page.locator('#docName').fill('Robotics checklist');await page.locator('#docName').press('Enter');
  const box=await page.locator('#inkCanvas').boundingBox();await page.mouse.move(box.x+90,box.y+200);await page.mouse.down();await page.mouse.move(box.x+190,box.y+230,{steps:8});await page.mouse.up();
  await page.waitForFunction(async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js');const l=await new Library().open(),i=await InkStore.open(),d=await l.get(await l.cacheState('resume:library'));return d.folderId&&(await i.operationIds(d.id,d.pages[0].id)).length>0;});
  await library();await folder('Research').click();assert.deepEqual((await docs()).map(t=>t.trim()),['Robotics checklist'],'the notebook is in the folder');
  // A second notebook outside it.
  await folder('All notes').click();await page.locator('#newNotebook').click();await ready();await page.waitForTimeout(300);await page.locator('#docName').fill('Shopping');await page.locator('#docName').press('Enter');await library();await page.locator('#documents .document',{hasText:'Shopping'}).waitFor();
  await folder('Research').click();assert.equal((await docs()).length,1,'only its own notebook shows in a folder');
  // Search looks across folders.
  await folder('All notes').click();await page.locator('#search').fill('Robotics');await page.waitForTimeout(500);assert.deepEqual((await docs()).map(t=>t.trim()),['Robotics checklist']);await page.locator('#search').fill('');
  // A password shuts the folder, also after a restart, and a wrong one does not open it.
  await folder('Research').click();await page.locator('#folderHead button[aria-label*="password" i],#folderHead button[title*="password" i]').first().click();const door=page.locator('#folderDoor');for(const i of await door.locator('input').all())await i.fill('tide and moon');await door.locator('button').first().click();await page.waitForTimeout(500);
  await page.reload();await page.waitForFunction(()=>Boolean(document.querySelector('#newNotebook')?.onclick));await library();await folder('Research').click();await door.locator('input').first().waitFor();assert(!await page.locator('#documents .document',{hasText:'Robotics'}).isVisible().catch(()=>false),'a locked folder hides what is in it');
  await door.locator('input').first().fill('wrong');await door.locator('button').first().click();await page.getByText('That password is not right.').waitFor();await door.locator('input').first().fill('tide and moon');await door.locator('button').first().click();await page.locator('#documents .document',{hasText:'Robotics checklist'}).waitFor();
  // Export keeps the folder.
  await page.waitForTimeout(400);await page.locator('#accountButton').click();assert.match(await page.locator('#exportAll').innerText(),/^Export all · (under 1|about \d+) MB$/);const [zip]=await Promise.all([page.waitForEvent('download'),page.locator('#exportAll').click()]);const names=fs.readFileSync(await zip.path()).toString('latin1');assert(names.includes('Research/Robotics checklist')&&names.includes('Shopping'),'the zip keeps the folders');
  // Deleting a folder keeps its notebooks.
  await page.locator('#folderHead button').last().click();await page.waitForTimeout(700);assert.equal(await folder('Research').count(),0,'the folder is gone');await folder('All notes').click();assert.deepEqual((await docs()).map(t=>t.trim()).sort(),['Robotics checklist','Shopping'],'its notebooks are kept');
  assert.deepEqual(errors,[]);console.log('PASS folders on a '+name+(asked.length?', asked: '+asked.join(' | '):''));await context.close();
 }));await browser.close();server.close();
})().catch(e=>{console.error(e);process.exit(1);});
