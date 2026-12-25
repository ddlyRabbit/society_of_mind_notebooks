// Actual standalone app entry point, no live OAuth, no Google account/files.
// Playwright routes the proposed HTTPS origin and all provider API requests.
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');
const {chromium}=require('playwright');
const ORIGIN='https://notebooks.societyofmind.co',SCOPE='https://www.googleapis.com/auth/drive.file';
const WEB=path.resolve(__dirname,'../web');
const config={enabled:true,origin:ORIGIN,clientId:'123456789-fixture.apps.googleusercontent.com',pickerProjectNumber:'123456789',pickerApiKey:'AIza'+'x'.repeat(35)};
const contentType=p=>p.endsWith('.js')||p.endsWith('.mjs')?'text/javascript':p.endsWith('.css')?'text/css':p.endsWith('.png')?'image/png':p.endsWith('.woff2')?'font/woff2':p.endsWith('.html')?'text/html':'application/octet-stream';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const sdkScript=`window.google={accounts:{oauth2:{initTokenClient(c){
 (window.__oauthOptions??=[]).push({scope:c.scope,include:c.include_granted_scopes,state:c.state});return{requestAccessToken(o){
 (window.__oauthRequests??=[]).push({prompt:o.prompt,scope:o.scope,include:o.include_granted_scopes,state:o.state});
 setTimeout(()=>c.callback({access_token:'token_'+(window.__fixtureAccount||'A'),scope:'${SCOPE}',state:c.state,token_type:'Bearer',expires_in:3600}),0);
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
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',headless:true,args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 try{
  const results=[];
  for(const profile of [{width:1100,height:800,dark:false,configured:true},{width:390,height:844,dark:true,configured:true},{width:390,height:844,dark:false,configured:false}]){
   const ctx=await browser.newContext({viewport:{width:profile.width,height:profile.height},permissions:['microphone'],hasTouch:profile.width<500,isMobile:profile.width<500,colorScheme:profile.dark?'dark':'light'});
   await ctx.addInitScript(()=>{localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}));window.__fixtureAccount='A';});
   const rows=new Map(),requests=[],errors=[],unexpected=[];let sdkLoads=0,pickerLoads=0,seq=0,holdAudio=false,releaseAudio=null;
   const cors={'access-control-allow-origin':ORIGIN,'access-control-allow-methods':'GET,POST,PUT,OPTIONS','access-control-allow-headers':'authorization,content-type,x-upload-content-length,x-upload-content-type,content-range'};
   await ctx.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),method=req.method(),headers=req.headers();
    const reply=(body,status=200,extra={})=>route.fulfill({status,headers:{...cors,'content-type':'application/json',...extra},body:JSON.stringify(body)});
    if(u.origin===ORIGIN){
     const pathname=u.pathname==='/'?'/index.html':u.pathname;
     if(pathname==='/src/web-cloud-config.js'&&profile.configured)return route.fulfill({contentType:'text/javascript',body:'export const webCloudConfig='+JSON.stringify({google:config,membership:{enabled:false},microsoft:{enabled:false}})});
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
   await page.goto(ORIGIN+'/');await page.locator('#documents').waitFor();
   if(await page.locator('.som-tour').isVisible())await page.getByRole('button',{name:'Skip tour'}).click();
   await storage();
   assert.equal(await page.getByRole('button',{name:'Allow whole-drive access…'}).count(),0);
   if(!profile.configured){
    await page.getByText('Google Drive is not configured for this web origin.',{exact:false}).waitFor();assert.equal(sdkLoads,0);assert.equal(requests.length,0);
    results.push({profile:'unconfigured',sdkLoads,requests:requests.length});await ctx.close();continue;
   }
   const connect=async owner=>{
    await page.evaluate(o=>window.__fixtureAccount=o,owner);
    await page.getByRole('button',{name:'Connect with limited access'}).click();
    await page.getByRole('button',{name:'Choose PDF from Google Drive'}).waitFor();
    const info=await page.evaluate(()=>window.__oauthRequests);
    assert.ok(info.every(x=>x.scope===SCOPE&&x.prompt==='select_account'&&x.include===false));
   };
   await connect('A');assert.equal(sdkLoads,1);
   await page.evaluate(()=>window.__fixtureCancel=true);
   await page.getByRole('button',{name:'Choose PDF from Google Drive'}).click();
   await page.getByRole('heading',{name:'Storage connections'}).waitFor();assert.equal(await page.locator('#documents .document').count(),0);
   await page.evaluate(()=>window.__fixtureCancel=false);
   await page.getByRole('button',{name:'Choose PDF from Google Drive'}).click();
   await page.waitForFunction(()=>document.getElementById('docName').textContent==='Private PDF A'&&document.getElementById('pageFrame').dataset.pageReady==='true',{},{timeout:30000});
   await page.waitForFunction(()=>document.getElementById('pageLabel').textContent.includes('/ 2')||document.getElementById('pageLabel').textContent.includes('of 2'));
   let tries=0;while([...rows.values()].filter(x=>x.owner==='A').length<2&&tries++<150)await delay(100);
   assert.ok([...rows.values()].filter(x=>x.owner==='A').length>=2,'Original and event uploaded only to selected A root');
   assert.equal(await page.evaluate(()=>window.__pickerOptions.mime),'application/pdf');
   assert.equal(await page.evaluate(()=>window.__pickerOptions.origin),ORIGIN);
   // The actual integrated folder UI uses the same selected-account cloud
   // adapter. A cloud metadata folder and its document mapping must sync to A.
   if(profile.width<500&&!await page.locator('#library').isVisible())await page.locator('#libraryToggle').click();
   await page.locator('#foldersOpen').click();
   await page.getByLabel('New folder name').fill('A synced folder');
   await page.getByLabel('Storage').selectOption({label:'Google Drive'});
   await page.getByRole('button',{name:'Create folder',exact:true}).click();
   await page.locator('#dialogBody').getByText('A synced folder',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Done',exact:true}).click();
   await page.locator('#folderMove').click();
   await page.locator('#dialogBody input[type=checkbox]').first().check();
   await page.getByLabel('Move to folder').selectOption({label:'A synced folder · Google Drive'});
   await page.getByRole('button',{name:'Move selected',exact:true}).click();
   await page.getByRole('heading',{name:'Move documents'}).waitFor({state:'hidden'});
   await storage();await page.getByRole('button',{name:'Sync now'}).click();
   await page.getByRole('heading',{name:'Storage connections'}).waitFor();
   tries=0;while(![...rows.values()].some(x=>x.owner==='A'&&parsePhysicalName(x.name)?.path.startsWith('f/v1/'))&&tries++<100)await delay(100);
   assert.ok([...rows.values()].some(x=>x.owner==='A'&&parsePhysicalName(x.name)?.path.startsWith('f/v1/')),'Folder metadata synced to original A root only');
   assert.ok(![...rows.values()].some(x=>x.owner==='B'),'No writes to B before separate authorization');

   if(profile.width===1100){
    // Actual meeting UI in the same account-scoped folder. Hold the mocked
    // provider response for one audio upload and verify the public disconnect
    // UI waits for the app-managed transfer instead of changing accounts.
    await page.locator('#dialogClose').click();
    if(!await page.locator('#library').isVisible())await page.locator('#libraryToggle').click();
    await page.locator('#folderFilter').selectOption({label:'A synced folder · Google Drive'});
    await page.locator('#newTemplateNotebook').click();
    await page.getByRole('button',{name:'Meeting',exact:true}).click();
    await page.getByLabel('Section name').fill('Client sync meeting');
    await page.getByRole('button',{name:'Use template',exact:true}).click();
    await page.getByRole('button',{name:'Start recording',exact:true}).waitFor();
    await page.locator('#rename').click();await page.getByLabel('Name').fill('Client audio');await page.getByRole('button',{name:'Rename',exact:true}).click();
    await page.getByRole('checkbox',{name:'Recording consent'}).check();
    await page.getByLabel('Also sync audio to my selected private Drive or OneDrive',{exact:false}).check();
    holdAudio=true;await page.getByRole('button',{name:'Start recording',exact:true}).click();
    await page.getByText('● Recording',{exact:true}).waitFor();await page.waitForTimeout(1500);
    await page.getByRole('button',{name:'Stop recording',exact:true}).click();
    tries=0;while(!releaseAudio&&tries++<150)await delay(100);assert.ok(releaseAudio,'Fixture audio upload must begin');
    await storage();await page.getByRole('button',{name:'Disconnect',exact:true}).click();
    await page.getByRole('button',{name:'Keep connection',exact:true}).waitFor();
    assert.ok(await page.getByText('finishing active app sync before disconnect',{exact:false}).first().isVisible());
    assert.equal([...rows.values()].filter(x=>parsePhysicalName(x.name)?.path.startsWith('r/')&&x.owner==='A').length,0,'Held upload not yet complete');
    releaseAudio();releaseAudio=null;
    try{
     await page.waitForFunction(()=>document.querySelector('#cloudOpen').getAttribute('aria-busy')==='false',{}, {timeout:30000});
     if(!await page.locator('#dialog').isVisible())await storage();
     await page.getByRole('button',{name:'Connect with limited access',exact:true}).waitFor({timeout:10000});
    }catch(e){console.error('Drain debug',await page.locator('#dialog').innerText(),await page.locator('#networkState').innerText(),errors,requests.slice(-12));throw e;}
    assert.ok([...rows.values()].some(x=>x.owner==='A'&&parsePhysicalName(x.name)?.path.startsWith('r/')&&parsePhysicalName(x.name)?.path.endsWith('.bin')));
   }else await page.getByRole('button',{name:'Disconnect',exact:true}).click();
   await page.waitForFunction(()=>document.querySelector('#documents .document')===null);
   if(!await page.locator('#dialog').isVisible())await storage();
   await page.getByRole('button',{name:'Connect with limited access'}).waitFor();assert.equal(await page.locator('#documents .document').count(),0);
   await connect('B');assert.equal(await page.locator('#documents .document').count(),0);
   assert.equal(await page.locator('#folderFilter option').filter({hasText:'A synced folder'}).count(),0,'A folder must not leak into B');
   await page.getByRole('button',{name:'Choose PDF from Google Drive'}).click();
   await page.waitForFunction(()=>document.getElementById('docName').textContent==='Private PDF B'&&document.getElementById('pageFrame').dataset.pageReady==='true',{},{timeout:30000});
   tries=0;while([...rows.values()].filter(x=>x.owner==='B').length<2&&tries++<150)await delay(100);
   assert.ok([...rows.values()].filter(x=>x.owner==='B').length>=2);
   // Read raw local metadata, not page text or a second mock: originals and
   // account bindings are durable; no OAuth token/secret is persisted.
   const durable=await page.evaluate(async()=>{
    const db=await new Promise((r,j)=>{let q=indexedDB.open('workspace-library-v1');q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error);});
    const all=name=>new Promise((r,j)=>{const store=db.transaction(name).objectStore(name),q=store.getAll();q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error);});
    const [docs,state,events]=await Promise.all(['docs','state','events'].map(all));
    const bindings=state.filter(x=>x?.provider==='google'&&x?.accountId).map(x=>x.accountId).sort();
    return {titles:docs.map(d=>d.title).sort(),bindings,storeText:JSON.stringify({local:Object.fromEntries(Object.entries(localStorage)),session:Object.fromEntries(Object.entries(sessionStorage)),docs,state,events})};
   });
   assert.deepEqual(durable.titles,profile.width===1100?['Client audio','Private PDF A','Private PDF B']:['Private PDF A','Private PDF B']);assert.deepEqual(durable.bindings,profile.width===1100?['user_A','user_A','user_B']:['user_A','user_B']);
   assert.equal(/token_[AB]|accessToken|refreshToken|client_secret/.test(durable.storeText),false);
   await page.reload();await page.locator('#documents').waitFor();await storage();
   await page.getByRole('button',{name:'Connect with limited access'}).waitFor();assert.equal(await page.locator('#documents .document').count(),0,'Reload does not persist OAuth session or reveal old private title');
   await connect('A');await page.locator('#dialogClose').click();if(profile.width<500&&!await page.locator('#library').isVisible())await page.locator('#libraryToggle').click();await page.locator('#documents .document').filter({hasText:'Private PDF A'}).waitFor();
   assert.equal(await page.locator('#documents .document').filter({hasText:'Private PDF B'}).count(),0);
   assert.equal(await page.locator('#folderFilter option').filter({hasText:'A synced folder'}).count(),1,'Original A folder recovered');
   assert.equal(errors.length,0,JSON.stringify(errors));assert.equal(unexpected.length,0,JSON.stringify(unexpected));
   console.log('PASS actual configured profile',profile.width);results.push({profile:profile.width,configured:true,sdkLoads,pickerLoads,requests:requests.length,remoteA:[...rows.values()].filter(x=>x.owner==='A').length,remoteB:[...rows.values()].filter(x=>x.owner==='B').length,accountIsolation:true,privateCopies:true,reconnect:true,tokenPersistence:false,meetingDrain:profile.width===1100,errors});
   await ctx.close();
  }
  console.log(JSON.stringify({ok:true,results}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
