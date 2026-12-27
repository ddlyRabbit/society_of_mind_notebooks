// Extra space, line thickness and which layout a phone, a tablet and a computer get.
// CHROMIUM names the browser; PLAYWRIGHT the package, when it is not beside the tests.
const {chromium}=require(process.env.PLAYWRIGHT||'playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../web'),types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/json','.wasm':'application/wasm'};
const server=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!f.startsWith(root)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
const near=(a,b,by=.004)=>Math.abs(a-b)<by,shots=process.env.SHOTS,IPHONE='Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1',MAC='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15';
async function open(browser,url,options={},touches=0){
 const context=await browser.newContext({serviceWorkers:'block',...options});await context.addInitScript(n=>{localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done');if(n)Object.defineProperty(Navigator.prototype,'maxTouchPoints',{get:()=>n});},touches);
 const page=await context.newPage(),errors=[];page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);return {context,page,errors};
}
async function start(page){if(!await page.locator('#newNotebook').isVisible()||!await page.locator('#library').evaluate(e=>e.getBoundingClientRect().left>=0))await page.locator('#libraryToggle').click();await page.locator('#newNotebook').click();await page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await page.waitForTimeout(400);}
const shot=(page,name)=>shots?page.screenshot({path:path.join(shots,name+'.png')}):null;
// What is on the first page: the middle of each stroke and the top of each typed item, by height.
const marks=page=>page.evaluate(async()=>{const {Library}=await import('./src/library.js'),{InkStore}=await import('./src/ink.js'),l=await new Library().open(),i=await InkStore.open();try{const d=(await l.list())[0],pg=d.pages[0].id,mid=s=>{const y=s.points.map(p=>p.y);return (Math.min(...y)+Math.max(...y))/2;};const pages=await i.pageIds(d.id);return {ink:(pages.length?await i.getPage(d.id,pg):[]).map(mid).sort((a,b)=>a-b),typed:d.objects.filter(o=>o.pageId===pg).map(o=>o.y).sort((a,b)=>a-b),pages:d.pages.length};}finally{l.db.close();i.close();}});
async function space(browser,url){
 const {context,page,errors}=await open(browser,url,{viewport:{width:1360,height:900}});await start(page);
 const area=page.locator('#pageArea'),at=async y=>{const r=await page.locator('#inkCanvas').boundingBox();return [r.x+r.width*.3,r.y+r.height*y];};
 const show=async name=>{const tab=page.locator('[data-show='+name+']');if(await tab.isVisible())await tab.click();};
 await show('draw');await page.locator('#pen').click();
 const write=async y=>{const [x,top]=await at(y);await page.mouse.move(x,top);await page.mouse.down();for(let i=1;i<14;i++)await page.mouse.move(x+i*9,top+6*Math.sin(i));await page.mouse.up();await page.waitForTimeout(200);};
 await write(.12);await write(.2);await write(.28);
 await show('insert');await page.locator('#insertText').click();const [x,y]=await at(.34);await page.mouse.click(x,y);await page.locator('.text-lines').waitFor();await page.keyboard.type('Below the line');
 await show('page');const before=await (async()=>{await page.locator('#extraSpace').click();await page.waitForTimeout(400);return marks(page);})();
 assert.equal(before.ink.length,3);assert.equal(before.typed.length,1);assert.equal(await page.locator('#extraSpace').getAttribute('aria-pressed'),'true');
 // Escape leaves everything alone.
 const gap=await at(.16);await page.mouse.move(gap[0]+2,gap[1]);await page.locator('.insert-point').waitFor();await page.keyboard.press('Escape');await page.locator('.insert-point').waitFor({state:'detached'});assert.equal(await page.locator('#extraSpace').getAttribute('aria-pressed'),'false');assert.deepEqual(await marks(page),before);
 await page.locator('#extraSpace').click();await page.mouse.move(gap[0]+4,gap[1]);await page.locator('.insert-point').waitFor();await shot(page,'space-line');await page.mouse.down();await page.mouse.up();
 await page.waitForFunction(()=>!document.querySelector('.insert-point'));await page.waitForTimeout(600);const after=await marks(page);await shot(page,'space-after');
 assert.ok(near(after.ink[0],before.ink[0]),'writing above the line stays');for(const [a,b] of [[after.ink[1],before.ink[1]],[after.ink[2],before.ink[2]],[after.typed[0],before.typed[0]]])assert.ok(near(a,b+.16),'below moves by one gap: '+b+' to '+a);
 // One step back, one forward, for writing and typing together.
 await page.locator('#undo').click();await page.waitForTimeout(600);let now=await marks(page);assert.ok(now.ink.every((v,i)=>near(v,before.ink[i]))&&near(now.typed[0],before.typed[0]),'one Undo: '+JSON.stringify(now));
 await page.locator('#redo').click();await page.waitForTimeout(600);now=await marks(page);assert.ok(now.ink.every((v,i)=>near(v,after.ink[i]))&&near(now.typed[0],after.typed[0]),'one Redo: '+JSON.stringify(now));
 // A full page says so and offers a page instead of pushing anything over the edge.
 await area.evaluate(a=>{a.scrollTop=0;});await page.waitForTimeout(300);
 for(let i=0;i<8&&!await page.getByText('There isn’t room',{exact:false}).isVisible();i++){await page.locator('#extraSpace').click();const p=await at(.16);await page.mouse.move(p[0]+i,p[1]);await page.mouse.down();await page.mouse.up();await page.waitForTimeout(500);}
 assert.ok(await page.getByText('There isn’t room',{exact:false}).isVisible());now=await marks(page);assert.ok(now.ink.every(v=>v<1)&&now.typed[0]<1);const count=now.pages;await page.getByRole('button',{name:'Add page',exact:true}).click();await page.waitForTimeout(700);assert.equal((await marks(page)).pages,count+1);
 assert.deepEqual(errors,[]);await context.close();console.log('PASS extra space: line, Escape, writing and typing move together, one Undo and Redo, a full page');
}
async function lines(browser,url){
 const {context,page}=await open(browser,url);
 // The weight of one line on paper, against the thickness it had before: whole dots, one for each 1600 of width.
 const weight=(width,template)=>page.evaluate(async([w,template])=>{const {drawPaper}=await import('./src/paper.js'),c=document.createElement('canvas');c.width=w;c.height=Math.round(w*1.414);const x=c.getContext('2d');drawPaper(x,c.width,c.height,'blank');const paper=x.getImageData(0,0,1,1).data[0];drawPaper(x,c.width,c.height,template);const rows=Math.round(c.height/(w/48)),column=x.getImageData(0,0,1,c.height).data;let ink=0;for(let i=0;i<column.length;i+=4)ink+=paper-column[i];const full=(paper-0xe2)*.65;return ink/rows/full/Math.max(1,Math.round(w/1600));},[width,template]);
 for(const w of [900,1800,2600])for(const t of ['ruled'])assert.ok(near(await weight(w,t),1.25,.06),t+' '+w+': '+await weight(w,t));
 await context.close();console.log('PASS ruled lines are a quarter thicker on ordinary and sharp screens');
}
async function layouts(browser,url){
 for(const [name,options,touches,expected,small] of [['iPhone',{viewport:{width:393,height:852},isMobile:true,hasTouch:true,userAgent:IPHONE},5,true,true],['iPad, which says it is a Mac',{viewport:{width:834,height:1112},hasTouch:true,userAgent:MAC},5,true,false],['Mac',{viewport:{width:1280,height:800},userAgent:MAC},0,false,false]]){
  const {context,page,errors}=await open(browser,url,options,touches);assert.equal(await page.evaluate(()=>document.body.classList.contains('android-notes')),expected,name);
  assert.equal(await page.locator('#accountsMenu').count(),expected?1:0,name);await shot(page,'layout-'+name.split(/[ ,]/)[0]+'-library');await start(page);assert.equal(await page.evaluate(()=>document.body.classList.contains('phone-paper')),small,name);
  if(small)assert.ok(await page.locator('#phoneAdd').isVisible());await shot(page,'layout-'+name.split(/[ ,]/)[0]+'-page');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' fits');
  if(expected&&!small){// On a tablet a finger places the line.
   await page.locator('[data-show=page]').tap();await page.locator('#extraSpace').tap();const r=await page.locator('#pageArea').boundingBox();await page.touchscreen.tap(r.x+r.width/2,r.y+r.height*.7);await page.getByText('already room here',{exact:false}).waitFor();}
  assert.deepEqual(errors,[],name);await context.close();}
 console.log('PASS iPhone and iPad browsers get the phone and tablet layout, a Mac does not');
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/',browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),args:['--no-sandbox']});
 const done=await Promise.allSettled([space(browser,url),lines(browser,url),layouts(browser,url)]);await browser.close();server.close();
 const failed=done.filter(d=>d.status==='rejected');for(const f of failed)console.error(f.reason);process.exit(failed.length?1:0);
})();
