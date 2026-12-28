// Share, Export and Export all give the notebook as it looks: a meeting stands where it was put, writing above it stays above
// and writing below it below, nothing is lost over a page break, and nothing empty is added. Copy PDF is there only in the
// Ubuntu and Mac apps, and is the same file. The apps' own side is a stand-in here; desktop/tests/copy.cjs uses the real one.
// CHROMIUM names the browser; PLAYWRIGHT the package. SHOTS keeps the PDFs.
const {chromium}=require(process.env.PLAYWRIGHT||'playwright'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../web'),types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/json','.wasm':'application/wasm'};
const server=http.createServer((q,r)=>{const f=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!f.startsWith(root)||!fs.existsSync(f)||!fs.statSync(f).isFile()){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
const shots=process.env.SHOTS,UA='Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',phone={viewport:{width:393,height:852},isMobile:true,hasTouch:true,userAgent:UA,deviceScaleFactor:2},computer={viewport:{width:1360,height:860}};
// What an app's own side does with a file, and what it was asked for.
function app(platform){
 const files=new Map(),ready=new Map();globalThis.asked=[];let n=0;if(platform!=='android')globalThis.somDesktop={native:true,cloudProviders:[]};
 globalThis.Capacitor={isNativePlatform:()=>true,getPlatform:()=>platform,Plugins:{WorkspaceNative:{addListener:async()=>({remove(){}}),takeIncomingShare:async()=>({}),getSecret:async()=>({value:null}),setSecret:async()=>({ok:true}),deleteSecret:async()=>({ok:true}),
  createTransfer:async({name,size})=>{const token='t'+ ++n;files.set(token,{name,bytes:new Uint8Array(size)});return {token};},writeChunk:async({token,offset,base64})=>{files.get(token).bytes.set(Uint8Array.from(atob(base64),c=>c.charCodeAt(0)),offset);},
  prepareTransferExport:async({token,name,mimeType,scope})=>{const key='p'+ ++n;ready.set(key,{...files.get(token),name,mimeType,scope});return {token:key};},
  presentTransferExport:async({token,mode})=>{const p=ready.get(token);ready.delete(token);let s='';for(let i=0;i<p.bytes.length;i+=8192)s+=String.fromCharCode(...p.bytes.subarray(i,i+8192));globalThis.asked.push({mode,name:p.name,data:btoa(s)});return mode==='copy'?{copied:true}:mode==='save'?{saved:true}:{presented:true};},
  discardTransferExport:async({token})=>{ready.delete(token);},releaseTransfer:async({token})=>{files.delete(token);}}}};
}
const seed=async()=>{
 const {Library}=await import('./src/library.js'),{InkStore}=await import('./src/ink.js'),{inkDocumentId}=await import('./src/sync.js'),l=await new Library().open(),a={binding:null,lockTokens:[]};for(const d of await l.list())await l.update(d.id,{trashed:true}).catch(()=>{});
 const d=await l.createNotebook('Harbour works','ruled',{pages:4}),[one,two]=d.pages.map(p=>p.id),note=(page,text,y,h=.05)=>l.addObject(d.id,page,{kind:'text',text,x:.08,y,w:.8,h,color:'#000000',fontSize:.03,fontFamily:'sans',bold:false,italic:false,align:'left'});
 await note(one,'# Before the meeting',.05);await note(one,'ABOVE the meeting',.2);await note(one,'BELOW the meeting',.6);await note(two,'SECOND page',.1);
 const ink=await InkStore.open(),line=(y,color)=>({id:crypto.randomUUID(),tool:'pen',color,width:.004,points:Array.from({length:30},(_,i)=>({x:.1+i*.02,y:y+.01*Math.sin(i/3),pressure:.6}))});await ink.addStroke(inkDocumentId(d),one,line(.3,'#c00000'));await ink.addStroke(inkDocumentId(d),one,line(.8,'#0000c0'));
 const meeting=async(spot,title,words,more={})=>{const doc=await l.createSection(d.id,{title:'Meeting · Sunday',type:'meeting',afterPageId:(await l.get(d.id)).pages.at(-1).id,replacePlaceholder:false},a),sec=doc.sections.filter(s=>s.type==='meeting').at(-1),put=(k,key,v)=>l.putSectionRecord(d.id,sec.id,k,key,v,a),r='rec'+title.length;
  await put('blockLayout','position',spot);await put('meetingInfo','header',{title,participants:'Mira, Sam',...more});await put('meetingSessions',r,{recordingId:r,state:'stopped',startedAt:1700000000000,elapsedMs:3661000,processing:{state:'complete'}});
  await put('meetingSummary',r,{recordingId:r,schema:3,generatedAt:1700000000000,keyPoints:[{text:'KEY the pier is safe.'}],actions:[{text:'ACTION order new ropes.'}],questions:[{text:'QUESTION who pays?'}]});
  for(const [i,text] of words.entries())await put('meetingText',r+'-'+i,{recordingId:r,index:i,startMs:i*9000,endMs:i*9000+8000,text,speakerLabel:i%2?'Sam':'Mira'});};
 await meeting({pageId:one,y:.45},'Pier repairs',Array.from({length:60},(_,i)=>'W'+String(i).padStart(3,'0')+' the crane arrives when the tide is out and nobody should stand below it while the old planks come down one by one.'));
 await meeting({pageId:'@end',y:0},'आख़िरी बैठक',['नमस्ते, हम कल मिलेंगे।','LAST words in English.'],{ink:{participants:['1000,5000,5000;2000,2000,5000;3000,8000,5000']}});
 ink.close();l.db.close();return d.id;
};
// Every word with its sheet and its height from the top, as a reader of the PDF finds them.
const read=(page,data)=>page.evaluate(async data=>{const pdfjs=await import('./vendor/pdfjs/pdf.min.mjs');pdfjs.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdfjs/pdf.worker.min.mjs',location.href).href;
 const pdf=await pdfjs.getDocument({data:Uint8Array.from(atob(data),c=>c.charCodeAt(0))}).promise,words=[],sheets=[];for(let n=1;n<=pdf.numPages;n++){const p=await pdf.getPage(n),[,,w,h]=p.view;let dark=0;const c=document.createElement('canvas'),v=p.getViewport({scale:1});c.width=v.width;c.height=v.height;const x=c.getContext('2d');await p.render({canvasContext:x,viewport:v}).promise;const px=x.getImageData(0,0,c.width,c.height).data,red=[],blue=[];for(let y=0;y<c.height;y++)for(let i=0;i<c.width;i+=2){const o=(y*c.width+i)*4;if(px[o]>150&&px[o+1]<70&&px[o+2]<70)red.push(y);if(px[o]<70&&px[o+1]<70&&px[o+2]>150)blue.push(y);if(px[o]+px[o+1]+px[o+2]<300)dark++;}
  const mid=a=>a.length>20?a[a.length>>1]/h:null;sheets.push({w:Math.round(w),h:Math.round(h),dark,red:mid(red),blue:mid(blue)});for(const i of (await p.getTextContent()).items)if(i.str.trim())words.push({s:i.str,sheet:n,y:1-i.transform[5]/h});
  for(const a of await p.getAnnotations())if(['FreeText','Ink'].includes(a.subtype))words.push({s:a.subtype+' '+(a.contentsObj?.str||''),sheet:n,y:1-(a.rect[1]+a.rect[3])/2/h,note:true});}return {words,sheets};},data);
const at=(r,t)=>{const w=r.words.find(w=>w.s.includes(t));assert.ok(w,'missing: '+t);return w.sheet+w.y;},inOrder=(r,list)=>{const places=list.map(t=>[t,at(r,t)]);for(let i=1;i<places.length;i++)assert.ok(places[i][1]>places[i-1][1],places[i-1]+' stands above '+places[i]);};
const MEETING=['Pier repairs','2023','Summary','KEY the pier','ACTION','Transcript','W000','W001','W030','W059'];
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/',browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),args:['--no-sandbox']});
 async function open(device,platform){
  const context=await browser.newContext({...device,serviceWorkers:'block',acceptDownloads:true});await context.addInitScript(()=>{globalThis.notebooksQuiet=true;localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done');});if(platform)await context.addInitScript(app,platform);
  const page=await context.newPage(),errors=[];page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));await page.goto(url);await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick);await page.evaluate(seed);await page.reload();await page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true'&&document.querySelector('#docName')?.value==='Harbour works');await page.locator('.meeting-bar').first().waitFor({state:'attached'});
  const tab=page.locator('[data-show=page]');if(await tab.isVisible())await tab.click();return {context,page,errors,press:page.locator('#exportPDF')};
 }
 const keep=(name,data)=>{if(shots)fs.writeFileSync(path.join(shots,name+'.pdf'),Buffer.from(data,'base64'));return data;},saved=async d=>fs.readFileSync(await d.path()).toString('base64');
 const whole=(r,name)=>{
  inOrder(r,['Harbour works','Contents',...MEETING]);const {sheets}=r;assert.ok(sheets.every(s=>s.dark>40),name+': no empty page: '+JSON.stringify(sheets));assert.equal(new Set(sheets.map(s=>s.w)).size,1);
  for(let i=0;i<60;i++)assert.equal(r.words.filter(w=>w.s.includes('W'+String(i).padStart(3,'0'))).length,1,'line '+i+' once');assert.ok(at(r,'LAST words')>at(r,'W059'));
  const red=sheets.findIndex(s=>s.red),blue=sheets.findIndex(s=>s.blue);assert.ok(red>=0&&blue>red,name+': the red line stands above the meeting, the blue one below');assert.ok(red+1+sheets[red].red<at(r,'Transcript'));assert.ok(blue+1+sheets[blue].blue>at(r,'W059'));assert.ok(blue+1+sheets[blue].blue<at(r,'LAST words'));
 };
 const parts={
  browser:async()=>{
   const {context,page,errors,press}=await open(computer);const pdf=async(pages,format)=>{await press.click();const box=page.locator('#dialog');assert.equal(await box.getByRole('button',{name:/Copy/}).count(),0,'a browser has no Copy');if(pages)await box.locator('select').nth(0).selectOption(pages);if(format)await box.locator('select').nth(1).selectOption(format);const [d]=await Promise.all([page.waitForEvent('download'),box.getByRole('button',{name:'Save PDF',exact:true}).click()]);return saved(d);};
   const flat=await read(page,keep('export',await pdf()));whole(flat,'Export');console.log('PASS Export: name, contents, the page cut around the meeting, '+flat.sheets.length+' sheets, no empty one');
   const notes=await read(page,keep('editable',await pdf('all','editable')));const free=notes.words.filter(w=>w.note),of=t=>{const w=free.find(w=>w.s.includes(t));assert.ok(w,'editable: '+t);return w.sheet+w.y;};assert.ok(of('ABOVE')<at(notes,'Transcript')&&of('BELOW')>at(notes,'W059')&&of('SECOND')>of('BELOW'));assert.equal(free.filter(w=>/^Ink/.test(w.s)).length,2);console.log('PASS notes that stay editable are where their paper is');
   const single=await read(page,keep('current',await pdf('current')));inOrder(single,['Harbour works',...MEETING]);assert.ok(!single.words.some(w=>/LAST/.test(w.s)),'only this page');console.log('PASS one page: with its meeting, without the last one');
   const [zip]=await Promise.all([page.waitForEvent('download'),page.evaluate(()=>document.querySelector('#exportAll').click())]),z=fs.readFileSync(await zip.path()),start=30+z.readUInt16LE(26)+z.readUInt16LE(28),all=await read(page,z.subarray(start,start+z.readUInt32LE(18)).toString('base64'));whole(all,'Export all');assert.equal(all.sheets.length,flat.sheets.length);assert.deepEqual(errors,[]);await context.close();console.log('PASS Export all: the same PDF in the zip');
  },
  android:async()=>{const {context,page,errors,press}=await open(phone,'android');await press.click();await page.waitForFunction(()=>globalThis.asked.length===1);const [a]=await page.evaluate(()=>globalThis.asked);assert.equal(a.mode,'share');whole(await read(page,keep('share',a.data)),'Share');assert.deepEqual(errors,[]);await context.close();console.log('PASS Share on Android: the same');},
  copy:async()=>{
   const {context,page,errors,press}=await open(computer,'linux');const go=async name=>{const n=await page.evaluate(()=>globalThis.asked.length);await press.click();await page.locator('#dialog').getByRole('button',{name,exact:true}).click();await page.waitForFunction(n=>globalThis.asked.length>n,n);return page.evaluate(()=>globalThis.asked.at(-1));};
   const copy=await go('Copy PDF');await page.locator('#toast.show',{hasText:'PDF copied. Paste it in Gmail or wherever you like.'}).waitFor();assert.deepEqual([copy.mode,copy.name],['copy','Harbour works.pdf']);if(shots)await page.screenshot({path:path.join(shots,'copy.png')});const save=await go('Save PDF');assert.equal(save.mode,'save');
   const [x,y]=[await read(page,copy.data),await read(page,save.data)];whole(x,'Copy');assert.deepEqual(x,y,'the very PDF that Save writes');assert.deepEqual(errors,[]);await context.close();console.log('PASS Copy PDF in the Ubuntu and Mac apps: the same PDF as Save, and a word on where to paste it');
  },
 };
 const done=await Promise.allSettled(Object.entries(parts).filter(([n])=>!process.env.PART||process.env.PART===n).map(([,run])=>run()));await browser.close();server.close();const failed=done.filter(d=>d.status==='rejected');for(const f of failed)console.error(f.reason);process.exit(failed.length?1:0);
})();
