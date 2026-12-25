// Actual standalone app entry point, no live OAuth, no Google account/files.
// Playwright routes the proposed HTTPS origin and all provider API requests.
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');
const {chromium}=require('playwright');
const ORIGIN='https://notebooks.societyofmind.co',SCOPE='https://www.googleapis.com/auth/drive.file',FULL='https://www.googleapis.com/auth/drive';
const WEB=path.resolve(__dirname,'../web');
const config={enabled:true,origin:ORIGIN,clientId:'123456789-fixture.apps.googleusercontent.com',pickerProjectNumber:'123456789',pickerApiKey:'AIza'+'x'.repeat(35)};
const contentType=p=>p.endsWith('.js')||p.endsWith('.mjs')?'text/javascript':p.endsWith('.css')?'text/css':p.endsWith('.png')?'image/png':p.endsWith('.woff2')?'font/woff2':p.endsWith('.html')?'text/html':'application/octet-stream';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const sdkScript=`window.google={accounts:{oauth2:{initTokenClient(c){
 (window.__oauthOptions??=[]).push({scope:c.scope,include:c.include_granted_scopes,state:c.state});return{requestAccessToken(o){
 (window.__oauthRequests??=[]).push({prompt:o.prompt,scope:o.scope,include:o.include_granted_scopes,state:o.state});
 setTimeout(()=>c.callback({access_token:'token_'+(window.__fixtureAccount||'A'),scope:window.__fixtureScope||c.scope,state:c.state,token_type:'Bearer',expires_in:3600}),0);
 }};}}}};`;
const pickerScript=`window.gapi={load(_name,opts){opts.callback();}};window.google.picker={
 Action:{PICKED:'picked',CANCEL:'cancel'},Response:{DOCUMENTS:'docs'},Document:{ID:'id'},
 ViewId:{DOCS:'docs'},DocsViewMode:{LIST:'list'},DocsView:class{setMode(){return this;}setMimeTypes(value){(window.__pickerOptions??={}).mime=value;return this;}},
 PickerBuilder:class{setDeveloperKey(){return this;}setAppId(value){(window.__pickerOptions??={}).project=value;return this;}setOAuthToken(token){this.token=token;return this;}
 setOrigin(value){(window.__pickerOptions??={}).origin=value;return this;}setMaxItems(value){(window.__pickerOptions??={}).max=value;return this;}
 addView(){return this;}setCallback(c){this.callback=c;return this;}build(){return{setVisible:value=>{if(value)setTimeout(()=>this.callback(window.__fixtureCancel?{action:'cancel'}:{action:'picked',docs:[{id:'picker_'+this.token.slice(-1)}]}),0);}};}}
};`;
(async()=>{
 const {PDFDocument,StandardFonts}=await import('../web/vendor/pdf-lib.mjs');
 const {parsePhysicalName}=await import('../web/src/cloud.js');
 const originals={};
 for(const owner of ['A','B']){const pdf=await PDFDocument.create(),f=await pdf.embedFont(StandardFonts.Helvetica);for(let i=1;i<=2;i++){const p=pdf.addPage([400,500]);p.drawText('Private fixture '+owner+' page '+i,{x:20,y:420,size:15,font:f});}originals[owner]=Buffer.from(await pdf.save());}
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',headless:true,args:['--no-sandbox']});
 try{
  const results=[];
  for(const profile of [{width:1100,height:800,dark:false,configured:true,full:true},{width:390,height:844,dark:true,configured:true,full:true},{width:390,height:844,dark:false,configured:true,full:false}]){
   const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:profile.width,height:profile.height},permissions:['microphone'],hasTouch:profile.width<500,isMobile:profile.width<500,colorScheme:profile.dark?'dark':'light'});
   await ctx.addInitScript(()=>{localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}));window.__fixtureAccount='A';});
   const rows=new Map(),requests=[],errors=[],unexpected=[];let sdkLoads=0,pickerLoads=0,seq=0,holdAudio=false,releaseAudio=null;
   const cors={'access-control-allow-origin':ORIGIN,'access-control-allow-methods':'GET,POST,PUT,OPTIONS','access-control-allow-headers':'authorization,content-type,x-upload-content-length,x-upload-content-type,content-range'};
   await ctx.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),method=req.method(),headers=req.headers();
    const reply=(body,status=200,extra={})=>route.fulfill({status,headers:{...cors,'content-type':'application/json',...extra},body:JSON.stringify(body)});
    if(u.origin===ORIGIN){
     const pathname=u.pathname==='/'?'/index.html':u.pathname;
     if(pathname==='/src/web-cloud-config.js'&&profile.configured)return route.fulfill({contentType:'text/javascript',body:'export const webCloudConfig='+JSON.stringify({google:{...config,wholeDriveEnabled:true,wholeDriveVerified:profile.full},membership:{enabled:false},microsoft:{enabled:false}})});
     const p=path.resolve(WEB,'.'+pathname);if(!p.startsWith(WEB+path.sep))throw Error('Invalid test asset path');
     try{return route.fulfill({contentType:contentType(p),body:await fs.readFile(p)});}catch{return route.fulfill({status:404,body:''});}
    }
    if(u.href==='https://accounts.google.com/gsi/client'){sdkLoads++;return route.fulfill({contentType:'text/javascript',body:sdkScript});}
    if(u.href==='https://apis.google.com/js/api.js'){pickerLoads++;return route.fulfill({contentType:'text/javascript',body:pickerScript});}
    if(u.hostname!=='www.googleapis.com'){unexpected.push(req.url());return route.abort();}
    if(method==='OPTIONS')return route.fulfill({status:204,headers:cors,body:''});
    const owner=/^Bearer token_([AB])$/.exec(headers.authorization||'')?.[1];assert.ok(owner,'All fixture API calls carry selected-account token');
    const folder='root_'+owner;requests.push({method,path:u.pathname,owner});
    if(u.pathname==='/drive/v3/about')return reply({user:{permissionId:'user_'+owner,displayName:'Personal fixture '+owner}});
    if(u.pathname==='/drive/v3/files'&&method==='GET'){
     const q=u.searchParams.get('q')||'';
     if(q.includes('appProperties'))return reply({files:[{id:folder,name:'Private workspace',ownedByMe:true,shared:false}]});
     assert.ok(q.includes(folder),'Private listing never enumerates whole drive');
     return reply({files:[...rows.values()].filter(r=>r.owner===owner).map(({owner,body,...x})=>x)});
    }
    if(u.pathname==='/upload/drive/v3/files'&&method==='POST'){
     const boundary=headers['content-type'].split('boundary=')[1],data=req.postDataBuffer(),latin=data.toString('latin1');
     const info=JSON.parse(/\r\n\r\n(\{.*?\})\r\n--/s.exec(latin)[1]);assert.deepEqual(info.parents,[folder]);
     const marker='Content-Type: application/octet-stream\r\n\r\n',start=latin.indexOf(marker)+marker.length,end=latin.lastIndexOf('\r\n--'+boundary+'--');
     const body=data.subarray(start,end),id='immutable_'+ ++seq,row={id,name:info.name,size:String(body.length),ownedByMe:true,shared:false,body,owner};
     if(holdAudio&&parsePhysicalName(info.name)?.path.startsWith('r/')&&parsePhysicalName(info.name)?.path.endsWith('.bin')){
      holdAudio=false;await new Promise(resolve=>{releaseAudio=resolve;});
     }
     rows.set(id,row);
     return reply({id,name:row.name,size:row.size,ownedByMe:true,shared:false});
    }
    const id=u.pathname.split('/').at(-1);
    if(id==='picker_'+owner){
     if(u.searchParams.get('alt')==='media')return route.fulfill({headers:{...cors,'content-type':'application/pdf'},body:originals[owner]});
     return reply({id,name:'Private PDF '+owner+'.pdf',size:String(originals[owner].length),mimeType:'application/pdf',ownedByMe:true,shared:false,trashed:false,capabilities:{canDownload:true}});
    }
    const row=rows.get(id);
    if(row&&row.owner===owner){
     if(u.searchParams.get('alt')==='media')return route.fulfill({headers:{...cors,'content-type':'application/octet-stream'},body:row.body});
     return reply({id,size:row.size,mimeType:'application/octet-stream',trashed:false,parents:[folder],ownedByMe:true,shared:false});
    }
    unexpected.push(req.url());return route.fulfill({status:404,headers:cors,body:''});
   });
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));
 const storage=async()=>{await page.locator('#cloudOpen').click();await page.getByRole('heading',{name:'Storage connections'}).waitFor();};
 await page.goto(ORIGIN+'/');await page.waitForFunction(()=>document.body.classList.contains('library-empty'));await page.locator('#library').waitFor();assert.equal(await page.locator('#documents .document').count(),0);if(await page.locator('.som-tour').isVisible())await page.getByRole('button',{name:'Skip tour'}).click();await storage();
 const modeButton=page.getByRole('button',{name:'Allow whole-drive access…',exact:true});await page.getByRole('button',{name:'Connect with limited access',exact:true}).waitFor();
 if(!profile.full){assert.equal(await modeButton.count(),0);assert.equal(await page.evaluate(()=>window.__oauthRequests?.length||0),0);assert.equal(requests.length,0);results.push({profile:profile.width,unverifiedHidden:true});await ctx.close();continue;}
 await modeButton.click();await page.getByRole('heading',{name:'Whole-drive access'}).waitFor();assert.ok(await page.getByText('Limited access is recommended.',{exact:false}).isVisible());assert.equal(await page.evaluate(()=>window.__oauthRequests?.length||0),0);assert.equal(requests.length,0);
 await page.getByRole('button',{name:'Cancel',exact:true}).click();await page.getByRole('heading',{name:'Storage connections'}).waitFor();assert.equal(await page.evaluate(()=>window.__oauthRequests?.length||0),0);
 await modeButton.click();await page.getByRole('button',{name:'Continue with whole-drive access'}).click();await page.getByText('Connected · Whole-drive access',{exact:true}).waitFor();
 let calls=await page.evaluate(()=>window.__oauthRequests);assert.equal(calls.length,1);assert.equal(calls[0].scope,FULL);assert.equal(calls[0].prompt,'select_account consent');assert.equal(calls[0].include,false);assert.equal(await modeButton.count(),0);
 await page.getByRole('button',{name:'Choose PDF from Google Drive'}).click();await page.waitForFunction(()=>document.getElementById('docName').textContent==='Private PDF A'&&document.getElementById('pageFrame').dataset.pageReady==='true',{},{timeout:30000});
 let tries=0;while([...rows.values()].filter(r=>r.owner==='A').length<2&&tries++<150)await delay(100);assert.ok([...rows.values()].filter(r=>r.owner==='A').length>=2);assert.ok(![...rows.values()].some(r=>r.owner==='B'));
 await storage();await page.getByRole('button',{name:'Disconnect',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#documents .document')===null);if(!await page.locator('#dialog').isVisible())await storage();
 await page.getByRole('button',{name:'Connect with limited access',exact:true}).waitFor();assert.equal(await page.locator('#documents .document').count(),0);await page.evaluate(()=>window.__fixtureAccount='B');await page.getByRole('button',{name:'Connect with limited access',exact:true}).click();await page.getByText('Connected · Limited access',{exact:true}).waitFor();
 calls=await page.evaluate(()=>window.__oauthRequests);assert.equal(calls.length,2);assert.equal(calls[1].scope,SCOPE);assert.equal(calls[1].prompt,'select_account');assert.equal(calls[1].include,false);
 assert.equal(await modeButton.count(),0);assert.equal(await page.locator('#documents .document').count(),0);await page.getByRole('button',{name:'Choose PDF from Google Drive'}).click();await page.waitForFunction(()=>document.getElementById('docName').textContent==='Private PDF B'&&document.getElementById('pageFrame').dataset.pageReady==='true',{},{timeout:30000});
 tries=0;while([...rows.values()].filter(r=>r.owner==='B').length<2&&tries++<150)await delay(100);assert.ok([...rows.values()].filter(r=>r.owner==='B').length>=2);
 const proof=await page.evaluate(async()=>{const db=await new Promise((r,j)=>{const q=indexedDB.open('workspace-library-v1');q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});const get=n=>new Promise((r,j)=>{const q=db.transaction(n).objectStore(n).getAll();q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});const [docs,state,events]=await Promise.all(['docs','state','events'].map(get));db.close();return {titles:docs.map(d=>d.title).sort(),bindings:state.filter(x=>x?.provider==='google'&&x?.accountId).map(x=>x.accountId).sort(),persisted:JSON.stringify({local:Object.fromEntries(Object.entries(localStorage)),session:Object.fromEntries(Object.entries(sessionStorage)),docs,state,events})}});
 assert.deepEqual(proof.titles,['Private PDF A','Private PDF B']);assert.deepEqual(proof.bindings,['user_A','user_B']);assert.ok(!/token_[AB]|accessToken|refreshToken|client_secret/.test(proof.persisted));
 await page.reload();await page.waitForFunction(()=>document.body.classList.contains('library-empty')||document.querySelector('#pageFrame')?.dataset.pageReady==='true'||document.querySelector('#documents .document'));await storage();await page.getByRole('button',{name:'Connect with limited access',exact:true}).waitFor();assert.equal(await page.locator('#documents .document').count(),0);assert.equal(await page.evaluate(()=>window.__oauthRequests?.length||0),0);
 assert.equal(errors.length,0,JSON.stringify(errors));assert.equal(unexpected.length,0,JSON.stringify(unexpected));results.push({profile:profile.width,explicitConsent:true,accountIsolation:true,fullRequestedOnce:true,limitedAfterDisconnect:true,tokenPersistence:false,privateCopies:true,requests:requests.length});await ctx.close();
 }console.log(JSON.stringify({ok:true,results}));}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
