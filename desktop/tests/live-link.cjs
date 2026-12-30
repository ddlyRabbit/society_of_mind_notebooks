'use strict';
// A PDF from the real internet, pasted as a link in the installed app: the World Wide Web Consortium's own test file.
const {_electron:electron}=require('playwright-core'),fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const profile=process.env.PROFILE;fs.mkdirSync(profile,{recursive:true});const app=await electron.launch({chromiumSandbox:true,timeout:100000,args:[`--som-private-test-profile=${profile}`],executablePath:process.env.SOM_DESKTOP_EXECUTABLE});
 try{const page=await app.firstWindow();page.setDefaultTimeout(20000);await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);await page.waitForTimeout(2000);
  for(const url of ['https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf','https://arxiv.org/pdf/2612.30434']){
   await page.evaluate(u=>{document.querySelector('#linkAddress').value=u;document.querySelector('#linkForm').requestSubmit();},url);
   for(let i=0;i<120;i++){await page.waitForTimeout(500);if(await page.evaluate(()=>!document.querySelector('#linkAddress').value||/could not|cannot|not |failed|refused/i.test(document.querySelector('#linkStatus').textContent)))break;}
   const said=await page.locator('#linkStatus').textContent();assert.equal(said,'',url+' said: '+said);await page.waitForTimeout(3000);
   const doc=await page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{const d=(await l.list()).filter(d=>/dummy|2612/.test(JSON.stringify([d.name,d.webUrl,d.source])||''));return d.map(x=>({name:x.name,pages:x.pages?.length??x.pageCount,size:x.size}));}finally{l.db.close();}});
   if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/link-'+url.split('/').pop()+'.png'});
   assert.ok(doc.length,'it is in the library');console.log('PASS',url,'is a notebook now',JSON.stringify(doc),'name on screen:',await page.locator('#docName').inputValue().catch(()=>''));}
 }finally{await app.close().catch(()=>{});}
})().catch(e=>{console.log('FAIL',e.message);process.exit(1);});
