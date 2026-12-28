// Import Obsidian: first a small sheet that shows what to choose and what comes of it, then the folder window, then the
// notes. CHROMIUM names the browser; PLAYWRIGHT the package, when it is not beside the tests.
const {chromium}=require(process.env.PLAYWRIGHT||'playwright'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../web'),types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/json','.wasm':'application/wasm'};
const server=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!f.startsWith(root)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
const shots=process.env.SHOTS,ANDROID='Mozilla/5.0 (Linux; Android 16; CPH2653) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
(async()=>{
 const vault=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'vault-')),'My vault');for(const [f,t] of [['Ideas.md','# Ideas\nA boat with a garden'],['Trips/Lisbon.md','- [ ] Tram 28\n- [x] Tickets'],['.obsidian/app.json','{}']]){fs.mkdirSync(path.dirname(path.join(vault,f)),{recursive:true});fs.writeFileSync(path.join(vault,f),t);}
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/',browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),args:['--no-sandbox']});
 try{for(const [name,options] of [['computer',{viewport:{width:1280,height:800}}],['small phone',{viewport:{width:320,height:568},isMobile:true,hasTouch:true,userAgent:ANDROID,colorScheme:'dark'}],['calm',{viewport:{width:1280,height:800},reducedMotion:'reduce'}]]){
  const context=await browser.newContext({serviceWorkers:'block',...options});await context.addInitScript(()=>{globalThis.notebooksQuiet=true;localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done');});
  const page=await context.newPage(),errors=[];page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.waitForFunction(()=>document.querySelector('#importObsidian')?.onclick);
  const open=async()=>{await page.evaluate(()=>document.querySelector('#importObsidian').click());await page.locator('.vault-stage').waitFor();};await open();
  const sheet=page.locator('#dialog'),go=page.getByRole('button',{name:'Choose folder',exact:true});assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Choose folder');assert.ok(await sheet.evaluate(d=>d.scrollWidth<=d.clientWidth+1),name+' fits');assert.equal(await page.locator('.vault-steps li').count(),3);
  // What is seen at the start, on the way and at the end of a round.
  const at=t=>page.evaluate(t=>{for(const a of document.getAnimations()){a.pause();a.currentTime=t;}const s=document.querySelector('.vault-stage'),rows=[...s.querySelectorAll('.to .vault-row')],to=s.querySelector('.to').getBoundingClientRect();return {there:rows.filter(r=>getComputedStyle(r).opacity>.9&&r.getBoundingClientRect().left>=to.left).length,vault:[...s.querySelectorAll('.from .vault-row')].filter(r=>getComputedStyle(r).opacity==='1').length,step:[...document.querySelectorAll('.vault-steps li')].findIndex(l=>getComputedStyle(l).opacity==='1'),moving:document.getAnimations().length};},t);
  if(name==='calm'){const s=await at(0);assert.deepEqual([s.there,s.vault,s.moving],[4,4,0],'without motion the result is simply there');}
  else{const [a,b,c]=[await at(1000),await at(3300),await at(6500)];assert.deepEqual([a.there,a.vault,a.step],[0,4,0]);assert.ok(b.there<4&&b.step===1,JSON.stringify(b));assert.deepEqual([c.there,c.vault,c.step],[4,4,2],'the vault keeps everything: '+JSON.stringify(c));}
  if(shots)await sheet.screenshot({path:path.join(shots,'obsidian-'+name.replace(' ','-')+'.png')});
  await page.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(await sheet.isVisible(),false);
  if(name==='computer'){
   await open();const [chooser]=await Promise.all([page.waitForEvent('filechooser'),go.click()]);assert.equal(await sheet.isVisible(),false);await chooser.setFiles(vault);await page.waitForFunction(()=>/^Imported 2 notes/.test(document.querySelector('#importStatus').textContent));
   const got=await page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{return (await l.list()).map(d=>d.title).sort();}finally{l.db.close();}});assert.deepEqual(got,['Ideas','Lisbon']);
  }
  assert.deepEqual(errors,[],name);await context.close();}
  console.log('PASS Obsidian: the sheet shows the way, moves only where motion is welcome, and the chosen vault arrives');
 }finally{await browser.close();server.close();fs.rmSync(path.dirname(vault),{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1);});
