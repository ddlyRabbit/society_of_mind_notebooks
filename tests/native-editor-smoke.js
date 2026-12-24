// Executed ONLY by CI harness inside the actual Android WebView/iOS WKWebView.
// Uses packaged production modules, local data, deterministic in-memory Drive
// fixture. No live provider credentials, mic, model download or store actions.
async function nativeEditorSmoke(){
 const phase=value=>{globalThis.__notebooksSmokePhase=value;};phase('bootstrap');
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const wait=async(fn,label)=>{for(let i=0;i<200;i++){const v=fn();if(v)return v;await sleep(100);}throw Error('Timed out: '+label);};
 const check=(v,label)=>{if(!v)throw Error(label);};
 const click=id=>{const x=document.getElementById(id);check(x,'Missing '+id);x.click();};
 await wait(()=>document.querySelector('#newNotebook')?.onclick,'editor initialization');
 const platform=window.Capacitor?.getPlatform?.();check(['android','ios'].includes(platform),'Must run on a native platform');
 const native=window.Capacitor?.Plugins?.WorkspaceNative;check(native,'Workspace native plugin missing');
 phase('native-secret');const key='notebooks-ci-runtime-check',value='synthetic-ci-keychain-roundtrip';await native.setSecret({key,value});const info=await native.getSecret({key});check(info?.value===value,'Workspace secure storage round trip failed');await native.deleteSecret({key});const cleared=await native.getSecret({key});check(cleared?.value===null,'Workspace secure storage delete failed');
 phase('new-notebook');click('newNotebook');
 const dialog=await wait(()=>document.querySelector('#dialog[open]'),'new notebook dialog');
 const name=dialog.querySelector('input[type=text]');name.value='Native runtime validation';
 dialog.querySelector('select').value='grid';[...dialog.querySelectorAll('button')].find(b=>b.textContent==='Create').click();
 await wait(()=>document.querySelector('#docName')?.textContent==='Native runtime validation'&&!document.querySelector('#editor').hidden,'create actual notebook');
 phase('import-packaged-modules');const {Library,sha256}=await import(new URL('./src/library.js',document.baseURI).href),{InkStore}=await import(new URL('./src/ink.js',document.baseURI).href),{CourseNotebooks}=await import(new URL('./src/course-notebooks.js',document.baseURI).href),{SyncEngine}=await import(new URL('./src/sync.js',document.baseURI).href);
 phase('persisted-library');const lib=await new Library().open(),ink=await InkStore.open(),doc=(await lib.list()).find(d=>d.title==='Native runtime validation');
 check(doc?.pages?.length===1,'Actual native notebook not persisted');
 const stroke={tool:'pen',color:'#112233',width:.01,points:[{x:.2,y:.2,pressure:.5},{x:.5,y:.5,pressure:.7}]};
 phase('ink-add');await ink.addStroke(doc.id,doc.pages[0].id,stroke);
 // Re-open from real library sidebar to render committed ink.
 phase('reopen-library-card');const card=await wait(()=>[...document.querySelectorAll('#documents button')].find(x=>x.textContent.includes(doc.title)),'persisted notebook visible in native library');card.click();
 phase('ink-render');await wait(()=>{const c=document.querySelector('#baseInkCanvas');return c?.width>0&&c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0);},'native ink render');
 // Cloud provider fixture uses the same production SyncEngine (no network).
 phase('drive-fixture');const files=new Map(),adapter={listConnections:async()=>[{provider:'google',accountId:'native-fixture'}],
 listPrivate:async(p,prefix)=>[...files].filter(([k])=>k.startsWith(prefix)).map(([path,v])=>({path,hash:v.hash,size:v.data.length})),readPrivate:async(p,path)=>files.get(path)?.data,
 uploadPrivate:async(p,path,data)=>{const hash=await sha256(data);files.set(path,{data,hash});return{path,hash};}};
 const l1=await new Library({name:'native-course-fixture-'+Date.now()}).open(),l2=await new Library({name:'native-receiver-fixture-'+Date.now()}).open(),quietInk={pendingPages:async()=>[],mergeRemote:async()=>{}};
 const a=new CourseNotebooks({library:l1,ink:quietInk,cloudAdapter:adapter}),b=new CourseNotebooks({library:l2,ink:quietInk,cloudAdapter:adapter});
 const context={courseId:'fixture',courseTitle:'Native course',dayId:'day-2',dayTitle:'Day 2',topicId:'topic',topicTitle:'Topic',sections:[{dayId:'day-1',dayTitle:'Day 1'},{dayId:'day-2',dayTitle:'Day 2'}]};
 phase('course-template');const created=await a.open(context,{online:false});check(created.document.pages.length===3,'Course template missing sections');
 phase('course-sync');await a.addPage(created.document.id,context,created.pageId,'blank');await a.sync.sync('google');await b.sync.sync('google');
 const copy=(await b.listDrive())[0];check(copy?.id===created.document.id&&copy.pages.length===4,'Native WebView shared course fixture sync failed');
 phase('complete');return {platform,document:doc.id,pages:copy.pages.length,nativeBridge:true,inkRendered:true};
}
