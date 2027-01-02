// Extra space, line thickness and which layout a phone, a tablet and a computer get.
// CHROMIUM names the browser; PLAYWRIGHT the package, when it is not beside the tests.
const {chromium}=require(process.env.PLAYWRIGHT||'playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../web'),types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/json','.wasm':'application/wasm'};
const server=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!f.startsWith(root)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
const near=(a,b,by=.004)=>Math.abs(a-b)<by,shots=process.env.SHOTS,IPHONE='Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1',MAC='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15';
async function open(browser,url,options={},touches=0){
 const context=await browser.newContext({serviceWorkers:'block',...options});await context.addInitScript(n=>{/* What the browser only tells the page, such as sizes that chase each other. */window.addEventListener('error',e=>console.error('page error: '+e.message));globalThis.notebooksQuiet=true;localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done');if(n)Object.defineProperty(Navigator.prototype,'maxTouchPoints',{get:()=>n});},touches);
 const page=await context.newPage(),errors=[];page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.text().startsWith('page error: ')&&!errors.includes(m.text()))errors.push(m.text());});await page.goto(url);await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);return {context,page,errors};
}
// The drawer, opened unless the app is just doing that itself.
async function drawer(page){const open=()=>page.evaluate(()=>{const n=document.querySelector('#newNotebook').getBoundingClientRect(),l=document.querySelector('#library').getBoundingClientRect();return n.width>0&&l.width>0&&l.left>=0;});for(let i=0;i<8&&!await open();i++){await page.waitForTimeout(400);if(await open())return;await page.locator('#libraryToggle').click({timeout:3000}).catch(()=>{});await page.waitForTimeout(400);}}
async function start(page){await drawer(page);await page.locator('#newNotebook').click();await page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await page.waitForTimeout(400);}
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
 // Everything below stands on the next page: only that page changes, and Undo works on the page where it was dragged.
 await page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open(),d=await l.createNotebook('Beside','ruled',{pages:2});await l.addObject(d.id,d.pages[1].id,{kind:'text',text:'Next door',x:.1,y:.2,w:.6,h:.05,color:'#000000',fontSize:.0165,fontFamily:'calibri',bold:false,italic:false,align:'left'});l.db.close();});
 await page.reload();await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);await page.locator('#documents .document',{hasText:'Beside'}).click();await page.waitForFunction(()=>document.querySelector('#docName')?.value==='Beside'&&document.querySelector('#pageFrame')?.dataset.pageReady==='true');await page.waitForTimeout(500);
 const beside=()=>page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open(),d=(await l.list()).find(x=>x.title==='Beside');l.db.close();return [d.pages.length,d.pages.findIndex(p=>p.id===d.objects[0].pageId),d.objects[0].y];}),is=async(want,what)=>{for(let i=0;i<60;i++){const [,n,y]=await beside();if(n===1&&near(y,want,.003))return;await page.waitForTimeout(100);}assert.fail(what+': '+JSON.stringify(await beside()));};
 await show('page');await pull(120,true);const [,,made]=await beside();assert.ok(made>.25&&made<.4,'the next page made room: '+made);await page.locator('#undo').click();await is(.2,'Undo on the page beside it');await page.locator('#redo').click();await is(made,'and Redo');
 for(const b of ['undo','redo','undo','redo','undo'])await page.locator('#'+b).evaluate(e=>e.click());await page.waitForTimeout(400);await is(.2,'every one of five quick presses counts');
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
/** Dragging up closes empty space, and only that: on one page, over the edge of a page, and empty pages at the end. */
async function close(browser,url){
 for(const [name,size] of [['phone',{width:393,height:852}],['tablet',{width:834,height:1112}],['computer',{width:1360,height:900}]]){
  const touched=name!=='computer',{context,page,errors}=await open(browser,url,{viewport:size,...(touched?{isMobile:true,hasTouch:true,userAgent:ANDROID}:{userAgent:DESKTOP})},touched?5:0);
  // One line, a wide gap, two lines with handwriting beside them; the next page starts lower down; then two empty pages.
  await page.evaluate(async()=>{const {Library}=await import('./src/library.js'),{InkStore}=await import('./src/ink.js'),l=await new Library().open(),i=await InkStore.open(),d=await l.createNotebook('Gaps','ruled');let doc=d;for(let n=0;n<3;n++)doc=await l.addPage(d.id,'ruled',doc.pages.at(-1).id);const text=(t,p,y)=>l.addObject(d.id,doc.pages[p].id,{kind:'text',text:t,x:.06,y,w:.6,h:.04,color:'#000000',fontSize:.03,fontFamily:'calibri',bold:false,italic:false,align:'left'});await text('One',0,.05);await text('Two',0,.45);await text('Three',0,.52);await text('Four',1,.2);await text('Five',1,.3);
   await i.addStroke(d.id,doc.pages[0].id,{tool:'pen',color:'#000000',width:.004,points:Array.from({length:9},(_,k)=>({x:.75+k*.01,y:.47+(k%2)*.01,pressure:.6}))});l.db.close();i.close();});
  await page.reload();await page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await page.waitForTimeout(700);
  const cdp=await context.newCDPSession(page),finger=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]}),whole=await page.locator('#inkCanvas').evaluate(c=>c.clientHeight);
  // Holds at a height of a page and drags by so much of a page; returns what the page showed under the finger.
  const drag=async(n,y,by)=>{const at=await page.evaluate(async([n,y,h])=>{const a=document.querySelector('#pageArea'),root=document.querySelector('.continuous-pages'),title=Math.max(0,...[...root.querySelectorAll('.page-inset')].map(e=>e.offsetTop+e.offsetHeight));a.scrollTop=Math.max(0,title+(n+y)*h-a.clientHeight*.62);await new Promise(r=>setTimeout(r,600));const r=root.getBoundingClientRect();return {x:r.left+r.width*.93,y:r.top+title+(n+y)*h};},[n,y,whole]);
   const px=by*whole,steps=8;if(touched){await finger('touchStart',at.x,at.y);await page.waitForTimeout(800);for(let i=1;i<=steps;i++){await finger('touchMove',at.x,at.y+px*i/steps);await page.waitForTimeout(40);}}else{const tab=page.locator('[data-show=page]');if(await tab.isVisible())await tab.click();await page.locator('#extraSpace').click();await page.mouse.move(at.x,at.y);await page.mouse.down();await page.waitForTimeout(500);for(let i=1;i<=steps;i++){await page.mouse.move(at.x,at.y+px*i/steps);await page.waitForTimeout(40);}}
   await page.waitForTimeout(300);const tall=await page.evaluate(()=>document.querySelector('.continuous-pages').offsetHeight);await shot(page,'close-'+name+'-'+n);if(touched)await finger('touchEnd');else await page.mouse.up();await page.locator('.open-space').waitFor({state:'detached'});await page.waitForTimeout(900);assert.equal(await page.locator('dialog[open]').count(),0);assert.equal(await page.locator('#toast.show').count(),0,await page.locator('#toast').textContent());return tall;};
  const list=async()=>(await all(page)).flatMap((p,n)=>[...p.typed.map(([t,y])=>[t,n,y]),...p.ink.map(y=>['ink',n,y])]),find=(l,t)=>l.find(x=>x[0]===t),height=await page.evaluate(()=>document.querySelector('.continuous-pages').offsetHeight),start=await list();
  // A little: everything below comes up by that much, under the finger already, and what is above stays.
  const seen=await drag(0,.3,-.12);assert.ok(Math.abs(height-seen-.12*whole)<whole*.02,name+' the page closes while dragging: '+(height-seen)/whole);let now=await list();
  for(const t of ['Two','Three','ink'])assert.ok(near(find(now,t)[2],find(start,t)[2]-.12,.012),name+' '+t+' '+JSON.stringify(now));assert.deepEqual(find(now,'One'),find(start,'One'));assert.deepEqual(find(now,'Four'),find(start,'Four'));
  // Far too much: it stops below what is there, and nothing is covered.
  await drag(0,.2,-.5);now=await list();const gap=find(now,'Two')[2]-(find(now,'One')[2]+.04);assert.ok(gap>.004&&gap<.035,name+' stops below the line above: '+gap);assert.ok(near(find(now,'Three')[2]-find(now,'Two')[2],.07),name);
  await page.locator('#undo').click();await page.waitForTimeout(800);await page.locator('#undo').click();await page.waitForTimeout(900);now=await list();for(const [t,n,y] of start)assert.ok(find(now,t)[1]===n&&near(find(now,t)[2],y),name+' two Undos: '+JSON.stringify(now));
  // Nothing below on this page: the next page comes up over the edge, and its lines stay whole.
  await drag(0,.8,-.4);now=await list();assert.ok(find(now,'Four')[1]===0&&find(now,'Four')[2]>.56&&find(now,'Four')[2]+.04<1,name+' over the edge: '+JSON.stringify(now));assert.equal(now.length,start.length);assert.ok(now.every(([,,y])=>y>=0&&y<1));await page.locator('#undo').click();await page.waitForTimeout(1200);now=await list();for(const [t,n,y] of start)assert.ok(find(now,t)[1]===n&&near(find(now,t)[2],y),name+' back over the edge: '+JSON.stringify(now));
  // After the last line there are only empty pages: one of them goes, and comes back.
  const pages=(await all(page)).length;await drag(1,.6,-.2);assert.equal((await all(page)).length,pages-1,name+' an empty page less');await page.locator('#undo').click();await page.waitForTimeout(1200);assert.equal((await all(page)).length,pages,name+' and back');
  assert.deepEqual(errors,[],name);await context.close();
 }
 console.log('PASS dragging up closes empty space, follows the finger, stops at what is written, over the edge of a page, one Undo each');
}
/** It only ever makes room: with nothing below, on a full page, for a line of text and for a voice note. Nothing asks. */
async function room(browser,url){
 const quiet=async(page,what)=>{assert.equal(await page.locator('dialog[open]').count(),0,what+' asks nothing');assert.equal(await page.locator('#toast.show').count(),0,what+' refuses nothing: '+await page.locator('#toast').textContent());};
 for(const [name,size] of [['phone',{width:393,height:852}],['tablet',{width:834,height:1112}],['computer',{width:1360,height:900}]]){
  const touched=name!=='computer',{context,page,errors}=await open(browser,url,{viewport:size,...(touched?{isMobile:true,hasTouch:true,userAgent:ANDROID}:{userAgent:DESKTOP})},touched?5:0);await start(page);
  const cdp=await context.newCDPSession(page),finger=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]}),ready=()=>page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');
  const pull=async()=>{const r=await page.locator('#inkCanvas').boundingBox(),x=r.x+r.width*.6,y=Math.max(r.y,80)+140;if(touched){await finger('touchStart',x,y);await page.waitForTimeout(800);for(let i=1;i<=5;i++){await finger('touchMove',x,y+24*i);await page.waitForTimeout(30);}await finger('touchEnd');}else{const tab=page.locator('[data-show=page]');if(await tab.isVisible())await tab.click();await page.locator('#extraSpace').click();await page.mouse.move(x,y);await page.mouse.down();await page.waitForTimeout(200);await page.mouse.move(x,y+60);await page.mouse.move(x,y+120);await page.waitForTimeout(150);await page.mouse.up();}await page.locator('.open-space').waitFor({state:'detached'});await page.waitForTimeout(900);};
  // An empty page: there is a page more, and one Undo takes it back.
  const before=(await all(page)).length;await pull();assert.equal((await all(page)).length,before+1,name+' adds a page');await quiet(page,name);await page.locator('#undo').click();await page.waitForTimeout(1000);assert.equal((await all(page)).length,before,name+' one Undo');
  if(name==='phone'){
   // A page full of typed lines. A tap between two of them opens a line right there, and the rest moves down.
   await page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open(),d=(await l.list())[0];for(let i=0;i<19;i++)await l.addObject(d.id,d.pages[0].id,{kind:'text',text:'Row '+i,x:.06,y:.02+i*.05,w:.88,h:.036,color:'#000000',fontSize:.03,fontFamily:'calibri',bold:false,italic:false,align:'left'});l.db.close();});
   await page.reload();await ready();await page.waitForTimeout(700);const r=await page.locator('#inkCanvas').boundingBox();
   await page.touchscreen.tap(r.x+r.width*.5,r.y+r.height*(.02+6*.05-.007));await page.locator('.text-lines').waitFor();await quiet(page,'typing on a full page');await page.keyboard.type('Between');await page.waitForTimeout(200);await shot(page,'room-full-page');await page.locator('#phoneDone').click();await page.locator('.text-lines').waitFor({state:'detached'});await page.waitForTimeout(600);
   const now=typed(await all(page));assert.deepEqual(now.map(([t])=>t),[...Array.from({length:6},(_,i)=>'Row '+i),'Between',...Array.from({length:13},(_,i)=>'Row '+(i+6))],'in its place, and nothing lost');
   // A voice note on a full page goes on to the next one.
   await page.locator('#pageArea').evaluate(a=>{a.scrollTop=0;});await page.waitForTimeout(400);const at=await page.locator('#inkCanvas').boundingBox();await finger('touchStart',at.x+at.width*.98,Math.max(at.y,90)+150);await page.waitForTimeout(800);await finger('touchEnd');await page.locator('.phone-insert[open]').waitFor();await page.locator('.insert-options button',{hasText:'Voice note'}).click();
   const voice=page.locator('.object-dialog');await voice.getByRole('button',{name:'Record',exact:true}).click();await voice.getByText(/Recording · 0:0[1-9]/).waitFor();await voice.getByRole('button',{name:'Stop and save'}).click();await page.getByText('Voice note saved.').waitFor();
   const where=await page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open(),d=(await l.list())[0],o=d.objects.find(o=>o.kind==='audio');l.db.close();const under=d.objects.some(x=>x!==o&&x.pageId===o.pageId&&!x.paperBackground&&x.y<o.y+o.h&&x.y+x.h>o.y&&x.x<o.x+o.w&&x.x+x.w>o.x);return {page:d.pages.findIndex(p=>p.id===o.pageId),under};});assert.ok(where.page>0&&!where.under,'the voice note covers nothing: '+JSON.stringify(where));
  }
  assert.deepEqual(errors,[],name);await context.close();
 }
 console.log('PASS it just makes room: a page more when nothing stands below, a line where someone taps a full page, a voice note on the next');
}
// Let go while moving, the page itself goes on and slows down. A touch stops it and does nothing else.
async function glide(browser,url){
 const top=p=>p.locator('#pageArea').evaluate(a=>a.scrollTop),rest=async p=>{let was=-1,now=await top(p);const from=Date.now();while(was!==now&&Date.now()-from<8000){await p.waitForTimeout(150);was=now;now=await top(p);}return now;};
 const many=async p=>{await p.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open();await l.createNotebook('Long','ruled',{pages:9});l.db.close();});await p.reload();await p.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);if(await p.locator('#editor').isHidden()){await drawer(p);await p.locator('#documents .document').first().click();}await p.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await p.waitForTimeout(700);};
 for(const [name,size,tab] of [['phone',{width:393,height:852},'insert'],['phone, drawing',{width:393,height:852},'draw'],['tablet',{width:1180,height:820},'draw'],['tablet, text',{width:834,height:1112},'insert'],['laptop with a touch screen',{width:1360,height:900},'insert']]){
  const laptop=/laptop/.test(name);
  const {context,page,errors}=await open(browser,url,{viewport:size,hasTouch:true,...(laptop?{userAgent:DESKTOP}:{isMobile:true,userAgent:ANDROID})},5);await many(page);
  const cdp=await context.newCDPSession(page),touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]}),x=size.width*.6;
  if(tab==='draw'){await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y:500,pointerType:'pen'});await page.waitForTimeout(250);const b=page.locator('[data-show=draw]');await b.click();if(!await page.locator('#pen').isVisible())await b.click();await page.locator('#pen').click();}
  // still: held in place before letting go.
  const flick=async(px,still)=>{let y=size.height*(px<0?.75:.4);await touch('touchStart',x,y);for(let i=1;i<=8;i++){await page.waitForTimeout(12);await touch('touchMove',x,y+=px/8);}if(still)await page.waitForTimeout(260);await touch('touchEnd');return top(page);};
  // A machine that stalls between the last movement and letting go has held the page still; then once more.
  const goes=async(px,least)=>{let far=0;for(let i=0;i<4&&far<least;i++){const from=await flick(px);far=Math.abs(await rest(page)-from);}return far;};
  let at=await flick(-240,true);await page.waitForTimeout(500);assert.ok(Math.abs(await top(page)-at)<3,name+': held still it stays');
  let far=await goes(-240,220);assert.ok(far>=220,name+' goes on: '+far);far=await goes(200,120);assert.ok(far>=120,name+' and back: '+far);
  // A tap on the moving page stops it: no text box, nothing drawn.
  for(let i=0;i<4;i++){const from=await flick(-260);await page.waitForTimeout(60);if(await top(page)>from+5)break;await rest(page);}
  await touch('touchStart',x,400);await page.waitForTimeout(30);const caught=await top(page);await touch('touchEnd');await page.waitForTimeout(500);assert.ok(Math.abs(await top(page)-caught)<3,name+': a touch stops it');assert.equal(await page.locator('.text-lines').count(),0,name+': and writes nothing');
  assert.ok((await all(page)).every(p=>!p.ink.length&&!p.typed.length),name);
  // The page to write on is one that is in view where it came to rest.
  await page.waitForFunction(()=>{const f=document.querySelector('#pageFrame').getBoundingClientRect(),a=document.querySelector('#pageArea').getBoundingClientRect();return Math.min(f.bottom,a.bottom)-Math.max(f.top,a.top)>=Math.min(a.height,f.height)*.17;}).catch(()=>assert.fail(name+': a page in view is the active one'));
  assert.deepEqual(errors,[],name);await context.close();}
 const {context,page,errors}=await open(browser,url,{viewport:{width:1360,height:900},userAgent:DESKTOP});await many(page);const r=await page.locator('#pageArea').boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2; const cdp=await context.newCDPSession(page);for(let i=0;i<14;i++){await cdp.send('Input.dispatchMouseEvent',{type:'mouseWheel',x,y,deltaX:0,deltaY:31});await page.waitForTimeout(12);}const at=await top(page),on=await rest(page)-at;
 // Windows and macOS let it glide by themselves, which only a real touchpad shows; there the app stays out of it.
 if(await page.evaluate(()=>/Linux/.test(navigator.platform)))assert.ok(on>150,'two fingers on a touchpad: '+on);else assert.equal(on,0,'the app adds nothing to the glide of the system');
 assert.deepEqual(errors,[]);await context.close();console.log('PASS the page glides on when it is let go, on phone, tablet and computer, and a touch stops it');
}
// Each of pen, pencil and highlighter keeps its own width; what is on the page stays as it was. New notebooks have two pages.
async function sizes(browser,url){
 for(const [name,options,touches,tools] of [['computer',{viewport:{width:1360,height:900},userAgent:DESKTOP},0,['pen','highlighter']],['tablet',{viewport:{width:1180,height:820},isMobile:true,hasTouch:true,userAgent:ANDROID},5,['pen','pencil','highlighter']],['phone',{viewport:{width:393,height:852},isMobile:true,hasTouch:true,userAgent:ANDROID},5,['pen','pencil','highlighter']]]){
  const {context,page,errors}=await open(browser,url,options,touches);await start(page);await page.waitForTimeout(400);const cdp=await context.newCDPSession(page),pen=(type,x,y,down)=>cdp.send('Input.dispatchMouseEvent',{type,x,y,pointerType:'pen',button:type==='mouseMoved'&&!down?'none':'left',buttons:down?1:0,force:down?.5:0});
  const box=await page.locator('#inkCanvas').boundingBox();await pen('mouseMoved',box.x+90,box.y+90);await page.waitForTimeout(250);const drawing=async()=>{const b=page.locator('[data-show=draw]');if(!await page.locator('#pen').isVisible()){await b.click();if(!await page.locator('#pen').isVisible())await b.click();}};
  let y=box.y+130;const line=async()=>{y+=34;const x=box.x+60;await pen('mousePressed',x,y,1);for(let i=1;i<=14;i++)await pen('mouseMoved',x+i*8,y+3*Math.sin(i),1);await pen('mouseReleased',x+112,y);await page.waitForTimeout(160);};
  const set=async(tool,step)=>{await drawing();await page.locator('#'+tool).click();await page.locator('#strokeSize').click();const s=page.locator('.stroke-size input');assert.equal(await s.getAttribute('aria-label'),{pen:'Pen',pencil:'Pencil',highlighter:'Marker'}[tool]+' width');await s.fill(String(step));const b=await page.locator('.stroke-size').boundingBox();assert.ok(b.x>=0&&b.x+b.width<=options.viewport.width&&b.y+b.height<=options.viewport.height,name+' fits');await page.keyboard.press('Escape');await page.locator('.stroke-size').waitFor({state:'detached'});};
  const drawn=()=>page.evaluate(async()=>{const {Library}=await import('./src/library.js'),{InkStore}=await import('./src/ink.js'),l=await new Library().open(),i=await InkStore.open(),d=(await l.list())[0],s=await i.getPage(d.id,d.pages[0].id);l.db.close();return {pages:d.pages.length,widths:s.map(x=>[x.tool,x.width])};});
  for(const t of tools){await drawing();await page.locator('#'+t).click();await line();}for(const [i,t] of tools.entries()){await set(t,[7,1,5][i]);await line();}for(const t of tools){await drawing();await page.locator('#'+t).click();await line();}
  const {pages,widths}=await drawn(),n=tools.length;assert.equal(pages,2,'a new notebook has two pages');assert.equal(widths.length,n*3,JSON.stringify(widths));
  tools.forEach((t,i)=>{const [was,is,later]=[0,1,2].map(k=>widths[k*n+i]);assert.deepEqual([was[0],is[0],later[0]],[t,t,t]);assert.ok(near(is[1]/was[1],2**(([7,1,5][i]-3)/2),.01),name+' '+t+' '+is[1]/was[1]);assert.equal(later[1],is[1],'each keeps its own');});
  await shot(page,'sizes-'+name);
  // The tools take one row on a tablet, lying down and standing up; a second one would be taken from the page.
  if(name==='tablet')for(const width of [1280,800]){await page.setViewportSize({width,height:820});await page.waitForFunction(()=>document.querySelector('.bar').offsetHeight<60,null,{timeout:6000}).catch(()=>assert.fail('two rows of tools at '+width));assert.ok(await page.getByRole('button',{name:'Ink to text',exact:true}).isVisible());}
await page.reload();await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('som-stroke-size-v1')).pen),7,'also after a restart');assert.deepEqual(errors,[],name);await context.close();}
 console.log('PASS pen, pencil and highlighter each keep their own width, and a new notebook has two pages');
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
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/',browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),args:['--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']});
 const parts={space,fingers,room,close,glide,sizes,lines,layouts},only=process.env.PART?.split(','),done=await Promise.allSettled(Object.entries(parts).filter(([n])=>!only||only.includes(n)).map(([,run])=>run(browser,url)));await browser.close();server.close();
 const failed=done.filter(d=>d.status==='rejected');for(const f of failed)console.error(f.reason);process.exit(failed.length?1:0);
})();
