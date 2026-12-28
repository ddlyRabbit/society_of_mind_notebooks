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
// What is on every page: ink by its middle, typed items by their top, the meeting by its place.
const all=page=>page.evaluate(async()=>{const {Library}=await import('./src/library.js'),{InkStore}=await import('./src/ink.js'),l=await new Library().open(),i=await InkStore.open();try{const d=(await l.list())[0],mid=s=>{const y=s.points.map(p=>p.y);return (Math.min(...y)+Math.max(...y))/2;};return await Promise.all(d.pages.map(async p=>({ink:(await i.getPage(d.id,p.id)).map(mid).sort((a,b)=>a-b),typed:d.objects.filter(o=>o.pageId===p.id).sort((a,b)=>a.y-b.y).map(o=>[o.text,o.y]),meeting:d.sections.filter(s=>s.type==='meeting'&&(s.records?.blockLayout?.position?.pageId||s.pageIds[0])===p.id).map(s=>s.records?.blockLayout?.position?.y||0)})));}finally{l.db.close();i.close();}});
const typed=pages=>pages.flatMap((p,n)=>p.typed.map(([t,y])=>[t,n,y]));
async function space(browser,url){
 const {context,page,errors}=await open(browser,url,{viewport:{width:1360,height:900}});await start(page);
 const area=page.locator('#pageArea'),at=async y=>{const r=await page.locator('#inkCanvas').boundingBox();return [r.x+r.width*.3,r.y+r.height*y];};
 const show=async name=>{const tab=page.locator('[data-show='+name+']');if(await tab.isVisible())await tab.click();};
 await show('draw');await page.locator('#pen').click();
 const write=async y=>{const [x,top]=await at(y);await page.mouse.move(x,top);await page.mouse.down();for(let i=1;i<14;i++)await page.mouse.move(x+i*9,top+6*Math.sin(i));await page.mouse.up();await page.waitForTimeout(200);};
 await write(.12);await write(.2);await write(.28);
 await show('insert');await page.locator('#insertText').click();const [x,y]=await at(.34);await page.mouse.click(x,y);await page.locator('.text-lines').waitFor();await page.keyboard.type('Below the line');
 await show('page');await page.locator('#extraSpace').click();await page.waitForTimeout(400);const before=await marks(page);
 assert.equal(before.ink.length,3);assert.equal(before.typed.length,1);assert.equal(await page.locator('#extraSpace').getAttribute('aria-pressed'),'true');
 // Escape leaves everything alone.
 const gap=await at(.16);await page.mouse.move(gap[0]+2,gap[1]);await page.locator('.insert-point').waitFor();await page.keyboard.press('Escape');await page.locator('.insert-point').waitFor({state:'detached'});assert.equal(await page.locator('#extraSpace').getAttribute('aria-pressed'),'false');assert.deepEqual(await marks(page),before);
 // Press, drag down, let go. Everything below follows the pointer while it is held.
 const pull=async(px,arm)=>{await area.evaluate(a=>{a.scrollTop=0;});await page.waitForTimeout(250);const [gx,gy]=await at(.16);if(arm)await page.locator('#extraSpace').click();await page.mouse.move(gx,gy);await page.mouse.down();await page.waitForTimeout(arm?200:650);await page.mouse.move(gx,gy+px/2);await page.mouse.move(gx,gy+px);await page.waitForTimeout(150);const opened=await page.locator('.open-space').evaluate(e=>e.offsetHeight);await shot(page,'space-drag'+(arm?'-button':''));await page.mouse.up();await page.locator('.open-space').waitFor({state:'detached'});await page.waitForTimeout(500);return opened;};
 const height=await page.locator('#inkCanvas').evaluate(c=>c.clientHeight),moved=async(from,px)=>{const now=await marks(page),by=px/height;assert.ok(near(now.ink[0],from.ink[0]),'writing above the line stays');for(const [a,b] of [[now.ink[1],from.ink[1]],[now.ink[2],from.ink[2]],[now.typed[0],from.typed[0]]])assert.ok(near(a,b+by,.006),'below moves with the pointer: '+b+' to '+a+', '+by);return now;};
 let opened=await pull(150,true);assert.ok(Math.abs(opened-150)<14,'opens as far as the pointer went: '+opened);const after=await moved(before,opened);await shot(page,'space-after');
 // One step back, one forward, for writing and typing together.
 await page.locator('#undo').click();await page.waitForTimeout(600);let now=await marks(page);assert.ok(now.ink.every((v,i)=>near(v,before.ink[i]))&&near(now.typed[0],before.typed[0]),'one Undo: '+JSON.stringify(now));
 await page.locator('#redo').click();await page.waitForTimeout(600);now=await marks(page);assert.ok(now.ink.every((v,i)=>near(v,after.ink[i]))&&near(now.typed[0],after.typed[0]),'one Redo: '+JSON.stringify(now));
 // In text mode holding still is enough, with no button and no empty text box left behind.
 await show('insert');await page.locator('#insertText').click();const base=await marks(page);opened=await pull(90,false);assert.ok(opened>60);await moved(base,opened);assert.equal(await page.locator('.text-box').count(),0);
 // Dragging on never asks anything: what no longer fits goes on to the next page, and one Undo brings it back.
 const full=await all(page),inkCount=p=>p.reduce((n,x)=>n+x.ink.length,0);await pull(height*.45,false);await pull(height*.45,false);const spread=await all(page);
 assert.equal(await page.locator('dialog[open]').count(),0);assert.equal(inkCount(spread),inkCount(full));assert.equal(typed(spread).length,1);assert.ok(typed(spread)[0][1]>0,'typed text went on: '+JSON.stringify(spread));assert.ok(spread.every(p=>p.ink.every(v=>v>0&&v<1)));
 await page.locator('#undo').click();await page.waitForTimeout(700);await page.locator('#undo').click();await page.waitForTimeout(900);const back=await all(page);assert.ok(typed(back)[0][1]===0&&near(typed(back)[0][2],typed(full)[0][2])&&back[0].ink.every((v,i)=>near(v,full[0].ink[i])),'back again: '+JSON.stringify(back));
 assert.deepEqual(errors,[]);await context.close();console.log('PASS extra space on a computer: button or hold, follows the pointer, on to the next page, Undo and Redo');
}
const DESKTOP='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',ANDROID='Mozilla/5.0 (Linux; Android 16; CPH2653) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const SEED=async rows=>{const {Library}=await import('./src/library.js'),l=await new Library().open(),d=await l.createNotebook('Phone','ruled'),text=(text,y,h=.05)=>({kind:'text',text,x:.06,y,w:.88,h,color:'#000000',fontSize:.045,fontFamily:'calibri',bold:false,italic:false,align:'left'});for(const [t,y,h] of rows)await l.addObject(d.id,d.pages[0].id,text(t,y,h));const a={binding:null,lockTokens:[]},doc=await l.createSection(d.id,{title:'Meeting · Sunday',type:'meeting',afterPageId:d.pages[0].id,replacePlaceholder:false},a),sec=doc.sections.find(s=>s.type==='meeting');await l.putSectionRecord(d.id,sec.id,'blockLayout','position',{pageId:d.pages[0].id,y:.5},a);l.db.close();};
async function fingers(browser,url){
 for(const [name,size] of [['phone',{width:393,height:852}],['tablet',{width:834,height:1112}]]){
  const {context,page,errors}=await open(browser,url,{viewport:size,isMobile:true,hasTouch:true,userAgent:ANDROID},5);
  await page.evaluate(SEED,[['First',.05],['Second',.2],['Third',.32],['Last',.9]]);await page.reload();await page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await page.locator('.meeting-bar').first().waitFor();await page.waitForTimeout(900);
  const cdp=await context.newCDPSession(page),touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
  const top=await page.evaluate(()=>{const r=document.querySelector('#inkCanvas').getBoundingClientRect();return [r.left+r.width*.7,r.top,r.height];}),place=y=>top[1]+top[2]*y;
  const drag=async(from,px)=>{const x=top[0],y=place(from);await touch('touchStart',x,y);await page.waitForTimeout(800);const held=await page.locator('.open-space').count();for(let i=1;i<=6;i++){await touch('touchMove',x,y+px*i/6);await page.waitForTimeout(30);}await page.waitForTimeout(200);await shot(page,'finger-'+name);const opened=held?await page.locator('.open-space').evaluate(e=>e.offsetHeight):0;await touch('touchEnd');await page.locator('.open-space').waitFor({state:'detached'});await page.waitForTimeout(900);return opened;};
  // A finger that moves at once scrolls; nothing opens.
  const before=await all(page);
  // The meeting stands close below: it moves along instead of being in the way.
  const opened=await drag(.15,110);assert.ok(Math.abs(opened-110)<16,name+' opens '+opened);assert.equal(await page.locator('dialog[open]').count(),0,name+' asks nothing');
  const now=await all(page),by=opened/top[2],was=typed(before),is=typed(now);assert.ok(near(is[0][2],was[0][2]),name);assert.ok(near(is[1][2],was[1][2]+by,.006)&&near(is[2][2],was[2][2]+by,.006),name+': '+JSON.stringify(is));assert.ok(near(now[0].meeting[0],before[0].meeting[0]+by,.006),name+' meeting '+JSON.stringify(now));
  assert.equal(is.length,4);assert.ok(is[3][1]>0,name+': the last line went to the next page '+JSON.stringify(is));await shot(page,'finger-after-'+name);
  await page.locator('#undo').click();await page.waitForTimeout(1200);const back=await all(page);assert.ok(typed(back).every(([t,n,y],i)=>t===was[i][0]&&n===was[i][1]&&near(y,was[i][2]))&&near(back[0].meeting[0],before[0].meeting[0]),name+' one Undo '+JSON.stringify(back));
  if(name==='phone'){// Hold and lift: what can go here. Text is not among it, a tap on the page already types.
   await touch('touchStart',top[0],place(.15));await page.waitForTimeout(800);await touch('touchEnd');await page.locator('.phone-insert[open]').waitFor();assert.deepEqual(await page.locator('.insert-options button').allInnerTexts(),['Meeting','Image','Camera','Voice note','Table']);await shot(page,'insert-list');await page.locator('.phone-insert [aria-label=Close]').click();}
  assert.equal(await page.locator('.note-more').count(),0);
  // Typing is see-through, and the page comes up so that the cursor stays above the keyboard.
  await page.locator('#pageArea').evaluate(a=>{a.scrollTop=0;});await page.waitForTimeout(300);
  await page.touchscreen.tap(size.width/2,place(.43));await page.locator('.text-lines').waitFor();assert.equal(await page.locator('.text-box').evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)');
  const small={...size,height:Math.round(size.height*.58)};await page.setViewportSize(small);await page.waitForTimeout(500);
  const caret=()=>page.evaluate(()=>{const r=getSelection().getRangeAt(0),b=[...r.getClientRects()].at(-1)||getSelection().anchorNode.getBoundingClientRect?.()||getSelection().anchorNode.parentElement.getBoundingClientRect();return b.bottom;});
  let end=await caret();assert.ok(end<small.height-30,name+': an empty line comes up too '+end+' of '+small.height);
  for(let i=0;i<9;i++){await page.keyboard.type('Line '+i);await page.keyboard.press('Enter');await page.waitForTimeout(90);end=await caret();assert.ok(end<small.height-20&&end>60,name+' line '+i+': '+end+' of '+small.height);}
  await shot(page,'typing-'+name);await page.setViewportSize(size);
  assert.deepEqual(errors,[],name);await context.close();}
 console.log('PASS fingers: hold and drag for space, meetings move along, one Undo, the insert list, and the cursor stays above the keyboard');
}
async function lines(browser,url){
 const {context,page}=await open(browser,url);
 // The weight of one line on paper, against the thickness it had before: whole dots, one for each 1600 of width.
 const weight=(width,template)=>page.evaluate(async([w,template])=>{const {drawPaper}=await import('./src/paper.js'),c=document.createElement('canvas');c.width=w;c.height=Math.round(w*1.414);const x=c.getContext('2d');drawPaper(x,c.width,c.height,'blank');const paper=x.getImageData(0,0,1,1).data[0];drawPaper(x,c.width,c.height,template);const rows=Math.round(c.height/(w/48)),column=x.getImageData(0,0,1,c.height).data;let ink=0;for(let i=0;i<column.length;i+=4)ink+=paper-column[i];const full=(paper-0xe2)*.65;return ink/rows/full/Math.max(1,Math.round(w/1600));},[width,template]);
 for(const w of [900,1800,2600])for(const t of ['ruled'])assert.ok(near(await weight(w,t),1.25,.06),t+' '+w+': '+await weight(w,t));
 await context.close();console.log('PASS ruled lines are a quarter thicker on ordinary and sharp screens');
}
async function layouts(browser,url){
 for(const [name,options,touches,expected,small] of [['iPhone',{viewport:{width:393,height:852},isMobile:true,hasTouch:true,userAgent:IPHONE},5,true,true],['iPad, which says it is a Mac',{viewport:{width:834,height:1112},hasTouch:true,userAgent:MAC},5,true,false],['Big tablet, whose browser asks for desktop sites',{viewport:{width:1280,height:800},isMobile:true,hasTouch:true,userAgent:DESKTOP},10,true,false],['Laptop with a touch screen',{viewport:{width:1280,height:800},userAgent:DESKTOP},10,false,false],['Mac',{viewport:{width:1280,height:800},userAgent:MAC},0,false,false]]){
  const {context,page,errors}=await open(browser,url,options,touches);assert.equal(await page.evaluate(()=>document.body.classList.contains('android-notes')),expected,name);
  assert.equal(await page.locator('#accountsMenu').count(),expected?1:0,name);await shot(page,'layout-'+name.split(/[ ,]/)[0]+'-library');await start(page);assert.equal(await page.evaluate(()=>document.body.classList.contains('phone-paper')),small,name);
  if(small)assert.ok(await page.locator('#phoneAdd').isVisible());await shot(page,'layout-'+name.split(/[ ,]/)[0]+'-page');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' fits');
  if(expected)assert.ok(await page.locator('#extraSpace').isHidden(),name+': a held finger opens space, no button needed');
  assert.deepEqual(errors,[],name);await context.close();}
 console.log('PASS phones and tablets get their layout in any browser, computers do not');
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/',browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),args:['--no-sandbox']});
 const parts={space,fingers,lines,layouts},only=process.env.PART?.split(','),done=await Promise.allSettled(Object.entries(parts).filter(([n])=>!only||only.includes(n)).map(([,run])=>run(browser,url)));await browser.close();server.close();
 const failed=done.filter(d=>d.status==='rejected');for(const f of failed)console.error(f.reason);process.exit(failed.length?1:0);
})();
