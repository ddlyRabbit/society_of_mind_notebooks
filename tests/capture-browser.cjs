// What a phone brings in: the camera button asks for the camera and not the gallery, a scan becomes a PDF, a photo of any
// size fits, and a voice note goes on for hours and is kept when the app is put away. Android's own side is a stand-in
// here. CHROMIUM names the browser; PLAYWRIGHT the package, when it is not beside the tests.
const {chromium}=require(process.env.PLAYWRIGHT||'playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../web'),types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/json','.wasm':'application/wasm'};
const server=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!f.startsWith(root)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
const UA='Mozilla/5.0 (Linux; Android 16; CPH2653) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',phone={viewport:{width:393,height:852},isMobile:true,hasTouch:true,userAgent:UA,deviceScaleFactor:2},computer={viewport:{width:1280,height:900}},shots=process.env.SHOTS;
// What Android does: the scanner answers with a file to be read in pieces.
function android(){
 const files=new Map(),b64=b=>{let s='';for(let i=0;i<b.length;i+=30000)s+=String.fromCharCode(...b.subarray(i,i+30000));return btoa(s);};globalThis.scans=[];globalThis.released=[];
 globalThis.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'android',Plugins:{GemmaNative:{keepAwake:async({on})=>{(globalThis.awake??=[]).push(on);},addListener:async()=>({remove(){}}),probe:async()=>({available:false})},WorkspaceNative:{addListener:async()=>({remove(){}}),takeIncomingShare:async()=>({}),stylusSupport:async()=>({supported:false}),getSecret:async()=>({value:null}),setSecret:async()=>({ok:true}),deleteSecret:async()=>({ok:true}),
  readChunk:async({token,offset,length})=>{const b=files.get(token);return {base64:b64(b.subarray(offset,offset+length)),end:offset+length>=b.length};},releaseTransfer:async({token})=>{files.delete(token);globalThis.released.push(token);}}}};
 Object.defineProperty(globalThis,'notebooksDevice',{value:{takeQuickNote:async()=>({}),scanDocument:async()=>{const next=globalThis.scans.shift();if(!next)return {cancelled:true};if(next==='refused')throw Error('Could not read scanned PDF');files.set('scan',next.bytes);return {token:'scan',size:next.bytes.length,name:'Scan.pdf',pageCount:next.pages,mimeType:'application/pdf'};}}});
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/',browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 async function open(device,app){
  const context=await browser.newContext({...device,serviceWorkers:'block'});await context.addInitScript(()=>{globalThis.notebooksQuiet=true;localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done');});if(app)await context.addInitScript(android);
  const page=await context.newPage(),errors=[];page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);
  const library=async()=>{if(!await page.locator('#newNotebook').isVisible())await page.locator('#libraryToggle').click();await page.locator('#newNotebook').waitFor();},ready=()=>page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true');await library();await page.locator('#newNotebook').click();await ready();await page.waitForTimeout(400);
  const read=()=>page.evaluate(async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{return (await l.list()).map(d=>({type:d.type,title:d.title,pages:d.pages.length,objects:d.objects||[]}));}finally{l.db.close();}});
  const photo=(w,h)=>page.evaluate(async([w,h])=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle='#2a7';x.fillRect(0,0,w,h);x.fillStyle='#fff';x.fillRect(w*.3,h*.3,w*.4,h*.4);const b=await new Promise(r=>c.toBlob(r,'image/jpeg',.6)),u=new Uint8Array(await b.arrayBuffer());let s='';for(let i=0;i<u.length;i+=30000)s+=String.fromCharCode(...u.subarray(i,i+30000));return btoa(s);},[w,h]).then(s=>({name:'JPEG_1.jpg',mimeType:'image/jpeg',buffer:Buffer.from(s,'base64')}));
  // The Insert sheet of a phone.
  const insert=async name=>{await page.locator('#phoneAdd').click();await page.locator('.phone-insert[open]').getByRole('button',{name,exact:true}).click();};
  return {page,context,errors,read,library,ready,photo,insert,shot:n=>shots?page.screenshot({path:path.join(shots,'capture-'+n+'.png')}):null,end:async()=>{assert.deepEqual(errors,[]);await context.close();}};
 }
 const parts={
  camera:async()=>{
   const t=await open(phone,true),asked=async name=>{const [chooser]=await Promise.all([t.page.waitForEvent('filechooser'),t.insert(name)]);return {chooser,...await chooser.element().evaluate(e=>({accept:e.accept,capture:e.getAttribute('capture')}))};};
   let a=await asked('Camera');assert.equal(a.capture,'environment');assert.ok(a.accept.split(',').includes('image/*'),'Android opens the camera only for image/*: '+a.accept);await a.chooser.setFiles(await t.photo(8160,6120));
   await t.page.locator('.object-selection').waitFor();const [d]=await t.read();assert.equal(d.objects.length,1);assert.equal(d.objects[0].pixelWidth,2400,'a 50 megapixel photo is made smaller');assert.ok(Math.abs(d.objects[0].pixelHeight-1800)<2);await t.shot('photo');
   a=await asked('Image');assert.equal(a.capture,null);assert.ok(!a.accept.includes('image/*'),'the gallery offers what can be read');await t.end();console.log('PASS Camera opens the camera, Image the gallery, and a photo of any size fits');
  },
  scan:async()=>{
   const t=await open(phone,true),p=t.page,dialog=p.locator('#dialog'),scan=async()=>{if(!await p.locator('#scanDocument').isVisible())await p.locator('#noteImport').click();await p.locator('#scanDocument').click();};await p.evaluate(async()=>{const {PDFDocument}=await import('./vendor/pdf-lib.mjs'),pdf=await PDFDocument.create();pdf.addPage([595,842]);pdf.addPage([595,842]);globalThis.scans.push('refused',{bytes:await pdf.save(),pages:2});});
   await t.library();await scan();const scanner=dialog.getByRole('button',{name:'Use document scanner'});await scanner.click();const told=p.locator('#toast.show');await told.waitFor();assert.equal(await told.textContent(),'Could not read scanned PDF');assert.ok(await p.evaluate(()=>document.querySelector('#dialog').contains(document.querySelector('#toast'))),'what went wrong can be read above the dialog');
   await scanner.click();await dialog.waitFor({state:'hidden'});await t.ready();let docs=await t.read(),pdf=docs.find(d=>d.type==='pdf');assert.deepEqual([pdf?.title,pdf?.pages],['Scanned document',2],'the scan is there as a PDF, with no more questions');assert.deepEqual(await p.evaluate(()=>released),['scan']);
   // Photos of pages, for a phone without Google's scanner.
   await t.library();await scan();const create=dialog.getByRole('button',{name:'Create PDF'});assert.ok(await create.isDisabled());const input=dialog.locator('input[type=file][capture]');assert.equal(await input.getAttribute('accept'),'image/*');
   await input.setInputFiles(await t.photo(3000,4000));await dialog.getByAltText('Cropped scan preview').waitFor();await dialog.getByLabel('Document name').fill('Letter');await create.click();await dialog.waitFor({state:'hidden'});await t.ready();pdf=(await t.read()).find(d=>d.title==='Letter');assert.deepEqual([pdf?.type,pdf?.pages],['pdf',1]);
   await t.library();await p.waitForTimeout(400);const marks=p.locator('#documents .document-row');assert.equal(await marks.locator('.doc-icon.pdf').count(),2,'a PDF looks different from a notebook');assert.equal(await marks.locator('.doc-icon:not(.pdf) .ui-icon').count(),1);await t.shot('library');await t.end();console.log('PASS a scan and photos of pages become a PDF, and a PDF is marked as one');
  },
  voice:async()=>{
   const t=await open(phone,true),p=t.page,dialog=p.locator('.object-dialog'),notes=async()=>(await t.read())[0].objects.filter(o=>o.kind==='audio'),start=async()=>{await t.insert('Voice note');await dialog.getByRole('button',{name:'Record',exact:true}).click();await dialog.getByText(/^Recording ·/).waitFor();await p.waitForTimeout(1300);};
   await start();assert.equal(await dialog.getByText(/minutes/).count(),0,'no limit is named');await p.evaluate(()=>{const real=performance.now.bind(performance);performance.now=()=>real()+3*3600_000;});await dialog.getByText(/^Recording · 3:00:0/).waitFor();await p.waitForTimeout(700);assert.ok(await dialog.getByText(/^Recording ·/).isVisible(),'it goes on after three hours');await t.shot('voice');
   await dialog.getByRole('button',{name:'Stop and save'}).click();await dialog.waitFor({state:'hidden'});let all=await notes();assert.equal(all.length,1);assert.ok(all[0].longMs>=3*3600_000);assert.equal(all[0].durationMs,600_000);assert.deepEqual(await p.evaluate(()=>awake.slice(-2)),[true,false],'the screen stays on while it records');
   // The cross and Back keep it, Cancel does not, and an app that is put away keeps it.
   await start();await dialog.getByRole('button',{name:'Close'}).click();await dialog.waitFor({state:'hidden'});assert.equal((await notes()).length,2,'the cross');await start();await p.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert.equal((await notes()).length,3,'Back');
   await start();await dialog.getByRole('button',{name:'Cancel'}).click();await dialog.waitFor({state:'hidden'});await p.waitForTimeout(400);assert.equal((await notes()).length,3,'Cancel');
   await start();await p.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'});document.dispatchEvent(new Event('visibilitychange'));});await p.waitForTimeout(900);await p.evaluate(()=>{delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'));});assert.equal((await notes()).length,4,'put away');
   await t.end();console.log('PASS a voice note has no time limit and is lost only on Cancel');
  },
  webm:async()=>{
   // A browser that records only WebM leaves its length out; the player finds it.
   const t=await open(phone,false),p=t.page,dialog=p.locator('.object-dialog');await p.evaluate(()=>{const real=MediaRecorder.isTypeSupported;MediaRecorder.isTypeSupported=v=>!/mp4/.test(v)&&real.call(MediaRecorder,v);});await t.insert('Voice note');await dialog.getByRole('button',{name:'Record',exact:true}).click();await dialog.getByText(/^Recording ·/).waitFor();
   await p.waitForTimeout(2600);await p.evaluate(()=>{const real=performance.now.bind(performance);performance.now=()=>real()+3600_000;});await dialog.getByRole('button',{name:'Stop and save'}).click();await dialog.waitFor({state:'hidden'});const [o]=(await t.read())[0].objects;assert.equal(o.mime,'audio/webm');assert.ok(o.longMs>3600_000);
   await p.getByRole('button',{name:'Play',exact:true}).click();await p.waitForFunction(()=>{const a=document.querySelector('.voice-player audio');return Number.isFinite(a.duration)&&a.duration>1.5&&a.duration<8;});await t.end();console.log('PASS a long note recorded as WebM is kept as it is and plays with its length');
  },
  paper:async()=>{
   const dark=async t=>t.page.evaluate(async()=>{const {drawPaper}=await import('./src/paper.js'),out={};for(const kind of ['ruled','grid','dot']){const c=document.createElement('canvas');c.width=900;c.height=1273;const x=c.getContext('2d');drawPaper(x,900,1273,kind);const p=x.getImageData(0,0,900,1273).data;let low=255;for(let i=0;i<p.length;i+=4)low=Math.min(low,p[i]);out[kind]=low;out.paper=p[0];}return out;});
   const a=await open(phone,true),b=await open(computer,false),there=await dark(a),here=await dark(b);for(const k of ['ruled','grid','dot'])assert.ok(there[k]<here[k]-25,k+' '+JSON.stringify([there,here]));assert.equal(there.paper,here.paper,'the paper itself keeps its colour');await a.shot('paper');await a.end();await b.end();console.log('PASS lines, squares and dots are darker on Android');
  }
 };
 try{const failed=[];await Promise.all((process.env.PART||Object.keys(parts).join()).split(',').map(p=>parts[p]().catch(e=>failed.push(p+': '+e.message))));if(failed.length)throw Error(failed.join('\n'));}finally{await browser.close();server.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
