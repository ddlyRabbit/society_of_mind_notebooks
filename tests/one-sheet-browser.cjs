// A notebook is one sheet in the app: a note, Undo, extra space, the pen and the eraser go over the edge of a page.
// CHROMIUM names the browser; PLAYWRIGHT the package. SHOTS keeps pictures. ONLY runs one part.
const {chromium}=require(process.env.PLAYWRIGHT||'playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../web'),types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/json','.wasm':'application/wasm'};
const server=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!f.startsWith(root)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
const near=(a,b,by=.004)=>Math.abs(a-b)<by,shots=process.env.SHOTS,lines=(n,w='Line')=>Array.from({length:n},(_,i)=>w+' '+i);
async function open(browser,url,make,arg,device={}){
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1360,height:900},...device});await context.addInitScript(()=>{globalThis.notebooksQuiet=true;localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done');});
 const page=await context.newPage(),errors=[];page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);
 await page.evaluate(`(async()=>{const {Library}=await import('./src/library.js'),{InkStore}=await import('./src/ink.js'),l=await new Library().open(),i=await InkStore.open(),note=(d,n,text,y,h=.05,more={})=>l.addObject(d.id,d.pages[n].id,{kind:'text',text,x:.08,y,w:.8,h,color:'#000000',fontSize:.0165,fontFamily:'calibri',bold:false,italic:false,align:'left',...more}),line=(d,n,y)=>i.addStroke(d.id,d.pages[n].id,{tool:'pen',color:'#202020',width:.004,points:Array.from({length:20},(_,k)=>({x:.2+k*.02,y,pressure:.5}))});await (${make})(l,note,line,${JSON.stringify(arg??null)});i.close();l.db.close();})()`);
 await page.reload();await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);if(device.hasTouch)await page.waitForTimeout(600);if(!await page.locator('#documents .document',{hasText:'Sheet'}).isVisible())await page.locator('#libraryToggle').click().catch(()=>{});await page.locator('#documents .document',{hasText:'Sheet'}).click();await page.waitForFunction(()=>document.querySelector('#docName')?.value==='Sheet'&&document.querySelector('#pageFrame')?.dataset.pageReady==='true');await page.waitForTimeout(700);
 const read=()=>page.evaluate(async()=>{const {Library}=await import('./src/library.js'),{InkStore}=await import('./src/ink.js'),l=await new Library().open(),i=await InkStore.open();try{const d=(await l.list()).find(x=>x.title==='Sheet');return await Promise.all(d.pages.map(async p=>({typed:d.objects.filter(o=>o.pageId===p.id).sort((a,b)=>a.y-b.y).map(o=>({text:o.text,y:o.y,h:o.h,x:o.x,w:o.w})),ink:(await i.getPage(d.id,p.id)).map(s=>s.points[0].y).sort()})));}finally{l.db.close();i.close();}});
 const spot=(n,x,y)=>page.evaluate(({n,x,y})=>{const a=document.querySelector('#pageArea'),f=document.querySelector('#pageFrame').getBoundingClientRect(),root=document.querySelector('.continuous-pages').getBoundingClientRect(),h=document.querySelector('#inkCanvas').getBoundingClientRect().height,title=document.querySelector('.page-inset')?.offsetHeight||0;a.scrollTop=Math.max(0,title+(n+y)*h-450);const r=document.querySelector('.continuous-pages').getBoundingClientRect();return {x:f.left+f.width*x,y:r.top+title+(n+y)*h,h};},{n,x,y}).then(async s=>{await page.waitForTimeout(350);return s;});
 const show=async name=>{const tab=page.locator('[data-show='+name+']');if(await tab.isVisible())await tab.click();},press=async id=>{await page.locator('#'+id).click();await page.waitForTimeout(900);};
 const words=async()=>(await read()).flatMap(p=>p.typed).map(o=>o.text).join('\n').split('\n').map(t=>t.trim()).filter(Boolean),box=()=>page.evaluate(()=>[...document.querySelectorAll('.text-lines>div')].map(d=>d.textContent)),shot=name=>shots?page.screenshot({path:path.join(shots,'sheet-'+name+'.png')}):null;
 return {context,page,errors,read,spot,show,press,words,box,shot};
}
const parts={
 async lasso(browser,url){
  const t=await open(browser,url,async(l,note,line)=>{const d=await l.createNotebook('Sheet','ruled',{pages:3});await line(d,0,.95);await line(d,1,.05);await line(d,1,.24);},null),p=t.page;
  await t.show('draw');await p.locator('#lasso').click();
  const draw=async(move=false)=>{
   const s=await t.spot(0,.35,1),w=await p.locator('#inkCanvas').evaluate(c=>c.getBoundingClientRect().width);
   const path=move?[[0,-.04],[.05,-.02]]:[[-.25,-.1],[.35,-.1],[.35,.1],[-.25,.1],[-.25,-.1]];
   for(const [i,[dx,dy]] of path.entries()){await p.mouse.move(s.x+w*dx,s.y+s.h*dy,{steps:i?8:1});if(!i)await p.mouse.down();}
   await p.mouse.up();await p.waitForTimeout(650);
   if(!move)await p.locator('.lasso-overlay polygon').waitFor();return s;
  };
  const check=async(...ys)=>{const actual=(await t.read()).flatMap((r,i)=>r.ink.map(y=>i+y));assert.ok(ys.length===actual.length&&ys.every((n,i)=>near(n,actual[i])),JSON.stringify(actual));};
  await draw();await draw(true);await check(.97,1.07,1.24);await t.press('undo');await check(.95,1.05,1.24);
  for(const name of ['Resize','Delete']){
   const s=await draw();await p.mouse.click(s.x,s.y-.04*s.h);
   const modal=p.locator('dialog[open]').filter({hasText:'Selected handwriting'});await modal.waitFor();
   if(name==='Resize')await modal.locator('input').fill('150');
   await modal.getByRole('button',{name,exact:true}).click();await p.waitForTimeout(750);
   if(name==='Resize')await check(.925,1.075,1.24);else await check(1.24);
   await t.press('undo');await check(.95,1.05,1.24);
  }
  assert.deepEqual(t.errors,[]);await t.context.close();console.log('PASS lasso across two pages, moving, resizing, deleting and undo');
 },
 async format(browser,url){
  const t=await open(browser,url,async(l,note)=>{const d=await l.createNotebook('Sheet','ruled',{pages:2});await note(d,0,'# Title\nHello world',.20,.12);},null),p=t.page;
  await t.show('insert');await p.locator('#insertText').click();
  const enter=async()=>{const a=await t.spot(0,.18,.21);await p.mouse.click(a.x,a.y);await p.locator('.text-lines').waitFor();await p.waitForTimeout(200);};
  const select=async caret=>p.locator('.text-lines>div').nth(1).evaluate((n,caret)=>{const s=getSelection();if(caret)s.collapse(n,n.childNodes.length);else s.setBaseAndExtent(n.firstChild,0,n.firstChild,5);},caret);
  const color=async name=>{await p.locator('#textColor').click();await p.locator('.color-picker .swatch[title="'+name+'"]').click();};
  const save=async()=>{await p.keyboard.press('Escape');await p.waitForTimeout(900);const [title,body]=await t.words();assert.equal(title,'# Title');return p.evaluate(async body=>(await import('./src/text-blocks.js')).parseInline(body),body);};
  await enter();await select(false);await color('Green');await p.locator('#textLarger').click();await p.locator('#textFont').click();await p.locator('.font-menu button',{hasText:'Serif'}).first().click();await p.locator('#textBold').click();
  await select(true);await color('Yellow');await p.locator('#textUnderline').click();await p.keyboard.type('!');
  const runs=await save();assert.equal(runs.length,3,JSON.stringify(runs));assert.equal(runs[0].text,'Hello');assert.equal(runs[0].color,'#34c759');assert.equal(runs[0].fontFamily,'serif');assert.ok(runs[0].bold&&runs[0].fontSize>.0165);assert.equal(runs[1].text,' world');assert.ok(!runs[1].color&&!runs[1].bold);assert.equal(runs[2].color,'#ffcc00');assert.ok(runs[2].underline);
  await enter();await p.locator('.text-box .grip').click();await color('Green');await p.locator('#textBold').click();
  const all=await save();assert.ok(all.every(r=>r.color==='#34c759'&&r.bold),JSON.stringify(all));assert.deepEqual(t.errors,[]);await t.context.close();console.log('PASS formatting a range, a caret and a box leaves fixed headings alone');
 },
 async note(browser,url){
  const t=await open(browser,url,async(l,note)=>{const d=await l.createNotebook('Sheet','ruled',{pages:3});await note(d,1,'Stands on page two',.2);},null),{page}=t,all=lines(40);
  await t.show('insert');await page.locator('#insertText').click();let s=await t.spot(0,.1,.6);await page.mouse.click(s.x,s.y);await page.locator('.text-lines').waitFor();await page.keyboard.insertText(all.join('\n'));await page.waitForTimeout(300);
  const out=async()=>{const b=await t.spot(0,.5,.1);await page.mouse.click(b.x,b.y);await page.waitForTimeout(300);await page.keyboard.press('Escape');await page.waitForTimeout(900);};
  await page.keyboard.press('Escape');await page.waitForTimeout(1200);let now=await t.read();assert.equal(now.length,3,'no page is put in between: '+JSON.stringify(now.map(p=>p.typed.length)));assert.deepEqual((await t.words()).filter(w=>w!=='Stands on page two'),all);
  const [rest,other]=now[1].typed;assert.ok(other.text==='Stands on page two'&&other.y>=rest.y+rest.h-.01&&other.y<rest.y+rest.h+.05,'what stood there made way, no further than it must: '+JSON.stringify(now[1].typed.map(o=>[o.y,o.h])));await t.shot('closed');
  // One Undo takes back the whole note, and what had made way stands where it stood.
  await t.press('undo');now=await t.read();assert.deepEqual(now.flatMap(p=>p.typed).map(o=>o.text),['Stands on page two']);assert.ok(near(now[1].typed[0].y,.2));await t.press('redo');assert.deepEqual((await t.words()).filter(w=>w!=='Stands on page two'),all);
  // Clicked below the page edge, all of it opens as one box.
  s=await t.spot(1,.12,.06);await page.mouse.click(s.x,s.y);await page.locator('.text-lines').waitFor();await page.waitForTimeout(500);assert.equal(await page.locator('.text-box').count(),1);assert.deepEqual(await t.box(),all);await t.shot('open');
  const caret=await page.evaluate(()=>{let n=getSelection().anchorNode;while(n.parentNode!==document.querySelector('.text-lines'))n=n.parentNode;return n.textContent;});assert.notEqual(caret,all.at(-1),'the cursor is where it was clicked');
  await page.keyboard.press('Home');await page.keyboard.type('NEW ');await page.waitForTimeout(1700);const saved=await t.words();assert.deepEqual(saved.filter(w=>w!=='Stands on page two').length,40,'saved while open, each word once');await page.keyboard.press('Escape');await page.waitForTimeout(900);
  assert.deepEqual((await t.words()).filter(w=>w!=='Stands on page two'),all.map(l=>l===caret?'NEW '+l:l));await t.press('undo');assert.deepEqual((await t.words()).filter(w=>w!=='Stands on page two'),all);
  // The cross takes all of it, one Undo brings all of it back.
  s=await t.spot(0,.12,.7);await page.mouse.click(s.x,s.y);await page.locator('.text-box .remove').waitFor();await page.locator('.text-box .remove').click({force:true});await page.waitForTimeout(900);assert.deepEqual(await t.words(),['Stands on page two']);await t.press('undo');assert.deepEqual((await t.words()).filter(w=>w!=='Stands on page two'),all);
  // Carried up by its bar, it comes off the second page.
  s=await t.spot(0,.12,.7);await page.mouse.click(s.x,s.y);await page.locator('.text-box .grip').waitFor();await page.waitForTimeout(300);const g=await page.locator('.text-box .grip').boundingBox();await page.mouse.move(g.x+60,g.y+6);await page.mouse.down();for(let i=1;i<=12;i++){await page.mouse.move(g.x+60,g.y+6-i*s.h*.45/12);await page.waitForTimeout(20);}await page.waitForTimeout(200);await page.mouse.up();await page.waitForTimeout(1200);await page.keyboard.press('Escape');await page.waitForTimeout(900);
  now=await t.read();assert.ok(now[0].typed[0].y<.25);assert.deepEqual(now[0].typed.map(o=>o.text.trim()),[all.join('\n')]);assert.deepEqual(now[1].typed.map(o=>o.text),['Stands on page two']);assert.deepEqual(t.errors,[]);await t.context.close();console.log('PASS a note is one box over page edges: written, opened, changed, removed, carried');
 },
 async older(browser,url){
  // As an earlier version kept it: cut in the middle of a line, without a sign of it.
  const t=await open(browser,url,async(l,note)=>{const d=await l.createNotebook('Sheet','ruled',{pages:2});await note(d,0,Array.from({length:58},(_,i)=>'Old '+i).join('\n'),.02,.975);await note(d,1,'Old 58\nOld 59',.004,.05);},null),{page}=t;await t.show('insert');await page.locator('#insertText').click();
  const s=await t.spot(1,.12,.03);await page.mouse.click(s.x,s.y);await page.locator('.text-lines').waitFor();await page.waitForTimeout(500);assert.deepEqual(await t.box(),lines(60,'Old'));const before=await t.read();await page.keyboard.press('Escape');await page.waitForTimeout(700);assert.deepEqual(await t.read(),before,'looking at it changes nothing');assert.deepEqual(t.errors,[]);await t.context.close();console.log('PASS a note that an earlier version cut opens whole');
 },
 async phone(browser,url){
  const t=await open(browser,url,async(l,note)=>{const d=await l.createNotebook('Sheet','ruled',{pages:2});await note(d,0,Array.from({length:21},(_,i)=>'- [ ] Job '+i).join('\n'),.02,.975,{fontSize:.045,w:.84});await note(d,1,Array.from({length:5},(_,i)=>'- [ ] Job '+(21+i)).join('\n'),.004,.25,{fontSize:.045,w:.84});},null,{viewport:{width:393,height:852},isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'}),{page}=t,jobs=lines(26,'Job');
  await t.spot(1,.3,.05);await t.shot('phone');let s=await t.spot(1,.4,.06);await page.touchscreen.tap(s.x,s.y);await page.locator('.text-lines').waitFor();await page.waitForTimeout(600);assert.deepEqual(await t.box(),jobs,'a tap opens all of it');await page.keyboard.type('!');await page.waitForTimeout(300);await page.keyboard.press('Escape');await page.waitForTimeout(1000);
  const now=(await t.read()).flatMap(p=>p.typed);assert.equal(now.length,2);assert.equal(now.map(o=>o.text).join('\n').split('\n').filter(l=>/^- \[ \] Job \d+!?$/.test(l)).length,26);assert.deepEqual(t.errors,[]);await t.context.close();console.log('PASS on a phone a tap opens all of a list that goes on over the edge');
 },
 async headings(browser,url){
  const t=await open(browser,url,async(l,note)=>{const d=await l.createNotebook('Sheet','ruled',{pages:1});await note(d,0,'# One\n## Two\n### Three\nPlain in red',.1,.3,{fontSize:.03,color:'#c03030'});},null),{page}=t,seen=()=>page.evaluate(()=>{const c=document.querySelector('#objectCanvas'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data,n={};for(let i=0;i<d.length;i+=4)if(d[i+3]===255){const k='#'+[d[i],d[i+1],d[i+2]].map(v=>v.toString(16).padStart(2,'0')).join('');n[k]=(n[k]||0)+1;}return Object.entries(n).filter(x=>x[1]>40).map(x=>x[0]);});
  await t.spot(0,.3,.2);await t.shot('headings');assert.deepEqual((await seen()).sort(),['#123a7a','#2260b8','#3d84d9','#c03030'].sort());await t.show('insert');await page.locator('#insertText').click();const s=await t.spot(0,.3,.13);await page.mouse.click(s.x,s.y);await page.locator('.text-lines').waitFor();
  assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('.text-lines>div')].map(d=>getComputedStyle(d).color)),['rgb(18, 58, 122)','rgb(34, 96, 184)','rgb(61, 132, 217)','rgb(192, 48, 48)']);await t.shot('headings-open');assert.deepEqual(t.errors,[]);await t.context.close();console.log('PASS headings are blue, dark to light, and the rest keeps its own colour, open and closed');
  const b=await open(browser,url,async(l)=>{await l.createNotebook('Sheet','ruled',{pages:1});},null),q=b.page,stored=async()=>{await q.keyboard.press('Escape');await q.waitForTimeout(900);return (await b.read())[0].typed[0].text;},click=async()=>{const s=await b.spot(0,.12,.11);await q.mouse.click(s.x,s.y);await q.locator('.text-lines').waitFor();await q.waitForTimeout(200);};
  await b.show('insert');await q.locator('#insertText').click();await click();await q.keyboard.type('First');await q.locator('#heading1').click();await q.locator('#numberList').click();await q.keyboard.press('End');await q.keyboard.press('Enter');await q.keyboard.type('Second');await q.keyboard.press('Enter');await q.keyboard.press('Enter');await q.keyboard.type('- Point');await q.locator('#heading3').click();await b.shot('both-open');
  assert.equal(await stored(),'1. # First\n2. # Second\n- ### Point');await b.shot('both');await click();await q.keyboard.press('Control+a');await q.locator('#bulletList').click();assert.equal(await stored(),'- # First\n- # Second\n- ### Point','a list button leaves the heading');
  await click();await q.keyboard.press('Control+a');await q.locator('#bulletList').click();assert.equal(await stored(),'# First\n# Second\n### Point');await click();await q.keyboard.press('Control+a');await q.locator('#numberList').click();await q.locator('#heading2').click();await q.locator('#heading2').click();assert.equal(await stored(),'1. First\n2. Second\n3. Point','a heading button leaves the list');
  await b.press('undo');assert.equal((await b.read())[0].typed[0].text,'# First\n# Second\n### Point');assert.deepEqual(b.errors,[]);await b.context.close();console.log('PASS a line is a heading and a list item at once: buttons, typing, Enter, Undo');
 },
 async undo(browser,url){
  const t=await open(browser,url,async(l)=>{await l.createNotebook('Sheet','ruled',{pages:4});},null),{page}=t;await t.show('draw');await page.locator('#pen').click();
  const draw=async(n,y,dy=0)=>{const s=await t.spot(n,.3,y);await page.mouse.move(s.x,s.y);await page.mouse.down();for(let i=1;i<=12;i++)await page.mouse.move(s.x+i*9,s.y+dy*i/12);await page.mouse.up();await page.waitForTimeout(500);},counts=async()=>(await t.read()).map(p=>p.ink.length).slice(0,4);
  await draw(0,.5);await draw(1,.5);await draw(1,.96,140);assert.deepEqual(await counts(),[1,2,1,0]);
  await t.spot(3,.5,.5);await t.press('undo');assert.deepEqual(await counts(),[1,1,0,0],'a stroke over the edge is one step, from wherever Undo is pressed');
  const seen=await page.evaluate(()=>document.querySelector('#pageArea').scrollTop);await t.press('undo');assert.deepEqual(await counts(),[1,0,0,0]);await t.press('undo');assert.deepEqual(await counts(),[0,0,0,0]);assert.ok(await page.evaluate(()=>document.querySelector('#pageArea').scrollTop)<seen,'what changed comes into sight');
  for(let i=0;i<3;i++)await t.press('redo');assert.deepEqual(await counts(),[1,2,1,0]);
  // The eraser goes over the edge as the pen does.
  await page.locator('#eraser').click();let s=await t.spot(1,.28,.95);await page.mouse.move(s.x,s.y);await page.mouse.down();for(let i=1;i<=30;i++)await page.mouse.move(s.x+i*5.4,s.y+i*6);await page.mouse.up();await page.waitForTimeout(700);assert.deepEqual(await counts(),[1,1,0,0],'erased on both pages');await t.press('undo');assert.deepEqual(await counts(),[1,2,1,0]);
  // After a new start it still takes back what was written last, on whichever page that was.
  await page.reload();await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);if(await page.locator('#docName').inputValue()!=='Sheet')await page.locator('#documents .document',{hasText:'Sheet'}).click();await page.waitForFunction(()=>document.querySelector('#docName')?.value==='Sheet'&&document.querySelector('#pageFrame')?.dataset.pageReady==='true');await page.waitForTimeout(600);await t.show('draw');await t.press('undo');assert.equal((await counts()).reduce((a,b)=>a+b),3);
  assert.deepEqual(t.errors,[]);await t.context.close();console.log('PASS Undo, Redo, pen and eraser know no page edge');
 },
 async space(browser,url){
  const t=await open(browser,url,async(l,note,line)=>{const d=await l.createNotebook('Sheet','ruled',{pages:4});await note(d,0,'Top',.05);await note(d,0,Array.from({length:30},(_,i)=>'Body '+i).join('\n'),.45,.5);await note(d,1,'Second',.02);await line(d,1,.5);await note(d,1,'Foot',.9);await note(d,2,'Third',.5);},null),{page}=t,before=await t.read();
  const pull=async(n,y,rows)=>{const s=await t.spot(n,.5,y);await t.show('page');await page.locator('#extraSpace').click();await page.mouse.move(s.x,s.y);await page.mouse.down();await page.waitForTimeout(400);for(let i=1;i<=10;i++){await page.mouse.move(s.x,s.y+rows*s.h/68*i/10);await page.waitForTimeout(30);}await page.waitForTimeout(150);const opened=await page.locator('.open-space').evaluate(e=>e.offsetHeight)/s.h;await page.mouse.up();await page.waitForTimeout(1300);return opened;};
  const opened=await pull(0,.3,10);let now=await t.read();assert.equal(now.length,before.length,'no page between: '+JSON.stringify(now));assert.ok(near(now[0].typed[1].y,.45+opened,.006),'as far as it was pulled: '+[now[0].typed[1].y,opened]);assert.deepEqual((await t.words()).filter(w=>w.startsWith('Body')),lines(30,'Body'));assert.ok(now[1].typed[0].text.startsWith('Body'),'the note goes on over the edge');
  const second=now[1].typed.find(o=>o.text==='Second'),foot=now[1].typed.find(o=>o.text==='Foot');assert.ok(second.y>.1&&second.y<.25);assert.ok(foot?foot.y>.9:now[2].typed[0].text==='Foot');assert.ok(now[1].ink[0]>.55);assert.ok(near(now[2].typed.at(-1).y,.5),'empty space further down takes it up');await t.shot('space');
  await t.press('undo');const back=await t.read();assert.deepEqual(back.map(p=>p.typed.map(o=>[o.text,Math.round(o.y*1e3)])),before.map(p=>p.typed.map(o=>[o.text,Math.round(o.y*1e3)])),'one Undo');assert.ok(near(back[1].ink[0],.5));
  // Closing: the empty space over the edge between page two and three goes as well.
  await t.press('redo');await pull(0,.3,-14);now=await t.read();assert.ok(now[0].typed[1].y<.49,'closed again: '+now[0].typed[1].y);assert.deepEqual(now[0].typed.length,2);assert.equal(now[0].typed[1].text.trim(),lines(30,'Body').join('\n'));
  await t.press('undo');await t.press('undo');await pull(2,.2,-34);now=await t.read();const third=now.flatMap((p,n)=>p.typed.map(o=>[o.text,n+o.y])).find(o=>o[0]==='Third');assert.ok(third[1]<2.1,'closed by half a page: '+third[1]);await t.press('undo');assert.ok(near((await t.read())[2].typed[0].y,.5));
  assert.deepEqual(t.errors,[]);await t.context.close();console.log('PASS extra space opens and closes over page edges');
 }
};
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/',browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),args:['--no-sandbox']});
 try{for(const [name,run] of Object.entries(parts))if(!process.env.ONLY||process.env.ONLY.split(',').includes(name))await run(browser,url);}finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
