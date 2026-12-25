// Executed ONLY by CI harness inside the actual Android WebView/iOS WKWebView.
// Uses packaged production modules, local data, deterministic in-memory Drive
// fixture. No live provider credentials, mic, model download or store actions.
async function nativeEditorSmoke(){
 const phase=value=>{globalThis.__notebooksSmokePhase=value;};phase('bootstrap');
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const wait=async(fn,label,attempts=200)=>{for(let i=0;i<attempts;i++){const v=fn();if(v)return v;await sleep(100);}throw Error('Timed out: '+label);};
 const check=(v,label)=>{if(!v)throw Error(label);};
 const click=id=>{const x=document.getElementById(id);check(x,'Missing '+id);x.click();};
 await wait(()=>document.querySelector('#newNotebook')?.onclick,'editor initialization');
 const platform=window.Capacitor?.getPlatform?.();check(['android','ios'].includes(platform),'Must run on a native platform');
 const native=window.Capacitor?.Plugins?.WorkspaceNative;check(native,'Workspace native plugin missing');
 phase('native-device-channel');
 await import(new URL('./src/native-device.js',document.baseURI).href);
 const device=window.notebooksDevice;check(device,'Trusted native device channel missing');
 check((await device.probe()).ready===true,'Native main-frame device probe failed');
 check(!(await device.takeQuickNote()).requestId,'No launcher action should create a quick note');
 let rejected=false;try{const denied=await device.authenticateNotebook({challenge:'bad',docId:'fixture',owner:'fixture'});rejected=!denied?.verified;}catch{rejected=true;}
 check(rejected,'Invalid notebook challenge was accepted');
 const child=document.createElement('iframe');child.hidden=true;child.srcdoc='<html><body></body></html>';document.body.append(child);
 await new Promise(r=>{if(child.contentDocument?.readyState==='complete')r();else child.onload=r;});
 let childReply=false;
 if(platform==='ios'){
   try{const value=await child.contentWindow.webkit?.messageHandlers?.notebooksDevice?.postMessage({method:'probe',session:crypto.randomUUID()});childReply=!!value?.ready;}catch{}
 }else{
   const channel=child.contentWindow.notebooksDeviceBridge;
   if(channel){channel.onmessage=()=>{childReply=true;};channel.postMessage(JSON.stringify({method:'probe',id:'child-probe',session:crypto.randomUUID()}));await sleep(1000);}
 }
 child.remove();check(!childReply,'Same-origin child gained native device capability');
 phase('native-secret');const key='notebooks-ci-runtime-check',value='synthetic-ci-keychain-roundtrip';await native.setSecret({key,value});const info=await native.getSecret({key});check(info?.value===value,'Workspace secure storage round trip failed');await native.deleteSecret({key});const cleared=await native.getSecret({key});check(cleared?.value===null,'Workspace secure storage delete failed');
 phase('native-export-stage');
 const raw=btoa('%PDF-1.7'),scope=crypto.randomUUID(),other=crypto.randomUUID();
 const {token:out}=await native.createTransfer({name:'native-fixture.pdf',size:8});
 try{
   await native.writeChunk({token:out,offset:0,base64:raw});
   const {token:prepared}=await native.prepareTransferExport({token:out,name:'native-fixture.pdf',mimeType:'application/pdf',scope});
   check(prepared,'Native prepared export token missing');
   let wrong=false;try{await native.presentTransferExport({token:prepared,scope:other,mode:'share'});}catch{wrong=true;}
   check(wrong,'Wrong export scope could present');
   await native.discardTransferExport({token:prepared,scope});
   let expired=false;try{await native.presentTransferExport({token:prepared,scope,mode:'save'});}catch{expired=true;}
   check(expired,'Discarded native export could present');
   const later=await native.prepareTransferExport({token:out,name:'native-fixture.pdf',mimeType:'application/pdf',scope:other});
   check(later.token&&later.token!==prepared,'Fresh native export after cancellation failed');
   await native.discardTransferExport({token:later.token,scope:other});
 }finally{await native.releaseTransfer({token:out});}
 phase('new-notebook');click('newNotebook');
 const dialog=await wait(()=>document.querySelector('#dialog[open]'),'new notebook dialog');
 const name=dialog.querySelector('input[type=text]');name.value='Native runtime validation';
 dialog.querySelector('select').value='grid';[...dialog.querySelectorAll('button')].find(b=>b.textContent==='Create').click();
 await wait(()=>document.querySelector('#docName')?.textContent==='Native runtime validation'&&!document.querySelector('#editor').hidden&&document.querySelector('#pageFrame').dataset.pageReady==='true','create actual ready notebook');
 phase('import-packaged-modules');const {Library,sha256}=await import(new URL('./src/library.js',document.baseURI).href),{InkStore}=await import(new URL('./src/ink.js',document.baseURI).href),{CourseNotebooks}=await import(new URL('./src/course-notebooks.js',document.baseURI).href),{SyncEngine}=await import(new URL('./src/sync.js',document.baseURI).href);
 phase('persisted-library');const lib=await new Library().open(),ink=await InkStore.open(),doc=(await lib.list()).find(d=>d.title==='Native runtime validation');
 check(doc?.pages?.length===1,'Actual native notebook not persisted');
 const stroke={tool:'pen',color:'#112233',width:.01,points:[{x:.2,y:.2,pressure:.5},{x:.5,y:.5,pressure:.7}]};
 phase('ink-add');await ink.addStroke(doc.id,doc.pages[0].id,stroke);
 // Re-open from real library sidebar to render committed ink.
 phase('reopen-library-card');const card=await wait(()=>[...document.querySelectorAll('#documents button')].find(x=>x.textContent.includes(doc.title)),'persisted notebook visible in native library');card.click();
 phase('ink-render');await wait(()=>{const c=document.querySelector('#baseInkCanvas');return document.querySelector('#pageFrame')?.dataset.pageReady==='true'&&c?.width>0&&c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0);},'native ink render');
 // Cloud provider fixture uses the same production SyncEngine (no network).
 phase('native-handwriting-status');
 const {recognitionStatus,installRecognitionModel,recognizeHandwriting,ensureHandwritingFont}=await import(new URL('./src/handwriting.js',document.baseURI).href),{acceptedText}=await import(new URL('./src/page-cleanup.js',document.baseURI).href);
 let handwriting=await recognitionStatus('en-US');check(handwriting.available&&handwriting.engine===(platform==='ios'?'ios-vision':'android-digital-ink'),'Native handwriting recognizer unavailable');
 const timeout=(promise,ms,label)=>Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(Error(label)),ms))]);
 let handwritingResult,pencilHost=false;
 if(platform==='ios'){
   phase('native-pencil-host');
   await wait(()=>window.learnPencilHost?.isCaptureEnabled(document.querySelector('#inkCanvas'))===true,'actual iOS Pencil host acknowledgement');
   pencilHost=true;
   phase('native-vision-ocr');check(await ensureHandwritingFont(),'Bundled handwriting font unavailable');
   const cv=document.createElement('canvas');cv.width=900;cv.height=220;const ctx=cv.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,cv.width,cv.height);ctx.fillStyle='#111';ctx.font='100px Caveat';ctx.fillText('Robot notes.',25,150);
   const r=await timeout(window.Capacitor.Plugins.HandwritingNative.recognizeImage({language:'en-US',png:cv.toDataURL('image/png').split(',')[1]}),30000,'Native Vision OCR timed out');
   const text=String(r?.candidates?.[0]||'').trim().toLowerCase();check(text==='robot notes.','Native Vision synthetic phrase not recognized exactly');check(Number.isFinite(r.confidence)&&r.confidence>=0&&r.confidence<=1,'Native Vision confidence missing');
   handwritingResult={engine:handwriting.engine,verified:true,syntheticText:text,confidence:r.confidence,automaticAccepted:acceptedText({text,confidence:r.confidence})!==null};
 }else{
   phase('native-digital-ink-model');
   if(!handwriting.ready)handwriting=await timeout(installRecognitionModel('en-US'),90000,'Native Digital Ink public model download timed out');
   check(handwriting.ready,'Native Digital Ink model not installed');
   phase('native-digital-ink-ocr');
   const sample=[{"tool":"pen","width":0.0045,"points":[{"x":0.0536,"y":0.27066859565976553},{"x":0.051800000000000006,"y":0.2516284599650786}]},{"tool":"pen","width":0.0045,"points":[{"x":0.052700000000000004,"y":0.25760183586929414},{"x":0.0599,"y":0.25088178797705163},{"x":0.0716,"y":0.25349513993514594}]},{"tool":"pen","width":0.0045,"points":[{"x":0.11885,"y":0.2516284599650786},{"x":0.1058,"y":0.25088178797705163},{"x":0.0959,"y":0.2579751718633076},{"x":0.0977,"y":0.2669352357196309},{"x":0.1076,"y":0.27066859565976553},{"x":0.11975,"y":0.26469521975555005},{"x":0.12065,"y":0.2557351558992268},{"x":0.11885,"y":0.2516284599650786}]},{"tool":"pen","width":0.0045,"points":[{"x":0.1418,"y":0.23408166824644555},{"x":0.1418,"y":0.27066859565976553}]},{"tool":"pen","width":0.0045,"points":[{"x":0.14225000000000002,"y":0.25461514791718637},{"x":0.1562,"y":0.25050845198303817},{"x":0.1652,"y":0.2549884839111998},{"x":0.16655,"y":0.26469521975555005},{"x":0.1544,"y":0.27066859565976553},{"x":0.14225000000000002,"y":0.2680552437016713}]},{"tool":"pen","width":0.0045,"points":[{"x":0.20885,"y":0.2516284599650786},{"x":0.1958,"y":0.25088178797705163},{"x":0.1859,"y":0.2579751718633076},{"x":0.1877,"y":0.2669352357196309},{"x":0.1976,"y":0.27066859565976553},{"x":0.20975,"y":0.26469521975555005},{"x":0.21065,"y":0.2557351558992268},{"x":0.20885,"y":0.2516284599650786}]},{"tool":"pen","width":0.0045,"points":[{"x":0.23989999999999997,"y":0.23706835619855327},{"x":0.239,"y":0.26208186779745574},{"x":0.24214999999999998,"y":0.26917525168371165},{"x":0.2507,"y":0.2676819077076578}]},{"tool":"pen","width":0.0045,"points":[{"x":0.22999999999999998,"y":0.2512551239710651},{"x":0.25429999999999997,"y":0.2501351159890247}]},{"tool":"pen","width":0.0045,"points":[{"x":0.3218,"y":0.27066859565976553},{"x":0.32134999999999997,"y":0.2512551239710651}]},{"tool":"pen","width":0.0045,"points":[{"x":0.3222499999999999,"y":0.2579751718633076},{"x":0.33214999999999995,"y":0.2516284599650786},{"x":0.34474999999999995,"y":0.2531218039411325},{"x":0.347,"y":0.27029525966575213}]},{"tool":"pen","width":0.0045,"points":[{"x":0.3888499999999999,"y":0.2516284599650786},{"x":0.3757999999999999,"y":0.25088178797705163},{"x":0.36589999999999995,"y":0.2579751718633076},{"x":0.3676999999999999,"y":0.2669352357196309},{"x":0.37759999999999994,"y":0.27066859565976553},{"x":0.38974999999999993,"y":0.26469521975555005},{"x":0.39064999999999994,"y":0.2557351558992268},{"x":0.3888499999999999,"y":0.2516284599650786}]},{"tool":"pen","width":0.0045,"points":[{"x":0.41989999999999994,"y":0.23706835619855327},{"x":0.41899999999999993,"y":0.26208186779745574},{"x":0.4221499999999999,"y":0.26917525168371165},{"x":0.4306999999999999,"y":0.2676819077076578}]},{"tool":"pen","width":0.0045,"points":[{"x":0.4099999999999999,"y":0.2512551239710651},{"x":0.4342999999999999,"y":0.2501351159890247}]},{"tool":"pen","width":0.0045,"points":[{"x":0.4806499999999999,"y":0.2594685158393615},{"x":0.4558999999999999,"y":0.2594685158393615},{"x":0.4599499999999999,"y":0.2512551239710651},{"x":0.4720999999999999,"y":0.2501351159890247},{"x":0.4801999999999999,"y":0.25685516388126717},{"x":0.4765999999999999,"y":0.2650685557495635},{"x":0.4666999999999999,"y":0.27066859565976553},{"x":0.45679999999999993,"y":0.2650685557495635},{"x":0.45679999999999993,"y":0.2587218438513345}]},{"tool":"pen","width":0.0045,"points":[{"x":0.5238499999999999,"y":0.2538684759291594},{"x":0.5143999999999999,"y":0.2501351159890247},{"x":0.5035999999999999,"y":0.2523751319531055},{"x":0.5017999999999999,"y":0.25685516388126717},{"x":0.5152999999999999,"y":0.2613351958094288},{"x":0.5251999999999999,"y":0.2650685557495635},{"x":0.5220499999999999,"y":0.2688019156896982},{"x":0.5080999999999999,"y":0.27066859565976553},{"x":0.5008999999999999,"y":0.2680552437016713}]}];
   globalThis.__notebooksNativeSoakOCRSample=sample;
   const r=await timeout(recognizeHandwriting(sample,{pageWidth:595.28,pageHeight:841.89,language:'en-US'}),30000,'Native Digital Ink recognition timed out');
   check(r.candidates?.length>0,'Native Digital Ink returned no candidates');const accepted=acceptedText(r);
   check(!accepted||accepted.toLowerCase()==='robot notes','Native Digital Ink confidently misrecognized synthetic phrase');
   handwritingResult={engine:handwriting.engine,verified:true,syntheticText:r.text,exactCandidate:r.candidates.some(c=>c.trim().toLowerCase()==='robot notes'),scoreAvailable:r.scores?.filter(Number.isFinite).length||0,automaticAccepted:accepted!==null};
   // Actual Android WebView automatic English route (native ML Kit is already
   // installed above). Observe real original-fetch calls, never mock model bytes.
   phase('android-local-model-ui');
   const local=await import(new URL('./local-ocr.mjs',document.baseURI).href),{ASSETS}=await import(new URL('./local-ocr-assets.mjs',document.baseURI).href);
   check(local.canLocalOCR(),'Android WebView does not support the qualified local OCR runtime');
   check(!(await local.modelReady()),'Disposable emulator unexpectedly has the private model cached');
   const savedFetch=window.CapacitorWebFetch;check(typeof savedFetch==='function','Original Capacitor browser fetch missing');
   const requests=[];window.CapacitorWebFetch=(url,options)=>{if(ASSETS.some(a=>a.url===String(url))){check(options?.credentials==='omit'&&options?.referrerPolicy==='no-referrer'&&options?.mode==='cors'&&!options?.body,'Private model request options invalid');requests.push(String(url));}return savedFetch.call(window,url,options);};
   try{
    const alpha=()=>{const c=document.querySelector('#baseInkCanvas');return c.getContext('2d').getImageData(0,0,c.width,c.height).data.reduce((n,v,i)=>n+(i%4===3&&v>0?1:0),0);};
    const oldAlpha=alpha();for(const line of sample){await ink.addStroke(doc.id,doc.pages[0].id,{...line,color:'#222222',points:line.points.map(p=>({...p,y:p.y+.33,pressure:.5}))});}
    const originalIds=(await ink.getPage(doc.id,doc.pages[0].id)).map(s=>s.id).sort();
    const currentCard=await wait(()=>[...document.querySelectorAll('#documents button')].find(x=>x.textContent.includes(doc.title)),'native handwriting notebook card');currentCard.click();
    await wait(()=>alpha()>oldAlpha,'synthetic handwriting rendered in native notebook');click('cleanInk');
    await wait(()=>document.querySelector('#dialog[open]')?.querySelector('h2')?.textContent==='Install private handwriting recognition','Android English local model consent');
    const consent=[...document.querySelectorAll('#dialog button')].find(b=>b.textContent==='Download and clean');check(consent,'Missing local model consent action');
    const started=performance.now();consent.click();
    await wait(()=>/Cleaned \d+ line|Original handwriting unchanged/.test(document.querySelector('#toast').textContent),'actual Android local handwriting recognition',1800);
    const elapsed=performance.now()-started;
    let actual=await lib.get(doc.id);check(actual.objects.length===1&&actual.objects[0].text==='robot notes','Android WebView local model did not recognize exact synthetic phrase: '+document.querySelector('#toast').textContent);
    check(JSON.stringify((await ink.getPage(doc.id,doc.pages[0].id)).map(s=>s.id).sort())===JSON.stringify(originalIds),'Native local OCR altered raw source ink');
    check(requests.length===2&&new Set(requests).size===2&&await local.modelReady(),'Actual Android local model assets/cache invalid');
    const restored=async()=>{click('docActions');const button=await wait(()=>{const d=document.querySelector('#dialog[open]');if(d?.querySelector('h2')?.textContent!=='Document options')return null;return [...d.querySelectorAll('button')].find(b=>b.textContent==='Restore original handwriting');},'visible restore handwriting action');button.click();await wait(()=>!document.querySelector('#dialog[open]')&&document.querySelector('#pageFrame').dataset.pageReady==='true'&&document.querySelector('#toast').textContent==='Original handwriting restored.','restore exact ready native ink and closed dialog');check((await lib.get(doc.id)).objects.length===0&&JSON.stringify((await ink.getPage(doc.id,doc.pages[0].id)).map(s=>s.id).sort())===JSON.stringify(originalIds),'Restore did not preserve exact native raw ink');};
    await restored();requests.length=0;const cachedAt=performance.now();click('cleanInk');
    await wait(()=>/Cleaned \d+ line|Original handwriting unchanged/.test(document.querySelector('#toast').textContent),'cached actual Android local handwriting recognition',600);
    actual=await lib.get(doc.id);check(actual.objects.length===1&&actual.objects[0].text==='robot notes'&&requests.length===0,'Android cached OCR repeat failed or redownloaded model');const cachedMs=performance.now()-cachedAt;
    await restored();click('pen');handwritingResult.localAuto={verified:true,firstMs:Math.round(elapsed),cachedMs:Math.round(cachedMs),firstDownloads:2,cachedDownloads:0,heapUsed:performance.memory?.usedJSHeapSize??null};
   }finally{window.CapacitorWebFetch=savedFetch;}

 }

 // Real packaged Worker + IndexedDB search from a persisted local typed note.
 phase('native-content-search');
 await lib.addObject(doc.id,doc.pages[0].id,{kind:'text',text:'Native search anchor marker',x:.15,y:.65,w:.5,h:.15,color:'#222222',fontSize:.03,fontFamily:'sans',bold:false,italic:false,align:'left'});
 (await wait(()=>[...document.querySelectorAll('#documents button')].find(x=>x.textContent.includes(doc.title)),'search marker notebook card')).click();await wait(()=>document.querySelector('#docName')?.textContent===doc.title&&document.querySelector('#pageFrame').dataset.pageReady==='true','ready notebook with search marker');
 click('searchContent');await wait(()=>document.querySelector('#dialog[open] input[type=search]'),'content search dialog');
 const term=document.querySelector('#dialog input[type=search]');term.value='Native search anchor marker';term.dispatchEvent(new Event('input',{bubbles:true}));
 const hit=await wait(()=>[...document.querySelectorAll('.content-search-result')].find(x=>x.textContent.includes('Native search anchor marker')&&x.textContent.includes('Typed note')),'native worker index result');
 hit.click();await wait(()=>document.querySelector('#pageFrame').dataset.pageReady==='true'&&document.querySelector('.search-hit-layer i'),'native anchored search highlight');
 phase('drive-fixture');const files=new Map(),adapter={listConnections:async()=>[{provider:'google',accountId:'native-fixture'}],
 listPrivate:async(p,prefix)=>[...files].filter(([k])=>k.startsWith(prefix)).map(([path,v])=>({path,hash:v.hash,size:v.data.length})),readPrivate:async(p,path)=>files.get(path)?.data,
 uploadPrivate:async(p,path,data)=>{const hash=await sha256(data);files.set(path,{data,hash});return{path,hash};}};
 const l1=await new Library({name:'native-course-fixture-'+Date.now()}).open(),l2=await new Library({name:'native-receiver-fixture-'+Date.now()}).open(),quietInk={pendingPages:async()=>[],mergeRemote:async()=>{}};
 const a=new CourseNotebooks({library:l1,ink:quietInk,cloudAdapter:adapter}),b=new CourseNotebooks({library:l2,ink:quietInk,cloudAdapter:adapter});
 const context={courseId:'fixture',courseTitle:'Native course',dayId:'day-2',dayTitle:'Day 2',topicId:'topic',topicTitle:'Topic',sections:[{dayId:'day-1',dayTitle:'Day 1'},{dayId:'day-2',dayTitle:'Day 2'}]};
 phase('course-template');const created=await a.open(context,{online:false});check(created.document.pages.length===3,'Course template missing sections');
 phase('course-sync');await a.addPage(created.document.id,context,created.pageId,'blank');await a.sync.sync('google');await b.sync.sync('google');
 const copy=(await b.listDrive())[0];check(copy?.id===created.document.id&&copy.pages.length===4,'Native WebView shared course fixture sync failed');
 phase('private-course-pdf');
 const {CoursePdfs,coursePdfRecord,canonicalCourseJSON}=await import(new URL('./src/course-pdfs.js',document.baseURI).href),{inkDocumentId}=await import(new URL('./src/sync.js',document.baseURI).href),{PDFDocument}=await import(new URL('./vendor/pdf-lib.mjs',document.baseURI).href),{loadPdf,exportAnnotated}=await import(new URL('./src/reader.js',document.baseURI).href);
 const pdfFixture=await PDFDocument.create();pdfFixture.addPage().drawText('Native private course fixture');const original=await pdfFixture.save(),pdfHash=await sha256(original);
 const pdfAsset={id:'slides',title:'Native slides',sha256:pdfHash,size:original.length,kind:'pdf',pageCount:1},authored={title:'Native PDF course',days:[{title:'Lecture'}]};
 const courseHash=await sha256(new TextEncoder().encode(canonicalCourseJSON({authored,assets:[pdfAsset]}))),manifest={schemaVersion:1,courseHash,courseId:'drive-'+courseHash.slice(0,32),courseTitle:authored.title,authored,assets:[pdfAsset],course:{},quizPack:null},record=await coursePdfRecord('native-fixture',pdfAsset);
 await adapter.uploadPrivate('google',record.originalPath,original);await adapter.uploadPrivate('google',record.eventPath,record.eventBytes);await adapter.uploadPrivate('google','courses/v1/'+courseHash+'/manifest.json',new TextEncoder().encode(JSON.stringify(manifest)));
 const privateInk=async name=>new InkStore(await new Promise((resolve,reject)=>{const r=indexedDB.open(name,1);r.onupgradeneeded=()=>{const db=r.result,ops=db.createObjectStore('ops',{keyPath:['doc','page','id']});ops.createIndex('byPage',['doc','page']);ops.createIndex('pending','pending');const history=db.createObjectStore('history',{keyPath:['doc','page','key']});history.createIndex('byPage',['doc','page']);};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);}));
 const ia=await privateInk('native-pdf-ink-a-'+Date.now()),ib=await privateInk('native-pdf-ink-b-'+Date.now());
 const pdfSyncA=new SyncEngine(l1,ia,{cloudAdapter:adapter}),pdfSyncB=new SyncEngine(l2,ib,{cloudAdapter:adapter}),pa=new CoursePdfs({library:l1,cloudAdapter:adapter,sync:pdfSyncA}),pb=new CoursePdfs({library:l2,cloudAdapter:adapter,sync:pdfSyncB});
 const opened=await pa.open({courseHash,assetId:pdfAsset.id,page:1});check(opened.document.id===record.docId&&await sha256(opened.bytes)===pdfHash,'Native course PDF identity/hash');
 const loaded=await loadPdf(opened.bytes);check(loaded.numPages===1,'Native actual PDF.js page count');const pp=await loaded.getPage(1),vp=pp.getViewport({scale:.5}),pc=document.createElement('canvas');pc.width=vp.width;pc.height=vp.height;await pp.render({canvasContext:pc.getContext('2d'),viewport:vp}).promise;check(pc.getContext('2d').getImageData(0,0,pc.width,pc.height).data.some((v,i)=>i%4!==3&&v<100),'Native actual private PDF text did not render');await loaded.destroy();
 const pdfDoc=await l1.update(record.docId,{pages:[{id:'pdf-1'}]});await ia.addStroke(inkDocumentId(pdfDoc),'pdf-1',stroke);await pdfSyncA.sync('google');const received=await pb.open({courseHash,assetId:pdfAsset.id,page:1});check(received.document.id===record.docId&&(await ib.getPage(inkDocumentId(received.document),'pdf-1')).length===1,'Native canonical PDF annotations did not sync');
 const output=await exportAnnotated(received.document,received.bytes,ib,()=>{});check((await PDFDocument.load(output)).getPageCount()===1&&await sha256(files.get(record.originalPath).data)===pdfHash,'Native private PDF export modified original');
 check([...files.keys()].filter(k=>k.startsWith('p/')).length===1,'Native PDF original duplicated');await adapter.uploadPrivate('google','courses/v1/'+courseHash+'/removed.json',new TextEncoder().encode('{}'));await pdfSyncB.sync('google');let denied=false;try{await pb.open({courseHash,assetId:pdfAsset.id},{online:false});}catch{denied=true;}check(denied,'Native private course PDF tombstone ignored');ia.close();ib.close();
 const continuousResult=await checkNativeContinuous({lib,ink,original:doc,phase,wait,check,click});
 phase('complete');return {platform,continuousResult,privateCoursePdf:true,document:doc.id,pages:copy.pages.length,nativeBridge:true,inkRendered:true,contentSearch:true,pencilHost,handwriting:handwritingResult,inkCountBeforePointer:(await ink.getPage(doc.id,doc.pages[0].id)).length};
}
