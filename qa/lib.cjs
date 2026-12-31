'use strict';
// One way to open the three apps people have, and to use them as a person does.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process'),{pathToFileURL}=require('node:url');
const ROOT=path.resolve(__dirname,'..'),OUT=process.env.OUT||'/tmp/qa-out',APP='co.societyofmind.notebooks';fs.mkdirSync(OUT,{recursive:true});
const pw=()=>require('playwright'),sleep=ms=>new Promise(r=>setTimeout(r,ms)),J=require('../tests/journey.cjs');
const adb=(...a)=>execFileSync('adb',a,{encoding:'utf8',timeout:60000,maxBuffer:64e6}).trim();
const results=[],say=(...a)=>console.log(new Date().toISOString().slice(11,19),...a);
let shots=0;
class Ctx{
 constructor(kind){this.kind=kind;this.web=kind.startsWith('web');this.android=kind==='android';this.ubuntu=kind==='ubuntu';this.engine=this.web?kind.split('-')[1]:'chromium';this.errors=[];this.tag=kind;}
 get page(){return this._page;}
 set page(p){this._page=p;p.setDefaultTimeout(15000);p.on('pageerror',e=>this.errors.push(e.message));p.on('console',m=>{if(m.type()==='error')this.errors.push('console: '+m.text().slice(0,300));});p.on('dialog',d=>{this.dialogs=(this.dialogs||[]).concat(d.message());void d.accept().catch(()=>{});});}
 wait(ms){return sleep(ms);}
 async shot(name){const f=String(++shots).padStart(3,'0')+'-'+this.tag+'-'+name.replace(/[^\w-]+/g,'-').slice(0,70)+'.png';if(this.android)try{await sleep(400);fs.writeFileSync(path.join(OUT,f),execFileSync('adb',['exec-out','screencap','-p'],{maxBuffer:64e6,timeout:20000}));return f;}catch{}try{await this.page.screenshot({path:path.join(OUT,f),timeout:20000});}catch(e){if(this.android)try{fs.writeFileSync(path.join(OUT,f),execFileSync('adb',['exec-out','screencap','-p'],{maxBuffer:64e6,timeout:20000}));}catch{}else say('no picture',name,String(e).slice(0,90));}return f;}
 async system(name){if(!this.android)return;fs.writeFileSync(path.join(OUT,String(++shots).padStart(3,'0')+'-android-sys-'+name+'.png'),execFileSync('adb',['exec-out','screencap','-p'],{maxBuffer:64e6,timeout:20000}));}
 row(state,name,info=''){const r={app:this.tag,state,name,info:typeof info==='string'?info:JSON.stringify(info)};results.push(r);say(state.toUpperCase(),this.tag,'|',name,r.info?'| '+r.info.slice(0,1500):'');fs.writeFileSync(path.join(OUT,'results.json'),JSON.stringify(results,null,1));}
 note(name,info){this.row('note',name,info);}
 /** ok: the value that must be true. */
 ok(value,name,info=''){this.row(value?'pass':'fail',name,info);return !!value;}
 async part(name,fn){
  this.errors.length=0;say('—',this.tag,name);let timer;
  try{await Promise.race([fn(),new Promise((_,no)=>{timer=setTimeout(()=>no(Error('took longer than 4 minutes')),240000);})]);}
  catch(e){this.row('stop',name,String(e?.message||e).split('\n').slice(0,8).join(' ').slice(0,900));await this.shot('stop-'+name).catch(()=>{});await this.calm().catch(()=>{});}
  finally{clearTimeout(timer);}
  const odd=this.errors.filter(e=>!/ERR_|Failed to load resource|net::/.test(e));if(odd.length)this.note('errors in the page during: '+name,[...new Set(odd)].slice(0,6));this.errors.length=0;
 }
 /** Close whatever is open, so that the next check starts from a quiet page. */
 async calm(){for(let i=0;i<4;i++){await this.page.keyboard.press('Escape').catch(()=>{});await sleep(150);}await this.page.evaluate(()=>{for(const d of document.querySelectorAll('dialog[open]'))d.close();}).catch(()=>{});}
 // ---- What is stored
 lib(fn,arg){return this.page.evaluate(`(async arg=>{const {Library}=await import('./src/library.js'),{InkStore}=await import('./src/ink.js'),{inkDocumentId}=await import('./src/sync.js');const l=await new Library().open(),ink=await InkStore.open();try{return await (${fn.toString()})({l,ink,inkDocumentId},arg);}finally{l.db.close();ink.close();}})(${JSON.stringify(arg??null)})`);}
 doc(title){return this.lib(async({l,ink,inkDocumentId},title)=>{const all=await l.list({includeTrashed:true,includeDeleted:false}),d=all.find(x=>x.title===title);if(!d)return null;const strokes={};for(const p of d.pages){const s=await ink.getPage(inkDocumentId(d),p.id);if(s.length)strokes[p.id]=s.length;}
  return {id:d.id,type:d.type,title:d.title,folderId:d.folderId||null,trashed:!!d.trashed,pages:d.pages.map(p=>p.id),trashPages:(d.trashPages||[]).length,texts:d.objects.filter(o=>o.kind==='text').map(o=>({id:o.id,page:d.pages.findIndex(p=>p.id===o.pageId),text:o.text,x:o.x,y:o.y,w:o.w,h:o.h,table:!!o.table,bold:o.bold,fontSize:o.fontSize,color:o.color})),kinds:d.objects.map(o=>o.kind),objects:d.objects.filter(o=>o.kind!=='text').map(o=>({id:o.id,kind:o.kind,page:d.pages.findIndex(p=>p.id===o.pageId),x:o.x,y:o.y,w:o.w,h:o.h,caption:o.caption})),strokes:Object.values(strokes).reduce((a,b)=>a+b,0),strokesBy:strokes};},title);}
 titles(){return this.lib(async({l})=>(await l.list()).map(d=>d.title));}
 toast(){return this.page.evaluate(()=>{const t=document.querySelector('#toast');return t?.classList.contains('show')?t.textContent:'';});}
 // ---- Using it
 async ready(){await this.page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true',null,{timeout:30000});}
 async note_(title){await this.newNote(title);}
 async newNote(title){await J.notebook(this.page,title);await this.closeList();await this.ready();return title;}
 async openNote(title){await J.open(this.page,title);await sleep(500);await this.closeList();}
 async list(){await J.library(this.page);await sleep(300);}
 async trash(){await J.account(this.page);await sleep(300);await this.page.locator('#trashOpen').click();await sleep(1300);}
 trashText(){return this.page.evaluate(()=>document.querySelector('dialog[open]')?.innerText||'');}
 /** Through the real clipboard. */
 async pasteText(text){await this.page.evaluate(t=>{const back=document.activeElement,s=getSelection(),r=s.rangeCount?s.getRangeAt(0).cloneRange():null,a=document.createElement('textarea');a.value=t;document.body.append(a);a.select();document.execCommand('copy');a.remove();back.focus();if(r){s.removeAllRanges();s.addRange(r);}},text);await this.page.keyboard.press('Control+v');}
 async closeList(){const c=this.page.locator('#closeLibrary');if(await c.isVisible()){await c.click();await sleep(400);}}
 async tab(name){const b=this.page.locator(`.bar-tabs [data-show=${name}]`);if(await b.isVisible()){const folded=await this.page.evaluate(n=>{const bar=document.querySelector('.bar');return bar.classList.contains('tools-folded')||bar.dataset.active!==n;},name);if(folded)await b.click();await sleep(200);}}
 async tool(id,tab){await this.tab(tab);await this.page.locator('#'+id).click();await sleep(200);}
 /** Scrolls so that this part of the page can be reached, as a person would. */
 async see(...ys){await this.page.evaluate(ys=>{const a=document.querySelector('#pageArea'),f=document.querySelector('#pageFrame').getBoundingClientRect(),r=a.getBoundingClientRect(),top=Math.min(...ys)*f.height+f.top,end=Math.max(...ys)*f.height+f.top,low=Math.min(r.bottom,innerHeight)-30,high=r.top+30;if(top<high)a.scrollBy({top:top-high-40,behavior:'instant'});else if(end>low)a.scrollBy({top:Math.min(end-low+60,top-high-10),behavior:'instant'});},ys);await sleep(250);}
 frame(){return this.page.locator('#pageFrame').boundingBox();}
 async touch(type,points){this.cdp??=await this.page.context().newCDPSession(this.page);await this.cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map((p,i)=>({x:p[0],y:p[1],id:i}))});}
 async tapAt(x,y){if(this.android||this.touchy&&this.engine==='chromium'){await this.touch('touchStart',[[x,y]]);await sleep(60);await this.touch('touchEnd',[]);}else if(this.touchy)await this.page.touchscreen.tap(x,y);else await this.page.mouse.click(x,y);await sleep(350);}
 async tapPage(fx,fy){await this.see(fy);const f=await this.frame();await this.tapAt(f.x+f.width*fx,f.y+f.height*fy);}
 /** A new note, or the one that is there, at this place of the page (parts of it, 0 to 1). */
 async textAt(fx,fy,text){await this.tool('insertText','insert').catch(()=>{});await this.tapPage(fx,fy);await this.page.locator('.text-box').first().waitFor({timeout:5000});if(text)await this.typeLines(text);}
 async typeLines(text){for(const [i,l] of text.split('\n').entries()){if(i)await this.page.keyboard.press('Enter');if(l)await this.page.keyboard.type(l);}}
 async done(){await this.page.keyboard.press('Escape');await this.page.locator('.text-box').waitFor({state:'detached',timeout:8000}).catch(()=>{});await sleep(400);}
 async pen(){await this.tab('draw');const p=this.page.locator('#pen');if(await p.isVisible())await p.click();await sleep(150);}
 /** A line through these places of the open page. how: mouse, pen or finger. */
 async draw(points,how=this.android?'pen':'mouse',steps=8){
  await this.see(...points.map(p=>p[1]));const f=await this.frame(),at=points.map(([x,y])=>[f.x+x*f.width,f.y+y*f.height]),all=[at[0]];for(let i=1;i<at.length;i++)for(let k=1;k<=steps;k++)all.push([at[i-1][0]+(at[i][0]-at[i-1][0])*k/steps,at[i-1][1]+(at[i][1]-at[i-1][1])*k/steps]);
  if(how==='finger'){await this.touch('touchStart',[all[0]]);for(const p of all.slice(1)){await this.touch('touchMove',[p]);await sleep(12);}await this.touch('touchEnd',[]);}
  else if(how==='pen'){this.cdp??=await this.page.context().newCDPSession(this.page);const send=(type,p,more={})=>this.cdp.send('Input.dispatchMouseEvent',{type,x:p[0],y:p[1],pointerType:'pen',force:.5,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:type==='mouseMoved'?0:1,...more});await send('mouseMoved',all[0],{buttons:0,button:'none'});await send('mousePressed',all[0]);for(const p of all.slice(1)){await send('mouseMoved',p);await sleep(8);}await send('mouseReleased',all.at(-1));}
  else{await this.page.mouse.move(...all[0]);await this.page.mouse.down();for(const p of all.slice(1))await this.page.mouse.move(...p);await this.page.mouse.up();}
  await sleep(450);
 }
 /** Dots of ink on the open page. */
 inkDots(){return this.page.evaluate(()=>{let n=0;for(const k of ['#inkCanvas','#baseInkCanvas']){const c=document.querySelector(k);if(c?.width){const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let i=3;i<d.length;i+=4)if(d[i])n++;}}return n;});}
 file(name){const b=fs.readFileSync(path.join(process.env.FILES||'/tmp/qf',name));return {name,mimeType:/pdf$/.test(name)?'application/pdf':/png$/.test(name)?'image/png':/webp$/.test(name)?'image/webp':/gif$/.test(name)?'image/gif':'image/jpeg',buffer:b};}
 async pdf(...names){await this.page.locator('#pdfInput').setInputFiles(names.map(n=>typeof n==='string'?this.file(n):n));}
 /** Saves the open notebook as a PDF through the app's own buttons; returns the file. */
 async exportPdf({format=null,scope=null,range=null}={}){
  await this.tab('page');
  if(this.android){const list=()=>adb('shell','find','/data/data/'+APP+'/cache','-name','*.pdf').split('\n').filter(Boolean),before=list();await this.page.locator('#exportPDF').click();let f;for(let i=0;i<60&&!f;i++){await sleep(1000);f=list().find(x=>!before.includes(x));}await sleep(1500);await this.system('share');if(!f)throw Error('no PDF was made');adb('shell','input','keyevent','KEYCODE_BACK');await sleep(1200);const to=path.join(OUT,this.tag+'-'+path.basename(f).replace(/[^\w.-]+/g,'_'));execFileSync('adb',['pull',f,to]);return to;}
  await this.page.locator('#exportPDF').click();const box=this.page.locator('#dialog');await box.waitFor();
  if(scope)await box.locator('select').first().selectOption(scope);if(range!=null)await box.locator('input').first().fill(range);if(format)await box.locator('select').nth(1).selectOption(format);
  return this.saved(()=>box.getByRole('button',{name:'Save PDF'}).click());
 }
 async saved(go,name){
  if(this.web){const [d]=await Promise.all([this.page.waitForEvent('download',{timeout:90000}),go()]);const to=path.join(OUT,this.tag+'-'+(name||d.suggestedFilename()).replace(/[^\w.-]+/g,'_'));await d.saveAs(to);this.lastName=d.suggestedFilename();return to;}
  const to=path.join(OUT,this.tag+'-saved-'+(++shots)+'.bin');await this.app.evaluate(({dialog},to)=>{globalThis.saveAsked=null;dialog.showSaveDialog=async(...a)=>{globalThis.saveAsked=a.at(-1)?.defaultPath||'';return {canceled:false,filePath:to};};},to);await go();
  for(let i=0;i<120&&!fs.existsSync(to);i++)await sleep(500);if(!fs.existsSync(to))throw Error('nothing was saved: '+await this.toast());await sleep(800);this.lastName=await this.app.evaluate(()=>globalThis.saveAsked);return to;
 }
}
// ---- Opening each app
async function openWeb(kind,opts={}){
 const c=new Ctx(kind);c.tag=kind+(opts.device?'-'+opts.device.replace(/\W+/g,''):'')+(opts.tag?'-'+opts.tag:'');const {chromium,firefox,webkit,devices}=pw(),E=c.engine;
 const rig=globalThis.qaRig??=await import(pathToFileURL(path.join(ROOT,'site-src/app/check/rig.mjs')).href);globalThis.qaStop??=await rig.start({cert:process.env.CERT,key:process.env.KEY});c.G=rig.G;c.rig=rig;
 const args=E==='chromium'?['--ignore-certificate-errors','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',...(process.env.AUDIO?[`--use-file-for-fake-audio-capture=${process.env.AUDIO}`]:[])]:[];
 c.browser=globalThis.qaBrowsers?.[E]??await {chromium,firefox,webkit}[E].launch(E==='firefox'?{firefoxUserPrefs:{'dom.disable_open_during_load':false,'media.navigator.streams.fake':true,'media.navigator.permission.disabled':true}}:{args});(globalThis.qaBrowsers??={})[E]=c.browser;
 const dev=opts.device?{...devices[opts.device]}:{};if(E==='firefox')delete dev.isMobile;delete dev.defaultBrowserType;c.touchy=!!dev.hasTouch;
 c.context=opts.context||await c.browser.newContext({viewport:{width:1280,height:860},...dev,ignoreHTTPSErrors:true,acceptDownloads:true,colorScheme:opts.dark?'dark':'light',...(opts.more||{})});
 if(!opts.context&&!opts.welcome)await c.context.addInitScript(()=>{globalThis.notebooksQuiet=true;});
 c.page=await c.context.newPage();await c.page.goto('https://notebooks.societyofmind.co/app/'+(opts.query||''));if(!opts.door)await signIn(c);return c;
}
async function signIn(c){const p=c.page;await p.waitForFunction(()=>{const d=document.querySelector('#door');return !d||d.classList.contains('ask')&&!document.querySelector('#doorGo').disabled;},null,{timeout:30000});
 if(await p.locator('#door').count()){await p.locator('#doorGo').click();const t=p.locator('#doorTerms input');for(let i=0;i<100;i++){if(await t.count()===2&&await t.first().isVisible()){await t.nth(0).check();await t.nth(1).check();break;}if(!await p.locator('#door').count())break;await sleep(100);}}
 await p.locator('#door').waitFor({state:'detached',timeout:30000});await sleep(1500);}
async function openUbuntu(opts={}){
 const c=new Ctx('ubuntu');if(opts.tag)c.tag+='-'+opts.tag;const profile=c.profile=opts.profile||fs.mkdtempSync('/tmp/qa-profile-');fs.mkdirSync(profile,{recursive:true});if(opts.google)fs.writeFileSync(path.join(profile,'google-client.json'),JSON.stringify({installed:{client_id:'stand-in-for-tests.apps.googleusercontent.com',client_secret:'stand-in-for-tests'}}));
 const args=[`--som-private-test-profile=${profile}`,...(opts.record?['--use-fake-device-for-media-stream',`--use-file-for-fake-audio-capture=${process.env.AUDIO}`]:[]),...(opts.args||[])];
 c.app=await require('playwright')._electron.launch({chromiumSandbox:true,timeout:100000,args,executablePath:process.env.SOM_DESKTOP_EXECUTABLE,env:{...process.env,...(opts.env||{})}});
 c.page=await c.app.firstWindow();await c.page.waitForSelector('#newNotebook',{state:'attached'});await c.page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick,null,{timeout:60000});await sleep(1200);if(opts.first!==false&&await c.page.locator('dialog.hello').count())await J.firstStart(c.page);await J.skipTour(c.page,2);
 c.size=(w,h)=>c.app.evaluate(({BrowserWindow},[w,h])=>BrowserWindow.getAllWindows()[0].setContentSize(w,h),[w,h]);
 c.close=()=>c.app.close();return c;
}
async function openAndroid(opts={}){
 const c=new Ctx('android');if(opts.tag)c.tag+='-'+opts.tag;const {_android}=require('playwright');if(!globalThis.qaRoot){globalThis.qaRoot=true;for(let i=0;;i++)try{adb('root');break;}catch(e){if(i>5)throw e;await sleep(5000);}await sleep(2500);execFileSync('adb',['wait-for-device'],{timeout:30000});}if(opts.clear)adb('shell','pm','clear',APP);
 const start=async()=>{await c.device?.close();c.cdp=null;adb('shell','am','force-stop',APP);await sleep(1000);adb('shell','am','start','-W','-n',APP+'/.MainActivity');
  for(let i=0;;i++)try{[c.device]=await _android.devices();c.device.setDefaultTimeout(30000);c.page=await Promise.race([c.device.webView({pkg:APP}).then(v=>v.page()),sleep(40000).then(()=>{throw Error('no web view');})]);break;}catch(e){say(e.message.split('\n')[0]);await c.device?.close().catch(()=>{});if(i>5)throw e;await sleep(1500);}
  await c.page.waitForSelector('#newNotebook',{state:'attached',timeout:60000});await c.page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick,null,{timeout:60000});await sleep(2000);};
 c.restart=start;await start();if(opts.first!==false&&await c.page.locator('dialog.hello').count())await J.firstStart(c.page);await J.skipTour(c.page,2);
 c.close=()=>c.device.close();return c;
}
const open=(kind,opts)=>kind==='ubuntu'?openUbuntu(opts):kind==='android'?openAndroid(opts):openWeb(kind,opts);
module.exports={open,openWeb,openUbuntu,openAndroid,signIn,Ctx,results,sleep,say,adb,J,OUT,ROOT,APP};
