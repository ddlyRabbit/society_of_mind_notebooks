'use strict';
// node tests/copy.cjs: Copy PDF in the real app, then Paste in Google Chrome on the same desktop, as into a Gmail message.
// The same on Ubuntu, on a Mac and on Windows. The pasted file is the PDF, byte for byte. PROFILE is a new folder; SHOTS takes the pictures; CHROME names the browser.
const {_electron:electron,chromium}=require('playwright-core'),path=require('node:path'),fs=require('node:fs'),http=require('node:http'),assert=require('node:assert/strict'),J=require('../../tests/journey.cjs');
const profile=process.env.PROFILE,exe=process.env.SOM_DESKTOP_EXECUTABLE;
(async()=>{
 fs.mkdirSync(profile,{recursive:true});const args=['--som-private-test-profile='+profile],app=await electron.launch({chromiumSandbox:true,timeout:100000,args:exe?args:[path.resolve(__dirname,'..'),...args],...(exe?{executablePath:exe}:{})});let failed,browser;
 // A page that takes what is pasted, as a mail does.
 const server=http.createServer((q,r)=>{r.setHeader('content-type','text/html');r.end('<title>New message</title><div contenteditable style="min-height:300px;font:16px sans-serif">Hello,</div>');});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  const page=await app.firstWindow(),errors=[];page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));await page.waitForSelector('#newNotebook',{state:'attached'});await J.firstStart(page);await J.notebook(page,'Tide tables: May');
  const tab=page.locator('[data-show=page]');if(await tab.isVisible())await tab.click();await page.locator('#exportPDF').click();const box=page.locator('#dialog');await J.shot(page,'ubuntu-copy-1-export');await box.getByRole('button',{name:'Copy PDF',exact:true}).click();
  await page.locator('#toast.show',{hasText:'PDF copied. Paste it in Gmail or wherever you like.'}).waitFor({timeout:60000});await J.shot(page,'ubuntu-copy-2-copied');
  const dir=path.join(profile,'copied'),[name,...more]=fs.readdirSync(dir),file=fs.readFileSync(path.join(dir,name));assert.equal(more.length,0);assert.equal(name,'Tide tables_ May.pdf');assert.equal(file.subarray(0,5).toString(),'%PDF-');J.log('PASS Copy PDF says where to paste it');
  browser=await chromium.launch({executablePath:process.env.CHROME||({darwin:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',win32:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'}[process.platform]||'/usr/bin/google-chrome'),headless:false,args:['--no-sandbox','--no-first-run']});const mail=await browser.newPage();await mail.goto('http://127.0.0.1:'+server.address().port);
  await mail.evaluate(()=>document.addEventListener('paste',async e=>{e.preventDefault();const files=[...e.clipboardData.files];globalThis.pasted=await Promise.all(files.map(async f=>{const b=new Uint8Array(await f.arrayBuffer());let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return {name:f.name,type:f.type,data:btoa(s)};}));}));
  await mail.locator('div').click();await mail.keyboard.press('ControlOrMeta+V');await mail.waitForFunction(()=>globalThis.pasted,null,{timeout:15000});const pasted=await mail.evaluate(()=>globalThis.pasted);
  assert.equal(pasted.length,1,'one file');assert.equal(pasted[0].name,name);assert.equal(pasted[0].type,'application/pdf');assert.ok(Buffer.from(pasted[0].data,'base64').equals(file),'the same bytes');J.log('PASS Paste in Google Chrome gives the PDF itself, '+file.length+' bytes');
  assert.deepEqual(errors,[]);
 }catch(e){failed=e;}
 await browser?.close().catch(()=>{});server.close();await app.close().catch(()=>{});
 if(!failed)try{for(let i=0;i<50&&fs.existsSync(path.join(profile,'copied'));i++)await new Promise(r=>setTimeout(r,200));assert.ok(process.platform!=='linux'||!fs.existsSync(path.join(profile,'copied')),'nothing stays behind when the app closes');if(process.platform==='linux')J.log('PASS closing the app removes the copy');}catch(e){failed=e;}
 if(failed){console.error(failed);process.exit(1);}process.exit(0);
})();
