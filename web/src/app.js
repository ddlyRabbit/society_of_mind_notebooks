import {installAccountUI} from './account.js';
import {createUpdatesUI} from './updates.js';
import {createMembershipClient,membershipPanel} from './membership-client.js';
import {membershipRequired} from './membership-key.js';
import {Library,fetchPdfUrl,readTransfer,writeTransfer,MAX_PDF_BYTES,publicPdfTitle,sha256} from './library.js';
import {InkStore,renderInk,INK_TOOLS} from './ink.js';
import {erasePath,selectLasso,selectionBounds,transformSelection,shapePoints} from './ink-tools.js';
import {createStudyUI,matchesStudy,sortStudy,sharedText,installIncomingShares} from './study.js';
import {ObjectEditor} from './objects.js';
import {recognitionStatus,installRecognitionModel,recognizeHandwriting,ensureHandwritingFont,prepareRecognition} from './handwriting.js';
import {buildPageCleanup,projectPageCleanup,planTextRegions} from './page-cleanup.js';
import {installPencilAdapter} from './native-pencil-adapter.js';
import * as standaloneCloud from './cloud.js';
import {CourseNotebooks,pagesFor} from './course-notebooks.js';
import {CoursePdfs,isCoursePdf} from './course-pdfs.js';
const embedded=window.parent!==window&&new URLSearchParams(location.search).get('embed')==='1';
const cloud=embedded?(await import('./host-cloud.js')).studyDriveAdapter:standaloneCloud;
const hostSend=message=>{if(embedded)window.parent.postMessage(message,location.origin);};

import {SyncEngine,inkDocumentId} from './sync.js';
import {loadPdf,drawPaper,NOTE_SIZE,exportAnnotated} from './reader.js';
const $=id=>document.getElementById(id);
const native=window.Capacitor?.Plugins?.WorkspaceNative;
let membershipIdentity=null,hostWritable=false,editorWriteSession=null;
const membershipScope=()=>membershipIdentity?.canonicalId||'guest';
// The canonical Learn-origin web copy may use the existing first-party
// Learn cookie; an arbitrary standalone origin never receives/reuses it.
function learnAccount(){if(location.origin!=='https://learn.societyofmind.co')return null;try{const a=JSON.parse(localStorage.getItem('cpp-refresh-account-v1')||'{}');return a.cookie===true&&/^\d{1,20}$/.test(String(a.user?.id||''))?a:null;}catch{return null;}}
const learnMembershipRequest=(path,options={})=>{const a=learnAccount();return fetch('https://api.societyofmind.co'+path,{...options,credentials:a?'include':'omit',headers:{...options.headers,...(a?{'X-Learn-Account':String(a.user.id)}:{})},redirect:'error',signal:AbortSignal.timeout(10000)});};
async function refreshMembershipIdentity({clear=false}={}){
 if(clear)membershipIdentity=null;
 try {
  if(window.somAccount?.getMembershipSession&&(globalThis.Capacitor?.isNativePlatform?.()||location.origin!=='https://learn.societyofmind.co')){membershipIdentity=await window.somAccount.getMembershipSession()||null;return;}
  const a=learnAccount();if(!a){membershipIdentity=null;return;}
  if(membershipIdentity?.user?.id===a.user.id)return;
  const response=await learnMembershipRequest('/account/me',{method:'GET',cache:'no-store'});if(!response.ok){membershipIdentity=null;return;}
  const data=await response.json();if(learnAccount()?.user?.id!==a.user.id){membershipIdentity=null;return;}
  membershipIdentity=data.user?.canonicalId?{canonicalId:data.user.canonicalId,user:data.user}:null;
 }catch{if(clear)membershipIdentity=null;}
}
const membership=embedded?null:createMembershipClient({app:'notebooks',identity:()=>membershipIdentity?.canonicalId||null,scope:membershipScope,request:(path,options)=>{
 if(window.somAccount?.requestMembership&&globalThis.Capacitor?.isNativePlatform?.())return window.somAccount.requestMembership(path,options);
 return learnMembershipRequest(path,options);
},onChange:state=>{const b=$('membershipOpen');if(b)b.hidden=!state.enabled;}});
function canEditWorkspace(){return embedded?hostWritable:!!editorWriteSession?.writable&&editorWriteSession.stillCurrent();}
function blockedEdit(){toast('Read-only workspace. Your existing work can still be opened and exported.');}
async function checkNewWorkspace(){
 if(embedded){
  if(!hostWritable){hostSend({type:'som-notebooks:membership'});return false;}
  try{const m=await import('/c++/membership-learn.mjs');if((await m.beginLearnWorkspace()).writable)return true;}catch{try{if(!membershipRequired&&localStorage.getItem('som-membership-v1-required')!=='true')return true;}catch{}}
  hostSend({type:'som-notebooks:membership'});return false;
 }
 if(membership.requiresVerification())await refreshMembershipIdentity();else void refreshMembershipIdentity();if(await membership.canWrite())return true;
 openMembership();return false;
}
function openMembership(){
 if(embedded){hostSend({type:'som-notebooks:membership'});return;}
 const panel=membershipPanel(membership,{signIn:window.somAccount?.signIn&&globalThis.Capacitor?.isNativePlatform?.()?async()=>{await window.somAccount.signIn();await refreshMembershipIdentity();}:location.origin==='https://learn.societyofmind.co'?()=>{location.href='/c++/#/settings';}:undefined});
 modal('Membership',panel,actions(button('Done',close)));
}
function updateReadOnly(){
 const allowed=canEditWorkspace();
 if(!current)return;
 const editing=['pen','highlighter','eraser','undo','redo','color','width','penKind','eraseKind','shapeKind','lasso','insertText','insertImage','paperStyle','cleanInk','recordAudio','capturePdf','addPage','rename'];
 for(const id of editing){const b=$(id);if(b)b.disabled=!allowed||(id==="rename"&&Boolean(currentPrivatePdf));}
 if(!allowed&&!['pan','objects'].includes(tool))selectTool('pan');
}
async function membershipForeground(){
 if(embedded)return;
 await refreshMembershipIdentity();try{const state=await membership.refresh(true);if(state.enabled&&state.signedIn&&membership.native&&!state.offline&&(!state.premium||state.purchaseInProgress))await membership.recover();}catch{}
}

const library=new Library();await library.open();const ink=await InkStore.open();const sync=new SyncEngine(library,ink,{cloudAdapter:cloud});const courses=new CourseNotebooks({library,ink,cloudAdapter:cloud,sync});const privatePdfs=new CoursePdfs({library,cloudAdapter:cloud,sync});sync.onDiscovery=async()=>{await reconcileDriveView();await refreshLibrary();};
let selectedInk=[],inkMove=null,stylusOnly=false,pencilAdapter=null,pencilReady=false,cleanupTask=null,pendingOpen=null,readyGeometry=null,resizePending=false,resizeEpoch=0,inputFinishing=0,syncViewPending=false,syncViewRefreshing=false,syncViewEpoch=0,renderedRawInk=null;const syncAssetRefreshKeys=new Set();
function setPageReady(ready,message='Loading page…',rendering=!ready){pencilReady=ready;const frame=$('pageFrame'),area=$('pageArea'),loading=$('pageLoading');frame.dataset.pageReady=String(ready);area.setAttribute('aria-busy',String(rendering));$('inkCanvas').setAttribute('aria-disabled',String(!ready));loading.textContent=message;loading.hidden=ready;if(ready)updateReadOnly();pencilAdapter?.refresh();}
let libraryGeneration=0,docs=[],privateCourses=[],currentPrivatePdf=null,current=null,pageIndex=0,strokes=[],pdf=null,renderTask=null,renderVersion=0,tool='pen',drawing=null,busy=false,zoom=1,toastTimeout,syncTimer,fitSize={w:0,h:0};
const PAPER_STYLES=[['blank','Plain'],['ruled','Ruled'],['grid','Squared'],['dot','Dotted'],['cornell','Cornell notes'],['isometric','Isometric'],['music','Music staff']];
const color=$('color'),width=$('width'),paper=$('paperCanvas'),canvas=$('inkCanvas'),ctx=canvas.getContext('2d'),base=$('baseInkCanvas'),baseCtx=base.getContext('2d');
function toast(message){$('toast').textContent=String(message);$('toast').classList.add('show');clearTimeout(toastTimeout);toastTimeout=setTimeout(()=>$('toast').classList.remove('show'),4500);}
function report(error){console.error(error);toast(error?.message||'Something went wrong. Your local work has not been removed.');}
function safe(fn){return async(...args)=>{try{return await fn(...args);}catch(e){report(e);}};}
function el(tag,text,attrs={}){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;for(const [k,v]of Object.entries(attrs)){if(k==='class')e.className=v;else if(k==='type')e.type=v;else e.setAttribute(k,v);}return e;}
function icon(name){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),use=document.createElementNS(ns,'use');svg.setAttribute('class','ui-icon');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');use.setAttribute('href','#i-'+name);svg.append(use);return svg;}
function button(text,fn,klass=''){const b=el('button',text,{class:klass,type:'button'});b.onclick=safe(fn);return b;}
function field(label,input){const l=el('label',undefined,{class:'field'});l.append(el('span',label),input);return l;}
function input(value='',type='text'){const i=el('input',undefined,{type});i.value=value;return i;}
function select(values){const s=el('select');for(const [v,t]of values)s.add(new Option(t,v));return s;}
function modal(title,...nodes){pencilAdapter?.cancel();$('dialogTitle').textContent=title;$('dialogBody').replaceChildren(...nodes);if(!$('dialog').open)$('dialog').showModal();pencilAdapter?.refresh();return $('dialogBody');}
function close(){if($('dialog').open)$('dialog').close();pencilAdapter?.refresh();}
$('dialogClose').onclick=close;
function actions(...buttons){const d=el('div',undefined,{class:'form-actions'});d.append(...buttons);return d;}
const updatesUI=createUpdatesUI({modal,actions,button,el,close,entry:$('updatesOpen'),dialog:$('dialog'),report});
$('updatesOpen').onclick=updatesUI.open;
if(!embedded)installAccountUI({entry:$('accountOpen'),modal,actions,button,el,close,report});
updatesUI.startForegroundChecks();
function currentPage(){return current?.pages?.[pageIndex];}
const viewKey=(docId,pageId)=>JSON.stringify([docId,pageId]);
function rememberRenderedInk(doc,page,raw){renderedRawInk={key:viewKey(doc.id,page.id),ids:raw.map(stroke=>stroke.id)};}
function sameRenderedInk(doc,page,raw){return renderedRawInk?.key===viewKey(doc.id,page.id)&&renderedRawInk.ids.length===raw.length&&raw.every((stroke,i)=>stroke.id===renderedRawInk.ids[i]);}
function pageVisual(doc,pageId){const page=doc.pages.find(p=>p.id===pageId);return JSON.stringify([doc.type,doc.contentHash,page?.id,page?.template,(doc.objects||[]).filter(o=>o.pageId===pageId)]);}
function syncViewImpact(result){
 if(!current||!currentPage()||!result?.downloaded)return {refresh:false,asset:false};
 const changes=result.changes;if(!changes||!Array.isArray(changes.documents)||!Array.isArray(changes.inkPages)||!Array.isArray(changes.assetPages))return {refresh:true,asset:false};
 const id=current.id,page=currentPage().id,matches=x=>x.docId===id&&String(x.pageId)===String(page),asset=changes.assetPages.some(matches);
 return {refresh:asset||changes.documents.includes(id)||changes.inkPages.some(matches),asset};
}
const objectEditor=new ObjectEditor({library,canvas:$('objectCanvas'),getDoc:()=>current,getPage:currentPage,readAsset:(doc,o)=>sync.ensureAsset(doc.id,o),canEdit:canEditWorkspace,onChange:async d=>{if(current?.id===d.id){current=d;await showPage();}await refreshLibrary();scheduleSync();},report,toast});
const study=createStudyUI({library,modal,close,report,canEdit:canEditWorkspace,getCurrent:()=>current,getPage:currentPage,onChange:async d=>{if(current?.id===d.id){current=d;updateHead();}await refreshLibrary();scheduleSync();},onJump:async i=>{pageIndex=i;await showPage();},onInsertText:async text=>objectEditor.addText(text)});
$('studyOpen').onclick=study.showSources;
const manualCleanup=safe(async()=>{
 if(!canEditWorkspace()){blockedEdit();return;}
 if(!currentPage())return;const d=current.id,pg=currentPage().id,selected=selectedInk.length?strokes.filter(s=>selectedInk.includes(s.id)):strokes;
 if(!selected.length){toast('Write something or lasso handwriting first.');return;}
 const language=select([['en-US','English (US)'],['en-GB','English (UK)'],['hi','Hindi'],['en-IN','English (India)'],['fr-FR','French'],['de-DE','German'],['es-ES','Spanish']]);const status=el('p','Choose a language and recognize the selected ink. The original stays on the page.',{class:'muted'});
 const proceed=async(text='')=>{if(current?.id!==d||currentPage()?.id!==pg)throw Error('Return to the original page first.');close();await ensureHandwritingFont();selectTool('objects');await objectEditor.addText(text,{fontFamily:'handwriting'});};
 const recognize=button('Recognize',async()=>{recognize.disabled=true;try{status.textContent='Checking on-device recognition…';let state=await recognitionStatus(language.value);if(!state.available){status.textContent='Automatic recognition is unavailable here. You can enter the transcription manually.';return;}
 if(state.requiresDownload&&!state.ready){status.textContent='This language needs an optional on-device model download. Tap Download model to continue.';download.hidden=false;return;}
 status.textContent='Recognizing handwriting…';const result=await recognizeHandwriting(selected,{pageWidth:fitSize.w,pageHeight:fitSize.h,language:language.value});await proceed(result.text);
 }catch(e){status.textContent=e.message;}finally{recognize.disabled=false;}},'primary');
 const download=button('Download model',async()=>{download.disabled=true;try{status.textContent='Downloading the language model…';const state=await installRecognitionModel(language.value);status.textContent=state.ready?'Model ready. Tap Recognize.':'The model is not ready. Try again.';download.hidden=state.ready;}catch(e){status.textContent=e.message;}finally{download.disabled=false;}});download.hidden=true;
 language.onchange=()=>{download.hidden=true;status.textContent='Choose Recognize to check this language.';};
 modal('Clean up handwriting',status,field('Language',language),el('p',selected.length+' strokes. No ink is sent to a server.',{class:'small muted'}),actions(button('Type manually',()=>proceed()),download,recognize));
});

let cleanupLanguage='en-US';try{cleanupLanguage=localStorage.getItem('workspace.handwriting-language')||'en-US';}catch{}
const languages=[['en-US','English (US)'],['en-GB','English (UK)'],['hi','Hindi'],['en-IN','English (India)'],['fr-FR','French'],['de-DE','German'],['es-ES','Spanish']];
function cleanupLanguageDialog(){const choice=select(languages);choice.value=cleanupLanguage;modal('Handwriting language',field('Language',choice),actions(button('Cancel',close),button('Save',()=>{cleanupLanguage=choice.value;try{localStorage.setItem('workspace.handwriting-language',cleanupLanguage);}catch{}close();},'primary')));}
async function restoreCleanup(){
 if(!canEditWorkspace()){blockedEdit();return;}
 if(!currentPage()||busy)return;const doc=current,page=currentPage(),raw=await ink.getPage(inkDocumentId(doc),page.id),objects=(doc.objects||[]).filter(o=>o.pageId===page.id),projection=projectPageCleanup(objects,raw);
 const targets=objects.filter(o=>o.cleanup&&!projection.fallback.has(o.id));if(!targets.length){toast('No cleaned handwriting on this page.');return;}
 const updated=await library.removeCleanupObjects(doc.id,page.id,targets.map(o=>o.id));for(const target of targets)objectEditor.history.record(doc.id,page.id,target,null);objectEditor.clearSelection();
 if(current?.id===doc.id&&currentPage()?.id===page.id){current=updated;await showPage();selectTool('objects');toast('Original handwriting restored.');}await refreshLibrary();scheduleSync();
}
function abortCleanup(){cleanupTask?.controller.abort();}
async function autoCleanup(){
 if(!canEditWorkspace()){blockedEdit();return;}
 if(!pencilReady||!currentPage()||busy)return;
 const doc=current,page=currentPage(),d=doc.id,pg=page.id,language=cleanupLanguage;
 const check=()=>current?.id===d&&currentPage()?.id===pg;
 let geometry=NOTE_SIZE;
 if(doc.type==='pdf'){if(!pdf){toast('Wait for the PDF page to load.');return;}const pdfPage=await pdf.getPage(pageIndex+1);if(!check())return;geometry=pdfPage.getViewport({scale:1});}
 if(!strokes.length){toast('No visible handwriting on this page.');return;}
 if(!planTextRegions(strokes,{objects:(doc.objects||[]).filter(o=>o.pageId===pg)}).length){toast('No confidently recognized text lines. Original handwriting unchanged.');return;}
 const state=await recognitionStatus(language).catch(()=>({available:false}));if(!check())return;
 let local;
 const localModel=async()=>{if(!/^en(?:-|$)/i.test(language))return null;if(local===undefined){try{const m=await import('../local-ocr.mjs');local=m.canLocalOCR()?m:null;}catch{local=null;}}return local;};
 const promptLocal=async()=>{const m=await localModel();if(!check()||busy)return;
  if(!m){toast('Automatic local handwriting recognition is unavailable on this device or language. Original ink unchanged.');return;}
  if(await m.modelReady().catch(()=>false)){await run('browser',false);return;}
  modal('Install private handwriting recognition',el('p','A one-time '+Math.round(m.DOWNLOAD_SIZE/1e5)/10+' MB model download is needed. Recognition runs entirely on this device, without sending handwriting or page contents anywhere.'),actions(button('Cancel',close),button('Download and clean',()=>{close();return run('browser',true);},'primary')));
 };
 const run=async(mode='native',allowDownload=false)=>{if(!check()||busy)return;busy=true;$('cleanInk').disabled=true;pencilAdapter?.refresh();
 const controller=new AbortController(),task={docId:d,pageId:pg,controller};cleanupTask=task;let session=null,offerFallback=false;
 const live=()=>check()&&!controller.signal.aborted;
 try{toast('Cleaning handwriting on this page…');
  const raw=await ink.getPage(inkDocumentId(doc),pg),latest=await library.get(d);if(!live()||latest?.deleted||!latest.pages.some(p=>p.id===pg))return;
  const objects=(latest.objects||[]).filter(o=>o.pageId===pg),visible=projectPageCleanup(objects,raw).visible;
  const options={objects,pageWidth:geometry.width,pageHeight:geometry.height,language,check:live,onProgress:(n,total)=>toast('Cleaning handwriting ('+n+'/'+total+')…')};
  const localRun=async(m,download)=>{session=await m.startLocalOCR({allowDownload:download,signal:controller.signal,progress:(done,total)=>toast('Preparing private handwriting model · '+Math.round(done/total*100)+'%')});return buildPageCleanup(visible,{...options,recognize:(lines,geometry)=>session.recognize(prepareRecognition(lines,geometry))});};
  let result,missingScores=false;
  if(mode==='browser'){const m=await localModel();if(!m)throw Error('Local recognition is unavailable here.');result=await localRun(m,allowDownload);}
  else {
   result=await buildPageCleanup(visible,{...options,recognize:async(...args)=>{const value=await recognizeHandwriting(...args);if(!Number.isFinite(value.confidence)&&!(Number.isFinite(value.scores?.[0])&&Number.isFinite(value.scores?.[1])))missingScores=true;return value;}});
   if(!result.object&&missingScores&&live()){const m=await localModel();if(m){if(await m.modelReady().catch(()=>false))result=await localRun(m,false);else offerFallback=true;}}
  }
  if(result.cancelled||!live()){toast('Page changed. No handwriting was changed.');return;}
  if(!result.object){toast(result.failed===result.attempted&&result.failed?'Recognition failed. Original handwriting unchanged.':'No confidently recognized text lines. Original handwriting unchanged.');}
  else {
   const fresh=await ink.getPage(inkDocumentId(doc),pg),present=new Set(fresh.map(s=>s.id)),freshDoc=await library.get(d);
   if(!live()||freshDoc?.deleted||fresh.length!==raw.length||!raw.every(s=>present.has(s.id))||JSON.stringify((freshDoc?.objects||[]).filter(o=>o.pageId===pg))!==JSON.stringify(objects)||!result.object.cleanup.lines.every(l=>l.ids.every(id=>present.has(id)))){toast('Page changed during recognition. Try again.');return;}
   await ensureHandwritingFont();if(!live())return;const saved=await objectEditor.addCleanup(doc,page,result.object);
   if(live()){selectTool('objects');toast(saved.created?'Cleaned '+result.accepted+' line'+(result.accepted===1?'':'s')+'. Undo or delete cleaned text to restore the exact original ink.':'This handwriting is already cleaned on your connected device.');}
  }
 }catch(error){toast(controller.signal.aborted?'Page changed. No handwriting was changed.':String(error?.message||error)+' Original handwriting unchanged.');}
 finally{session?.stop();if(cleanupTask===task)cleanupTask=null;busy=false;$('cleanInk').disabled=!canEditWorkspace();pencilAdapter?.refresh();}
 if(offerFallback&&check())await promptLocal();
 };
 // The tested ML Kit en-US ordinary model returns unscored candidates.
 // English automatic cleanup therefore uses the qualified local model on Android,
 // even when native manual transcription is installed; never download both automatically.
 if(state.engine==='android-digital-ink'&&/^en(?:-|$)/i.test(language)){if(await localModel())await promptLocal();else toast('Automatic English handwriting cleanup is unavailable on this device. Original ink unchanged.');return;}
 if(!state.available){await promptLocal();return;}
 if(state.requiresDownload&&!state.ready){modal('Install handwriting model',el('p','A one-time local language model download is needed (approximately 20 MB). Recognition runs on this device; your notes never leave it.'),actions(button('Cancel',close),button('Download and clean',async()=>{close();toast('Downloading local language model…');const installed=await installRecognitionModel(language);if(!installed.ready)throw Error('The language model is not ready. No ink changed.');await run();},'primary')));return;}
 await run();
}
$('cleanInk').onclick=safe(autoCleanup);
$('insertText').onclick=safe(()=>{selectTool('objects');return objectEditor.addText();});
$('insertImage').onclick=safe(()=>{selectTool('objects');return objectEditor.pickImage();});
$('selectObjects').onclick=()=>selectTool('objects');
$('recordAudio').onclick=safe(()=>{selectTool('objects');return objectEditor.recordAudio();});
$('moreTools').onclick=()=>{
 if(!canEditWorkspace()){modal('Page tools',actions(button('Read study sources',()=>{close();study.showSources();}),button('Select and play existing objects',()=>{close();selectTool('objects');}),button('Zoom / fit page',()=>{close();zoomDialog();}),button('Membership',()=>{close();openMembership();}),button('Done',close)));return;}
 const toolsList=el('div',undefined,{class:'page-list'});const jump=(label,id)=>{if(!$(id).hidden)toolsList.append(button(label,()=>{close();$(id).click();}));};
 const penSelector=select([...$('penKind').options].map(o=>[o.value,o.text]));penSelector.value=$('penKind').value;penSelector.onchange=()=>{$('penKind').value=penSelector.value;selectTool(penSelector.value);close();};
 const size=input(width.value,'range');size.min=width.min;size.max=width.max;size.oninput=()=>width.value=size.value;
 toolsList.append(field('Pen type',penSelector),field('Stroke size',size),button('Precision eraser',()=>{$('eraseKind').value='partial-eraser';close();selectTool('partial-eraser');}),button('Stroke eraser',()=>{$('eraseKind').value='eraser';close();selectTool('eraser');}));
 for(const [id,name] of [['line','Straight line'],['rectangle','Rectangle'],['ellipse','Ellipse'],['arrow','Arrow']])toolsList.append(button(name,()=>{close();$('shapeKind').value=id;selectTool(id);}));
 jump('Lasso ink','lasso');jump('Move or edit objects','selectObjects');jump('Study sources','studyOpen');jump('Clean up handwriting','cleanInk');toolsList.append(button('Restore original handwriting',()=>{close();return restoreCleanup();}),button('Handwriting language…',()=>{close();cleanupLanguageDialog();}),button('Selected handwriting / manual text…',()=>{close();manualCleanup();}));jump('Record voice note','recordAudio');jump('Find in PDF','findPdf');jump('Capture PDF page','capturePdf');jump('Toggle stylus-only input','touchMode');toolsList.append(button('Zoom / fit page',()=>{close();zoomDialog();}));
 modal('All page tools',toolsList,actions(button('Done',close,'primary')));
};

async function refreshLibrary(){
 const generation=++libraryGeneration,all=await library.list(),allowed=new Set((await (embedded?courses.listDrive():courses.list())).map(d=>d.id)),catalog=await privatePdfs.visibleCatalog();
 const pdfIds=new Set(catalog.flatMap(c=>c.assets.map(a=>a.docId)));
 if(generation!==libraryGeneration)return;
 privateCourses=catalog;
 docs=all.filter(d=>isCoursePdf(d)?pdfIds.has(d.id):embedded?allowed.has(d.id):d.course?allowed.has(d.id):true);docs.sort(sortStudy);
 const filter=$('folderFilter'),old=filter.value;filter.replaceChildren(new Option('All notebooks and PDFs',''),new Option('Pinned','@pinned'),...Array.from(new Set(docs.filter(d=>!isCoursePdf(d)).map(d=>d.study?.folder).filter(Boolean))).sort().map(f=>new Option(f,'folder:'+f)),...privateCourses.map(c=>new Option(c.courseTitle+' · Course PDFs','course-pdfs:'+c.courseHash)));
 if(Array.from(filter.options).some(o=>o.value===old))filter.value=old;renderLibrary();document.body.classList.toggle('library-empty',docs.length===0&&!current);
}
function renderLibrary(){
 const q=$('search').value.trim().toLowerCase(),category=$('folderFilter').value,list=$('documents'),byId=new Map(docs.map(d=>[d.id,d]));list.replaceChildren();
 const card=(doc,title,detail,open)=>{const b=el('button',undefined,{class:'document','aria-current':String(current?.id===doc.id)}),glyph=el('span',undefined,{class:'doc-icon'}),info=el('div',undefined,{class:'document-info'});glyph.append(icon(doc.type==='pdf'?'pdf':'notebook'));info.append(el('strong',(doc.study?.pinned?'★ ':'')+title),el('small',detail));if(doc.study?.tags?.length)info.append(el('small',doc.study.tags.join(' · '),{class:'doc-tags'}));b.append(glyph,info);b.onclick=safe(open);list.append(b);};
 for(const doc of docs.filter(d=>!isCoursePdf(d)&&matchesStudy(d,q)&&(!category||(category==='@pinned'?d.study?.pinned:('folder:'+d.study?.folder)===category)))){
  card(doc,doc.title,(doc.type==='pdf'?'PDF · '+(doc.pages?.length||'…')+' pages':'Notebook · '+doc.pages.length+' pages')+(doc.study?.folder?' · '+doc.study.folder:''),()=>openDoc(doc.id));
 }
 for(const c of privateCourses){
  if(category&&category!=='@pinned'&&category!=='course-pdfs:'+c.courseHash)continue;
  const rows=c.assets.map(a=>({a,doc:byId.get(a.docId)})).filter(({a,doc})=>doc&&(!category||category!=='@pinned'||doc.study?.pinned)&&(!q||a.title.toLowerCase().includes(q)||c.courseTitle.toLowerCase().includes(q)||matchesStudy(doc,q)));
  if(!rows.length)continue;list.append(el('h3',c.courseTitle,{class:'course-section-title'}));
  for(const {a,doc} of rows)card(doc,a.title,'PDF · '+a.pageCount+' pages · Private Drive',()=>openPrivatePdf({courseHash:c.courseHash,assetId:a.id}));
 }
 if(!list.querySelector('button.document'))list.append(el('p',q?'No matching documents.':'No documents yet.',{class:'muted'}));
}
$('search').oninput=renderLibrary;$('folderFilter').onchange=renderLibrary;
$('libraryToggle').onclick=()=> $('library').classList.toggle('open');$('closeLibrary').onclick=()=> $('library').classList.remove('open');$('back').onclick=()=> $('library').classList.add('open');
async function openDoc(id,{keepPage=false,privatePdf=null}={}){const previous=current,previousGrant=editorWriteSession,wasReady=pencilReady,authority={id};pendingOpen=authority;if(cleanupTask&&cleanupTask.docId!==id)abortCleanup();pencilAdapter?.cancel();setPageReady(false);const version=++renderVersion;try{if(!embedded){if(membership.requiresVerification())await refreshMembershipIdentity();else void refreshMembershipIdentity();const grant=await membership.beginWriteSession();if(version!==renderVersion)return;editorWriteSession=grant;}const d=await library.get(id);if(version!==renderVersion)return;if(!d||d.deleted)throw Error('Document no longer exists.');let pdfContext=null,pdfAsset=null,pdfAlias=null;
 if(isCoursePdf(d)){
  const available=await privatePdfs.list();
  const course=privatePdf?available.find(c=>c.courseHash===privatePdf.course.courseHash):available.find(c=>c.assets.some(a=>a.docId===d.id));
  pdfAsset=course?.assets.find(a=>a.docId===d.id&&(!privatePdf||a.id===privatePdf.asset.id));
  if(!pdfAsset)throw Error('Course PDF removed or unavailable.');pdfContext={courseHash:course.courseHash,assetId:pdfAsset.id};pdfAlias={...pdfContext,title:pdfAsset.title,courseTitle:course.courseTitle};
  await privatePdfs.assertAccess(d,null,pdfContext);
 }else if(d.course)await courses.assertAccess(d);else if(embedded)await courses.assertDriveNotebook(d);if(version!==renderVersion)return;if(!keepPage){const saved=await library.cacheState('resume:'+id);if(version!==renderVersion)return;pageIndex=Math.max(0,d.pages.findIndex(p=>p.id===saved?.pageId));zoom=Number.isFinite(saved?.zoom)?Math.max(1,Math.min(4,saved.zoom)):1;}current=d;currentPrivatePdf=pdfAlias;const oldPdf=pdf;pdf=null;if(oldPdf)await oldPdf.destroy().catch(()=>{});if(d.type==='pdf'){const bytes=privatePdf?.bytes||(await library.bytes(id))||await sync.ensurePdf(id);if(version!==renderVersion)return;
 if(pdfAsset&&(bytes.length!==pdfAsset.size||!privatePdf&&await sha256(bytes)!==pdfAsset.sha256))throw Error('Private PDF failed integrity check');
 const loaded=await loadPdf(bytes);if(version!==renderVersion){await loaded.destroy();return;}if(pdfAsset&&loaded.numPages!==pdfAsset.pageCount){await loaded.destroy();throw Error('Private PDF page count does not match course manifest');}
 pdf=loaded;if(privatePdf?.page!=null){if(privatePdf.page<1||privatePdf.page>loaded.numPages)throw Error('PDF page outside document');pageIndex=privatePdf.page-1;}
 if(d.pages.length!==pdf.numPages){current=await library.update(id,{pages:Array.from({length:pdf.numPages},(_,i)=>({id:'pdf-'+(i+1),template:null}))});}}pageIndex=Math.max(0,Math.min(pageIndex,current.pages.length-1));$('editor').hidden=false;$('welcome').hidden=true;document.body.classList.remove('library-empty');$('library').classList.remove('open');updateHead();await refreshLibrary();if(version!==renderVersion||pendingOpen!==authority)return;const selected=currentPage()?.id,syncEpoch=syncViewEpoch,latest=await library.get(id);if(version!==renderVersion||pendingOpen!==authority)return;if(!latest||latest.deleted){await clearCourseView();throw Error('Document no longer exists.');}if(isCoursePdf(latest)||latest.course||embedded){try{if(isCoursePdf(latest))await privatePdfs.assertAccess(latest,null,pdfContext);else if(latest.course)await courses.assertAccess(latest);else await courses.assertDriveNotebook(latest);}catch(error){if(version===renderVersion&&pendingOpen===authority)await clearCourseView();throw error;}if(version!==renderVersion||pendingOpen!==authority)return;}current=latest;pageIndex=Math.max(0,current.pages.findIndex(p=>p.id===selected));if(syncViewEpoch===syncEpoch)syncViewPending=false;await showPage(authority);return Boolean(pencilReady&&pendingOpen===authority&&current?.id===id);}catch(error){if(version===renderVersion&&pendingOpen===authority){if(current===previous&&wasReady){editorWriteSession=previousGrant;setPageReady(true);}else setPageReady(false,'Unable to load this page. Open it again to retry.',false);}throw error;}finally{if(pendingOpen===authority){pendingOpen=null;replayDeferredView();}}}
function updateHead(){if(!current)return;
 const context=currentPage()?.context;
 $('courseContext').hidden=!context&&!currentPrivatePdf;$('courseContext').replaceChildren();
 if(currentPrivatePdf){$('courseContext').append(el('strong',currentPrivatePdf.courseTitle+' · Private course PDF'));const url='https://learn.societyofmind.co/c++/?course=drive-'+currentPrivatePdf.courseHash.slice(0,32)+'#/books';$('courseContext').append(el('a','Course materials ↗',{href:url,target:'_blank',rel:'noopener noreferrer'}));}
 if(context){const title=el('strong',context.dayTitle+(context.topicTitle?' · '+context.topicTitle:''));$('courseContext').append(title);
 if(context.sourceUrl){const link=el('a','Course source ↗',{href:context.sourceUrl,target:'_blank',rel:'noopener noreferrer'});$('courseContext').append(link);}
 if(context.conceptIds?.length)$('courseContext').append(el('span','Concepts: '+context.conceptIds.join(' · '),{class:'muted small'}));}
$('rename').disabled=Boolean(currentPrivatePdf)||!canEditWorkspace();$('docName').textContent=currentPrivatePdf?.title||current.title;$('docSub').textContent=(current.type==='pdf'?'PDF · original unchanged':'Notebook')+(current.provider?' · '+providerName(current.provider):'')+(canEditWorkspace()?'':' · Read-only');$('addPage').hidden=current.type==='pdf';$('paperStyle').hidden=current.type==='pdf';$('capturePdf').hidden=current.type!=='pdf';$('findPdf').hidden=current.type!=='pdf';$('pageLabel').textContent=current.pages.length?(pageIndex+1)+' / '+current.pages.length:'No pages';$('prev').disabled=pageIndex===0;$('next').disabled=pageIndex>=current.pages.length-1;renderLibrary();}
function pageDimensions(w,h){const area=$('pageArea'),aw=Math.max(100,area.clientWidth-30),ah=Math.max(100,area.clientHeight-30),scale=Math.min(aw/w,ah/h)*zoom;return {w:w*scale,h:h*scale};}
async function showPage(authority=null){if((pendingOpen&&authority!==pendingOpen)||(authority&&authority!==pendingOpen))return;if(cleanupTask&&(cleanupTask.docId!==current?.id||cleanupTask.pageId!==currentPage()?.id))abortCleanup();pencilAdapter?.cancel();setPageReady(false);if(!current)return;const version=++renderVersion;try{renderTask?.cancel();renderTask=null;drawing=null;selectedInk=[];inkMove=null;updateHead();const doc=current,pg=currentPage(),ownsRender=()=>version===renderVersion&&current?.id===doc.id&&currentPage()?.id===pg?.id&&(!pendingOpen||authority===pendingOpen);if(!pg){$('pageFrame').style.width='0px';$('pageFrame').style.height='0px';return;}let pdfPage,dim=NOTE_SIZE;if(doc.type==='pdf'){if(!pdf)return;pdfPage=await pdf.getPage(pageIndex+1);dim=pdfPage.getViewport({scale:1});}if(!ownsRender())return;fitSize=pageDimensions(dim.width,dim.height);const dpr=Math.min(window.devicePixelRatio||1,2.5),r=Math.min(dpr,3200/Math.max(fitSize.w,fitSize.h));const w=Math.max(1,Math.round(fitSize.w*r)),h=Math.max(1,Math.round(fitSize.h*r));$('pageFrame').style.margin=zoom>1?'0 auto':'0';$('pageArea').style.justifyContent=zoom>1?'flex-start':'center';$('pageFrame').style.width=fitSize.w+'px';$('pageFrame').style.height=fitSize.h+'px';for(const c of [paper,$('objectCanvas'),base,canvas]){c.width=w;c.height=h;}if(pdfPage){const vp=pdfPage.getViewport({scale:w/dim.width});const task=pdfPage.render({canvasContext:paper.getContext('2d'),viewport:vp});renderTask=task;try{await task.promise;}catch(e){if(e?.name!=='RenderingCancelledException')throw e;return;}}else drawPaper(paper.getContext('2d'),w,h,pg.template);if(!ownsRender())return;const rawStrokes=await ink.getPage(inkDocumentId(doc),pg.id);if(!ownsRender())return;await objectEditor.show(doc,pg,rawStrokes);if(!ownsRender())return;if(syncViewPending){const epoch=syncViewEpoch,latest=await library.get(doc.id);if(!ownsRender())return;if(!latest||latest.deleted){await clearCourseView();await refreshLibrary();return;}current=latest;pageIndex=Math.max(0,current.pages.findIndex(p=>p.id===pg.id));if(epoch===syncViewEpoch)syncViewPending=false;return showPage(authority);}let newestFit=pageDimensions(dim.width,dim.height);if(Math.abs(newestFit.w-fitSize.w)>=.5||Math.abs(newestFit.h-fitSize.h)>=.5){if(!await waitForResizeQuiet(ownsRender))return;newestFit=pageDimensions(dim.width,dim.height);if(Math.abs(newestFit.w-fitSize.w)>=.5||Math.abs(newestFit.h-fitSize.h)>=.5){resizePending=false;return showPage(authority);}}strokes=objectEditor.cleanupProjection.visible;rememberRenderedInk(doc,pg,rawStrokes);syncAssetRefreshKeys.clear();paint();readyGeometry={docId:doc.id,pageId:pg.id,width:dim.width,height:dim.height};setPageReady(true);if(!pendingOpen)replayDeferredView();library.setCacheState('resume:'+doc.id,{pageId:pg.id,zoom}).catch(report);library.setCacheState('resume:library',doc.id).catch(report);}catch(error){if(version===renderVersion)setPageReady(false,'Unable to load this page. Open it again to retry.',false);throw error;}}
function paint(live){baseCtx.clearRect(0,0,base.width,base.height);renderInk(baseCtx,strokes,base.width,base.height);ctx.clearRect(0,0,canvas.width,canvas.height);if(live)preview(live);else drawSelection();}
let previewFrame=0;
function preview(d){if(previewFrame)return;previewFrame=requestAnimationFrame(()=>{previewFrame=0;if(drawing!==d)return;ctx.clearRect(0,0,canvas.width,canvas.height);
if(d.tool==='lasso'){ctx.save();ctx.strokeStyle='#6b60ad';ctx.lineWidth=2;ctx.setLineDash([6,4]);ctx.beginPath();d.points.forEach((p,i)=>i?ctx.lineTo(p.x*canvas.width,p.y*canvas.height):ctx.moveTo(p.x*canvas.width,p.y*canvas.height));ctx.stroke();ctx.restore();}
else if(d.tool==='partial-eraser'){const last=d.points.at(-1),r=Number(width.value)*canvas.width/fitSize.w;ctx.save();ctx.strokeStyle='#8b81bc';ctx.lineWidth=2;ctx.beginPath();ctx.arc(last.x*canvas.width,last.y*canvas.height,Math.max(4,r),0,Math.PI*2);ctx.stroke();ctx.restore();}
else if(['line','rectangle','ellipse','arrow'].includes(d.tool))renderInk(ctx,[{...d,tool:'pen',points:shapePoints(d.tool,d.points[0],d.points.at(-1),{width:fitSize.w,height:fitSize.h})}],canvas.width,canvas.height);
else renderInk(ctx,[d],canvas.width,canvas.height);});}

function point(e){const r=canvas.getBoundingClientRect();return {x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height)),pressure:e.pointerType==='pen'?Math.max(.05,e.nativePencil?Math.min(1,e.pressure):e.pressure||.5):.5};}
function eraseNear(p){const threshold=Math.max(10,Number(width.value)*2)/Math.min(fitSize.w,fitSize.h);const sx=fitSize.w/Math.min(fitSize.w,fitSize.h),sy=fitSize.h/Math.min(fitSize.w,fitSize.h);for(const s of strokes){if(drawing.erased.has(s.id))continue;let hit=false;for(let i=0;i<s.points.length;i++){const a=s.points[i],b=s.points[i+1]||a,dx=(b.x-a.x)*sx,dy=(b.y-a.y)*sy,px=(p.x-a.x)*sx,py=(p.y-a.y)*sy,t=Math.max(0,Math.min(1,(px*dx+py*dy)/(dx*dx+dy*dy||1)));if(Math.hypot(px-t*dx,py-t*dy)<threshold+s.width/2){hit=true;break;}}if(hit)drawing.erased.add(s.id);}if(drawing.erased.size!==drawing.lastErased){drawing.lastErased=drawing.erased.size;baseCtx.clearRect(0,0,base.width,base.height);renderInk(baseCtx,strokes.filter(s=>!drawing.erased.has(s.id)),base.width,base.height);}}
function drawSelection(){
 if(!selectedInk.length)return;const b=selectionBounds(strokes,selectedInk);if(!Number.isFinite(b.xmin))return;
 ctx.save();ctx.setLineDash([6,4]);ctx.strokeStyle='#6b60ad';ctx.lineWidth=2;ctx.strokeRect(b.xmin*canvas.width-4,b.ymin*canvas.height-4,(b.xmax-b.xmin)*canvas.width+8,(b.ymax-b.ymin)*canvas.height+8);ctx.restore();
}
async function reloadInk(){if(!currentPage())return;const d=current.id,pg=currentPage().id,raw=await ink.getPage(inkDocumentId(current),pg);if(current?.id!==d||currentPage()?.id!==pg)return;strokes=objectEditor.refreshCleanup(raw);rememberRenderedInk(current,currentPage(),raw);paint();scheduleSync();}
function selectionDialog(){
 if(!canEditWorkspace()||!selectedInk.length)return;
 const amount=input('100','number');amount.min='10';amount.max='400';
 const apply=async changes=>{await ink.replaceStrokes(inkDocumentId(current),currentPage().id,changes);selectedInk=[];close();await reloadInk();};
 modal('Selected handwriting',el('p',selectedInk.length+' strokes selected. Drag inside the selection to move it, or resize here.'),field('Scale (%)',amount),actions(button('Cancel',close),button('Delete',()=>apply(selectedInk.map(id=>({id,fragments:[]}))),'danger'),button('Resize',()=>{const v=Number(amount.value);if(v<10||v>400)throw Error('Enter 10–400 percent.');return apply(transformSelection(strokes,selectedInk,{scale:v/100}));},'primary')));
}
let activePointer=null;let penPresent=false,panStart=null;const touches=new Map();let pinch=null;
function beginPointer(e){
 if(!canEditWorkspace()&&!['pan','objects'].includes(tool))return;
 if(!pencilReady||!current||!currentPage()||e.button!==0||busy)return;
 if(e.pointerType==='pen')penPresent=true;
 if(e.pointerType==='touch'){
  // Reject palm contacts while a real pen stroke is in progress. A deliberate
  // two-finger gesture never commits the first finger as ink.
  if(drawing&&activePointer!==null&&!touches.has(activePointer))return;
  touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(touches.size===2){const [a,b]=touches.values();pinch={distance:Math.max(10,Math.hypot(a.x-b.x,a.y-b.y)),zoom,scale:1};objectEditor.clearSelection();drawing=null;panStart=null;activePointer=null;paint();e.preventDefault();if(!e.nativePencil)canvas.setPointerCapture(e.pointerId);return;}
  if(touches.size>2||pinch)return;
 }
 if(activePointer!==null)return;
 if(e.pointerType==='touch'&&(stylusOnly||penPresent)&&!['pan','objects','lasso'].includes(tool)){
  e.preventDefault();activePointer=e.pointerId;if(!e.nativePencil)canvas.setPointerCapture(e.pointerId);panStart={x:e.clientX,y:e.clientY,left:$('pageArea').scrollLeft,top:$('pageArea').scrollTop};return;
 }
 if(tool==='objects'){objectEditor.pointerDown(e);return;}
 e.preventDefault();activePointer=e.pointerId;if(!e.nativePencil)canvas.setPointerCapture(e.pointerId);
 if(tool==='pan'){panStart={x:e.clientX,y:e.clientY,left:$('pageArea').scrollLeft,top:$('pageArea').scrollTop};return;}
 const p=point(e);
 if(tool==='lasso'&&selectedInk.length){const b=selectionBounds(strokes,selectedInk);if(p.x>=b.xmin-.025&&p.x<=b.xmax+.025&&p.y>=b.ymin-.025&&p.y<=b.ymax+.025){inkMove={start:p,point:p};return;}selectedInk=[];}
 drawing={doc:inkDocumentId(current),page:currentPage().id,tool,points:[p],color:color.value,width:Number(width.value)*(tool==='highlighter'?3:1)/Math.max(1,Math.min(fitSize.w,fitSize.h)/zoom),erased:new Set()};
 if(tool==='eraser')eraseNear(p);else paint(drawing);
}
function movePointer(e){
 if(e.pointerType==='touch'&&touches.has(e.pointerId)){touches.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pinch){if(touches.size>=2){const [a,b]=touches.values();pinch.scale=Math.hypot(a.x-b.x,a.y-b.y)/pinch.distance;}e.preventDefault();return;}}
 if(tool==='objects'){objectEditor.pointerMove(e);return;}if(activePointer!==e.pointerId)return;
 if(panStart){$('pageArea').scrollLeft=panStart.left+panStart.x-e.clientX;$('pageArea').scrollTop=panStart.top+panStart.y-e.clientY;return;}
 if(inkMove){inkMove.point=point(e);const changes=transformSelection(strokes,selectedInk,{dx:inkMove.point.x-inkMove.start.x,dy:inkMove.point.y-inkMove.start.y});const ids=new Set(selectedInk);baseCtx.clearRect(0,0,base.width,base.height);renderInk(baseCtx,[...strokes.filter(s=>!ids.has(s.id)),...changes.flatMap(c=>c.fragments)],base.width,base.height);ctx.clearRect(0,0,canvas.width,canvas.height);return;}
 if(!drawing)return;e.preventDefault();for(const m of (e.getCoalescedEvents?.()||[e])){const p=point(m);if(drawing.tool==='eraser')eraseNear(p);else if(drawing.points.length<250000)drawing.points.push(p);}if(drawing.tool!=='eraser')preview(drawing);
}
async function finish(e,cancelled=false){
 if(e.pointerType==='touch'){
  touches.delete(e.pointerId);
  if(pinch){if(touches.size===0){const next=Math.max(1,Math.min(4,pinch.zoom*pinch.scale));pinch=null;if(!cancelled&&Math.abs(next-zoom)>.03){zoom=next;await showPage();}}return;}
 }
 if(tool==='objects'){await objectEditor.pointerUp(e,cancelled);return;}
 if(activePointer!==e.pointerId)return;activePointer=null;
 if(panStart){panStart=null;return;}
 if(inkMove){const move=inkMove;inkMove=null;if(!cancelled){const dx=move.point.x-move.start.x,dy=move.point.y-move.start.y;if(Math.hypot(dx,dy)<.006){selectionDialog();paint();return;}const result=await ink.replaceStrokes(inkDocumentId(current),currentPage().id,transformSelection(strokes,selectedInk,{dx,dy}));selectedInk=result.map(s=>s.id);}await reloadInk();return;}
 if(!drawing)return;const d=drawing;drawing=null;if(!cancelled&&e.type==='pointerup'&&d.points.length<250000)d.points.push(point(e));
 if(cancelled&&d.points.length<=1&&!d.erased.size){paint();return;}
 try{
 if(d.tool==='lasso'){selectedInk=selectLasso(strokes,d.points);paint();if(selectedInk.length)toast('Drag selection to move it; tap inside to resize or delete.');else toast('No ink selected.');return;}
 if(d.tool==='eraser'){if(d.erased.size)await ink.erase(d.doc,d.page,[...d.erased]);}
 else if(d.tool==='partial-eraser'){const changes=erasePath(strokes,d.points,Math.max(4,Number(width.value)),{width:fitSize.w,height:fitSize.h});if(changes.length)await ink.replaceStrokes(d.doc,d.page,changes);}
 else if(d.points.length){const shape=['line','rectangle','ellipse','arrow'].includes(d.tool);await ink.addStroke(d.doc,d.page,{points:shape?shapePoints(d.tool,d.points[0],d.points.at(-1),{width:fitSize.w,height:fitSize.h}):d.points,color:d.color,width:d.width,tool:shape?'pen':d.tool,...(shape?{nonHandwriting:true}:{})});}
 if(current&&inkDocumentId(current)===d.doc&&currentPage()?.id===d.page){const raw=await ink.getPage(d.doc,d.page);if(current&&inkDocumentId(current)===d.doc&&currentPage()?.id===d.page){strokes=objectEditor.refreshCleanup(raw);rememberRenderedInk(current,currentPage(),raw);paint();}}scheduleSync();
 }catch(e){report(e);paint();}
}
async function finishAndReplayResize(e,cancelled=false){inputFinishing++;try{await finish(e,cancelled);}finally{inputFinishing--;if(!inputFinishing)replayDeferredView();}}
const pencilKey=()=>current&&currentPage()?JSON.stringify([inkDocumentId(current),currentPage().id]):'';
const pencilActive=()=>Boolean(canEditWorkspace()&&pencilReady&&current&&currentPage()&&!busy&&!$('editor').hidden&&!$('dialog').open&&!objectEditor.dialog.open&&document.visibilityState!=='hidden'&&!['objects','pan'].includes(tool));
pencilAdapter=installPencilAdapter(canvas,{key:pencilKey,active:pencilActive,begin:beginPointer,move:movePointer,finish:e=>finishAndReplayResize(e),cancel:id=>{if(activePointer!==id)return;activePointer=null;drawing=null;inkMove=null;panStart=null;paint();replayDeferredView();},report});
const allowDOMPointer=e=>!pencilAdapter.suppressDOM(e)||activePointer===e.pointerId;
canvas.addEventListener('pointerdown',e=>{if(allowDOMPointer(e))beginPointer(e);});
canvas.addEventListener('pointermove',e=>{if(allowDOMPointer(e))movePointer(e);});
canvas.addEventListener('pointerup',e=>{if(allowDOMPointer(e))safe(finishAndReplayResize)(e);});
canvas.addEventListener('pointercancel',e=>{if(allowDOMPointer(e))safe(finishAndReplayResize)(e,true);});
canvas.addEventListener('lostpointercapture',e=>{if(allowDOMPointer(e))safe(finish)(e,true);});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'){abortCleanup();pencilAdapter.cancel();}pencilAdapter.refresh();});
document.addEventListener('close',()=>pencilAdapter.refresh(),true);
const penPresets={pen:{color:'#252342',width:'3'},ballpoint:{color:'#252342',width:'2'},fountain:{color:'#252342',width:'4'},pencil:{color:'#424248',width:'2'},marker:{color:'#4553a4',width:'6'},highlighter:{color:'#e9b928',width:'6'}};
function selectTool(id){
 if(!canEditWorkspace()&&!['pan','objects'].includes(id)){blockedEdit();return;}
 if(activePointer!==null||drawing)return;
 if(id!=='lasso')selectedInk=[];
 if(id!=='objects')objectEditor.clearSelection();
 if(penPresets[tool])penPresets[tool]={color:color.value,width:width.value};
 if(penPresets[id]){color.value=penPresets[id].color;width.value=penPresets[id].width;}
 tool=id;canvas.style.cursor=id==='pan'?'grab':id==='objects'?'move':'crosshair';
 for(const v of ['pen','highlighter','eraser','pan','lasso','selectObjects'])$(v).setAttribute('aria-pressed',String(v===id||(v==='pen'&&INK_TOOLS.includes(id)&&id!=='highlighter')||(v==='eraser'&&id==='partial-eraser')||(v==='selectObjects'&&id==='objects')));
 if(!['line','rectangle','ellipse','arrow'].includes(id))$('shapeKind').value='';
 paint();pencilAdapter?.refresh();
}
$('pen').onclick=()=>selectTool($('penKind').value);
$('penKind').onchange=()=>selectTool($('penKind').value);
$('highlighter').onclick=()=>selectTool('highlighter');

$('eraser').onclick=()=>selectTool($('eraseKind').value);
$('eraseKind').onchange=()=>selectTool($('eraseKind').value);
$('pan').onclick=()=>selectTool('pan');
$('lasso').onclick=()=>selectTool('lasso');
$('shapeKind').onchange=()=>{if($('shapeKind').value)selectTool($('shapeKind').value);else selectTool($('penKind').value);};
$('touchMode').onclick=()=>{stylusOnly=!stylusOnly;penPresent=false;$('touchMode').setAttribute('aria-pressed',String(stylusOnly));toast(stylusOnly?'Stylus only: touch is reserved for navigation.':'Touch drawing enabled.');};
$('undo').onclick=safe(async()=>{if(!canEditWorkspace()||!currentPage())return;if(tool==='objects')return objectEditor.undo();selectedInk=[];await ink.undo(inkDocumentId(current),currentPage().id);await reloadInk();});
$('redo').onclick=safe(async()=>{if(!canEditWorkspace()||!currentPage())return;if(tool==='objects')return objectEditor.redo();selectedInk=[];await ink.redo(inkDocumentId(current),currentPage().id);await reloadInk();});
document.addEventListener('keydown',e=>{if($('dialog').open||/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName)||e.target?.isContentEditable||!currentPage())return;if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();$((e.shiftKey||e.key.toLowerCase()==='y')?'redo':'undo').click();}});
function zoomDialog(){const z=select([['1','Fit page'],['1.25','125%'],['1.5','150%'],['2','200%'],['3','300%'],['4','400%']]);z.value=String([1,1.25,1.5,2,3,4].reduce((a,b)=>Math.abs(b-zoom)<Math.abs(a-zoom)?b:a,1));modal('Zoom',field('Magnification',z),actions(button('Cancel',close),button('Apply',async()=>{zoom=Number(z.value);close();await showPage();},'primary')));}
$('fit').onclick=safe(async()=>{if(pendingOpen||!pencilReady)return;zoom=zoom===1?1.6:1;await showPage();});$('fit').oncontextmenu=e=>{e.preventDefault();zoomDialog();};
$('pageArea').addEventListener('wheel',e=>{if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();if(pendingOpen||!pencilReady||drawing||objectEditor.drag)return;const next=Math.max(1,Math.min(4,zoom*Math.exp(-e.deltaY*.002)));if(next===zoom)return;zoom=next;clearTimeout(wheelZoom);wheelZoom=setTimeout(()=>safe(showPage)(),80);},{passive:false});let wheelZoom;
async function step(by){if(!current||pendingOpen||drawing||panStart||objectEditor.drag||pinch||inputFinishing)return;pageIndex=Math.max(0,Math.min(current.pages.length-1,pageIndex+by));await showPage();}
$('prev').onclick=safe(()=>step(-1));$('next').onclick=safe(()=>step(1));$('pageArea').addEventListener('keydown',e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();safe(()=>step(e.key==='ArrowRight'?1:-1))();}});
let resizing;
async function waitForResizeQuiet(ownsRender){let epoch=resizeEpoch;while(ownsRender()){await new Promise(resolve=>setTimeout(resolve,100));if(!ownsRender())return false;if(epoch===resizeEpoch)return true;epoch=resizeEpoch;}return false;}
function schedulePageResize(){clearTimeout(resizing);resizing=setTimeout(()=>{
 if(!current||$('editor').hidden||(!current.type.includes('pdf')?false:!pdf)){resizePending=false;return;}
 if(pendingOpen||!pencilReady||drawing||activePointer!==null||panStart||objectEditor.drag||pinch||inputFinishing){resizePending=true;return;}
 const g=readyGeometry;if(g?.docId===current.id&&g.pageId===currentPage()?.id){const next=pageDimensions(g.width,g.height);if(Math.abs(next.w-fitSize.w)<.5&&Math.abs(next.h-fitSize.h)<.5){resizePending=false;return;}}
 resizePending=false;safe(showPage)();
},100);}
new ResizeObserver(()=>{resizeEpoch++;resizePending=true;schedulePageResize();}).observe($('pageArea'));
async function newNotebook(){
 if(!await checkNewWorkspace())return;
 const name=input('Untitled notebook'),template=select(PAPER_STYLES);template.value='ruled';
 const conns=await cloud.listConnections();const drive=conns.find(c=>c.provider==='google');
 if(embedded&&!drive){hostSend({type:'som-notebooks:connect'});return;}
 const choices=embedded?[['google','Google Drive · private app folder']]:[['local','On this device'],...conns.map(c=>[c.provider,providerName(c.provider)+' · private app folder'])];
 if(native?.pickFolder&&!embedded)choices.push(['native','Private Files folder…']);
 const destination=select(choices);if(conns.length===1)destination.value=conns[0].provider;
 modal('New notebook',field('Name',name),field('Page style',template),field('Save to',destination),
 actions(button('Cancel',close),button('Create',async()=>{
  if(!await checkNewWorkspace())return;
  let folder=null;if(destination.value==='native'){if(!window.confirm('Choose a folder that only you can access. System folders may be shared. Continue?'))return;folder=await native.pickFolder();}
  const d=embedded?await courses.createDriveNotebook(name.value.trim()||'Untitled notebook',template.value,drive.accountId):await library.createNotebook(name.value.trim()||'Untitled notebook',template.value);
  if(embedded){close();await openDoc(d.id);scheduleSync(true);return;}
  if(destination.value==='native')await sync.bindNativeFolder(d.id,folder,true);else if(destination.value!=='local')await sync.bindDoc(d.id,destination.value);
  close();await openDoc(d.id);scheduleSync(true);
 },'primary')));name.select();
}
$('newNotebook').onclick=safe(newNotebook);$('welcomeCreate').onclick=safe(newNotebook);
$('rename').onclick=()=>{if(!canEditWorkspace()||!current||isCoursePdf(current))return;const n=input(current.title);modal('Rename document',field('Name',n),actions(button('Cancel',close),button('Rename',async()=>{if(!n.value.trim())throw Error('Enter a name.');current=await library.update(current.id,{title:n.value.trim()});close();updateHead();await refreshLibrary();scheduleSync();},'primary')));n.select();};
$('importPdf').onclick=safe(async()=>{if(await checkNewWorkspace())$('pdfInput').click();});
$('pdfInput').onchange=safe(async()=>{const f=$('pdfInput').files[0];$('pdfInput').value='';if(!f)return;if(f.size>MAX_PDF_BYTES)throw Error('PDF exceeds 200 MiB.');toast('Importing PDF…');await importBytes(f.name,new Uint8Array(await f.arrayBuffer()));});
async function importBytes(name,bytes,options={}){
 if(!await checkNewWorkspace())throw Error('Membership is required to import a new PDF. Existing files remain available.');
 const probe=await loadPdf(bytes);const count=probe.numPages;let title=name.replace(/\.pdf$/i,'');try{if(options.webUrl){const meta=await probe.getMetadata().catch(()=>null);title=publicPdfTitle(name,options.webUrl,meta?.info?.Title||'');}}finally{await probe.destroy();}
 const d=await library.importPdf(title,bytes,options);
 const updated=await library.update(d.id,{pages:Array.from({length:count},(_,i)=>({id:'pdf-'+(i+1),template:null}))});
 await openDoc(updated.id);return updated;
}
async function importLink(){
 if(!await checkNewWorkspace())return;
 const url=input('','url');url.placeholder='https://example.com/paper.pdf';
 const connections=await cloud.listConnections(),targets=[['local','On this device']];
 for(const c of connections)targets.push([c.provider,providerName(c.provider)+' · private app folder']);
 if(native?.pickFolder)targets.push(['native','A private Files folder…']);
 const target=select(targets);if(connections.length===1)target.value=connections[0].provider;
 modal('Import a PDF link',el('p','Download a private copy of a public HTTPS PDF. Only use links you trust. No account cookies are sent to the source. '+(native?'Native transfers support PDFs up to 200 MiB; available device memory and storage can affect large document rendering.':'The browser requires the source to permit cross-origin requests.')+'',{class:'muted'}),field('Web PDF address',url),field('Save to',target),
 actions(button('Cancel',close),button('Download',async()=>{if(busy)return;busy=true;try{
  let folder=null;if(target.value==='native'){const ok=window.confirm('Choose a folder that only you can access. System folders may be shared. Continue?');if(!ok)return;folder=await native.pickFolder();}
  const destination=target.value;toast('Downloading PDF…');const {name,bytes}=await fetchPdfUrl(url.value);close();const doc=await importBytes(name,bytes,{webUrl:url.value});
  if(destination==='native'){await sync.bindNativeFolder(doc.id,folder,true);current=await library.get(doc.id);await sync.syncNativeFolder(folder,true);toast('Private folder copy synced.');}
  else if(destination!=='local'){await sync.bindDoc(doc.id,destination);current=await library.get(doc.id);await runSync(destination);toast('Private cloud copy synced.');}
  else toast('Private local copy imported. Choose storage to sync it.');
 }finally{busy=false;}},'primary')));
}
$('importUrl').onclick=safe(importLink);
$('addPage').onclick=()=>{if(!canEditWorkspace()||!current||pendingOpen||!pencilReady||current.type!=='notebook')return;const t=select(PAPER_STYLES);t.value=currentPage()?.template||'blank';modal('Add page',field('Page style',t),actions(button('Cancel',close),button('Add',async()=>{const hadPages=current.pages.length;const before=new Set(current.pages.map(p=>p.id));current=current.course?await courses.addPage(current.id,currentPage()?.context,currentPage()?.id??null,t.value):await library.addPage(current.id,t.value,currentPage()?.id??null);pageIndex=current.pages.findIndex(p=>!before.has(p.id));if(pageIndex<0)pageIndex=hadPages?pageIndex+1:0;close();await refreshLibrary();await showPage();scheduleSync();},'primary')));};
function pagesDialog(){if(!current||pendingOpen||!pencilReady)return;const list=el('div',undefined,{class:'page-list'});for(const [i,p] of current.pages.entries()){if(p.context&&(i===0||current.pages[i-1].context?.dayId!==p.context.dayId||current.pages[i-1].context?.topicId!==p.context.topicId))list.append(el('h3',p.context.dayTitle+(p.context.topicTitle?' · '+p.context.topicTitle:''),{class:'course-section-title'}));const row=el('div',undefined,{class:'page-row'});row.append(button((i===pageIndex?'✓ ':'')+'Page '+(i+1)+(p.template?' · '+p.template:''),async()=>{pageIndex=i;close();await showPage();}));if(canEditWorkspace()&&current.type==='notebook'&&(!current.course||!p.id.startsWith('section-'))){const sameSection=q=>!current.course||(q&&!q.id.startsWith('section-')&&q.context?.dayId===p.context?.dayId&&q.context?.topicId===p.context?.topicId);const up=button('↑',async()=>{current=await library.movePage(current.id,p.id,i-1);pageIndex=current.pages.findIndex(x=>x.id===p.id);pagesDialog();await showPage();scheduleSync();});up.disabled=i===0||!sameSection(current.pages[i-1]);up.setAttribute('aria-label','Move page up');const down=button('↓',async()=>{current=await library.movePage(current.id,p.id,i+1);pageIndex=current.pages.findIndex(x=>x.id===p.id);pagesDialog();await showPage();scheduleSync();});down.disabled=i===current.pages.length-1||!sameSection(current.pages[i+1]);down.setAttribute('aria-label','Move page down');const del=button('×',()=>modal('Delete page?',el('p','This removes the page and its marks from the notebook.'),actions(button('Cancel',pagesDialog),button('Delete',async()=>{current=await library.deletePage(current.id,p.id);pageIndex=Math.min(pageIndex,current.pages.length-1);pagesDialog();await refreshLibrary();await showPage();scheduleSync();},'danger'))));del.disabled=current.pages.length<=1;del.setAttribute('aria-label','Delete page '+(i+1));row.append(up,down,del);}list.append(row);}modal('Pages',list);}
$('pages').onclick=pagesDialog;
$('pageLabel').onclick=()=>{if(!current||pendingOpen||!pencilReady)return;const n=input(String(pageIndex+1),'number');n.min='1';n.max=String(current.pages.length);modal('Go to page',field('Page number',n),actions(button('Cancel',close),button('Go',async()=>{const pg=Number(n.value);if(!Number.isInteger(pg)||pg<1||pg>current.pages.length)throw Error('Page number out of range.');pageIndex=pg-1;close();await showPage();},'primary')));n.select();};
$('findPdf').onclick=safe(async()=>{
 if(!pdf||current?.type!=='pdf')return;const target=pdf,d=current.id;const query=input('');query.placeholder='Search the PDF text';const results=el('div',undefined,{class:'page-list'}),state=el('p','Search text in this PDF. Scanned images may not contain selectable text.',{class:'muted'});let generation=0;
 const run=async()=>{const gen=++generation,q=query.value.trim().toLocaleLowerCase();results.replaceChildren();if(!q){state.textContent='Enter a search term.';return;}let found=0;
 for(let i=1;i<=target.numPages;i++){if(gen!==generation||current?.id!==d||!$('dialog').open)return;
 try{const page=await target.getPage(i),content=await page.getTextContent();const raw=content.items.map(x=>x.str||'').join(' ');const at=raw.toLocaleLowerCase().indexOf(q);if(at>=0){found++;const snippet=raw.slice(Math.max(0,at-55),Math.min(raw.length,at+q.length+75));results.append(button('Page '+i+' · '+snippet,async()=>{generation++;pageIndex=i-1;close();await showPage();},'search-result'));}}catch(e){if(gen!==generation||current?.id!==d)return;state.textContent='Could not read page '+i+'. Continuing…';}
 if(i%5===0||i===target.numPages)state.textContent='Searched '+i+' / '+target.numPages+' pages · '+found+' matching pages';
 if(found>=200){state.textContent='200 matching pages. Refine your search to narrow results.';break;}
 }if(found===0&&gen===generation)state.textContent='No matching searchable text found.';
 };
 modal('Find in PDF',field('Search term',query),actions(button('Search',run,'primary')),state,results);query.addEventListener('keydown',e=>{if(e.key==='Enter')safe(run)();});query.focus();
});
$('capturePdf').onclick=safe(async()=>{
 if(!canEditWorkspace()||!current||current.type!=='pdf'||!pdf)return;const source=current.title,sourcePage=pageIndex+1;
 const targets=docs.filter(d=>d.type==='notebook'&&!d.course);if(!targets.length){toast('Create a notebook first, then capture this PDF page.');return;}
 const dst=select(targets.map(d=>[d.id,d.title]));
 modal('Capture PDF page',el('p','Add a private image of this page, including your visible notes, to a new page in a notebook.'),field('Notebook',dst),actions(button('Cancel',close),button('Capture',async()=>{
 const c=document.createElement('canvas');c.width=paper.width;c.height=paper.height;const x=c.getContext('2d');x.drawImage(paper,0,0);x.drawImage($('objectCanvas'),0,0);x.drawImage(base,0,0);
 const blob=await new Promise(r=>c.toBlob(r,'image/png'));if(!blob)throw Error('Capture failed.');
 const dest=await library.get(dst.value);if(dest.course)throw Error('Choose a regular notebook for this capture, or insert the image in a course page.');current=await library.addPage(dest.id,'blank',dest.pages.at(-1)?.id);pageIndex=current.pages.length-1;close();await openDoc(dest.id,{keepPage:true});selectTool('objects');
 await objectEditor.insertImage(new File([blob],source+' - page '+sourcePage+'.png',{type:'image/png'}));toast('PDF page captured in your notebook.');
 },'primary')));
});
$('paperStyle').onclick=()=>{if(!canEditWorkspace()||pendingOpen||!pencilReady||current?.type!=='notebook')return;const list=el('div',undefined,{class:'paper-options'});for(const [id,label] of PAPER_STYLES){const b=button('',async()=>{current=await library.setPageTemplate(current.id,currentPage().id,id);close();await showPage();scheduleSync();},'paper-option');b.setAttribute('aria-pressed',String(currentPage().template===id));const c=el('canvas');c.width=110;c.height=130;drawPaper(c.getContext('2d'),110,130,id);b.append(c,el('span',label));list.append(b);}modal('Choose paper',list);};

$('exportPDF').onclick=safe(async()=>{if(!current||busy)return;busy=true;$('exportPDF').disabled=true;try{toast('Preparing PDF…');const snapshot=await library.get(current.id),pdfContext=currentPrivatePdf;if(isCoursePdf(snapshot))await privatePdfs.assertAccess(snapshot,null,pdfContext);const bytes=snapshot.type==='pdf'?await library.bytes(snapshot.id):null;const output=await exportAnnotated(snapshot,bytes,ink,(i,n)=>{if(i%10===0)toast('Exporting '+i+' of '+n+' pages…');},(d,o)=>sync.ensureAsset(d.id,o));if(isCoursePdf(snapshot)){await privatePdfs.assertAccess(snapshot,null,pdfContext);if(current?.id!==snapshot.id||currentPrivatePdf!==pdfContext)throw Error('Course PDF changed before export.');}const name=(pdfContext?.title||snapshot.title).replace(/[\\/:*?"<>|]/g,'_')+'-annotated.pdf';const file=new File([output],name,{type:'application/pdf'});if(native?.shareTransfer){const token=await writeTransfer(native,name,output);try{await native.shareTransfer({token,name});}finally{await native.releaseTransfer({token}).catch(()=>{});}}else if(native?.sharePdf&&output.length<=30*1024*1024){let bin='';for(let i=0;i<output.length;i+=32768)bin+=String.fromCharCode(...output.subarray(i,i+32768));await native.sharePdf({name,base64:btoa(bin)});}else if(navigator.canShare?.({files:[file]}))await navigator.share({files:[file],title:name});else{const u=URL.createObjectURL(file),a=el('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),60000);}toast('PDF exported. Original unchanged.');}finally{busy=false;$('exportPDF').disabled=false;}});
async function docActions(){
 if(pendingOpen||!current)return;
 const body=el('div');body.append(button('Study sources',study.showSources));if(canEditWorkspace())body.append(button('Organize · folder, tags and pin',study.showOrganize),button('Restore original handwriting',()=>{close();return restoreCleanup();}),button('Handwriting language…',()=>{close();cleanupLanguageDialog();}),button('Selected handwriting / manual text…',()=>{close();manualCleanup();}));else body.append(button('Membership',openMembership));body.append(el('p','Choose where this document is kept. The local copy remains available offline.',{class:'muted'}));
 if(isCoursePdf(current)){body.append(el('p','This PDF belongs to your private Learn course. It is already shared through your own Google Drive. Removing a course in Learn hides its materials; it does not delete notes used by another course.',{class:'muted'}));body.append(button('Remove this device’s cached PDF',async()=>{const id=current.id;await privatePdfs.assertAccess(current,null,currentPrivatePdf);await clearCourseView();await library.evictPdfBytes(id);await refreshLibrary();$('library').classList.add('open');toast('Local PDF cache removed. Your annotations and Drive original are unchanged.');}));modal('Document options',body);return;}
 const connections=await cloud.listConnections();
 for(const c of connections.filter(c=>!current.course||c.provider==='google'))body.append(button('Sync with '+providerName(c.provider),async()=>{current=await sync.bindDoc(current.id,c.provider);close();await refreshLibrary();scheduleSync(true);}));
 if(native?.pickFolder&&!current.course&&!embedded)body.append(button('Sync in a private Files folder…',()=>{
  modal('Private storage folder',el('p','Choose a folder that only you can access. Notebooks cannot verify sharing permissions of system folders. Never choose a shared folder for private annotations.'),
    actions(button('Cancel',docActions),button('Choose private folder',async()=>{const f=await native.pickFolder();await sync.bindNativeFolder(current.id,f,true);current=await library.get(current.id);close();await refreshLibrary();scheduleSync(true);},'primary')));
 }));
 body.append(button('Delete document',()=>{
  modal('Delete document?',el('p','This permanently removes the document from the library. For synced documents, the deletion is also synced. Original source PDFs remain unchanged; the private cloud history remains until you remove those archive files from your storage provider.'),
    actions(button('Cancel',docActions),button('Delete document',async()=>{await library.remove(current.id);current=null;await pdf?.destroy();pdf=null;$('editor').hidden=true;$('welcome').hidden=false;close();await refreshLibrary();$('library').classList.add('open');scheduleSync();},'danger')));
 }));
 modal('Document options',body);
}
$('docActions').onclick=safe(docActions);
function providerName(p){return p==='google'?'Google Drive':p==='onedrive'||p==='microsoft'?'OneDrive':p==='native'?'Selected folder':p;}
async function connectStorage(provider,mode){
 const finish=async()=>{await refreshLibrary();scheduleSync(true);await cloudDialog();};
 if(provider!=='google'){await cloud.connect(provider,mode);await finish();return;}
 try{await cloud.connect('google',mode,{allowCreate:false});await finish();}
 catch(e){if(!String(e?.message).startsWith('No private workspace is visible.'))throw e;
  modal('No existing private workspace found',el('p','If you already use Notebooks in Learn or on another device, reconnect using the same Google account and app registration. A second workspace would keep your notes separate.'),
   el('p','Create a private workspace only if this is your first setup. Your notes stay in your Google Drive.'),
   actions(button('Cancel',cloudDialog),button('Reconnect',()=>connectStorage('google',mode)),button('Create private workspace',async()=>{await cloud.connect('google',mode,{allowCreate:true});await finish();},'primary')));
 }
}
async function cloudDialog(){if(embedded){hostSend({type:'som-notebooks:connect'});return;}const panel=el('div');panel.append(el('p','Your work stays on your device and in storage you connect. No Notebooks server stores documents.',{class:'muted'}));const connections=await cloud.listConnections();for(const p of ['google','microsoft']){const row=el('div',undefined,{class:'storage-row'});row.append(el('strong',providerName(p)));const c=connections.find(c=>c.provider===p);if(c){row.append(el('p','Connected · '+(c.mode==='full'?'Whole-drive access':'Limited access'),{class:'muted'}),button('Browse and import',()=>browse(p)),button('Sync now',async()=>{await runSync(p);cloudDialog();}),button('Disconnect',async()=>{await cloud.disconnect(p);if(current?.course||isCoursePdf(current))await clearCourseView();await refreshLibrary();await cloudDialog();}));}else{row.append(el('p',p==='google'?'Limited access covers individual files opened or created with this app. It does not grant access to every file in a chosen folder.':'Limited access keeps files within this app’s own folder.',{class:'muted'}),button('Connect with limited access',async()=>{await connectStorage(p,'selected');}),button('Allow whole-drive access…',()=>modal('Whole-drive access',el('p','Allow '+providerName(p)+' to grant Notebooks access to your drive. Your documents never pass through a Notebooks server. You can disconnect any time.'),actions(button('Cancel',cloudDialog),button('Continue',async()=>{await connectStorage(p,'full');},'primary')))));}panel.append(row);}if(native?.pickFolder){const row=el('div',undefined,{class:'storage-row'});row.append(el('strong','Files / iCloud Drive'),el('p','Choose a folder through the system picker. The OS grants access only to the folder you choose.',{class:'muted'}),button('Choose folder',async()=>{const f=await native.pickFolder();await browseNative(f.token,f.name,'');}),button('Open private notebooks folder…',()=>modal('Open existing notebooks folder',el('p','Choose the private folder previously used by Notebooks. Its originals and annotations will sync into this device. Only use a folder you own and have not shared.'),actions(button('Cancel',cloudDialog),button('Choose folder',async()=>{const f=await native.pickFolder();await sync.syncNativeFolder(f,true);await refreshLibrary();close();toast('Private folder synced.');},'primary')))));panel.append(row);}modal('Storage connections',panel);}
$('cloudOpen').onclick=safe(cloudDialog);
async function browse(provider,folderId){const list=await cloud.listFiles(provider,folderId);const body=el('div',undefined,{class:'page-list'});for(const f of list){if(!f.isFolder&&!f.folder&&f.mimeType!=='application/vnd.google-apps.folder'&&!/\.pdf$/i.test(f.name))continue;const isDir=f.isFolder||f.folder||f.mimeType==='application/vnd.google-apps.folder';body.append(button((isDir?'▱ ':'PDF ')+f.name,async()=>{if(isDir)return browse(provider,f.id);if(!await checkNewWorkspace())return;const bytes=await cloud.download(provider,f.id);close();const d=await importBytes(f.name,bytes,{source:{provider,id:f.id}});current=await sync.bindDoc(d.id,provider);scheduleSync(true);}));}if(!list.length)body.append(el('p','No files in this folder.',{class:'muted'}));body.append(button('Back to storage',cloudDialog));modal(providerName(provider),body);}
async function browseNative(token,name,path){const {files}=await native.listFolder({token,path});const body=el('div',undefined,{class:'page-list'});for(const f of files){if(!f.isFolder&&!/\.pdf$/i.test(f.name))continue;body.append(button((f.isFolder?'▱ ':'PDF ')+f.name,async()=>{if(f.isFolder)return browseNative(token,name,f.path);if(!await checkNewWorkspace())return;const bytes=native?.openFolderFile?await readTransfer(native,await native.openFolderFile({token,path:f.path}),MAX_PDF_BYTES):await readTransfer(native,await native.readFolder({token,path:f.path}),MAX_PDF_BYTES);close();await importBytes(f.name,bytes); }));}if(!body.childElementCount)body.append(el('p','No PDFs in this folder.'));body.append(button('Back to storage',cloudDialog));modal(name,body);}
$('privacyOpen').onclick=()=>modal('Privacy & storage',el('p','Notebooks stores your documents and ink locally for offline use. When you connect a storage provider, copies and annotation operations are synced to a private app location in your own account. Imported originals are never edited. Cloud providers handle account authorization and their own privacy terms.'),el('p','Disconnecting stops future access. Export your work before removing local copies. Public PDF addresses are fetched directly from their source. No notebook content is sent to a Notebooks server. Optional Society of Mind account and membership use a separate identity service. Delete your account from Account settings; private provider files remain yours.'),actions(button('Done',close,'primary')));
async function reconcileDriveView(){
 const doc=current;if(!doc||(!embedded&&!doc.course&&!isCoursePdf(doc)))return true;
 try{const updated=await library.get(doc.id);if(!updated||updated.deleted){if(current?.id===doc.id){await clearCourseView();toast('This notebook was deleted on another device.');hostSend({type:'som-notebooks:error',message:'This notebook was deleted on another device.'});}return false;}
  if(isCoursePdf(updated))await privatePdfs.assertAccess(updated,null,currentPrivatePdf);else await (embedded?courses.assertDriveNotebook(updated):courses.assertAccess(updated));return true;
 }catch{if(current?.id===doc.id){await clearCourseView();const message=isCoursePdf(doc)?'Course PDF removed or unavailable. Your private annotations have not been deleted.':'Reconnect the notebook’s original private Drive account.';toast(message);hostSend({type:'som-notebooks:error',message});}return false;}
}
function viewRefreshBlocked(){return Boolean(!current||pendingOpen||!pencilReady||drawing||activePointer!==null||objectEditor.drag||pinch||inputFinishing);}
function replayDeferredView(){if(resizePending&&pencilReady&&!pendingOpen)schedulePageResize();if(syncViewPending&&!syncViewRefreshing&&!viewRefreshBlocked())void safe(refreshCurrentFromSync)();}
async function refreshCurrentFromSync({asset=false}={}){
 syncViewEpoch++;if(!current){syncViewPending=false;syncAssetRefreshKeys.clear();return;}
 if(asset&&currentPage())syncAssetRefreshKeys.add(viewKey(current.id,currentPage().id));
 if(syncViewRefreshing||viewRefreshBlocked()){syncViewPending=true;return;}
 syncViewRefreshing=true;syncViewPending=false;
 try{
  const id=current.id,page=currentPage()?.id,version=renderVersion,previous=current;
  const owns=()=>current===previous&&current?.id===id&&currentPage()?.id===page&&renderVersion===version&&!viewRefreshBlocked();
  const defer=()=>{if(current?.id===id)syncViewPending=true;};
  const updated=await library.get(id);
  if(!owns()){defer();return;}
  if(!updated||updated.deleted){await clearCourseView();await refreshLibrary();return;}
  if(isCoursePdf(updated)||updated.course||embedded){
   try{if(isCoursePdf(updated))await privatePdfs.assertAccess(updated,null,currentPrivatePdf);else if(updated.course)await courses.assertAccess(updated);else await courses.assertDriveNotebook(updated);}
   catch{if(owns()){await clearCourseView();await refreshLibrary();}else defer();return;}
   if(!owns()){defer();return;}
  }
  const nextIndex=Math.max(0,updated.pages.findIndex(p=>p.id===page)),nextPage=updated.pages[nextIndex];
  let redraw=nextPage?.id!==page||pageVisual(previous,page)!==pageVisual(updated,page)||syncAssetRefreshKeys.has(viewKey(id,page));
  if(!redraw){
   // Remote metadata may only rename the notebook, reorder other pages or
   // update study references. A repeated packed ink archive can also add no
   // visible operations. Compare exact immutable stroke identity without
   // disabling input; recheck ownership after the asynchronous read.
   const raw=await ink.getPage(inkDocumentId(updated),page);if(!owns()){defer();return;}
   redraw=!sameRenderedInk(updated,nextPage,raw);
  }
  if(!redraw){
   // A sync may have partially succeeded before a later error. If a missing
   // image has actually arrived, repaint; never blank a page for an outage.
   for(const object of (updated.objects||[]).filter(o=>o.pageId===page&&o.kind==='image'&&!objectEditor.images.has(o.assetHash))){
    const cached=await library.asset(id,object.assetHash);if(!owns()){defer();return;}if(cached){redraw=true;break;}
   }
  }
  if(!owns()){defer();return;}
  current=updated;pageIndex=nextIndex;
  if(redraw)await showPage();
  else updateHead();
 }finally{syncViewRefreshing=false;if(syncViewPending&&!viewRefreshBlocked())queueMicrotask(replayDeferredView);}
}
async function runSync(provider){
 if(!navigator.onLine)return;$('networkState').textContent='Syncing…';
 try{const result=await sync.sync(provider);await reconcileDriveView();await refreshLibrary();const impact=syncViewImpact(result);if(impact.refresh)await refreshCurrentFromSync(impact);$('networkState').textContent=result?.coursePdfIssues?'Some PDFs unavailable':'Synced';if(result?.coursePdfIssues)toast('Some private course PDFs are missing or changed in Drive. Their annotations are preserved.');return !result?.coursePdfIssues;}
 catch(e){try{await reconcileDriveView();await refreshLibrary();if(current)await refreshCurrentFromSync();}catch(refreshError){report(refreshError);}$('networkState').textContent='Sync pending';throw e;}
}
function scheduleSync(immediate=false){clearTimeout(syncTimer);syncTimer=setTimeout(async()=>{if(!navigator.onLine||drawing||objectEditor.drag||pinch)return;try{
 const results=await sync.syncAll();const access=await reconcileDriveView();if(!results.length){if(!access||privateCourses.length)await refreshLibrary();$('networkState').textContent='Local';return;}
 const failed=results.some(r=>r.status==='rejected');
 if(failed){$('networkState').textContent='Sync pending';toast('Some storage changes remain pending. Open Storage to retry.');}
 else $('networkState').textContent=results.some(r=>r.result?.coursePdfIssues)?'Some PDFs unavailable':'Synced';
 // Current local writes already rendered when they committed. Upload-only
 // sync needs no new view authority. Incoming changes in other documents or
 // pages likewise must not suspend the user's active page.
 if(!access||failed||results.some(r=>r.result?.downloaded||r.result?.uploaded||r.result?.courseCatalogChanged||r.result?.coursePdfIssues))await refreshLibrary();
 const impacts=results.map(r=>syncViewImpact(r.result));if(current&&(failed||impacts.some(x=>x.refresh)))await refreshCurrentFromSync({asset:impacts.some(x=>x.asset)});
 }catch(e){try{await reconcileDriveView();await refreshLibrary();if(current)await refreshCurrentFromSync();}catch(refreshError){report(refreshError);}report(e);$('networkState').textContent='Sync pending';}},immediate?5:1800);}
window.addEventListener('online',()=>{scheduleSync(true);membershipForeground();});window.addEventListener('offline',()=>{$('networkState').textContent='Offline';});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){scheduleSync();membershipForeground();}});setInterval(()=>{if(document.visibilityState==='visible'&&!drawing&&!objectEditor.drag)scheduleSync(true);},60000);
async function clearCourseView(){renderedRawInk=null;syncAssetRefreshKeys.clear();pendingOpen=null;resizePending=false;readyGeometry=null;syncViewPending=false;syncViewEpoch++;clearTimeout(resizing);abortCleanup();pencilAdapter?.cancel();setPageReady(false);++libraryGeneration;++renderVersion;renderTask?.cancel();drawing=null;selectedInk=[];inkMove=null;current=null;currentPrivatePdf=null;editorWriteSession=null;if(embedded)hostWritable=false;const oldPdf=pdf;pdf=null;if(oldPdf)void oldPdf.destroy().catch(()=>{});strokes=[];objectEditor.version++;objectEditor.objects=[];objectEditor.docId=null;objectEditor.pageId=null;objectEditor.drag=null;objectEditor.clearSelection();objectEditor.cancelRecording();objectEditor.closePlayer();if(objectEditor.dialog.open)objectEditor.dialog.close();for(const image of objectEditor.images.values())image.close?.();objectEditor.images.clear();activePointer=null;touches.clear();pinch=null;panStart=null;for(const c of [paper,$('objectCanvas'),base,canvas])c.width=c.width;
 $('editor').hidden=true;$('welcome').hidden=false;$('docName').textContent='';$('docSub').textContent='';$('courseContext').replaceChildren();$('courseContext').hidden=true;close();}
let routeGeneration=0,routeQueue=Promise.resolve();
async function openCourseContext(context,readOnly=false){
 const generation=++routeGeneration;
 routeQueue=routeQueue.catch(()=>{}).then(async()=>{
  if(generation!==routeGeneration)return;
  try{if(drawing||objectEditor.drag||objectEditor.dialog.open||$('dialog').open){throw Error('Finish the current stroke or note edit before switching lessons.');}hostWritable=!readOnly;const result=await courses.open(context,{readOnly});if(generation!==routeGeneration)return;
   const target=result.document.pages.findIndex(p=>p.id===result.pageId);pageIndex=target;zoom=1;const opened=await openDoc(result.document.id,{keepPage:true});
   if(generation!==routeGeneration||!opened)return;
   hostSend({type:'som-notebooks:opened',courseId:context.courseId,dayId:context.dayId,topicId:context.topicId,docId:result.document.id,pageId:result.pageId});
   scheduleSync(true);
  }catch(e){if(generation!==routeGeneration)return;hostSend({type:'som-notebooks:error',message:e.message});report(e);}
 });return routeQueue;
}
async function openPrivatePdf(context,readOnly=false){
 const requestId=typeof context?.requestId==='string'&&/^[-\w]{1,128}$/.test(context.requestId)?context.requestId:undefined;
 const generation=++routeGeneration;
 routeQueue=routeQueue.catch(()=>{}).then(async()=>{
  if(generation!==routeGeneration)return;
  try{
   if(drawing||objectEditor.drag||objectEditor.dialog.open||$('dialog').open)throw Error('Finish the current stroke or note edit before switching documents.');
   if(embedded)hostWritable=!readOnly;const result=await privatePdfs.open(context);if(generation!==routeGeneration)return;
   const opened=await openDoc(result.document.id,{privatePdf:result});if(generation!==routeGeneration||!opened)return;
   hostSend({type:'som-notebooks:pdf-opened',requestId,courseHash:result.course.courseHash,assetId:result.asset.id,docId:result.document.id,page:pageIndex+1});scheduleSync(true);
  }catch(error){if(generation===routeGeneration){report(error);hostSend({type:'som-notebooks:error',requestId,message:error.message});}}
 });return routeQueue;
}
if(embedded){
 document.body.classList.add('embedded-notebooks');$('membershipOpen').hidden=true;$('newNotebook').hidden=false;$('importPdf').hidden=true;$('importUrl').hidden=true;$('updatesOpen').hidden=true;$('accountOpen').hidden=true;$('welcomeCreate').textContent='New Drive notebook';$('welcomeCreate').onclick=safe(newNotebook);
 window.addEventListener('message',event=>{if(event.origin!==location.origin||event.source!==window.parent||!event.data||typeof event.data!=='object')return;
 if(event.data.type==='som-notebooks:open')openCourseContext(event.data.context,event.data.readOnly===true);
 else if(event.data.type==='som-notebooks:open-pdf')openPrivatePdf(event.data.context,event.data.readOnly===true);
 else if(event.data.type==='som-notebooks:reference'){const doc=current,page=currentPage(),context=event.data.context,generation=routeGeneration;void(async()=>{try{if(!canEditWorkspace())throw Error('This document is open in read-only mode.');if(!doc||!page)throw Error('Open a notebook page before adding a source.');const updated=await courses.addReference(doc.id,page.id,context,{explicit:true});if(generation!==routeGeneration)return;if(current?.id===doc.id){current=updated;updateHead();}scheduleSync();hostSend({type:'som-notebooks:referenced',docId:doc.id,pageId:page.id});}catch(e){if(generation===routeGeneration){report(e);hostSend({type:'som-notebooks:error',message:e.message});}}})();}
 else if(event.data.type==='som-notebooks:clear'){++routeGeneration;docs=[];privateCourses=[];renderLibrary();clearCourseView().catch(report);}
 });
 await refreshLibrary();hostSend({type:'som-notebooks:ready'});
}else{
 $('membershipOpen')?.addEventListener('click',openMembership);
 window.addEventListener('som-account-change',async()=>{membershipIdentity=null;await membershipForeground();if(current&&!drawing&&!objectEditor.drag){updateHead();updateReadOnly();}});
 if(membership.requiresVerification())await refreshMembershipIdentity();void membershipForeground();
 await refreshLibrary();if(docs.length){const last=await library.cacheState('resume:library');await openDoc(docs.find(d=>d.id===last)?.id||docs[0].id);}scheduleSync();}
await installIncomingShares({native,dialog:$('dialog'),modal,close,report,getCurrent:()=>current,onText:study.showAdd,onPdf:async r=>importBytes(r.name,await readTransfer(native,r)),onImage:async r=>{if(!canEditWorkspace())throw Error('Membership is required for new image edits.');const file=new File([await readTransfer(native,r,20*1024*1024)],r.name,{type:r.mimeType});selectTool('objects');await objectEditor.insertImage(file);}});
