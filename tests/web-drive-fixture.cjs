'use strict';
// The web app at its own address with Google Drive switched on, for the browser tests. No live
// OAuth and no Google account: Google's scripts are made up here, and two accounts, A and B,
// each have the stand-in Drive of tests/drive-stand-in.cjs.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs/promises');
const {makeDrive}=require('./drive-stand-in.cjs');
const ORIGIN='https://notebooks.societyofmind.co',SCOPE='https://www.googleapis.com/auth/drive.file',FULL='https://www.googleapis.com/auth/drive';
const config={enabled:true,origin:ORIGIN,clientId:'123456789-fixture.apps.googleusercontent.com',pickerProjectNumber:'123456789',pickerApiKey:'AIza'+'x'.repeat(35)};
const contentType=p=>({'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png','.woff2':'font/woff2','.html':'text/html'})[path.extname(p)]||'application/octet-stream';
const sdkScript=`window.google={accounts:{oauth2:{initTokenClient(c){return{requestAccessToken(o){
 (window.__oauthRequests??=[]).push({prompt:o.prompt,scope:o.scope,include:o.include_granted_scopes,state:o.state});
 setTimeout(()=>c.callback({access_token:'token_'+(window.__fixtureAccount||'A'),scope:window.__fixtureScope||c.scope,state:c.state,token_type:'Bearer',expires_in:3600}),0);
 }};}}}};`;
/** A returning person: no welcome, no tour. The first start has a test of its own. */
const quiet=()=>{if(location.protocol.startsWith('http')){globalThis.notebooksQuiet=true;localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done');}window.fixtureAccount=window.__fixtureAccount='A';};
const contextOptions=profile=>({serviceWorkers:'block',viewport:{width:profile.width,height:profile.height},permissions:['microphone'],hasTouch:profile.width<500,isMobile:profile.width<500,colorScheme:profile.dark?'dark':'light'});
/** One of the app's own files. */
async function appFile(route,web,pathname){
 const p=path.resolve(web,'.'+pathname);if(!p.startsWith(web+path.sep))throw Error('Invalid test asset path');
 let body;try{body=await fs.readFile(p);}catch{return route.fulfill({status:404,body:''});}
 return route.fulfill({contentType:contentType(p),body});
}
async function library(page){
 if(!await page.locator('#library').evaluate(e=>{const r=e.getBoundingClientRect();return r.right>40&&r.left>=0;}))await page.locator('#libraryToggle').click();await page.waitForTimeout(350);
 const back=page.locator('#accountClose,#library.in-accounts #accountsMenu');if(await back.isVisible())await back.click();
}
/** Where storage is chosen: behind the account button. Gives the panel. */
async function storage(page){
 if(!await page.locator('#accountView,#library.in-accounts').isVisible()){await library(page);await page.locator('#accountButton,#accountsMenu').click();}
 const panel=page.locator('#storagePanel');await panel.locator('p').first().waitFor();return panel;
}
const documents=page=>page.locator('#documents .document strong').allInnerTexts();
const opened=(page,title)=>page.waitForFunction(t=>document.getElementById('docName')?.value===t&&document.getElementById('pageFrame').dataset.pageReady==='true',title,{timeout:30000});
async function until(check,what,ms=20000){for(const end=Date.now()+ms;;){const v=await check();if(v)return v;if(Date.now()>end)throw Error('Never: '+(typeof what==='function'?what():what));await new Promise(r=>setTimeout(r,100));}}
/** What this browser keeps: titles, which account each document belongs to, and everything as text. */
const kept=page=>page.evaluate(async()=>{
 const db=await new Promise((r,j)=>{const q=indexedDB.open('workspace-library-v1');q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error);});
 const ask=(name,what)=>new Promise((r,j)=>{const q=db.transaction(name).objectStore(name)[what]();q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error);});
 const docs=await ask('docs','getAll'),keys=await ask('state','getAllKeys'),state=await ask('state','getAll'),events=await ask('events','getAll');db.close();
 return {titles:docs.map(d=>d.title).sort(),bindings:Object.fromEntries(docs.map(d=>[d.title,state[keys.indexOf('binding:'+d.id)]?.accountId||null])),text:JSON.stringify({local:Object.fromEntries(Object.entries(localStorage)),session:Object.fromEntries(Object.entries(sessionStorage)),docs,state,events})};
});
const SECRETS=/token_[AB]|accessToken|refreshToken|client_secret/;
async function twoPages(web){
 const {PDFDocument,StandardFonts}=await import(require('node:url').pathToFileURL(path.join(web,'vendor/pdf-lib.mjs'))),out={};
 for(const owner of ['A','B']){const pdf=await PDFDocument.create(),f=await pdf.embedFont(StandardFonts.Helvetica);for(let i=1;i<=2;i++)pdf.addPage([400,500]).drawText('Private fixture '+owner+' page '+i,{x:20,y:420,size:15,font:f});out[owner]=Buffer.from(await pdf.save());}
 return out;
}
/** Opens the app. google: what web-cloud-config.js says of Google, or null for the file as it is. */
async function open(browser,{web,profile,google,originals}){
 const context=await browser.newContext(contextOptions(profile));await context.addInitScript(quiet);
 const drives={A:makeDrive([]),B:makeDrive([])},requests=[],errors=[],unexpected=[],count={sdk:0};
 const cors={'access-control-allow-origin':ORIGIN,'access-control-allow-methods':'GET,POST,PUT,PATCH,DELETE,OPTIONS','access-control-allow-headers':'authorization,content-type,x-upload-content-length,x-upload-content-type,content-range','access-control-expose-headers':'location,range'};
 await context.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url()),method=req.method(),headers=req.headers();
  if(u.origin===ORIGIN){
   if(u.pathname==='/api/people')return route.fulfill({contentType:'application/json',body:'{"ok":true,"known":true,"news":false}'});
   if(u.pathname==='/api/places')return route.fulfill({contentType:'application/json',body:'{"open":true}'});
   if(u.pathname==='/src/web-cloud-config.js'&&google)return route.fulfill({contentType:'text/javascript',body:'export const webCloudConfig='+JSON.stringify({google,membership:{enabled:false},microsoft:{enabled:false}})});
   return appFile(route,web,u.pathname==='/'?'/index.html':u.pathname);
  }
  if(u.href==='https://accounts.google.com/gsi/client'){count.sdk++;return route.fulfill({contentType:'text/javascript',body:sdkScript});}
  if(u.hostname!=='www.googleapis.com'){unexpected.push(req.url());return route.abort();}
  if(method==='OPTIONS')return route.fulfill({status:204,headers:cors,body:''});
  const owner=/^Bearer token_([AB])$/.exec(headers.authorization||'')?.[1];if(!owner){unexpected.push('without an account: '+req.url());return route.abort();}
  requests.push({method,path:u.pathname,owner});
  if(u.pathname==='/drive/v3/about')return route.fulfill({headers:{...cors,'content-type':'application/json'},body:JSON.stringify({user:{permissionId:'user_'+owner,displayName:'Personal fixture '+owner}})});
  const body=req.postDataBuffer(),media=u.searchParams.get('alt')==='media';let r;
  try{r=await drives[owner].request({url:u.href,method,headers:{...headers,authorization:'Bearer stand-in'},...(body?{data:body.toString('base64'),dataType:'file'}:{}),responseType:media?'arraybuffer':'text'});}
  catch(e){unexpected.push(method+' '+u.href+': '+e.message);return route.abort();}
  return route.fulfill({status:r.status,headers:{...cors,...r.headers},body:media&&r.status===200?Buffer.from(r.data,'base64'):r.data});
 });
 const page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(String(e)));
 const oauth=()=>page.evaluate(()=>window.__oauthRequests||[]),stored=owner=>drives[owner].files.filter(f=>f.data);
 // Every file of one account that is the app's own, by what it is and not by the name people see.
 const {identityOf}=await import(require('node:url').pathToFileURL(path.join(web,'src/cloud.js'))),paths=owner=>drives[owner].files.map(f=>identityOf(f)?.path).filter(Boolean);
 const start=async()=>{await page.goto(ORIGIN+'/');await page.waitForFunction(()=>Boolean(document.querySelector('#newNotebook')?.onclick));await page.locator('#library').waitFor();assert.equal((await documents(page)).length,0);};
 /** Signs in with the button people press. terms: the two boxes come at an account's first sign-in here. */
 const connect=async(owner,{terms=true}={})=>{
  await page.evaluate(x=>{window.__fixtureAccount=x;},owner);const panel=await storage(page),go=panel.getByRole('button',{name:'Google Drive',exact:true});await go.waitFor();await page.waitForFunction(()=>window.google?.accounts?.oauth2);await go.click();
  const boxes=page.locator('.agreement input');if(terms){await boxes.nth(1).waitFor();assert.equal(stored(owner).length,0,'nothing is sent before the terms are answered');for(let i=0;i<2;i++)await boxes.nth(i).click();}
  await panel.getByText('Saved in Google Drive',{exact:true}).waitFor();if(!terms)assert.equal(await boxes.count(),0,'not asked twice');
 };
 const logout=async()=>{const panel=await storage(page);await panel.getByRole('button',{name:'Logout',exact:true}).click();await panel.getByRole('button',{name:'Google Drive',exact:true}).waitFor();await until(async()=>(await documents(page)).length===0,'the account’s documents leave the list');};
 /** A PDF from this device, while an account is connected. It opens, and its original goes to that account unchanged. */
 const importPdf=async owner=>{const name='Private PDF '+owner;await page.locator('#pdfInput').setInputFiles({name:name+'.pdf',mimeType:'application/pdf',buffer:originals[owner]});await opened(page,name);
  await until(()=>stored(owner).some(f=>Buffer.from(f.data,'base64').equals(originals[owner])),()=>'the original of '+name+' is in its account: '+JSON.stringify(paths(owner)));};
 return {context,page,drives,requests,errors,unexpected,count,oauth,stored,paths,start,connect,logout,importPdf,library:()=>library(page),storage:()=>storage(page),documents:()=>documents(page),kept:()=>kept(page)};
}
module.exports={ORIGIN,SCOPE,FULL,SECRETS,config,open,appFile,twoPages,quiet,contextOptions,library,storage,documents,opened,until,kept};
