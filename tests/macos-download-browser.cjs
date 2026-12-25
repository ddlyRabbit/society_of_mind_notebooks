// Actual Chromium homepage. Mac/Intel/iPad/native are explicit browser
// capability fixtures, not physical Mac install or actual release metadata.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../web');
const team='ABCDE12345',url='https://github.com/ddlyRabbit/society_of_mind_notebooks/releases/download/notebooks-macos-1.2.3/Notebooks-1.2.3.dmg';
const direct={platform:'macos',version:'1.2.3',build:123,architecture:'arm64',bundleId:'co.societyofmind.notebooks.mac',teamId:team,artifactName:'Notebooks-1.2.3.dmg',url,sizeBytes:104857600,sha256:'a'.repeat(64),verifiedAt:'2026-12-25T10:00:00Z',verification:{signature:'verified',notarization:'stapled',gatekeeper:'accepted',publishedBytes:'verified'}};
const store={platform:'macos',bundleId:direct.bundleId,verifiedPublic:true,verifiedAt:direct.verifiedAt,url:'https://apps.apple.com/us/app/notebooks-fixture/id1234567890'};
let mode='default';
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json','.ttf':'font/ttf','.txt':'text/plain','.md':'text/plain'};
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://127.0.0.1');
 if(u.pathname==='/frame'){res.writeHead(200,{'Content-Type':'text/html'}).end('<iframe src="/index.html?embed=1" style="height:800px;width:900px"></iframe>');return;}
 if(u.pathname==='/src/macos-release-config.js'&&mode!=='default'){
  const config={expectedTeamId:mode==='bad-team'?'ZZZZZ12345':team,direct:mode==='store-only'?null:direct,appStore:mode==='store-only'||mode==='valid'?store:null};
  res.writeHead(200,{'Content-Type':'text/javascript'}).end('export const macOSReleaseConfig='+JSON.stringify(config));return;
 }
 const f=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
 if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404).end();return;}
 res.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium',args:['--no-sandbox']});
 try{
  const profiles=[
   {kind:'mac-default',platform:'MacIntel',mode:'default',show:false},
   {kind:'mac-valid',platform:'MacIntel',mode:'valid',show:true},
   {kind:'mac-store-only',platform:'MacIntel',mode:'store-only',show:true},
   {kind:'mac-bad-team',platform:'MacIntel',mode:'bad-team',show:false},
   {kind:'windows',platform:'Win32',mode:'valid',show:false},
   {kind:'linux',platform:'Linux x86_64',mode:'valid',show:false},
   {kind:'ipad-desktop',platform:'MacIntel',touch:5,mode:'valid',show:false},
   {kind:'native',platform:'MacIntel',mode:'valid',native:true,show:false},
   {kind:'embedded',platform:'MacIntel',mode:'valid',embedded:true,show:false}
  ];
  for(const profile of profiles){
   mode=profile.mode;const external=[],errors=[];
   const c=await browser.newContext({viewport:{width:1366,height:900}});
   await c.addInitScript(({platform,touch,native})=>{
    localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}));
    Object.defineProperty(navigator,'platform',{value:platform,configurable:true});
    Object.defineProperty(navigator,'userAgentData',{value:{platform},configurable:true});
    Object.defineProperty(navigator,'maxTouchPoints',{value:touch||0,configurable:true});
    if(native)window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>('ios'),Plugins:{WorkspaceNative:{addListener:async()=>({remove:async()=>{}}),takeIncomingShare:async()=>({})}}};
   },profile);
   await c.route('**/*',r=>{if(r.request().url().startsWith(base))return r.continue();external.push(r.request().url());return r.abort();});
   const page=await c.newPage();page.on('pageerror',e=>errors.push(String(e)));await page.goto(base+(profile.embedded?'/frame':'/'));
   const scope=profile.embedded?page.frameLocator('iframe'):page;
   const mac=scope.locator('#downloadNotebooksMac');
   if(profile.embedded){await mac.waitFor({state:'hidden'});assert.equal(await scope.locator('#notebooksHomeNav').isVisible(),false);}
   else{
    await page.locator('#notebooksHomeNav').waitFor({state:'visible'});
    await mac.waitFor({state:profile.show?'visible':'hidden'});
    if(profile.native)assert.equal(await page.locator('#installNotebooksApp').isVisible(),false);
    else await page.locator('#installNotebooksApp').waitFor({state:'visible'});
    if(profile.show){
     for(const width of [320,360,800,1366]){
      await page.setViewportSize({width,height:800});
      const dims=await page.locator('#notebooksHomeNav').evaluate(n=>({width:n.clientWidth,scroll:n.scrollWidth}));
      assert.ok(dims.scroll<=dims.width,profile.kind+' width '+width+': '+JSON.stringify(dims));
     }
     await mac.click();await page.getByRole('heading',{name:'Install Notebooks for Mac'}).waitFor();
     assert.equal(await page.getByRole('link',{name:'Open in the Mac App Store'}).getAttribute('href'),store.url);
     if(profile.mode==='valid'){
      const download=page.getByRole('link',{name:'Download Notebooks-1.2.3.dmg'});
      assert.equal(await download.getAttribute('href'),url);
      await page.getByText('Apple silicon only (Intel Macs can use the web app)',{exact:false}).waitFor();
      await page.getByText('Verify the package checksum',{exact:true}).click();assert.equal(await page.locator('.mac-download-help code').innerText(),direct.sha256);
     }else assert.equal(await page.getByRole('link',{name:'Download Notebooks-1.2.3.dmg'}).count(),0);
     await page.getByRole('button',{name:'Done',exact:true}).click();await mac.waitFor({state:'visible'});
     await page.locator('#newNotebook').click();await page.getByRole('button',{name:'Create',exact:true}).click();await page.locator('#editor').waitFor({state:'visible'});
     await mac.waitFor({state:'hidden'});
    }
    assert.ok(errors.length===0,profile.kind+': '+errors.join('; '));
   }
   assert.deepEqual(external,[],'No remote release or store traffic just to show the optional action');
   console.log('PASS',profile.kind);await c.close();
  }
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
