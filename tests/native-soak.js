// Disposable native-runtime soak fixture. Never included in store/sideload builds.
// Every wave exercises the real editor DOM, IndexedDB, ink renderer and PDF export;
// cloud provider is a synthetic in-memory fixture and no live account is touched.
async function nativeSoakWave(wave,{leaveForPointer=false}={}){
 const started=performance.now(),sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const phase=v=>{globalThis.__notebooksSmokePhase='soak-'+wave+'-'+v;};
 const check=(v,label)=>{if(!v)throw Error(label);};
 const wait=async(fn,label,attempts=220)=>{const begin=performance.now();for(let i=0;i<attempts;i++){const v=await fn();if(v)return v;await sleep(50);}const last=await fn();if(last)return last;globalThis.__notebooksSoakDiagnostic={...globalThis.__notebooksSoakDiagnostic,waitLabel:label,waitMs:Math.round(performance.now()-begin),snapshot:diagnosticSnapshot()};throw Error('Timed out: '+label);};
 const $=id=>document.getElementById(id),click=id=>{check($(id),'Missing '+id);$(id).click();};
 const dialog=()=>document.querySelector('#dialog[open]');
 const action=(root,label)=>[...root.querySelectorAll('button')].find(b=>b.textContent.trim()===label);
 const module=path=>import(new URL(path,document.baseURI).href);
 const {Library,sha256}=await module('./src/library.js'),{InkStore}=await module('./src/ink.js'),{SyncEngine,inkDocumentId}=await module('./src/sync.js'),{CourseNotebooks}=await module('./src/course-notebooks.js'),{exportAnnotated,loadPdf}=await module('./src/reader.js'),{PDFDocument}=await module('./vendor/pdf-lib.mjs');
 const lib=await new Library().open(),ink=await InkStore.open(),title='QA native soak '+wave+' '+Date.now();
 // Instrument only this disposable test, not production. Capture the exact
 // authority marker/title/loading and the local storage calls during create.
 const began=performance.now(),events=[],timings={},originals=[];
 const diagnosticSnapshot=()=>({title:$('docName')?.textContent,expectedTitle:title,editorHidden:$('editor')?.hidden,ready:$('pageFrame')?.dataset.pageReady,busy:$('pageArea')?.getAttribute('aria-busy'),loadingHidden:$('pageLoading')?.hidden,loadingText:$('pageLoading')?.textContent,dialog:$('dialog[open]')?.querySelector('h2')?.textContent,toast:$('toast')?.textContent,visibility:document.visibilityState,viewport:[innerWidth,innerHeight],frame:[$('pageFrame')?.clientWidth,$('pageFrame')?.clientHeight]});
 const diagnostic=()=>({wave,phase:globalThis.__notebooksSmokePhase,elapsedMs:Math.round(performance.now()-began),snapshot:diagnosticSnapshot(),timings,events:events.slice(-20)});
 globalThis.__notebooksSoakDiagnostic=diagnostic();
 const changes=new MutationObserver(()=>{if(globalThis.__notebooksSmokePhase==='soak-'+wave+'-create'&&events.length<60)events.push({ms:Math.round(performance.now()-began),...diagnosticSnapshot()});});
 for(const node of [$('pageFrame'),$('pageLoading'),$('docName'),$('editor'),$('dialog')])if(node)changes.observe(node,{attributes:true,childList:true,characterData:true,subtree:true});
 for(const [prototype,name] of [[Library.prototype,'list'],[Library.prototype,'get'],[Library.prototype,'cacheState'],[InkStore.prototype,'getPage']]){
  const original=prototype[name];originals.push([prototype,name,original]);prototype[name]=async function(...args){const track=globalThis.__notebooksSmokePhase==='soak-'+wave+'-create',at=performance.now();try{const result=await original.apply(this,args);if(track){const row=timings[name]??={count:0,maxMs:0,lastMs:0};row.count++;row.lastMs=Math.round(performance.now()-at);row.maxMs=Math.max(row.maxMs,row.lastMs);if(name==='list')row.lastLength=result?.length??null;}return result;}catch(error){if(track)timings[name]={...timings[name],error:String(error.message)};throw error;}};
 }
 let createMs=0;
 let noteId,second,exportSize=0,cloudChecks=0,pdfChecks=0,ocrChecks=0;
 function alpha(id){const c=$(id);if(!c||!c.width)return 0;const v=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let count=0;for(let i=3;i<v.length;i+=4)if(v[i])count++;return count;}
 const openCard=async name=>{const card=await wait(()=>[...$('documents').querySelectorAll('button')].find(b=>b.textContent.includes(name)),'library card '+name);card.click();await wait(()=>$('docName')?.textContent===name&&!$('editor').hidden&&$('pageFrame').dataset.pageReady==='true','editor open '+name);};
 const stroke=(i)=>({tool:i%5===0?'fountain':'pen',color:i%2?'#193456':'#553322',width:.003+i%3*.001,points:[{x:.12+(i%4)*.13,y:.13+Math.floor(i/4)*.12,pressure:.15},{x:.15+(i%4)*.13,y:.16+Math.floor(i/4)*.12,pressure:.55},{x:.19+(i%4)*.13,y:.14+Math.floor(i/4)*.12,pressure:.9}]});
 try{
  phase('create');click('newNotebook');const create=await wait(dialog,'new notebook dialog');create.querySelector('input[type=text]').value=title;create.querySelector('select').value=['grid','dot','ruled'][wave%3];action(create,'Create').click();
  await wait(()=>$('docName')?.textContent===title&&!$('editor').hidden&&$('pageFrame').dataset.pageReady==='true','notebook creation');createMs=Math.round(performance.now()-began);globalThis.__notebooksSoakDiagnostic=diagnostic();let doc=await wait(async()=>(await lib.list()).find(x=>x.title===title),'persisted notebook');noteId=doc.id;const first=doc.pages[0].id;
  phase('ink');for(let i=0;i<12;i++)await ink.addStroke(inkDocumentId(doc),first,stroke(i));await openCard(title);await wait(()=>alpha('baseInkCanvas')>0,'native ink raster');check((await ink.getPage(inkDocumentId(doc),first)).length===12,'durable ink count');
  phase('page');click('addPage');const add=await wait(dialog,'add page dialog');add.querySelector('select').value='dot';action(add,'Add').click();await wait(()=>$('pageLabel').textContent==='2 / 2'&&$('pageFrame').dataset.pageReady==='true','second page');doc=await lib.get(noteId);second=doc.pages[1].id;check(doc.pages[1].template==='dot','page template persisted');
  click('insertText');const textDialog=await wait(()=>document.querySelector('dialog.object-dialog[open]'),'object editor');textDialog.querySelector('textarea').value='Synthetic study note '+wave;action(textDialog,'Insert').click();
  doc=await wait(async()=>{const d=await lib.get(noteId);return d.objects.length===1?d:null;},'typed object persisted');check(doc.objects[0].pageId===second,'typed object wrong page');
  phase('media');const c=document.createElement('canvas');c.width=64;c.height=32;const ctx=c.getContext('2d');ctx.fillStyle='#5064a3';ctx.fillRect(0,0,64,32);ctx.fillStyle='#fff';ctx.font='14px sans-serif';ctx.fillText('QA',8,20);const blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'));check(blob,'synthetic image encoding');const bytes=new Uint8Array(await blob.arrayBuffer()),hash=await sha256(bytes);
  await lib.addObject(noteId,second,{kind:'image',name:'Synthetic QA image',x:.15,y:.45,w:.3,h:.15,assetHash:hash,assetSize:bytes.length,mime:'image/png',pixelWidth:64,pixelHeight:32},{bytes});
  await lib.addStudyReference(noteId,{pageId:second,kind:'video',title:'Synthetic timestamp',url:'https://example.invalid/qa',timestamp:37,excerpt:'Offline source fixture'});
  await lib.organizeStudy(noteId,{folder:'Synthetic QA',tags:['fixture','native'],pinned:false});doc=await lib.get(noteId);check(doc.objects.length===2&&doc.study.references[0].timestamp===37,'media/source persisted');
  await openCard(title);await wait(()=>alpha('objectCanvas')>0,'actual media/text raster');click('prev');await wait(()=>$('pageLabel').textContent==='1 / 2'&&$('pageFrame').dataset.pageReady==='true'&&alpha('baseInkCanvas')>0,'previous page preserved');click('next');await wait(()=>$('pageLabel').textContent==='2 / 2'&&$('pageFrame').dataset.pageReady==='true'&&alpha('objectCanvas')>0,'next page object preserved');
  phase('export');const exported=await exportAnnotated(await lib.get(noteId),null,ink,()=>{},(d,o)=>lib.asset(d.id,o.assetHash));const exportedDoc=await PDFDocument.load(exported);check(exportedDoc.getPageCount()===2,'native notebook PDF export page count');exportSize=exported.length;check(exportSize>1000,'native PDF export empty');
  if(wave%3===0){
   phase('synthetic-drive');const remote=new Map();let account='native-qa-a',fail=wave%9===0;
   const bucket=()=>{if(!remote.has(account))remote.set(account,new Map());return remote.get(account);};
   const adapter={listConnections:async()=>[{provider:'google',accountId:account}],listPrivate:async(p,prefix)=>[...bucket()].filter(([k])=>k.startsWith(prefix)).map(([path,v])=>({path,hash:v.hash,size:v.bytes.length})),readPrivate:async(p,path)=>bucket().get(path)?.bytes,uploadPrivate:async(p,path,data)=>{if(fail){fail=false;throw Error('synthetic transient failure');}const hash=await sha256(data);const old=bucket().get(path);if(old)check(old.hash===hash,'immutable remote collision');bucket().set(path,{data,bytes:data,hash});return{path,hash};}};
   const inkDbNames=['native-soak-ink-a-'+noteId,'native-soak-ink-b-'+noteId];
   const openTestInk=name=>new Promise((resolve,reject)=>{const request=indexedDB.open(name,1);request.onupgradeneeded=()=>{const db=request.result,ops=db.createObjectStore('ops',{keyPath:['doc','page','id']});ops.createIndex('byPage',['doc','page']);ops.createIndex('pending','pending');const history=db.createObjectStore('history',{keyPath:['doc','page','key']});history.createIndex('byPage',['doc','page']);};request.onsuccess=()=>resolve(new InkStore(request.result));request.onerror=()=>reject(request.error);});
   const l1=await new Library({name:'native-soak-a-'+noteId}).open(),l2=await new Library({name:'native-soak-b-'+noteId}).open(),i1=await openTestInk(inkDbNames[0]),i2=await openTestInk(inkDbNames[1]);
   try{const a=new CourseNotebooks({library:l1,ink:i1,cloudAdapter:adapter}),b=new CourseNotebooks({library:l2,ink:i2,cloudAdapter:adapter}),context={courseId:'qa-course',courseTitle:'QA course',dayId:'d2',dayTitle:'Day 2',topicId:'topic',topicTitle:'Topic',sections:[{dayId:'d1',dayTitle:'Day 1'},{dayId:'d2',dayTitle:'Day 2'}]};const q=await a.open(context,{online:false});await a.addPage(q.document.id,context,q.pageId,'grid');
    const ordinary=await l1.createNotebook('QA ordinary');await a.sync.bindDoc(ordinary.id,'google');
    const cloudDoc=inkDocumentId(q.document),cloudPage=q.pageId,firstMark=await i1.addStroke(cloudDoc,cloudPage,stroke(1));await i1.addStroke(ordinary.id,ordinary.pages[0].id,stroke(2));
    try{await a.sync.sync('google');}catch(error){check(String(error.message).includes('synthetic transient failure'),'unexpected sync '+error);await a.sync.sync('google');}await b.sync.sync('google');const got=await b.listDrive();check(got.some(d=>d.id===q.document.id&&d.pages.length===4)&&got.some(d=>d.id===ordinary.id),'native cross-client fixture convergence');check((await i2.getPage(cloudDoc,cloudPage))[0]?.id===firstMark.id&&(await i2.getPage(ordinary.id,ordinary.pages[0].id)).length===1,'actual native packed ink failed to sync');
    await i1.erase(cloudDoc,cloudPage,[firstMark.id]);const otherMark=await i2.addStroke(cloudDoc,cloudPage,stroke(3));
    await b.sync.sync('google');await a.sync.sync('google');await b.sync.sync('google');
    const left=await i1.getPage(cloudDoc,cloudPage),right=await i2.getPage(cloudDoc,cloudPage);check(left.length===1&&left[0].id===otherMark.id&&JSON.stringify(left)===JSON.stringify(right),'native offline erase/add convergence');
    account='native-qa-b';check((await b.listDrive()).length===0,'native cross-account leak');cloudChecks=4;
   }finally{l1.db.close();l2.db.close();i1.close();i2.close();indexedDB.deleteDatabase(l1.name);indexedDB.deleteDatabase(l2.name);for(const n of inkDbNames)indexedDB.deleteDatabase(n);}
  }
  if(wave%5===0){
   phase('imported-pdf');const p=await PDFDocument.create();p.addPage([600,792]).drawText('Synthetic searchable PDF one');p.addPage([600,792]).drawText('Synthetic searchable PDF two');const original=await p.save(),pdfTitle='QA PDF soak '+noteId;
   const transfer=new DataTransfer();transfer.items.add(new File([original],pdfTitle+'.pdf',{type:'application/pdf'}));$('pdfInput').files=transfer.files;$('pdfInput').dispatchEvent(new Event('change',{bubbles:true}));
   await wait(()=>$('docName')?.textContent===pdfTitle&&!$('editor').hidden&&$('pageFrame').dataset.pageReady==='true','actual PDF import/render');const imported=await wait(async()=>(await lib.list()).find(d=>d.title===pdfTitle&&d.pages.length===2),'PDF metadata persisted');const originalHash=await sha256(original);check(await sha256(await lib.bytes(imported.id))===originalHash,'imported source changed');await ink.addStroke(inkDocumentId(imported),imported.pages[0].id,stroke(0));
   await openCard(pdfTitle);await wait(()=>alpha('baseInkCanvas')>0,'imported PDF ink raster');
   const overlaid=await exportAnnotated(imported,await lib.bytes(imported.id),ink,()=>{},(d,o)=>lib.asset(d.id,o.assetHash));const loaded=await loadPdf(overlaid);try{check(loaded.numPages===2,'PDF overlay count');const t=await (await loaded.getPage(1)).getTextContent();check(t.items.some(i=>i.str.includes('Synthetic searchable PDF one')),'PDF text lost on export');}finally{await loaded.destroy();}
   check(await sha256(await lib.bytes(imported.id))===originalHash,'PDF original mutated');await nativeSoakFinish(imported.id,pdfTitle);await openCard(title);pdfChecks=1;
  }
  if(wave%10===0){
   phase('native-storage');const native=window.Capacitor?.Plugins?.WorkspaceNative;if(native){const key='soak-synthetic-'+wave,value='fixture-'+wave;await native.setSecret({key,value});check((await native.getSecret({key})).value===value,'native secure storage soak');await native.deleteSecret({key});check((await native.getSecret({key})).value===null,'native secure storage cleanup');}
   const platform=window.Capacitor?.getPlatform?.();
   if(platform==='android'){const m=await module('./local-ocr.mjs');check(await m.modelReady(),'Android local OCR cache disappeared');const session=await m.startLocalOCR({allowDownload:false});try{const {prepareRecognition}=await module('./src/handwriting.js'),{acceptedText}=await module('./src/page-cleanup.js');const sample=globalThis.__notebooksNativeSoakOCRSample;check(sample?.length,'missing synthetic recognition sample');const result=await session.recognize(prepareRecognition(sample,{pageWidth:595.28,pageHeight:841.89}));check(acceptedText(result)==='robot notes','cached local OCR changed result');}finally{session.stop();}ocrChecks=1;}
   if(platform==='ios'){const {ensureHandwritingFont}=await module('./src/handwriting.js');await ensureHandwritingFont();const c=document.createElement('canvas');c.width=900;c.height=220;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,900,220);x.fillStyle='#111';x.font='100px Caveat';x.fillText('Robot notes.',25,150);const result=await window.Capacitor.Plugins.HandwritingNative.recognizeImage({language:'en-US',png:c.toDataURL('image/png').split(',')[1]});check(result.candidates?.[0]?.trim().toLowerCase()==='robot notes.','actual Vision OCR soak changed result');ocrChecks=1;}
  }
  phase('complete');const current=await lib.get(noteId);check(current.pages.length===2&&current.study.references.length===1&&current.objects.length===2,'wave final notebook shape');click('pen');const before=(await ink.getPage(inkDocumentId(current),second)).length;
  if(!leaveForPointer)await nativeSoakFinish(noteId,title);
  return {wave,noteId,title,pageId:second,before,exportSize,cloudChecks,pdfChecks,ocrChecks,createMs,createTimings:timings,ms:Math.round(performance.now()-started)};
 }catch(error){globalThis.__notebooksSoakDiagnostic={...globalThis.__notebooksSoakDiagnostic,...diagnostic()};throw error;}
 finally{changes.disconnect();for(const [prototype,name,original] of originals)prototype[name]=original;lib.db.close();ink.close();}
}
async function nativeSoakFinish(id,title){
 const {Library}=await import(new URL('./src/library.js',document.baseURI).href),lib=await new Library().open(),sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const $=id=>document.getElementById(id),wait=async(fn)=>{for(let i=0;i<220;i++){const v=await fn();if(v)return v;await sleep(50);}throw Error('Synthetic QA deletion timeout');};
 try{
  if(!title.startsWith('QA native soak ')&&!title.startsWith('QA PDF soak '))throw Error('Refuse to remove non-fixture document');
  const target=await lib.get(id);if(!target||target.title!==title||$('docName').textContent!==title)throw Error('Fixture identity mismatch before removal');
  $('docActions').click();let button=await wait(()=>[...document.querySelectorAll('#dialog[open] button')].find(b=>b.textContent.trim()==='Move to Trash…'));button.click();button=await wait(()=>[...document.querySelectorAll('#dialog[open] button')].find(b=>b.textContent.trim()==='Move to Trash'));button.click();
  await wait(async()=>{const d=await lib.get(id);return d?.trashed&&!d.deleted&&$('editor').hidden;});
  $('trashOpen').click();const row=await wait(()=>[...document.querySelectorAll('#dialog .storage-row')].find(x=>x.querySelector('strong')?.textContent===title));
  const remove=[...row.querySelectorAll('button')].find(b=>b.textContent.trim()==='Remove permanently…');if(!remove)throw Error('Fixture purge action unavailable');remove.click();
  let purge=await wait(()=>[...document.querySelectorAll('#dialog button')].find(b=>b.textContent.trim()==='Remove permanently'));
  const confirm=document.querySelector('#dialog input');if(!confirm)throw Error('Fixture confirmation unavailable');confirm.value='DELETE PERMANENTLY';purge.click();
  await wait(async()=>{const d=await lib.get(id);return d?.deleted&&$('editor').hidden;});
  await wait(()=>document.querySelector('#dialog[open] #dialogTitle')?.textContent==='Trash');$('dialogClose').click();await wait(()=>!$('dialog').open);
 }finally{lib.db.close();}
}
