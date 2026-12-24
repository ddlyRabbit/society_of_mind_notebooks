import './native-device.js';
import {createUpdatesUI} from './updates.js';
import {Library,fetchPdfUrl,readTransfer,writeTransfer,MAX_PDF_BYTES,publicPdfTitle} from './library.js';
import {InkStore,renderInk,INK_TOOLS} from './ink.js';
import {erasePath,selectLasso,selectionBounds,transformSelection,shapePoints} from './ink-tools.js';
import {createStudyUI,matchesStudy,sortStudy,sharedText,installIncomingShares} from './study.js';
import {ObjectEditor,prepareImage} from './objects.js';
import {recognitionStatus,installRecognitionModel,recognizeHandwriting,ensureHandwritingFont,prepareRecognition} from './handwriting.js';
import {buildPageCleanup,projectPageCleanup,planTextRegions} from './page-cleanup.js';
import {installPencilAdapter} from './native-pencil-adapter.js';
import * as standaloneCloud from './cloud.js';
import {CourseNotebooks,pagesFor} from './course-notebooks.js';
const embedded=window.parent!==window&&new URLSearchParams(location.search).get('embed')==='1';
const cloud=embedded?(await import('./host-cloud.js')).studyDriveAdapter:standaloneCloud;
const hostSend=message=>{if(embedded)window.parent.postMessage(message,location.origin);};

import {SyncEngine,inkDocumentId} from './sync.js';
import {loadPdf,drawPaper,NOTE_SIZE,exportAnnotated} from './reader.js';
import {pageGeometry,PAPER_SIZES,cleanPaper,withoutBackground} from './paper.js';
import {ContinuousPages,renderPagePreview} from './continuous-pages.js';
const $=id=>document.getElementById(id);
const native=window.Capacitor?.Plugins?.WorkspaceNative;
const library=new Library();await library.open();const ink=await InkStore.open();const sync=new SyncEngine(library,ink,{cloudAdapter:cloud});const courses=new CourseNotebooks({library,ink,cloudAdapter:cloud,sync});sync.onDiscovery=async()=>{await reconcileDriveView();await refreshLibrary();};
let selectedInk=[],inkMove=null,stylusOnly=false,pencilAdapter=null,pencilReady=false,cleanupTask=null,pendingOpen=null,readyGeometry=null,resizePending=false,resizeEpoch=0,inputFinishing=0,syncViewPending=false,syncViewRefreshing=false,syncViewEpoch=0,renderedRawInk=null;const syncAssetRefreshKeys=new Set();
function setPageReady(ready,message='Loading page…',rendering=!ready){pencilReady=ready;const frame=$('pageFrame'),area=$('pageArea'),loading=$('pageLoading');frame.dataset.pageReady=String(ready);area.setAttribute('aria-busy',String(rendering));$('inkCanvas').setAttribute('aria-disabled',String(!ready));loading.textContent=message;loading.hidden=ready;pencilAdapter?.refresh();}
let libraryGeneration=0,docs=[],current=null,pageIndex=0,strokes=[],pdf=null,renderTask=null,renderVersion=0,tool='pen',drawing=null,busy=false,zoom=1,toastTimeout,syncTimer,fitSize={w:0,h:0};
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
let thumbnailSession=null;
function disposeThumbnails(){thumbnailSession?.();thumbnailSession=null;}
function modal(title,...nodes){disposeThumbnails();pencilAdapter?.cancel();$('dialogTitle').textContent=title;$('dialogBody').replaceChildren(...nodes);if(!$('dialog').open)$('dialog').showModal();pencilAdapter?.refresh();return $('dialogBody');}
function close(){disposeThumbnails();if($('dialog').open)$('dialog').close();pencilAdapter?.refresh();}
$('dialogClose').onclick=close;
function actions(...buttons){const d=el('div',undefined,{class:'form-actions'});d.append(...buttons);return d;}
const updatesUI=createUpdatesUI({modal,actions,button,el,close,entry:$('updatesOpen'),dialog:$('dialog'),report});
$('updatesOpen').onclick=updatesUI.open;
updatesUI.startForegroundChecks();
function currentPage(){return current?.pages?.[pageIndex];}
const viewKey=(docId,pageId)=>JSON.stringify([docId,pageId]);
function rememberRenderedInk(doc,page,raw){renderedRawInk={key:viewKey(doc.id,page.id),ids:raw.map(stroke=>stroke.id)};}
function sameRenderedInk(doc,page,raw){return renderedRawInk?.key===viewKey(doc.id,page.id)&&renderedRawInk.ids.length===raw.length&&raw.every((stroke,i)=>stroke.id===renderedRawInk.ids[i]);}
function pageVisual(doc,pageId){const page=doc.pages.find(p=>p.id===pageId);return JSON.stringify([doc.type,doc.contentHash,page?.id,page?.template,page?.paper,(doc.objects||[]).filter(o=>o.pageId===pageId)]);}
function syncViewImpact(result){
 if(!current||!currentPage()||!result?.downloaded)return {refresh:false,asset:false};
 const changes=result.changes;if(!changes||!Array.isArray(changes.documents)||!Array.isArray(changes.inkPages)||!Array.isArray(changes.assetPages))return {refresh:true,asset:false};
 const id=current.id,page=currentPage().id;continuous.invalidate(changes.inkPages.concat(changes.assetPages).filter(x=>x.docId===id).map(x=>x.pageId));const matches=x=>x.docId===id&&String(x.pageId)===String(page),asset=changes.assetPages.some(matches);
 return {refresh:asset||changes.documents.includes(id)||changes.inkPages.some(matches),asset};
}
const objectEditor=new ObjectEditor({library,canvas:$('objectCanvas'),getDoc:()=>current,getPage:currentPage,readAsset:(doc,o)=>sync.ensureAsset(doc.id,o),onChange:async d=>{if(current?.id===d.id){current=d;await showPage();}await refreshLibrary();scheduleSync();},report,toast});
const continuous=new ContinuousPages({area:$('pageArea'),frame:$('pageFrame'),onSelect:id=>jumpToPageId(id),canSelect:()=>!viewRefreshBlocked()&&!busy&&!$('dialog').open&&!objectEditor.dialog.open,hasActiveInput:()=>Boolean(drawing||activePointer!==null||inputFinishing||objectEditor.drag||pinch),readInk:(doc,page)=>ink.getPage(inkDocumentId(doc),page.id),readAsset:(doc,o)=>library.asset(doc.id,o.assetHash),report});
const study=createStudyUI({library,modal,close,report,getCurrent:()=>current,getPage:currentPage,onChange:async d=>{if(current?.id===d.id){current=d;updateHead();}await refreshLibrary();scheduleSync();},onJump:async i=>jumpToPageId(current?.pages[i]?.id),onInsertText:async text=>objectEditor.addText(text)});
$('studyOpen').onclick=study.showSources;
const manualCleanup=safe(async()=>{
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
 if(!currentPage()||busy)return;const doc=current,page=currentPage(),raw=await ink.getPage(inkDocumentId(doc),page.id),objects=(doc.objects||[]).filter(o=>o.pageId===page.id),projection=projectPageCleanup(objects,raw);
 const targets=objects.filter(o=>o.cleanup&&!projection.fallback.has(o.id));if(!targets.length){toast('No cleaned handwriting on this page.');return;}
 const updated=await library.removeCleanupObjects(doc.id,page.id,targets.map(o=>o.id));for(const target of targets)objectEditor.history.record(doc.id,page.id,target,null);objectEditor.clearSelection();
 if(current?.id===doc.id&&currentPage()?.id===page.id){current=updated;await showPage();selectTool('objects');toast('Original handwriting restored.');}await refreshLibrary();scheduleSync();
}
function abortCleanup(){cleanupTask?.controller.abort();}
async function autoCleanup(){
 if(!pencilReady||!currentPage()||busy)return;
 const doc=current,page=currentPage(),d=doc.id,pg=page.id,language=cleanupLanguage;
 const check=()=>current?.id===d&&currentPage()?.id===pg;
 let geometry=pageGeometry(page);
 if(doc.type==='pdf'){if(!pdf){toast('Wait for the PDF page to load.');return;}const pdfPage=await pdf.getPage(pageIndex+1);if(!check())return;geometry=pdfPage.getViewport({scale:1});}
 if(!strokes.length){toast('No visible handwriting on this page.');return;}
 if(!planTextRegions(strokes,{objects:(doc.objects||[]).filter(o=>o.pageId===pg&&!o.paperBackground)}).length){toast('No confidently recognized text lines. Original handwriting unchanged.');return;}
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
  const options={objects:objects.filter(o=>!o.paperBackground),pageWidth:geometry.width,pageHeight:geometry.height,language,check:live,onProgress:(n,total)=>toast('Cleaning handwriting ('+n+'/'+total+')…')};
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
 finally{session?.stop();if(cleanupTask===task)cleanupTask=null;busy=false;$('cleanInk').disabled=false;pencilAdapter?.refresh();}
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
 const toolsList=el('div',undefined,{class:'page-list'});const jump=(label,id)=>{if(!$(id).hidden)toolsList.append(button(label,()=>{close();$(id).click();}));};
 const penSelector=select([...$('penKind').options].map(o=>[o.value,o.text]));penSelector.value=$('penKind').value;penSelector.onchange=()=>{$('penKind').value=penSelector.value;selectTool(penSelector.value);close();};
 const size=input(width.value,'range');size.min=width.min;size.max=width.max;size.oninput=()=>width.value=size.value;
 toolsList.append(field('Pen type',penSelector),field('Stroke size',size),button('Precision eraser',()=>{$('eraseKind').value='partial-eraser';close();selectTool('partial-eraser');}),button('Stroke eraser',()=>{$('eraseKind').value='eraser';close();selectTool('eraser');}));
 for(const [id,name] of [['line','Straight line'],['rectangle','Rectangle'],['ellipse','Ellipse'],['arrow','Arrow']])toolsList.append(button(name,()=>{close();$('shapeKind').value=id;selectTool(id);}));
 jump('Lasso ink','lasso');jump('Move or edit objects','selectObjects');jump('Study sources','studyOpen');jump('Clean up handwriting','cleanInk');toolsList.append(button('Restore original handwriting',()=>{close();return restoreCleanup();}),button('Handwriting language…',()=>{close();cleanupLanguageDialog();}),button('Selected handwriting / manual text…',()=>{close();manualCleanup();}));jump('Record voice note','recordAudio');jump('Find in PDF','findPdf');jump('Capture PDF page','capturePdf');jump('Toggle stylus-only input','touchMode');toolsList.append(button('Zoom / fit page',()=>{close();zoomDialog();}),button(continuous.enabled?'Single page view':'Continuous pages',()=>{close();return toggleContinuous();}),button(writingMode?'Exit writing window':'Writing window',()=>{close();return toggleWritingWindow();}));
 modal('All page tools',toolsList,actions(button('Done',close,'primary')));
};

async function refreshLibrary(){const generation=++libraryGeneration,all=await library.list(),allowed=new Set((await (embedded?courses.listDrive():courses.list())).map(d=>d.id));if(generation!==libraryGeneration)return;docs=all.filter(d=>embedded?allowed.has(d.id):d.course?allowed.has(d.id):true);docs.sort(sortStudy);const filter=$('folderFilter'),old=filter.value;filter.replaceChildren(new Option('All notebooks and PDFs',''),new Option('Pinned','@pinned'),...Array.from(new Set(docs.map(d=>d.study?.folder).filter(Boolean))).sort().map(f=>new Option(f,'folder:'+f)));if(Array.from(filter.options).some(o=>o.value===old))filter.value=old;renderLibrary();document.body.classList.toggle('library-empty',docs.length===0&&!current);}
function renderLibrary(){const q=$('search').value.trim().toLowerCase();const list=$('documents');list.replaceChildren();for(const doc of docs.filter(d=>matchesStudy(d,q)&&(!$('folderFilter').value||($('folderFilter').value==='@pinned'?d.study?.pinned:('folder:'+d.study?.folder)===$('folderFilter').value)))){const b=el('button',undefined,{class:'document','aria-current':String(current?.id===doc.id)});const glyph=el('span',undefined,{class:'doc-icon'});glyph.append(icon(doc.type==='pdf'?'pdf':'notebook'));const info=el('div',undefined,{class:'document-info'});info.append(el('strong',(doc.study?.pinned?'★ ':'')+doc.title),el('small',(doc.type==='pdf'?'PDF · '+(doc.pages?.length||'…')+' pages':'Notebook · '+doc.pages.length+' pages')+(doc.study?.folder?' · '+doc.study.folder:'')));if(doc.study?.tags?.length)info.append(el('small',doc.study.tags.join(' · '),{class:'doc-tags'}));b.append(glyph,info);b.onclick=safe(()=>openDoc(doc.id));list.append(b);}if(!list.childElementCount)list.append(el('p',q?'No matching documents.':'No documents yet.',{class:'muted'}));}
$('search').oninput=renderLibrary;$('folderFilter').onchange=renderLibrary;
$('libraryToggle').onclick=()=> $('library').classList.toggle('open');$('closeLibrary').onclick=()=> $('library').classList.remove('open');$('back').onclick=()=> $('library').classList.add('open');
async function openDoc(id,{keepPage=false}={}){const previous=current,wasReady=pencilReady,authority={id};pendingOpen=authority;continuous.clear();exitWritingWindow(false);if(cleanupTask&&cleanupTask.docId!==id)abortCleanup();pencilAdapter?.cancel();setPageReady(false);const version=++renderVersion;try{const d=await library.get(id);if(version!==renderVersion)return;if(!d||d.deleted)throw Error('Document no longer exists.');if(d.course)await courses.assertAccess(d);else if(embedded)await courses.assertDriveNotebook(d);if(version!==renderVersion)return;if(!keepPage){const saved=await library.cacheState('resume:'+id);if(version!==renderVersion)return;pageIndex=Math.max(0,d.pages.findIndex(p=>p.id===saved?.pageId));zoom=Number.isFinite(saved?.zoom)?Math.max(1,Math.min(4,saved.zoom)):1;continuous.setEnabled(saved?.viewMode==='continuous');}current=d;const oldPdf=pdf;pdf=null;if(oldPdf)await oldPdf.destroy().catch(()=>{});if(d.type==='pdf'){const bytes=(await library.bytes(id))||await sync.ensurePdf(id);if(version!==renderVersion)return;const loaded=await loadPdf(bytes);if(version!==renderVersion){await loaded.destroy();return;}pdf=loaded;if(d.pages.length!==pdf.numPages){current=await library.update(id,{pages:Array.from({length:pdf.numPages},(_,i)=>({id:'pdf-'+(i+1),template:null}))});}}pageIndex=Math.max(0,Math.min(pageIndex,current.pages.length-1));$('editor').hidden=false;$('welcome').hidden=true;document.body.classList.remove('library-empty');$('library').classList.remove('open');updateHead();await refreshLibrary();if(version!==renderVersion||pendingOpen!==authority)return;const selected=currentPage()?.id,syncEpoch=syncViewEpoch,latest=await library.get(id);if(version!==renderVersion||pendingOpen!==authority)return;if(!latest||latest.deleted){await clearCourseView();throw Error('Document no longer exists.');}if(latest.course||embedded){try{if(latest.course)await courses.assertAccess(latest);else await courses.assertDriveNotebook(latest);}catch(error){if(version===renderVersion&&pendingOpen===authority)await clearCourseView();throw error;}if(version!==renderVersion||pendingOpen!==authority)return;}current=latest;pageIndex=Math.max(0,current.pages.findIndex(p=>p.id===selected));if(syncViewEpoch===syncEpoch)syncViewPending=false;await showPage(authority);return Boolean(pencilReady&&pendingOpen===authority&&current?.id===id);}catch(error){if(version===renderVersion&&pendingOpen===authority){if(current===previous&&wasReady)setPageReady(true);else setPageReady(false,'Unable to load this page. Open it again to retry.',false);}throw error;}finally{if(pendingOpen===authority){pendingOpen=null;replayDeferredView();}}}
function updateHead(){if(!current)return;
 const context=currentPage()?.context;
 $('courseContext').hidden=!context;$('courseContext').replaceChildren();
 if(context){const title=el('strong',context.dayTitle+(context.topicTitle?' · '+context.topicTitle:''));$('courseContext').append(title);
 if(context.sourceUrl){const link=el('a','Course source ↗',{href:context.sourceUrl,target:'_blank',rel:'noopener noreferrer'});$('courseContext').append(link);}
 if(context.conceptIds?.length)$('courseContext').append(el('span','Concepts: '+context.conceptIds.join(' · '),{class:'muted small'}));}
$('docName').textContent=current.title;$('docSub').textContent=(current.type==='pdf'?'PDF · original unchanged':'Notebook')+(current.provider?' · '+providerName(current.provider):'');$('addPage').hidden=current.type==='pdf';$('paperStyle').hidden=current.type==='pdf';$('capturePdf').hidden=current.type!=='pdf';$('findPdf').hidden=current.type!=='pdf';$('pageLabel').textContent=current.pages.length?(pageIndex+1)+' / '+current.pages.length:'No pages';$('prev').disabled=pageIndex===0;$('next').disabled=pageIndex>=current.pages.length-1;renderLibrary();}
function pageDimensions(w,h){if(continuous.enabled)return continuous.fit(w,h,zoom);const area=$('pageArea'),aw=Math.max(100,area.clientWidth-30),ah=Math.max(100,area.clientHeight-30),scale=(writingMode?aw/w:Math.min(aw/w,ah/h))*zoom;return {w:w*scale,h:h*scale};}
async function showPage(authority=null){if((pendingOpen&&authority!==pendingOpen)||(authority&&authority!==pendingOpen))return;if(cleanupTask&&(cleanupTask.docId!==current?.id||cleanupTask.pageId!==currentPage()?.id))abortCleanup();pencilAdapter?.cancel();setPageReady(false);if(!current)return;const version=++renderVersion;try{renderTask?.cancel();renderTask=null;drawing=null;selectedInk=[];inkMove=null;updateHead();const doc=current,pg=currentPage(),ownsRender=()=>version===renderVersion&&current?.id===doc.id&&currentPage()?.id===pg?.id&&(!pendingOpen||authority===pendingOpen);if(!pg){$('pageFrame').style.width='0px';$('pageFrame').style.height='0px';return;}continuous.prepare(doc,pageIndex,pdf,zoom);let pdfPage,dim=pageGeometry(pg);if(doc.type==='pdf'){if(!pdf)return;pdfPage=await pdf.getPage(pageIndex+1);dim=pdfPage.getViewport({scale:1});}if(!ownsRender())return;continuous.setDimensions(pg.id,{width:dim.width,height:dim.height});fitSize=pageDimensions(dim.width,dim.height);const dpr=Math.min(window.devicePixelRatio||1,2.5),r=Math.min(dpr,3200/Math.max(fitSize.w,fitSize.h));const w=Math.max(1,Math.round(fitSize.w*r)),h=Math.max(1,Math.round(fitSize.h*r));if(!continuous.enabled){$('pageFrame').style.margin=zoom>1?'0 auto':'0';$('pageArea').style.justifyContent=zoom>1?'flex-start':'center';}$('pageFrame').style.width=fitSize.w+'px';$('pageFrame').style.height=fitSize.h+'px';for(const c of [paper,$('objectCanvas'),base,canvas]){c.width=w;c.height=h;}if(pdfPage){const vp=pdfPage.getViewport({scale:w/dim.width});const task=pdfPage.render({canvasContext:paper.getContext('2d'),viewport:vp});renderTask=task;try{await task.promise;}catch(e){if(e?.name!=='RenderingCancelledException')throw e;return;}}else drawPaper(paper.getContext('2d'),w,h,pg.template,pg.paper);if(!ownsRender())return;const rawStrokes=await ink.getPage(inkDocumentId(doc),pg.id);if(!ownsRender())return;await objectEditor.show(doc,pg,rawStrokes);if(!ownsRender())return;if(syncViewPending){const epoch=syncViewEpoch,latest=await library.get(doc.id);if(!ownsRender())return;if(!latest||latest.deleted){await clearCourseView();await refreshLibrary();return;}current=latest;pageIndex=Math.max(0,current.pages.findIndex(p=>p.id===pg.id));if(epoch===syncViewEpoch)syncViewPending=false;return showPage(authority);}let newestFit=pageDimensions(dim.width,dim.height);if(Math.abs(newestFit.w-fitSize.w)>=.5||Math.abs(newestFit.h-fitSize.h)>=.5){if(!await waitForResizeQuiet(ownsRender))return;newestFit=pageDimensions(dim.width,dim.height);if(Math.abs(newestFit.w-fitSize.w)>=.5||Math.abs(newestFit.h-fitSize.h)>=.5){resizePending=false;return showPage(authority);}}strokes=objectEditor.cleanupProjection.visible;rememberRenderedInk(doc,pg,rawStrokes);syncAssetRefreshKeys.clear();paint();readyGeometry={docId:doc.id,pageId:pg.id,width:dim.width,height:dim.height};setPageReady(true);if(!pendingOpen)replayDeferredView();library.setCacheState('resume:'+doc.id,{pageId:pg.id,zoom:writingMode?writingMode.oldZoom:zoom,viewMode:continuous.enabled||writingMode?.wasContinuous?'continuous':'single'}).catch(report);library.setCacheState('resume:library',doc.id).catch(report);}catch(error){if(version===renderVersion)setPageReady(false,'Unable to load this page. Open it again to retry.',false);throw error;}}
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
 if(!selectedInk.length)return;
 const amount=input('100','number');amount.min='10';amount.max='400';
 const apply=async changes=>{await ink.replaceStrokes(inkDocumentId(current),currentPage().id,changes);selectedInk=[];close();await reloadInk();};
 modal('Selected handwriting',el('p',selectedInk.length+' strokes selected. Drag inside the selection to move it, or resize here.'),field('Scale (%)',amount),actions(button('Cancel',close),button('Delete',()=>apply(selectedInk.map(id=>({id,fragments:[]}))),'danger'),button('Resize',()=>{const v=Number(amount.value);if(v<10||v>400)throw Error('Enter 10–400 percent.');return apply(transformSelection(strokes,selectedInk,{scale:v/100}));},'primary')));
}
let activePointer=null;let penPresent=false,panStart=null,temporaryEraser=null,priorTool='pen';const touches=new Map();let pinch=null;
function beginPointer(e){
 const barrel=e.pointerType==='pen'&&!e.nativePencil&&(e.button===2||e.button===5||(e.buttons&34)!==0);
 if(!pencilReady||!current||!currentPage()||(e.button!==0&&!barrel)||busy)return;
 if(e.pointerType==='pen')penPresent=true;
 if(barrel&&activePointer===null&&!drawing&&!objectEditor.drag){e.preventDefault();temporaryEraser={id:e.pointerId,tool};selectTool('eraser');}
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
 if(tool==='eraser')eraseNear(p);else{if(previewFrame){cancelAnimationFrame(previewFrame);previewFrame=0;}ctx.clearRect(0,0,canvas.width,canvas.height);preview(drawing);}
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
 let committed=null;try{
 if(d.tool==='lasso'){selectedInk=selectLasso(strokes,d.points);paint();if(selectedInk.length)toast('Drag selection to move it; tap inside to resize or delete.');else toast('No ink selected.');return;}
 if(d.tool==='eraser'){if(d.erased.size)await ink.erase(d.doc,d.page,[...d.erased]);}
 else if(d.tool==='partial-eraser'){const changes=erasePath(strokes,d.points,Math.max(4,Number(width.value)),{width:fitSize.w,height:fitSize.h});if(changes.length)await ink.replaceStrokes(d.doc,d.page,changes);}
 else if(d.points.length){const shape=['line','rectangle','ellipse','arrow'].includes(d.tool);committed=await ink.addStroke(d.doc,d.page,{points:shape?shapePoints(d.tool,d.points[0],d.points.at(-1),{width:fitSize.w,height:fitSize.h}):d.points,color:d.color,width:d.width,tool:shape?'pen':d.tool,...(shape?{nonHandwriting:true}:{})});}
 if(current&&inkDocumentId(current)===d.doc&&currentPage()?.id===d.page){const raw=await ink.getPage(d.doc,d.page);if(current&&inkDocumentId(current)===d.doc&&currentPage()?.id===d.page){const before=strokes,next=objectEditor.refreshCleanup(raw);const append=committed&&next.length===before.length+1&&next.at(-1)?.id===committed.id&&before.every((stroke,i)=>stroke.id===next[i]?.id);strokes=next;rememberRenderedInk(current,currentPage(),raw);if(append){renderInk(baseCtx,[committed],base.width,base.height);ctx.clearRect(0,0,canvas.width,canvas.height);if(drawing)preview(drawing);else drawSelection();}else paint(drawing);if(writingMode?.auto&&!drawing&&d.points.at(-1)?.x>.9)writingMode.advance=true;}}scheduleSync();
 }catch(e){report(e);paint();}
}
async function finishAndReplayResize(e,cancelled=false){inputFinishing++;try{await finish(e,cancelled);}finally{if(temporaryEraser?.id===e.pointerId){const previous=temporaryEraser.tool;temporaryEraser=null;selectTool(previous);}inputFinishing--;if(!inputFinishing){if(writingMode?.advance&&!drawing){writingMode.advance=false;writingLine(1);}replayDeferredView();}}}
const pencilKey=()=>current&&currentPage()?JSON.stringify([inkDocumentId(current),currentPage().id]):'';
const pencilActive=()=>Boolean(pencilReady&&current&&currentPage()&&!busy&&!$('editor').hidden&&!$('dialog').open&&!objectEditor.dialog.open&&document.visibilityState!=='hidden'&&!['objects','pan'].includes(tool));
pencilAdapter=installPencilAdapter(canvas,{key:pencilKey,active:pencilActive,begin:beginPointer,move:movePointer,finish:e=>finishAndReplayResize(e),action:nativeToolAction,cancel:id=>{if(activePointer!==id)return;activePointer=null;drawing=null;inkMove=null;panStart=null;paint();replayDeferredView();},report});
const allowDOMPointer=e=>!pencilAdapter.suppressDOM(e)||activePointer===e.pointerId;
canvas.addEventListener('pointerdown',e=>{if(allowDOMPointer(e))beginPointer(e);});
canvas.addEventListener('pointermove',e=>{if(allowDOMPointer(e))movePointer(e);});
canvas.addEventListener('pointerup',e=>{if(allowDOMPointer(e))safe(finishAndReplayResize)(e);});
canvas.addEventListener('pointercancel',e=>{if(allowDOMPointer(e))safe(finishAndReplayResize)(e,true);});
canvas.addEventListener('lostpointercapture',e=>{if(allowDOMPointer(e))safe(finishAndReplayResize)(e,true);});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'){abortCleanup();pencilAdapter.cancel();}pencilAdapter.refresh();});
document.addEventListener('close',e=>{if(e.target===$('dialog'))disposeThumbnails();pencilAdapter.refresh();},true);
canvas.addEventListener('contextmenu',e=>{if(e.pointerType==='pen'||temporaryEraser)e.preventDefault();});
function nativeToolAction(action){if(!pencilReady||current==null||busy||viewRefreshBlocked()||$('dialog').open||objectEditor.dialog.open)return;if(action==='switchEraser'){if(['eraser','partial-eraser'].includes(tool))selectTool(priorTool);else selectTool('eraser');}else if(action==='switchPrevious')selectTool(priorTool);else if(action==='showColorPalette')color.click();else if(['showInkAttributes','showContextualPalette'].includes(action))$('moreTools').click();}
const penPresets={pen:{color:'#252342',width:'3'},ballpoint:{color:'#252342',width:'2'},fountain:{color:'#252342',width:'4'},pencil:{color:'#424248',width:'2'},marker:{color:'#4553a4',width:'6'},highlighter:{color:'#e9b928',width:'6'}};
function selectTool(id){
 if(activePointer!==null||drawing)return;
 if(id!=='lasso')selectedInk=[];
 if(id!=='objects')objectEditor.clearSelection();
 if(penPresets[tool])penPresets[tool]={color:color.value,width:width.value};
 if(penPresets[id]){color.value=penPresets[id].color;width.value=penPresets[id].width;}
 if(id!==tool)priorTool=tool;tool=id;canvas.style.cursor=id==='pan'?'grab':id==='objects'?'move':'crosshair';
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
$('undo').onclick=safe(async()=>{if(!currentPage())return;if(tool==='objects')return objectEditor.undo();selectedInk=[];await ink.undo(inkDocumentId(current),currentPage().id);await reloadInk();});
$('redo').onclick=safe(async()=>{if(!currentPage())return;if(tool==='objects')return objectEditor.redo();selectedInk=[];await ink.redo(inkDocumentId(current),currentPage().id);await reloadInk();});
document.addEventListener('keydown',e=>{if($('dialog').open||/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName)||e.target?.isContentEditable||!currentPage())return;if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();$((e.shiftKey||e.key.toLowerCase()==='y')?'redo':'undo').click();}});
let writingMode=null;
function exitWritingWindow(restore=true){if(!writingMode)return;const old=writingMode;writingMode=null;$('writingWindow').hidden=true;document.body.classList.remove('writing-window');zoom=old.oldZoom;if(restore)continuous.setEnabled(old.wasContinuous);}
async function toggleWritingWindow(){
 if(!current||viewRefreshBlocked()||busy)return;
 if(writingMode){exitWritingWindow();setPageReady(false);await showPage();return;}
 writingMode={oldZoom:zoom,wasContinuous:continuous.enabled,auto:false,advance:false};$('writingAuto').checked=false;pencilAdapter?.cancel();setPageReady(false);continuous.setEnabled(false);zoom=2.5;$('writingWindow').hidden=false;document.body.classList.add('writing-window');await showPage();$('pageArea').scrollLeft=0;$('pageArea').scrollTop=0;
}
function writingLine(direction){if(!writingMode||viewRefreshBlocked())return;const area=$('pageArea'),dim=readyGeometry||pageGeometry(currentPage()),spacing=currentPage()?.paper?.spacing||dim.width/24;area.scrollLeft=0;area.scrollTop=Math.max(0,area.scrollTop+direction*spacing*fitSize.h/dim.height);}
$('writingNext').onclick=()=>writingLine(1);$('writingPrev').onclick=()=>writingLine(-1);$('writingDone').onclick=safe(toggleWritingWindow);
$('writingAuto').onchange=()=>{if(writingMode)writingMode.auto=$('writingAuto').checked;};

function zoomDialog(){const z=select([['1','Fit page'],['1.25','125%'],['1.5','150%'],['2','200%'],['3','300%'],['4','400%']]);z.value=String([1,1.25,1.5,2,3,4].reduce((a,b)=>Math.abs(b-zoom)<Math.abs(a-zoom)?b:a,1));modal('Zoom',field('Magnification',z),actions(button('Cancel',close),button('Apply',async()=>{zoom=Number(z.value);close();await showPage();},'primary')));}
$('fit').onclick=safe(async()=>{if(pendingOpen||!pencilReady)return;zoom=zoom===1?1.6:1;await showPage();});$('fit').oncontextmenu=e=>{e.preventDefault();zoomDialog();};
$('pageArea').addEventListener('wheel',e=>{if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();if(pendingOpen||!pencilReady||drawing||objectEditor.drag)return;const next=Math.max(1,Math.min(4,zoom*Math.exp(-e.deltaY*.002)));if(next===zoom)return;zoom=next;clearTimeout(wheelZoom);wheelZoom=setTimeout(()=>safe(showPage)(),80);},{passive:false});let wheelZoom;
async function jumpToPageId(id){if(!current||pendingOpen||!pencilReady||drawing||activePointer!==null||panStart||objectEditor.drag||pinch||inputFinishing||busy)return false;const i=current.pages.findIndex(p=>p.id===id);if(i<0)return false;if(i===pageIndex){if(continuous.enabled)continuous.scrollTo(id);return true;}pageIndex=i;await showPage();return true;}
async function step(by){if(!current)return;return jumpToPageId(current.pages[Math.max(0,Math.min(current.pages.length-1,pageIndex+by))]?.id);}
async function toggleContinuous(){if(!current||viewRefreshBlocked()||busy)return;exitWritingWindow(false);pencilAdapter?.cancel();setPageReady(false);continuous.setEnabled(!continuous.enabled);await showPage();toast(continuous.enabled?'Continuous pages · scroll to read and write on the active page.':'Single page view');}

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
const POINTS_PER_MM=72/25.4;
function paperForm(previous=null,template=null,{expand=false}={}){
 const details=el('details',undefined,{class:'paper-custom'});details.open=expand;details.append(el('summary','Paper size, orientation and custom template'));
 const presetMap=new Map();for(const d of docs)if(!d.deleted&&d.type==='notebook')for(const p of d.pages)if(p.paper?.name&&!presetMap.has(p.paper.name))presetMap.set(p.paper.name,{paper:p.paper,template:p.template,docId:d.id,pageId:p.id});
 const preset=select([['','Choose a saved template'],...Array.from(presetMap.keys()).sort().map(n=>[n,n])]);
 const size=select([...PAPER_SIZES.map(([name])=>[name,name]),['custom','Custom size']]),orientation=select([['portrait','Portrait'],['landscape','Landscape']]);
 const w=input(String((previous?.width||NOTE_SIZE.width)/POINTS_PER_MM),'number'),h=input(String((previous?.height||NOTE_SIZE.height)/POINTS_PER_MM),'number');
 for(const f of [w,h]){f.min='50.8';f.max='508';f.step='.1';}
 const spacing=input(String((previous?.spacing||NOTE_SIZE.width/24)/POINTS_PER_MM),'number');spacing.min='2.2';spacing.max='25.4';spacing.step='.1';
 const margin=input(String((previous?.margin||NOTE_SIZE.width/16)/POINTS_PER_MM),'number');margin.min='0';margin.max='127';margin.step='.1';
 const tint=input(previous?.color||'#fffdf8','color'),name=input(previous?.name||'');name.maxLength=80;
 let dirty=!!previous,source=previous?.backgroundId?{docId:current?.id,pageId:currentPage()?.id,paper:previous}:null;
 function set(value){const a=Number(value.width),b=Number(value.height),match=PAPER_SIZES.find(([,x,y])=>Math.abs(Math.min(a,b)-Math.min(x,y))<.1&&Math.abs(Math.max(a,b)-Math.max(x,y))<.1);size.value=match?.[0]||'custom';orientation.value=a>b?'landscape':'portrait';w.value=(a/POINTS_PER_MM).toFixed(2);h.value=(b/POINTS_PER_MM).toFixed(2);spacing.value=(value.spacing/POINTS_PER_MM).toFixed(2);margin.value=(value.margin/POINTS_PER_MM).toFixed(2);tint.value=value.color;name.value=value.name||'';syncSize(false);}
 function syncSize(change=true){const row=PAPER_SIZES.find(v=>v[0]===size.value);w.disabled=h.disabled=Boolean(row);if(row){const [,a,b]=row;const landscape=orientation.value==='landscape';w.value=(Math.round((landscape?Math.max(a,b):Math.min(a,b))/POINTS_PER_MM*100)/100).toString();h.value=(Math.round((landscape?Math.min(a,b):Math.max(a,b))/POINTS_PER_MM*100)/100).toString();}if(change)dirty=true;}
 size.onchange=()=>syncSize();orientation.onchange=()=>{if(size.value==='custom'){const a=w.value;w.value=h.value;h.value=a;}syncSize();};
 for(const f of [w,h,spacing,margin,tint,name])f.oninput=()=>{dirty=true;};
 preset.onchange=()=>{const value=presetMap.get(preset.value);if(value){source=value;set(value.paper);if(template)template.value=value.template;dirty=true;}};
 set(previous||{...NOTE_SIZE,spacing:NOTE_SIZE.width/24,margin:NOTE_SIZE.width/16,color:'#fffdf8'});
 details.append(el('p','Choose a named paper template to reuse it on other pages. Cloud notebooks synchronize their page settings. Existing marks retain normalized positions if paper dimensions change.',{class:'muted small'}),field('Saved template',preset),field('Paper size',size),field('Orientation',orientation),field('Width (mm)',w),field('Height (mm)',h),field('Line or dot spacing (mm)',spacing),field('Page margin (mm)',margin),field('Paper color',tint),field('Save as reusable template (optional)',name));
 return {element:details,source:()=>source,value:()=>{if(!dirty)return previous;const selected=PAPER_SIZES.find(v=>v[0]===size.value),landscape=orientation.value==='landscape';let width=Number(w.value)*POINTS_PER_MM,height=Number(h.value)*POINTS_PER_MM;if(selected){width=landscape?Math.max(selected[1],selected[2]):Math.min(selected[1],selected[2]);height=landscape?Math.min(selected[1],selected[2]):Math.max(selected[1],selected[2]);}return cleanPaper({width,height,spacing:Number(spacing.value)*POINTS_PER_MM,margin:Number(margin.value)*POINTS_PER_MM,color:tint.value,name:name.value,...(source?.paper?.backgroundId?{backgroundId:source.paper.backgroundId}:{})});}};
}
async function reusablePaperAsset(settings){
 const source=settings.source(),backgroundId=source?.paper?.backgroundId;if(!backgroundId)return null;
 const visible=docs.find(d=>d.id===source.docId);if(!visible)throw Error('Paper template source unavailable');
 const doc=await library.get(source.docId);if(!doc||doc.deleted)throw Error('Paper template source unavailable');
 if(embedded)await courses.assertDriveNotebook(doc);else if(doc.course)await courses.assertAccess(doc);
 const object=(doc.objects||[]).find(o=>o.id===backgroundId&&o.pageId===source.pageId&&o.paperBackground);if(!object)throw Error('Template image changed. Choose it again.');
 return {object,bytes:await sync.ensureAsset(doc.id,object)};
}
async function applyPaperSettings(doc,page,settings,template){
 const value=settings.value(),source=settings.source();
 if(value?.backgroundId&&(source?.docId!==doc.id||source?.pageId!==page.id)){const asset=await reusablePaperAsset(settings);return library.setPaperBackground(doc.id,page.id,value,asset,template);}
 return library.setPageMeta(doc.id,page.id,{paper:value,template});
}
async function imagePaperDialog(){
 const target=current,pg=currentPage();if(!target||target.type!=='notebook'||!pg||viewRefreshBlocked())return;
 const file=el('input',undefined,{type:'file',accept:'application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg'}),name=input(pg.paper?.name||'');name.maxLength=80;const match=el('input',undefined,{type:'checkbox'});match.checked=true;
 modal('Use an image or PDF as paper',el('p','The first page of a PDF or a PNG/JPEG becomes a locked background. Original files and ink remain unchanged. A PDF is rendered locally; no external upload.',{class:'muted'}),field('Template PDF or image',file),field('Save as reusable template (optional)',name),field('Match paper to image proportions',match),actions(button('Cancel',close),button('Apply template',async()=>{
  if(current?.id!==target.id||currentPage()?.id!==pg.id)throw Error('Page changed');let selected=file.files?.[0];if(!selected)throw Error('Select a PDF or image first');if(busy)return;busy=true;
  try{
   let dim=null;
   if(selected.type==='application/pdf'||/\.pdf$/i.test(selected.name)){
    if(selected.size>32*1024*1024)throw Error('Use a template PDF smaller than 32 MiB');const source=await loadPdf(new Uint8Array(await selected.arrayBuffer()));
    try{const first=await source.getPage(1);dim=first.getViewport({scale:1});const scale=Math.min(2.5,1800/Math.max(dim.width,dim.height)),vp=first.getViewport({scale}),c=el('canvas');c.width=Math.ceil(vp.width);c.height=Math.ceil(vp.height);await first.render({canvasContext:c.getContext('2d'),viewport:vp}).promise;const raster=await new Promise((ok,fail)=>c.toBlob(b=>b?ok(b):fail(Error('Unable to prepare PDF paper')),'image/png'));selected=new File([raster],selected.name.replace(/\.pdf$/i,'.png'),{type:'image/png'});}finally{await source.destroy();}
   }
   const image=await prepareImage(selected),previous=pg.paper||{...NOTE_SIZE,color:'#fffdf8',margin:NOTE_SIZE.width/16,spacing:NOTE_SIZE.width/24};
   let width=previous.width,height=previous.height;if(match.checked){const ratio=(dim?.width||image.pixelWidth)/(dim?.height||image.pixelHeight);if(dim){width=dim.width;height=dim.height;}else height=width/ratio;const scale=Math.min(1440/Math.max(width,height),Math.max(1,144/Math.min(width,height)));width*=scale;height*=scale;if(Math.min(width,height)<144||Math.max(width,height)>1440)throw Error('Template aspect ratio is too extreme');}
   const spec=cleanPaper({...withoutBackground(previous),width,height,margin:Math.min(previous.margin,Math.min(width,height)/4),name:name.value});
   if(current?.id!==target.id||currentPage()?.id!==pg.id)throw Error('Page changed during template preparation');if(embedded)await courses.assertDriveNotebook(target);else if(target.course)await courses.assertAccess(target);
   current=await library.setPaperBackground(target.id,pg.id,spec,{object:{...image,kind:'image'},bytes:image.bytes},'blank');close();await showPage();await refreshLibrary();scheduleSync();toast('Private paper template applied.');
  }finally{busy=false;pencilAdapter?.refresh();}
 },'primary')));
}
let quickCreating=false;
const quickTitle=()=>new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date());
async function quickNote(requestId=crypto.randomUUID()){
 if(quickCreating)return;
 if(drawing||activePointer!==null||inputFinishing||objectEditor.drag||pendingOpen||$('dialog').open||objectEditor.dialog.open||busy){toast('Finish the current edit, then tap Quick note again.');return;}
 quickCreating=true;$('quickNote').disabled=true;const generation=routeGeneration;
 try{
  const connections=await cloud.listConnections(),available=connections.filter(c=>['google','microsoft'].includes(c.provider)&&c.accountId);
  if(embedded&&!available.some(c=>c.provider==='google')){hostSend({type:'som-notebooks:connect'});toast('Connect private Google Drive, then tap Quick note.');return;}
  let preferred=null;
  if(current?.provider){const binding=await sync.bindingFor(current.id);preferred=available.find(c=>c.provider===binding?.provider&&c.accountId===binding.accountId)||null;}
  if(embedded)preferred=available.find(c=>c.provider==='google');
  if(!preferred&&available.length===1)preferred=available[0];
  const create=async destination=>{
   const selected=destination==='local'?null:available.find(c=>c.provider===destination);
   if(destination!=='local'&&!selected)throw Error('Storage connection changed. Try Quick note again.');
   if(embedded&&!selected)throw Error('Connect private Google Drive to create a note.');
   if(selected){const now=(await cloud.listConnections()).find(c=>c.provider===selected.provider);if(now?.accountId!==selected.accountId)throw Error('Storage account changed. Try Quick note again.');}
   if(embedded&&generation!==routeGeneration)throw Error('Learn account or lesson changed. Try Quick note again.');
   if(drawing||activePointer!==null||inputFinishing||objectEditor.drag||pendingOpen||objectEditor.dialog.open||busy)throw Error('Finish the current edit, then tap Quick note again.');
   const doc=await library.createQuickNote(requestId,'Quick note · '+quickTitle(),{binding:selected?{provider:selected.provider,accountId:selected.accountId}:null});
   if(embedded){await courses.assertDriveNotebook(doc);if(generation!==routeGeneration)return;}
   if(drawing||activePointer!==null||inputFinishing||objectEditor.drag||pendingOpen||objectEditor.dialog.open||busy){await refreshLibrary();scheduleSync(true);toast('Quick note saved in the library. Finish the current edit before opening it.');return;}
   await openDoc(doc.id);scheduleSync(true);toast('Quick note ready.');if(embedded&&current?.id===doc.id)hostSend({type:'som-notebooks:quick-note-opened',requestId,docId:doc.id,pageId:currentPage()?.id});
  };
  if(!embedded&&!preferred&&available.length>1){const choices=select([['local','On this device'],...available.map(c=>[c.provider,providerName(c.provider)+' · private folder'])]);modal('Quick note destination',field('Save to',choices),actions(button('Cancel',close),button('Create note',async()=>{close();await create(choices.value);},'primary')));return;}
  await create(preferred?.provider||'local');
 }finally{quickCreating=false;$('quickNote').disabled=false;}
}
$('quickNote').onclick=safe(()=>quickNote());
async function consumeQuickNote(){if(embedded||window.parent!==window||typeof window.notebooksDevice?.takeQuickNote!=='function')return;try{const req=await window.notebooksDevice.takeQuickNote();if(req?.requestId&&/^[-\w]{1,90}$/.test(req.requestId))await quickNote(req.requestId);}catch(e){if(e?.code!=='UNIMPLEMENTED'&&e?.code!=='UNAVAILABLE')report(e);}}
async function newNotebook(){
 const name=input('Untitled notebook'),template=select(PAPER_STYLES);template.value='ruled';const paperSettings=paperForm(null,template);
 const conns=await cloud.listConnections();const drive=conns.find(c=>c.provider==='google');
 if(embedded&&!drive){hostSend({type:'som-notebooks:connect'});return;}
 const choices=embedded?[['google','Google Drive · private app folder']]:[['local','On this device'],...conns.map(c=>[c.provider,providerName(c.provider)+' · private app folder'])];
 if(native?.pickFolder&&!embedded)choices.push(['native','Private Files folder…']);
 const destination=select(choices);if(conns.length===1)destination.value=conns[0].provider;
 modal('New notebook',field('Name',name),field('Page style',template),paperSettings.element,field('Save to',destination),
 actions(button('Cancel',close),button('Create',async()=>{
  let folder=null;if(destination.value==='native'){if(!window.confirm('Choose a folder that only you can access. System folders may be shared. Continue?'))return;folder=await native.pickFolder();}
  const selectedPaper=paperSettings.value(),asset=await reusablePaperAsset(paperSettings);let d=embedded?await courses.createDriveNotebook(name.value.trim()||'Untitled notebook',template.value,drive.accountId,{paper:withoutBackground(selectedPaper)}):await library.createNotebook(name.value.trim()||'Untitled notebook',template.value,{paper:withoutBackground(selectedPaper)});if(asset)d=await library.setPaperBackground(d.id,d.pages[0].id,selectedPaper,asset,template.value);
  if(embedded){close();await openDoc(d.id);scheduleSync(true);return;}
  if(destination.value==='native')await sync.bindNativeFolder(d.id,folder,true);else if(destination.value!=='local')await sync.bindDoc(d.id,destination.value);
  close();await openDoc(d.id);scheduleSync(true);
 },'primary')));name.select();
}
$('newNotebook').onclick=safe(newNotebook);$('welcomeCreate').onclick=safe(newNotebook);
$('rename').onclick=()=>{if(!current)return;const n=input(current.title);modal('Rename document',field('Name',n),actions(button('Cancel',close),button('Rename',async()=>{if(!n.value.trim())throw Error('Enter a name.');current=await library.update(current.id,{title:n.value.trim()});close();updateHead();await refreshLibrary();scheduleSync();},'primary')));n.select();};
$('importPdf').onclick=()=> $('pdfInput').click();
$('pdfInput').onchange=safe(async()=>{const f=$('pdfInput').files[0];$('pdfInput').value='';if(!f)return;if(f.size>MAX_PDF_BYTES)throw Error('PDF exceeds 200 MiB.');toast('Importing PDF…');await importBytes(f.name,new Uint8Array(await f.arrayBuffer()));});
async function importBytes(name,bytes,options={}){
 const probe=await loadPdf(bytes);const count=probe.numPages;let title=name.replace(/\.pdf$/i,'');try{if(options.webUrl){const meta=await probe.getMetadata().catch(()=>null);title=publicPdfTitle(name,options.webUrl,meta?.info?.Title||'');}}finally{await probe.destroy();}
 const d=await library.importPdf(title,bytes,options);
 const updated=await library.update(d.id,{pages:Array.from({length:count},(_,i)=>({id:'pdf-'+(i+1),template:null}))});
 await openDoc(updated.id);return updated;
}
async function importLink(){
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
$('addPage').onclick=()=>{if(!current||pendingOpen||!pencilReady||current.type!=='notebook')return;const target=current,pg=currentPage(),t=select(PAPER_STYLES);t.value=pg?.template||'blank';const settings=paperForm(pg?.paper||null,t);modal('Add page',field('Page style',t),settings.element,actions(button('Cancel',close),button('Add',async()=>{if(current?.id!==target.id||currentPage()?.id!==pg?.id)throw Error('Page changed. Reopen Add page.');const before=new Set(current.pages.map(p=>p.id)),paper=settings.value(),asset=await reusablePaperAsset(settings);if(current?.id!==target.id||currentPage()?.id!==pg?.id)throw Error('Page changed');current=current.course?await courses.addPage(current.id,pg?.context,pg?.id??null,t.value,{paper:withoutBackground(paper)}):await library.addPage(current.id,t.value,pg?.id??null,{paper:withoutBackground(paper)});const newId=current.pages.find(p=>!before.has(p.id))?.id;if(asset&&newId)current=await library.setPaperBackground(current.id,newId,paper,asset,t.value);close();if(newId)pageIndex=current.pages.findIndex(p=>p.id===newId);await refreshLibrary();await showPage();scheduleSync();},'primary')));};
function mountThumbnails(doc,targetPdf,items){
 let disposed=false,workers=0;const queue=[],states=new Map(),dialog=$('dialog');
 const drop=entry=>{entry.generation=(entry.generation||0)+1;entry.task?.cancel();entry.active=false;entry.canvas.width=1;entry.canvas.height=1;entry.canvas.hidden=true;};
 const pump=()=>{while(!disposed&&workers<2&&queue.length){const entry=queue.shift();if(!entry.active||entry.running)continue;entry.running=true;const generation=entry.generation||0;workers++;const alive=()=>!disposed&&entry.active&&(entry.generation||0)===generation&&current?.id===doc.id&&dialog.open&&entry.canvas.isConnected;entry.canvas.hidden=false;void renderPagePreview({doc,index:entry.index,pdf:targetPdf,canvas:entry.canvas,alive,readInk:(d,p)=>ink.getPage(inkDocumentId(d),p.id),readAsset:(d,o)=>library.asset(d.id,o.assetHash),maxPixels:30_000,maxSide:180,onTask:t=>entry.task=t}).catch(()=>{}).finally(()=>{entry.running=false;workers--;if(!alive()){if(entry.active&&!disposed)queue.push(entry);else drop(entry);}pump();});}};
 const observer=new IntersectionObserver(entries=>{for(const item of entries){const entry=states.get(item.target);if(!entry)continue;if(item.isIntersecting){if(!entry.active){entry.active=true;queue.push(entry);}}else drop(entry);}pump();},{root:dialog,rootMargin:'80px 0px'});
 for(const entry of items){states.set(entry.host,entry);observer.observe(entry.host);}
 thumbnailSession=()=>{disposed=true;observer.disconnect();for(const entry of items)drop(entry);queue.length=0;};
}
function pagesDialog(options={}){
 if(!current||pendingOpen||!pencilReady)return;const doc=current,activeId=currentPage()?.id,filter=['all','bookmarks','outline'].includes(options?.filter)?options.filter:'all';
 const all=doc.pages.map((page,index)=>({page,index})).filter(x=>filter==='all'||(filter==='bookmarks'?x.page.bookmarked:x.page.outlineTitle));
 const per=40,at=Math.max(0,all.findIndex(x=>x.page.id===activeId)),offset=Math.max(0,Math.min(Math.max(0,all.length-1),Number.isInteger(options?.offset)?options.offset:Math.floor(at/per)*per));
 const reopen=()=>pagesDialog({filter,offset});const tabs=el('div',undefined,{class:'page-nav-tabs'});
 for(const [kind,label] of [['all','All pages'],['bookmarks','Bookmarks'],['outline','Outline']]){const b=button(label,()=>pagesDialog({filter:kind,offset:0}));b.setAttribute('aria-pressed',String(filter===kind));tabs.append(b);}
 const list=el('div',undefined,{class:'page-list'}),items=[];
 const move=async(p,index)=>{if(current?.id!==doc.id)throw Error('Document changed');const selected=currentPage()?.id;current=await library.movePage(doc.id,p.id,index);pageIndex=Math.max(0,current.pages.findIndex(x=>x.id===selected));await showPage();reopen();scheduleSync();};
 const meta=async(p,patch)=>{if(current?.id!==doc.id)throw Error('Document changed');current=await library.setPageMeta(doc.id,p.id,patch);updateHead();continuous.prepare(current,pageIndex,pdf,zoom);scheduleSync();};
 for(const {page:p,index:i} of all.slice(offset,offset+per)){
   if(p.context&&(i===0||doc.pages[i-1].context?.dayId!==p.context.dayId||doc.pages[i-1].context?.topicId!==p.context.topicId))list.append(el('h3',p.context.dayTitle+(p.context.topicTitle?' · '+p.context.topicTitle:''),{class:'course-section-title'}));
   const row=el('div',undefined,{class:'page-row page-nav-row'}),go=button('',async()=>{close();await jumpToPageId(p.id);},'page-nav-go');
   const thumb=el('span',undefined,{class:'page-thumb'}),c=el('canvas',undefined,{'aria-hidden':'true'});c.width=1;c.height=1;c.hidden=true;thumb.append(c);
   const label=el('span',(p.id===activeId?'✓ ':'')+'Page '+(i+1)+(p.template?' · '+p.template:'')+(p.outlineTitle?' · '+p.outlineTitle:''));go.append(thumb,label);go.setAttribute('aria-label','Page '+(i+1)+(p.outlineTitle?' · '+p.outlineTitle:''));row.append(go);items.push({host:thumb,canvas:c,index:i,active:false,running:false,task:null});
   const controls=el('div',undefined,{class:'page-nav-actions'});
   const star=button(p.bookmarked?'★':'☆',async()=>{await meta(p,{bookmarked:!p.bookmarked});reopen();});star.setAttribute('aria-label',(p.bookmarked?'Remove bookmark from':'Bookmark')+' page '+(i+1));star.title=p.bookmarked?'Remove bookmark':'Bookmark';controls.append(star);
   const title=button('Title',()=>{const name=input(p.outlineTitle||'');name.maxLength=180;modal('Outline heading',field('Heading',name),actions(button('Cancel',reopen),button('Save',async()=>{await meta(p,{outlineTitle:name.value.trim()||null});reopen();},'primary')));name.focus();});title.setAttribute('aria-label','Outline title for page '+(i+1));controls.append(title);
   if(doc.type==='notebook'&&(!doc.course||!p.id.startsWith('section-'))){
    const sameSection=q=>!doc.course||(q&&!q.id.startsWith('section-')&&q.context?.dayId===p.context?.dayId&&q.context?.topicId===p.context?.topicId);
    const up=button('↑',()=>move(p,i-1)),down=button('↓',()=>move(p,i+1));up.disabled=i===0||!sameSection(doc.pages[i-1]);down.disabled=i===doc.pages.length-1||!sameSection(doc.pages[i+1]);up.setAttribute('aria-label','Move page up');down.setAttribute('aria-label','Move page down');
    const del=button('×',()=>modal('Delete page?',el('p','This removes the page and its marks from the notebook.'),actions(button('Cancel',reopen),button('Delete',async()=>{if(current?.id!==doc.id)throw Error('Document changed');const selected=currentPage()?.id;current=await library.deletePage(doc.id,p.id);const existing=current.pages.findIndex(x=>x.id===selected);pageIndex=existing>=0?existing:Math.min(i,current.pages.length-1);await refreshLibrary();await showPage();reopen();scheduleSync();},'danger'))));del.disabled=doc.pages.length<=1;del.setAttribute('aria-label','Delete page '+(i+1));controls.append(up,down,del);
   }
   row.append(controls);list.append(row);
 }
 const prev=button('Previous pages',()=>pagesDialog({filter,offset:Math.max(0,offset-per)})),next=button('More pages',()=>pagesDialog({filter,offset:offset+per}));prev.disabled=offset===0;next.disabled=offset+per>=all.length;
 const count=el('p',all.length?(offset+1)+'–'+Math.min(offset+per,all.length)+' of '+all.length:'No '+(filter==='all'?'pages':filter==='bookmarks'?'bookmarks':'outline headings')+'.',{class:'muted small'});
 modal('Pages',tabs,count,list,actions(prev,next));mountThumbnails(doc,pdf,items);
}
$('pages').onclick=pagesDialog;
$('pageLabel').onclick=()=>{if(!current||pendingOpen||!pencilReady)return;const n=input(String(pageIndex+1),'number');n.min='1';n.max=String(current.pages.length);modal('Go to page',field('Page number',n),actions(button('Cancel',close),button('Go',async()=>{const pg=Number(n.value);if(!Number.isInteger(pg)||pg<1||pg>current.pages.length)throw Error('Page number out of range.');close();await jumpToPageId(current.pages[pg-1]?.id);},'primary')));n.select();};
$('findPdf').onclick=safe(async()=>{
 if(!pdf||current?.type!=='pdf')return;const target=pdf,d=current.id;const query=input('');query.placeholder='Search the PDF text';const results=el('div',undefined,{class:'page-list'}),state=el('p','Search text in this PDF. Scanned images may not contain selectable text.',{class:'muted'});let generation=0;
 const run=async()=>{const gen=++generation,q=query.value.trim().toLocaleLowerCase();results.replaceChildren();if(!q){state.textContent='Enter a search term.';return;}let found=0;
 for(let i=1;i<=target.numPages;i++){if(gen!==generation||current?.id!==d||!$('dialog').open)return;
 try{const page=await target.getPage(i),content=await page.getTextContent();const raw=content.items.map(x=>x.str||'').join(' ');const at=raw.toLocaleLowerCase().indexOf(q);if(at>=0){found++;const snippet=raw.slice(Math.max(0,at-55),Math.min(raw.length,at+q.length+75));results.append(button('Page '+i+' · '+snippet,async()=>{generation++;close();await jumpToPageId(current.pages[i-1]?.id);},'search-result'));}}catch(e){if(gen!==generation||current?.id!==d)return;state.textContent='Could not read page '+i+'. Continuing…';}
 if(i%5===0||i===target.numPages)state.textContent='Searched '+i+' / '+target.numPages+' pages · '+found+' matching pages';
 if(found>=200){state.textContent='200 matching pages. Refine your search to narrow results.';break;}
 }if(found===0&&gen===generation)state.textContent='No matching searchable text found.';
 };
 modal('Find in PDF',field('Search term',query),actions(button('Search',run,'primary')),state,results);query.addEventListener('keydown',e=>{if(e.key==='Enter')safe(run)();});query.focus();
});
$('capturePdf').onclick=safe(async()=>{
 if(!current||current.type!=='pdf'||!pdf)return;const source=current.title,sourcePage=pageIndex+1;
 const targets=docs.filter(d=>d.type==='notebook'&&!d.course);if(!targets.length){toast('Create a notebook first, then capture this PDF page.');return;}
 const dst=select(targets.map(d=>[d.id,d.title]));
 modal('Capture PDF page',el('p','Add a private image of this page, including your visible notes, to a new page in a notebook.'),field('Notebook',dst),actions(button('Cancel',close),button('Capture',async()=>{
 const c=document.createElement('canvas');c.width=paper.width;c.height=paper.height;const x=c.getContext('2d');x.drawImage(paper,0,0);x.drawImage($('objectCanvas'),0,0);x.drawImage(base,0,0);
 const blob=await new Promise(r=>c.toBlob(r,'image/png'));if(!blob)throw Error('Capture failed.');
 const dest=await library.get(dst.value);if(dest.course)throw Error('Choose a regular notebook for this capture, or insert the image in a course page.');current=await library.addPage(dest.id,'blank',dest.pages.at(-1)?.id);pageIndex=current.pages.length-1;close();await openDoc(dest.id,{keepPage:true});selectTool('objects');
 await objectEditor.insertImage(new File([blob],source+' - page '+sourcePage+'.png',{type:'image/png'}));toast('PDF page captured in your notebook.');
 },'primary')));
});
$('paperStyle').onclick=()=>{if(pendingOpen||!pencilReady||current?.type!=='notebook')return;const list=el('div',undefined,{class:'paper-options'});for(const [id,label] of PAPER_STYLES){const b=button('',async()=>{current=currentPage().paper?.backgroundId?await library.setPaperBackground(current.id,currentPage().id,currentPage().paper,null,id):await library.setPageTemplate(current.id,currentPage().id,id);close();await showPage();scheduleSync();},'paper-option');b.setAttribute('aria-pressed',String(currentPage().template===id));const c=el('canvas');c.width=110;c.height=130;drawPaper(c.getContext('2d'),110,130,id);b.append(c,el('span',label));list.append(b);}const wanted=current,pg=currentPage(),style=select(PAPER_STYLES);style.value=pg.template||'blank';const settings=paperForm(pg.paper||null,style,{expand:true});list.append(button('Custom paper…',()=>modal('Custom paper',field('Page style',style),settings.element,actions(button('Cancel',close),button('Apply',async()=>{if(current?.id!==wanted.id||currentPage()?.id!==pg.id)throw Error('Page changed');current=await applyPaperSettings(wanted,pg,settings,style.value);close();await showPage();scheduleSync();},'primary')))));list.append(button('Use PDF or image as paper…',()=>{close();return imagePaperDialog();}));if(pg.paper?.backgroundId)list.append(button('Remove paper image',async()=>{if(current?.id!==wanted.id||currentPage()?.id!==pg.id)throw Error('Page changed');current=await library.setPaperBackground(wanted.id,pg.id,pg.paper,null,pg.template);close();await showPage();scheduleSync();}));modal('Choose paper',list);};

$('exportPDF').onclick=safe(async()=>{if(!current||busy)return;busy=true;$('exportPDF').disabled=true;try{toast('Preparing PDF…');const snapshot=await library.get(current.id);const bytes=snapshot.type==='pdf'?await library.bytes(snapshot.id):null;const output=await exportAnnotated(snapshot,bytes,ink,(i,n)=>{if(i%10===0)toast('Exporting '+i+' of '+n+' pages…');},(d,o)=>sync.ensureAsset(d.id,o));const name=snapshot.title.replace(/[\\/:*?"<>|]/g,'_')+'-annotated.pdf';const file=new File([output],name,{type:'application/pdf'});if(native?.shareTransfer){const token=await writeTransfer(native,name,output);try{await native.shareTransfer({token,name});}finally{await native.releaseTransfer({token}).catch(()=>{});}}else if(native?.sharePdf&&output.length<=30*1024*1024){let bin='';for(let i=0;i<output.length;i+=32768)bin+=String.fromCharCode(...output.subarray(i,i+32768));await native.sharePdf({name,base64:btoa(bin)});}else if(navigator.canShare?.({files:[file]}))await navigator.share({files:[file],title:name});else{const u=URL.createObjectURL(file),a=el('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),60000);}toast('PDF exported. Original unchanged.');}finally{busy=false;$('exportPDF').disabled=false;}});
async function docActions(){
 if(pendingOpen||!current)return;
 const body=el('div');body.append(button(continuous.enabled?'Single page view':'Continuous pages',()=>{close();return toggleContinuous();}),button(writingMode?'Exit writing window':'Writing window',()=>{close();return toggleWritingWindow();}),button('Organize · folder, tags and pin',study.showOrganize),button('Study sources',study.showSources),button('Restore original handwriting',()=>{close();return restoreCleanup();}),button('Handwriting language…',()=>{close();cleanupLanguageDialog();}),button('Selected handwriting / manual text…',()=>{close();manualCleanup();}));body.append(el('p','Choose where this document is kept. The local copy remains available offline.',{class:'muted'}));
 const connections=await cloud.listConnections();
 for(const c of connections.filter(c=>!current.course||c.provider==='google'))body.append(button('Sync with '+providerName(c.provider),async()=>{current=await sync.bindDoc(current.id,c.provider);close();await refreshLibrary();scheduleSync(true);}));
 if(native?.pickFolder&&!current.course&&!embedded)body.append(button('Sync in a private Files folder…',()=>{
  modal('Private storage folder',el('p','Choose a folder that only you can access. Notebooks cannot verify sharing permissions of system folders. Never choose a shared folder for private annotations.'),
    actions(button('Cancel',docActions),button('Choose private folder',async()=>{const f=await native.pickFolder();await sync.bindNativeFolder(current.id,f,true);current=await library.get(current.id);close();await refreshLibrary();scheduleSync(true);},'primary')));
 }));
 body.append(button('Delete document',()=>{
  modal('Delete document?',el('p','This permanently removes the document from the library. For synced documents, the deletion is also synced. Original source PDFs remain unchanged; the private cloud history remains until you remove those archive files from your storage provider.'),
    actions(button('Cancel',docActions),button('Delete document',async()=>{await library.remove(current.id);continuous.clear();exitWritingWindow(false);current=null;await pdf?.destroy();pdf=null;$('editor').hidden=true;$('welcome').hidden=false;close();await refreshLibrary();$('library').classList.add('open');scheduleSync();},'danger')));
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
async function cloudDialog(){if(embedded){hostSend({type:'som-notebooks:connect'});return;}const panel=el('div');panel.append(el('p','Your work stays on your device and in storage you connect. No Notebooks server stores documents.',{class:'muted'}));const connections=await cloud.listConnections();for(const p of ['google','microsoft']){const row=el('div',undefined,{class:'storage-row'});row.append(el('strong',providerName(p)));const c=connections.find(c=>c.provider===p);if(c){row.append(el('p','Connected · '+(c.mode==='full'?'Whole-drive access':'Limited access'),{class:'muted'}),button('Browse and import',()=>browse(p)),button('Sync now',async()=>{await runSync(p);cloudDialog();}),button('Disconnect',async()=>{await cloud.disconnect(p);if(current?.course)await clearCourseView();await refreshLibrary();await cloudDialog();}));}else{row.append(el('p',p==='google'?'Limited access covers individual files opened or created with this app. It does not grant access to every file in a chosen folder.':'Limited access keeps files within this app’s own folder.',{class:'muted'}),button('Connect with limited access',async()=>{await connectStorage(p,'selected');}),button('Allow whole-drive access…',()=>modal('Whole-drive access',el('p','Allow '+providerName(p)+' to grant Notebooks access to your drive. Your documents never pass through a Notebooks server. You can disconnect any time.'),actions(button('Cancel',cloudDialog),button('Continue',async()=>{await connectStorage(p,'full');},'primary')))));}panel.append(row);}if(native?.pickFolder){const row=el('div',undefined,{class:'storage-row'});row.append(el('strong','Files / iCloud Drive'),el('p','Choose a folder through the system picker. The OS grants access only to the folder you choose.',{class:'muted'}),button('Choose folder',async()=>{const f=await native.pickFolder();await browseNative(f.token,f.name,'');}),button('Open private notebooks folder…',()=>modal('Open existing notebooks folder',el('p','Choose the private folder previously used by Notebooks. Its originals and annotations will sync into this device. Only use a folder you own and have not shared.'),actions(button('Cancel',cloudDialog),button('Choose folder',async()=>{const f=await native.pickFolder();await sync.syncNativeFolder(f,true);await refreshLibrary();close();toast('Private folder synced.');},'primary')))));panel.append(row);}modal('Storage connections',panel);}
$('cloudOpen').onclick=safe(cloudDialog);
async function browse(provider,folderId){const list=await cloud.listFiles(provider,folderId);const body=el('div',undefined,{class:'page-list'});for(const f of list){if(!f.isFolder&&!f.folder&&f.mimeType!=='application/vnd.google-apps.folder'&&!/\.pdf$/i.test(f.name))continue;const isDir=f.isFolder||f.folder||f.mimeType==='application/vnd.google-apps.folder';body.append(button((isDir?'▱ ':'PDF ')+f.name,async()=>{if(isDir)return browse(provider,f.id);const bytes=await cloud.download(provider,f.id);close();const d=await importBytes(f.name,bytes,{source:{provider,id:f.id}});current=await sync.bindDoc(d.id,provider);scheduleSync(true);}));}if(!list.length)body.append(el('p','No files in this folder.',{class:'muted'}));body.append(button('Back to storage',cloudDialog));modal(providerName(provider),body);}
async function browseNative(token,name,path){const {files}=await native.listFolder({token,path});const body=el('div',undefined,{class:'page-list'});for(const f of files){if(!f.isFolder&&!/\.pdf$/i.test(f.name))continue;body.append(button((f.isFolder?'▱ ':'PDF ')+f.name,async()=>{if(f.isFolder)return browseNative(token,name,f.path);const bytes=native?.openFolderFile?await readTransfer(native,await native.openFolderFile({token,path:f.path}),MAX_PDF_BYTES):await readTransfer(native,await native.readFolder({token,path:f.path}),MAX_PDF_BYTES);close();await importBytes(f.name,bytes); }));}if(!body.childElementCount)body.append(el('p','No PDFs in this folder.'));body.append(button('Back to storage',cloudDialog));modal(name,body);}
$('privacyOpen').onclick=()=>modal('Privacy & storage',el('p','Notebooks stores your documents and ink locally for offline use. When you connect a storage provider, copies and annotation operations are synced to a private app location in your own account. Imported originals are never edited. Cloud providers handle account authorization and their own privacy terms.'),el('p','Disconnecting stops future access. Export your work before removing local copies. Public PDF addresses are fetched directly from their source. No notebook content is sent to a Notebooks server.'),actions(button('Done',close,'primary')));
async function reconcileDriveView(){
 const doc=current;if(!doc||(!embedded&&!doc.course))return true;
 try{const updated=await library.get(doc.id);if(!updated||updated.deleted){if(current?.id===doc.id){await clearCourseView();toast('This notebook was deleted on another device.');hostSend({type:'som-notebooks:error',message:'This notebook was deleted on another device.'});}return false;}
  await (embedded?courses.assertDriveNotebook(updated):courses.assertAccess(updated));return true;
 }catch{if(current?.id===doc.id){await clearCourseView();toast('Connect the notebook’s original private Drive account to continue.');hostSend({type:'som-notebooks:error',message:'Reconnect the notebook’s original private Drive account.'});}return false;}
}
function viewRefreshBlocked(){return Boolean(!current||pendingOpen||!pencilReady||drawing||activePointer!==null||objectEditor.drag||pinch||inputFinishing);}
function replayDeferredView(){continuous.replay();if(resizePending&&pencilReady&&!pendingOpen)schedulePageResize();if(syncViewPending&&!syncViewRefreshing&&!viewRefreshBlocked())void safe(refreshCurrentFromSync)();}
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
  if(updated.course||embedded){
   try{if(updated.course)await courses.assertAccess(updated);else await courses.assertDriveNotebook(updated);}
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
  else{updateHead();continuous.prepare(current,pageIndex,pdf,zoom);}
 }finally{syncViewRefreshing=false;if(syncViewPending&&!viewRefreshBlocked())queueMicrotask(replayDeferredView);}
}
async function runSync(provider){
 if(!navigator.onLine)return;$('networkState').textContent='Syncing…';
 try{const result=await sync.sync(provider);await reconcileDriveView();await refreshLibrary();const impact=syncViewImpact(result);if(impact.refresh)await refreshCurrentFromSync(impact);$('networkState').textContent='Synced';return true;}
 catch(e){try{await reconcileDriveView();await refreshLibrary();if(current)await refreshCurrentFromSync();}catch(refreshError){report(refreshError);}$('networkState').textContent='Sync pending';throw e;}
}
function scheduleSync(immediate=false){clearTimeout(syncTimer);syncTimer=setTimeout(async()=>{if(!navigator.onLine||drawing||objectEditor.drag||pinch)return;try{
 const results=await sync.syncAll();const access=await reconcileDriveView();if(!results.length){if(!access)await refreshLibrary();$('networkState').textContent='Local';return;}
 const failed=results.some(r=>r.status==='rejected');
 if(failed){$('networkState').textContent='Sync pending';toast('Some storage changes remain pending. Open Storage to retry.');}
 else $('networkState').textContent='Synced';
 // Current local writes already rendered when they committed. Upload-only
 // sync needs no new view authority. Incoming changes in other documents or
 // pages likewise must not suspend the user's active page.
 if(!access||failed||results.some(r=>r.result?.downloaded||r.result?.uploaded))await refreshLibrary();
 const impacts=results.map(r=>syncViewImpact(r.result));if(current&&(failed||impacts.some(x=>x.refresh)))await refreshCurrentFromSync({asset:impacts.some(x=>x.asset)});
 }catch(e){try{await reconcileDriveView();await refreshLibrary();if(current)await refreshCurrentFromSync();}catch(refreshError){report(refreshError);}report(e);$('networkState').textContent='Sync pending';}},immediate?5:1800);}
window.addEventListener('online',()=>scheduleSync(true));window.addEventListener('offline',()=>{$('networkState').textContent='Offline';});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')scheduleSync();});setInterval(()=>{if(document.visibilityState==='visible'&&!drawing&&!objectEditor.drag)scheduleSync(true);},60000);
async function clearCourseView(){continuous.clear();continuous.setEnabled(false);exitWritingWindow(false);renderedRawInk=null;syncAssetRefreshKeys.clear();pendingOpen=null;resizePending=false;readyGeometry=null;syncViewPending=false;syncViewEpoch++;clearTimeout(resizing);abortCleanup();pencilAdapter?.cancel();setPageReady(false);++libraryGeneration;++renderVersion;renderTask?.cancel();drawing=null;selectedInk=[];inkMove=null;current=null;strokes=[];objectEditor.version++;objectEditor.objects=[];objectEditor.docId=null;objectEditor.pageId=null;objectEditor.drag=null;objectEditor.clearSelection();objectEditor.cancelRecording();objectEditor.closePlayer();if(objectEditor.dialog.open)objectEditor.dialog.close();for(const image of objectEditor.images.values())image.close?.();objectEditor.images.clear();activePointer=null;touches.clear();pinch=null;panStart=null;for(const c of [paper,$('objectCanvas'),base,canvas])c.width=c.width;
 $('editor').hidden=true;$('welcome').hidden=false;close();}
let routeGeneration=0,routeQueue=Promise.resolve();
async function openCourseContext(context){
 const generation=++routeGeneration;
 routeQueue=routeQueue.catch(()=>{}).then(async()=>{
  if(generation!==routeGeneration)return;
  try{if(drawing||objectEditor.drag||objectEditor.dialog.open||$('dialog').open){throw Error('Finish the current stroke or note edit before switching lessons.');}const result=await courses.open(context);if(generation!==routeGeneration)return;
   const target=result.document.pages.findIndex(p=>p.id===result.pageId);pageIndex=target;zoom=1;const opened=await openDoc(result.document.id,{keepPage:true});
   if(generation!==routeGeneration||!opened)return;
   hostSend({type:'som-notebooks:opened',courseId:context.courseId,dayId:context.dayId,topicId:context.topicId,docId:result.document.id,pageId:result.pageId});
   scheduleSync(true);
  }catch(e){if(generation!==routeGeneration)return;hostSend({type:'som-notebooks:error',message:e.message});report(e);}
 });return routeQueue;
}
if(embedded){
 document.body.classList.add('embedded-notebooks');$('newNotebook').hidden=false;$('importPdf').hidden=true;$('importUrl').hidden=true;$('updatesOpen').hidden=true;$('welcomeCreate').textContent='New Drive notebook';$('welcomeCreate').onclick=safe(newNotebook);
 window.addEventListener('message',event=>{if(event.origin!==location.origin||event.source!==window.parent||!event.data||typeof event.data!=='object')return;
 if(event.data.type==='som-notebooks:open')openCourseContext(event.data.context);
 else if(event.data.type==='som-notebooks:quick-note'&&typeof event.data.requestId==='string'&&/^[-\w]{1,90}$/.test(event.data.requestId))void safe(()=>quickNote(event.data.requestId))();
 else if(event.data.type==='som-notebooks:reference'){const doc=current,page=currentPage(),context=event.data.context,generation=routeGeneration;void(async()=>{try{if(!doc||!page)throw Error('Open a notebook page before adding a source.');const updated=await courses.addReference(doc.id,page.id,context,{explicit:true});if(generation!==routeGeneration)return;if(current?.id===doc.id){current=updated;updateHead();}scheduleSync();hostSend({type:'som-notebooks:referenced',docId:doc.id,pageId:page.id});}catch(e){if(generation===routeGeneration){report(e);hostSend({type:'som-notebooks:error',message:e.message});}}})();}
 else if(event.data.type==='som-notebooks:clear'){++routeGeneration;clearCourseView().then(()=>{docs=[];renderLibrary();}).catch(report);}
 });
 await refreshLibrary();hostSend({type:'som-notebooks:ready'});
}else{
 await refreshLibrary();if(docs.length){const last=await library.cacheState('resume:library');await openDoc(docs.find(d=>d.id===last)?.id||docs[0].id);}scheduleSync();}
await installIncomingShares({native,dialog:$('dialog'),modal,close,report,getCurrent:()=>current,onText:study.showAdd,onPdf:async r=>importBytes(r.name,await readTransfer(native,r)),onImage:async r=>{const file=new File([await readTransfer(native,r,20*1024*1024)],r.name,{type:r.mimeType});selectTool('objects');await objectEditor.insertImage(file);}});

if(!embedded&&window.parent===window&&typeof window.notebooksDevice?.takeQuickNote==='function'){window.addEventListener('quickNoteRequested',()=>void consumeQuickNote());void consumeQuickNote();}
