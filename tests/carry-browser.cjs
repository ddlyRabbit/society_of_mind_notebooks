// What is on a page follows the finger or the mouse on to the next page: pictures, tables, text and voice notes. A
// selected picture is resized with two fingers or at its corner, and takes a caption while the keyboard is up. A meeting
// that is dragged over the contents or another meeting covers neither. On a phone, a tablet and a computer.
// CHROMIUM names the browser; PLAYWRIGHT the package, when it is not beside the tests.
const {chromium}=require(process.env.PLAYWRIGHT||'playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../web'),types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/json','.wasm':'application/wasm'};
const server=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!f.startsWith(root)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
const UA='Mozilla/5.0 (Linux; Android 16; CPH2653) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const DEVICES={phone:{viewport:{width:393,height:852},isMobile:true,hasTouch:true,userAgent:UA},tablet:{viewport:{width:1280,height:800},isMobile:true,hasTouch:true,userAgent:UA},computer:{viewport:{width:1280,height:900}}};
const seed=async({items,meetings})=>{
 const {Library,sha256}=await import('./src/library.js'),{prepareImage,createImageObject}=await import('./src/objects.js'),{pcmWav}=await import('./src/audio.js'),l=await new Library().open(),a={binding:null,lockTokens:[]},d=await l.createNotebook('Field notes','ruled');
 let doc=d;while(doc.pages.length<3)doc=await l.addPage(d.id,'ruled',doc.pages.at(-1).id);const pages=doc.pages.map(p=>p.id),style={color:'#000000',fontSize:.03,fontFamily:'calibri',bold:false,italic:false,align:'left'};
 for(const [kind,page,y,text] of items){
  if(kind==='image'){const c=document.createElement('canvas');c.width=600;c.height=400;const x=c.getContext('2d');x.fillStyle='#2a7';x.fillRect(0,0,600,400);const img=await prepareImage(new File([await new Promise(r=>c.toBlob(r,'image/png'))],'p.png',{type:'image/png'}));await l.addObject(d.id,pages[page],{...createImageObject(img),x:.25,y,w:.5,h:.5*(2/3)*(595.28/841.89)},{bytes:img.bytes});}
  else if(kind==='audio'){const wav=pcmWav(new Float32Array(16000));await l.addObject(d.id,pages[page],{kind,x:.09,y,w:.62,h:.09,name:'Voice note',assetHash:await sha256(wav),assetSize:wav.length,mime:'audio/wav',durationMs:1000},{bytes:wav});}
  else await l.addObject(d.id,pages[page],{kind:'text',x:.06,y,w:.8,h:kind==='table'?.12:.08,...style,text:text||(kind==='table'?'a\tb\nc\td':'Some words to move'),...(kind==='table'?{table:{widths:[.5,.5]}}:{})});
 }
 for(const [title,page,y] of meetings||[]){const before=new Set((await l.get(d.id)).sections.map(s=>s.id)),made=await l.createSection(d.id,{title,type:'meeting',afterPageId:pages.at(-1),replacePlaceholder:false},a),sec=made.sections.find(s=>s.type==='meeting'&&!before.has(s.id));await l.putSectionRecord(d.id,sec.id,'blockLayout','position',{pageId:pages[page],y},a);}
 l.db.close();
};
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/',browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),args:['--no-sandbox']}),shots=process.env.SHOTS;
 async function open(name,data){
  const finger=name!=='computer',context=await browser.newContext({...DEVICES[name],serviceWorkers:'block'});await context.addInitScript(()=>{globalThis.notebooksQuiet=true;localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done');});
  const page=await context.newPage(),errors=[];page.setDefaultTimeout(9000);page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});await page.goto(url);await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);await page.evaluate(seed,data);await page.reload();
  const ready=()=>page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await ready();await page.waitForTimeout(700);if(name==='computer'){const b=page.locator('#insertText');if(!await b.isVisible())await page.locator('[data-show=insert]').click();await b.click();}
  const cdp=finger?await context.newCDPSession(page):null,touch=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y],id)=>({x,y,id}))}),wait=ms=>page.waitForTimeout(ms);
  const read=()=>page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{const d=(await l.list())[0],at=id=>d.pages.findIndex(p=>p.id===id);return {meetings:d.sections.filter(s=>s.type==='meeting').map(s=>({title:s.title,page:at(s.records.blockLayout.position.pageId),y:s.records.blockLayout.position.y})),objects:d.objects.map(o=>({kind:o.table?'table':o.kind,page:at(o.pageId),x:o.x,y:o.y,w:o.w,h:o.h,text:o.text,caption:o.caption||''}))};}finally{l.db.close();}});
  // Without meetings the pages follow one another under the title.
  const spot=(n,o,fx=.5,fy=.5)=>page.evaluate(([n,o,fx,fy])=>{const r=document.querySelector('.continuous-pages').getBoundingClientRect(),h=document.querySelector('#pageFrame').getBoundingClientRect(),t=document.querySelector('.title-block').offsetHeight,area=document.querySelector('#pageArea').getBoundingClientRect();return {x:h.left+(o.x+o.w*fx)*h.width,y:r.top+t+(n+o.y+o.h*fy)*h.height,top:area.top,bottom:area.bottom,height:h.height,width:h.width};},[n,o,fx,fy]);
  const reach=async(n,o,want=.45)=>{const s=await spot(n,o);await page.evaluate(by=>{document.querySelector('#pageArea').scrollTop+=by;},s.y-(s.top+(s.bottom-s.top)*want));await wait(450);await ready();return spot(n,o);};
  const down=async(x,y,hold=true)=>{if(finger){await touch('touchStart',[[x,y]]);if(hold)await wait(620);}else{await page.mouse.move(x,y);await page.mouse.down();}},move=(x,y)=>finger?touch('touchMove',[[x,y]]):page.mouse.move(x,y),up=()=>finger?touch('touchEnd',[]):page.mouse.up(),tap=(x,y)=>finger?page.touchscreen.tap(x,y):page.mouse.click(x,y);
  const shot=n=>shots?page.screenshot({path:path.join(shots,'carry-'+name+'-'+n+'.png')}):null;
  // From where it is to a place on another page, held at the lower or upper edge until the notebook has scrolled there.
  const haul=async(from,n,y,o)=>{
   const s=await reach(from,o,n>from?.6:.4);await down(s.x,s.y);const edge=n>from?s.bottom-14:s.top+14;for(let i=1;i<=6;i++){await move(s.x,s.y+(edge-s.y)*i/6);await wait(20);}
   assert.equal(await page.locator('.object-ghost').count(),1,name+': the item itself follows');for(let i=0;i<160;i++){const t=await spot(n,{...o,y});if(n>from?t.y<t.bottom-90:t.y>t.top+90)break;await wait(25);}await shot('held');
   for(let i=0;i<4;i++){const t=await spot(n,{...o,y});await move(s.x,t.y);await wait(25);}await up();await page.waitForFunction(()=>!document.querySelector('.object-ghost'));await wait(500);await ready();
  };
  return {page,context,errors,finger,touch,wait,read,spot,reach,down,move,up,tap,shot,haul,ready,end:async()=>{assert.deepEqual(errors,[]);await context.close();}};
 }
 const near=(a,b,by,what)=>assert.ok(Math.abs(a-b)<by,what+': '+a+' and '+b),parts={
  async items(name){
   for(const kind of ['image','table','text','audio']){
    const t=await open(name,{items:[[kind,0,.6]]}),was=(await t.read()).objects[0];await t.haul(0,1,.3,was);let now=(await t.read()).objects;
    assert.equal(now.length,1,name+' '+kind+': once, not twice');assert.equal(now[0].page,1,name+' '+kind+' went to the next page');near(now[0].y,.3,.03,name+' '+kind+' lies where it was let go');for(const k of ['text','w','h','caption'])assert.equal(now[0][k],was[k],k);
    await t.shot(kind);if(kind==='image')assert.ok(await t.page.locator('.object-selection').isVisible(),name+': still selected on its new page');
    await t.page.locator('#undo').click();await t.wait(600);now=(await t.read()).objects;assert.deepEqual(now.map(o=>[o.page,o.y]),[[0,was.y]],name+' '+kind+': one Undo takes it back');await t.page.locator('#redo').click();await t.wait(600);now=(await t.read()).objects;assert.deepEqual(now.map(o=>o.page),[1],name+' '+kind+': Redo');
    if(kind==='image'){await t.haul(1,0,.5,now[0]);assert.deepEqual((await t.read()).objects.map(o=>o.page),[0],name+': and back up again');}await t.end();
   }
   console.log('PASS '+name+': pictures, tables, text and voice notes go on to the next page');
  },
  async bar(name){
   for(const kind of ['text','table']){
    const t=await open(name,{items:[[kind,0,.6]]}),was=(await t.read()).objects[0],s=await t.reach(0,was,.6);await t.tap(...await t.spot(0,was,.2,.25).then(p=>[p.x,p.y]));await t.page.locator('.text-box').waitFor();await t.wait(300);
    const g=await t.page.locator('.text-box .grip').boundingBox();let x=g.x+g.width/3,y=g.y+g.height/2;await t.down(x,y,false);for(;y<s.bottom-14;y+=24){await t.move(x,y);await t.wait(16);}for(let i=0;i<160;i++){const p=await t.spot(1,{...was,y:.3},.3,0);if(p.y<p.bottom-120)break;await t.wait(25);}const p=await t.spot(1,{...was,y:.3},.3,0);await t.move(x,p.y-10);await t.wait(60);await t.up();await t.wait(900);
    const now=(await t.read()).objects;assert.equal(now.length,1);assert.equal(now[0].page,1,name+' '+kind+' by its bar');assert.equal(now[0].text,was.text);assert.equal(await t.page.locator('.text-box').count(),1,name+': still open to type in');await t.shot('bar-'+kind);await t.end();
   }
   console.log('PASS '+name+': an open text box or table is carried on by its bar');
  },
  async resize(name){
   if(name==='computer')return;
   const t=await open(name,{items:[['image',0,.45]]}),was=(await t.read()).objects[0],s=await t.reach(0,was);await t.tap(s.x,s.y);await t.wait(200);assert.ok(await t.page.locator('.object-selection').isVisible(),name+': a tap selects a picture');
   const pinch=async(from,to)=>{await t.touch('touchStart',[[s.x-from,s.y]]);await t.touch('touchStart',[[s.x-from,s.y],[s.x+from,s.y]]);for(let i=1;i<=8;i++){const by=from+(to-from)*i/8;await t.touch('touchMove',[[s.x-by,s.y],[s.x+by,s.y]]);await t.wait(16);}await t.shot('pinch');await t.touch('touchEnd',[]);await t.wait(700);await t.ready();return (await t.read()).objects[0];};
   const big=await pinch(50,80);near(big.w,was.w*1.6,.03,name+': two fingers apart make it larger');near(big.w/big.h,was.w/was.h,.02,'in proportion');near(big.x+big.w/2,was.x+was.w/2,.01,'around its middle');assert.ok(await t.page.locator('.object-selection').isVisible(),'and it stays selected');
   const small=await pinch(80,40);near(small.w,big.w/2,.03,name+': together make it smaller');await t.page.locator('#undo').click();await t.wait(600);near((await t.read()).objects[0].w,big.w,.001,'Undo');await t.page.locator('#undo').click();await t.wait(600);
   // The corner, with one finger and at once.
   const o=(await t.read()).objects[0];await t.tap(s.x,s.y);await t.wait(300);const c=await t.spot(0,o,1,1);await t.down(c.x,c.y,false);for(let i=1;i<=6;i++){await t.move(c.x-10*i,c.y-7*i);await t.wait(16);}await t.up();await t.wait(700);const cut=(await t.read()).objects[0];near(cut.w,o.w-60/c.width,.02,name+': the corner follows the finger');near(cut.x,o.x,.001,'the other corner stays');
   // Two fingers beside an unselected picture leave it alone.
   await t.tap(s.x,(await t.spot(0,{...o,y:.05})).y);await t.wait(300);if(await t.page.locator('.object-selection').isVisible())await t.tap(s.x,s.y+c.height*.3);await t.wait(300);const same=await pinch(50,70);near(same.w,cut.w,.001,name+': only a selected picture');await t.end();console.log('PASS '+name+': two fingers or the corner resize a selected picture');
  },
  async caption(name){
   const t=await open(name,{items:[['image',0,.55]]}),o=(await t.read()).objects[0],s=await t.reach(0,o,.6);await t.tap(s.x,s.y);const field=t.page.getByRole('textbox',{name:'Caption'});await field.waitFor();const b=await field.boundingBox();await t.tap(b.x+b.width/2,b.y+b.height/2);await t.wait(200);
   // The keyboard takes the lower half of the screen.
   const {width,height}=DEVICES[name].viewport;if(t.finger){await t.page.setViewportSize({width,height:Math.round(height*.55)});await t.wait(900);}assert.ok(await field.evaluate(e=>e===document.activeElement),name+': the caption keeps the keyboard');await t.page.keyboard.type('Low tide at the pier',{delay:12});
   const f=await field.boundingBox(),a=await t.page.locator('#pageArea').boundingBox();assert.ok(f.y>=a.y&&f.y+f.height<=a.y+a.height+1,name+': and can be seen above it '+JSON.stringify([f,a]));await t.shot('caption');await t.page.keyboard.press('Enter');if(t.finger)await t.page.setViewportSize({width,height});await t.wait(900);
   assert.equal((await t.read()).objects[0].caption,'Low tide at the pier',name);await t.end();console.log('PASS '+name+': a caption is typed and kept');
  },
  async foot(name){
   // Low on a page the caption and the buttons keep clear of each other, and both can be pressed.
   const t=await open(name,{items:[['image',0,.72]]}),o=(await t.read()).objects[0],s=await t.reach(0,o,.6);await t.tap(s.x,s.y);const field=t.page.getByRole('textbox',{name:'Caption'}),press=t.page.locator('.object-controls').getByRole('button',{name:'Delete'});await field.waitFor();const [a,b]=[await field.boundingBox(),await press.boundingBox()];
   assert.ok(b.y>=a.y+a.height||b.y+b.height<=a.y,name+': '+JSON.stringify([a,b]));await t.shot('foot');await t.tap(b.x+b.width/2,b.y+b.height/2);await t.wait(500);assert.equal((await t.read()).objects.length,0,name+': Delete');await t.end();console.log('PASS '+name+': caption and buttons keep clear of each other at the foot of a page');
  },
  async meetings(name){
   const t=await open(name,{items:[['text',0,.05,'# One\nwords'],['text',0,.2,'# Two\nwords'],['text',1,.1,'# Three\nwords']],meetings:[['First meeting',0,.35],['Second meeting',0,.7]]});
   const cover=()=>t.page.evaluate(()=>{const c=document.querySelector('.page-inset.moving')?.getBoundingClientRect();if(!c)return null;return Math.max(...[...document.querySelectorAll('.page-inset:not(.moving)')].map(e=>e.getBoundingClientRect()).map(r=>Math.min(r.bottom,c.bottom)-Math.max(r.top,c.top)));});
   const grips=t.page.locator('.block-grip');for(const n of [0,1]){
    await grips.nth(n).evaluate(e=>{const a=document.querySelector('#pageArea');a.scrollTop+=e.getBoundingClientRect().top-a.getBoundingClientRect().top-a.clientHeight*.7;});await t.wait(500);const g=await grips.nth(n).boundingBox(),x=g.x+12;let y=g.y+14,worst=-1e9;await t.down(x,y,false);const {top}=await t.spot(0,{x:0,y:0,w:0,h:0});
    for(let i=0;i<60;i++){y=Math.max(top+30,y-22);await t.move(x+3,y);await t.wait(20);const c=await cover();if(c!==null)worst=Math.max(worst,c);if(i===30)await t.shot('meeting-'+n);}
    assert.ok(worst>-1e9&&worst<2,name+': meeting '+n+' covered '+worst+'px of the contents or the other meeting');await t.up();await t.wait(700);
   }
   await t.end();console.log('PASS '+name+': a dragged meeting covers neither the contents nor another meeting');
  }
 };
 const devices=(process.env.DEVICE||'phone,tablet,computer').split(','),only=(process.env.PART||Object.keys(parts).join()).split(',');
 try{const jobs=devices.flatMap(d=>only.map(p=>()=>parts[p](d).catch(e=>{throw Error(d+' '+p+': '+e.message);})));let next=0;const failed=[];await Promise.all(Array.from({length:4},async()=>{while(next<jobs.length)await jobs[next++]().catch(e=>failed.push(e));}));if(failed.length)throw AggregateError(failed,failed.map(e=>e.message).join('\n'));}
 finally{await browser.close();server.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
