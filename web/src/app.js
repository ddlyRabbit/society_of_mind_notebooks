import {scrollJumps} from './scroll-jumps.js';
import {installPhoneEditor} from './phone-editor.js';
import {localAI,mountLocalAIPanel,sizeText} from './local-ai.js';
import {NotebookLock} from './notebook-lock.js';
import {createReliabilityUI} from './reliability-ui.js';
import {installAccountUI} from './account.js';
import {createAccountView,hasAccountView,drawFace} from './account-view.js';
import {createAccountPhoto,drawPhoto} from './account-photo.js';
import './native-device.js';
import {createUpdatesUI} from './updates.js';
import {createReleasePolicyGate,prepareWebRelease} from './release-policy.js';
import {cloudConfig} from './config.js';
import {stayAwake} from './stay-awake.js';
import {followMeetings,worksHidden} from './keep-going.js';
import {releasePolicyPublicKey,notebooksWebBuild} from './release-policy-config.js';
import {mountReleasePolicyBanner} from './release-policy-ui.js';
import {logWork,lastTextBackend} from './speed-log.js';
import {createMembershipClient,membershipPanel} from './membership-client.js';
import {membershipRequired} from './membership-key.js';
import {Library,readTransfer,writeTransfer,MAX_PDF_BYTES,publicPdfTitle,sha256} from './library.js';
import {InkStore,renderInk,penStroke,pencilPoint,MARKER_POINTS} from './ink.js';
import {usedBeforeWelcome} from './primary-language.js';
import {MeetingStorage,MeetingCloud} from './meeting-storage.js';
import {meetingInfo} from './meeting-header.js';
import {latestSummary} from './meeting-details.js';
import {mountFindBar} from './find-bar.js';
import {openColorPicker} from './color-picker.js';
import {importVault} from './obsidian-import.js';
import {vaultGuide} from './vault-guide.js';
import {outlineNumbers} from './text-blocks.js';
import {EditOrder} from './edit-order.js';
import {FONTS,isFont,ensureFonts,DEFAULT_FONT} from './fonts.js';
import {openFontMenu} from './font-menu.js';
import {Glide,Speed,installTouchpadGlide} from './glide.js';
import {StrokeSizes,openStrokeSize,SIZED} from './stroke-size.js';
import {openContextMenu} from './context-menu.js';
import {createTour,TOUR} from './tour.js';
import {openWelcome} from './welcome-ui.js';
import {isNew,welcomed,makeStarters,settleStarters,joiningFolders,forgetWelcome} from './starter-workspace.js';
import {structurePlan,originalPlan,templateOf,planEvents} from './starter-notebooks.js';
import {takeDroppedFiles} from './file-drop.js';
import {FolderLocks,makeLock} from './folder-lock.js';
import {exportEverything} from './bulk-export.js';
import {sheetPoint,sheetPick,sheetBounds,sheetChanges} from './sheet-lasso.js';
import {erasePath,selectLasso,selectionBounds,transformSelection,shapePoints} from './ink-tools.js';
import {fold} from './search-index.js';
import {createStudyUI,matchesStudy,sortStudy,sharedText,installIncomingShares,openReference} from './study.js';
import {ObjectEditor,prepareImage,headingsOf,captionLayout,objectAt} from './objects.js';
import {openPlan,closePlan,emptyAround,wayPlan,FOOT} from './page-space.js';
import {keepCaretInView} from './keep-caret.js';
import {createAgreement,askForAgreement} from './agreement.js';
import {placeLeft,FULL} from './places.js';
import {createPeople,chooseDevice,countInstall,want} from './people.js';
import {installSpeechChipTrial} from './speech-chip.js';
import {watchHands} from './hands.js';
import {onPhone} from './phone-gemma.js';
import {recognitionStatus,openReader,installRecognitionModel,recognizeHandwriting,ensureHandwritingFont,prepareRecognition} from './handwriting.js';
import {buildPageCleanup,projectPageCleanup,planTextRegions} from './page-cleanup.js';
import {installPencilAdapter} from './native-pencil-adapter.js';
import * as standaloneCloud from './cloud.js';
import {createStandaloneGoogleDrive} from './web-google-drive.js';
import {createStandaloneMicrosoftDrive,combineWebCloud} from './web-microsoft-drive.js';
import {webCloudConfig} from './web-cloud-config.js';
import {CourseNotebooks,pagesFor} from './course-notebooks.js';
import {CoursePdfs,isCoursePdf} from './course-pdfs.js';
import {SearchUI} from './search-ui.js';
import {StorageActionUI,StorageSyncQueueUI} from './storage-action-ui.js';
import {SECTION_TEMPLATES,mountSectionTemplate} from './section-templates.js';
import {collectSectionNoteEvidence} from './meeting-note-evidence.js';
import {createRecordingJournal} from './meeting-recording-journal.js';
import {activeCapture,mountRecordingIndicator,captureJournalBusy} from './meeting-capture.js';
import {finalizedMeetingEligible} from './meeting-processing-eligibility.js';
import {scopeHash as meetingScopeHash,sortedRecords as meetingRecords,CHUNKS as MEETING_CHUNKS} from './meeting-model.js';
import {createNativeMeetingAudioContext} from './native-meeting-audio.js';
import {sectionsFor,sectionForPage,recordCurrent,canConvertSection,blockSpot} from './section-model.js';
import {folderScope,reduceFolders} from './folder-model.js';
import {createFolderUI} from './folder-ui.js';
const embedded=window.parent!==window&&new URLSearchParams(location.search).get('embed')==='1';
const browserOnly=!embedded&&!globalThis.Capacitor?.isNativePlatform?.()&&!globalThis.Capacitor?.Plugins?.WorkspaceNative;
const standaloneWeb=browserOnly&&window.parent===window;
const webDrive=standaloneWeb?createStandaloneGoogleDrive({provider:standaloneCloud,config:webCloudConfig.google}):null;
const webOneDrive=standaloneWeb?createStandaloneMicrosoftDrive({provider:standaloneCloud,config:webCloudConfig.microsoft}):null;
const cloud=embedded?(await import('./host-cloud.js')).studyDriveAdapter:standaloneWeb?combineWebCloud(standaloneCloud,webDrive,webOneDrive):standaloneCloud;
const hostSend=message=>{if(embedded)window.parent.postMessage(message,location.origin);};

import {SyncEngine,inkDocumentId,dateWords} from './sync.js';
import {DriveNews,OFTEN,APART} from './drive-news.js';
import {SyncSchedule,SYNCING,FAILED,SIGN_IN,SYNCED,WAITING_PDF} from './sync-schedule.js';
import {loadPdf,loadPdfFromLibrary,drawPaper,NOTE_SIZE,exportAnnotated,pageSelection} from './reader.js';
import {shareOutput,exportResultMessage,copiesFiles} from './share-output.js';
import {abortIfNeeded} from './pdf-byte-source.js';
import {prepareLink,checkedLink,fallbackInstructions} from './link-import.js';
import {scanImage,renderScanPage,buildScannedPdf,SCAN_LIMITS,validateCrop} from './document-scan.js';
import {setPaperDepth,pageGeometry,cleanPaper,withoutBackground,MIN_SPACING,MAX_SPACING,DEFAULT_SPACING,rowShare} from './paper.js';
import {ContinuousPages,pageRatio,renderPagePreview} from './continuous-pages.js';
const $=id=>document.getElementById(id);
// The name moves between notebooks with the page, so it is not always in the document.
const titleBlock=$('titleBlock'),docName=$('docName');

const native=window.Capacitor?.Plugins?.WorkspaceNative;
// The phone and tablet layout: the Android, iPhone and iPad apps, and any phone's or tablet's browser. An iPad says it is a Mac.
const phoneApp=window.Capacitor?.isNativePlatform?.()===true&&['android','ios'].includes(window.Capacitor.getPlatform?.());
const android=!embedded&&(phoneApp||window.Capacitor?.getPlatform?.()==='android'||!window.Capacitor?.isNativePlatform?.()&&(/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||navigator.maxTouchPoints>1&&(/Macintosh/.test(navigator.userAgent)||matchMedia('(hover:none) and (pointer:coarse)').matches)));
const phoneSize=matchMedia('(max-width:600px), (max-height:500px) and (max-width:960px)');
const phonePaper=()=>android&&phoneSize.matches&&current?.type==='notebook'&&continuous.enabled&&!writingMode;
let phoneEditor=null,drawAvailable=!android;
if(android){document.body.classList.add('android-notes','no-pen');setPaperDepth(.825);}
const releasePolicy=createReleasePolicyGate({publicKey:embedded?null:releasePolicyPublicKey,identify:async()=>{
 if(!window.Capacitor?.isNativePlatform?.())return {app:'notebooks',platform:'web',channel:'web',build:notebooksWebBuild};
 const info=await native?.releasePolicyInfo?.();return info?.versionCode!==undefined?{app:info.app,platform:info.platform,channel:info.channel,build:info.versionCode}:info;
}});

const policyAdmission=releasePolicy.refresh();
const updateRequired=()=>releasePolicy.required||(embedded&&window.parent.learnReleasePolicy?.required===true);
let membershipIdentity=null,hostWritable=false,editorWriteSession=null;
const membershipScope=()=>membershipIdentity?.canonicalId||'guest';
// The canonical Learn-origin web copy may use the existing first-party
// Learn cookie; an arbitrary standalone origin never receives/reuses it.
function learnAccount(){if(location.origin!=='https://learn.societyofmind.co')return null;try{const a=JSON.parse(localStorage.getItem('cpp-refresh-account-v1')||'{}');return a.cookie===true&&/^\d{1,20}$/.test(String(a.user?.id||''))?a:null;}catch{return null;}}
const learnMembershipRequest=(path,options={})=>{if(location.origin!=='https://learn.societyofmind.co')throw Error('Membership verification is not available on this browser origin.');const a=learnAccount();return fetch('https://api.societyofmind.co'+path,{...options,credentials:a?'include':'omit',headers:{...options.headers,...(a?{'X-Learn-Account':String(a.user.id)}:{})},redirect:'error',signal:AbortSignal.timeout(10000)});};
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
const membership=embedded?null:createMembershipClient({app:window.Capacitor?.isNativePlatform?.()&&window.Capacitor?.getPlatform?.()==='macos'?'notebooks-macos':'notebooks',identity:()=>membershipIdentity?.canonicalId||null,scope:membershipScope,request:(path,options)=>{
 if(window.somAccount?.requestMembership&&globalThis.Capacitor?.isNativePlatform?.())return window.somAccount.requestMembership(path,options);
 return learnMembershipRequest(path,options);
},onChange:state=>{const b=$('membershipOpen');if(b)b.hidden=!state.enabled;}});
function canEditWorkspace(){if(updateRequired())return false;return embedded?hostWritable:!!editorWriteSession?.writable&&editorWriteSession.stillCurrent();}
function blockedEdit(){toast('Read-only workspace. Your existing work can still be opened and exported.');}
async function checkNewWorkspace(){
 await policyAdmission;
 if(updateRequired()){blockedEdit();return false;}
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
 const editing=['pen','pencil','highlighter','strokeSize','eraser','undo','redo','color','width','penKind','eraseKind','shapeKind','lasso','insertText','insertImage','insertCamera','insertTable','bulletList','numberList','todoList','lineSpacing','paperStyle','cleanInk','recordAudio','capturePdf','addPage','addMeeting','heading1','heading2','heading3'];
 for(const id of editing){const b=$(id);if(b)b.disabled=!allowed||(id==="rename"&&Boolean(currentPrivatePdf));}
 if(!allowed&&!['pan','objects'].includes(tool))selectTool('pan');
}
async function membershipForeground(){
 if(embedded)return;
 await refreshMembershipIdentity();try{const state=await membership.refresh(true);if(state.enabled&&state.signedIn&&membership.native&&!state.offline&&(!state.premium||state.purchaseInProgress))await membership.recover();}catch{}
}

const library=new Library();await library.open();const ink=await InkStore.open();const sync=new SyncEngine(library,ink,{cloudAdapter:cloud,admitSync:()=>!updateRequired()&&releasePolicy.canStart()});const courses=new CourseNotebooks({library,ink,cloudAdapter:cloud,sync});const privatePdfs=new CoursePdfs({library,cloudAdapter:cloud,sync});sync.onDiscovery=async()=>{await reconcileDriveView();await refreshLibrary();};
let selectedInk=[],inkMove=null,pencilAdapter=null,pencilReady=false,pendingOpen=null,readyGeometry=null,resizePending=false,resizeEpoch=0,inputFinishing=0,syncViewPending=false,syncViewRefreshing=false,syncViewEpoch=0,renderedRawInk=null;const syncAssetRefreshKeys=new Set();
function setPageReady(ready,message='Loading page…',rendering=!ready){pencilReady=ready;phoneEditor?.layout();const frame=$('pageFrame'),area=$('pageArea'),loading=$('pageLoading');frame.dataset.pageReady=String(ready);area.setAttribute('aria-busy',String(rendering));$('inkCanvas').setAttribute('aria-disabled',String(!ready));loading.textContent=message;loading.hidden=ready;if(ready)updateReadOnly();if(!$('writingWindow').hidden)updateWritingLineControls(ready);pencilAdapter?.refresh();}
let searchUI=null,searchHighlight=null;const maskedLockedIds=new Set();
let libraryGeneration=0,docs=[],privateCourses=[],currentPrivatePdf=null,current=null,pageIndex=0,strokes=[],pdf=null,renderTask=null,renderVersion=0,tool=android?'objects':'pen',drawing=null,busy=false,zoom=1,toastTimeout,fitSize={w:0,h:0};
const PAPER_STYLES=[['blank','Plain'],['ruled','Ruled'],['grid','Squared'],['dot','Dotted'],['isometric','Isometric']];
const color=$('color'),width=$('width'),paper=$('paperCanvas'),canvas=$('inkCanvas'),ctx=canvas.getContext('2d'),base=$('baseInkCanvas'),baseCtx=base.getContext('2d');
// An account is connected and its terms are not answered yet; see connectStorage.
let agreeing=false;
// A dialog covers everything outside it, so while one is open the message is shown in it.
// The dialog may be taken away with the message still in it, so the message is held on to here.
const toastBox=$('toast');
function placeToast(){const host=[...document.querySelectorAll('dialog[open]')].at(-1)||document.body;if(toastBox.parentNode!==host)host.append(toastBox);}
document.addEventListener('close',placeToast,true);
function toast(message){placeToast();toastBox.textContent=String(message);toastBox.classList.add('show');clearTimeout(toastTimeout);toastTimeout=setTimeout(()=>toastBox.classList.remove('show'),4500);}
function report(error){console.error(error);toast(error?.message||'Something went wrong. Your local work has not been removed.');}
function safe(fn){return async(...args)=>{try{return await fn(...args);}catch(e){report(e);}};}
function el(tag,text,attrs={}){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;for(const [k,v]of Object.entries(attrs)){if(k==='class')e.className=v;else if(k==='type')e.type=v;else e.setAttribute(k,v);}return e;}
function icon(name){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),use=document.createElementNS(ns,'use');svg.setAttribute('class','ui-icon');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');use.setAttribute('href','#i-'+name);svg.append(use);return svg;}
function button(text,fn,klass=''){const b=el('button',text,{class:klass,type:'button'});b.onclick=safe(fn);return b;}
function field(label,input){const l=el('label',undefined,{class:'field'});l.append(el('span',label),input);return l;}
function input(value='',type='text'){const i=el('input',undefined,{type});i.value=value;return i;}
function select(values){const s=el('select');for(const [v,t]of values)s.add(new Option(t,v));return s;}
let thumbnailSession=null,dialogRevision=0,meetingTemplateAbort=null;
function cancelMeetingTemplate(){meetingTemplateAbort?.();meetingTemplateAbort=null;}
const ownsDialog=revision=>$("dialog").open&&dialogRevision===revision;
function disposeThumbnails(){thumbnailSession?.();thumbnailSession=null;}
function modal(title,...nodes){cancelMeetingTemplate();++dialogRevision;disposeThumbnails();pencilAdapter?.cancel();$('dialogTitle').textContent=title;$('dialogBody').replaceChildren(...nodes);if(!$('dialog').open)$('dialog').showModal();pencilAdapter?.refresh();return $('dialogBody');}
let pdfDialogOperation=null,preparedPdfExport=null;
function close(){cancelMeetingTemplate();++dialogRevision;notebookLock?.cancelPending();disposeThumbnails();if(pdfDialogOperation)pdfDialogOperation.abort();preparedPdfExport=null;if($('dialog').open)$('dialog').close();pencilAdapter?.refresh();}
$('dialog').addEventListener('cancel',()=>{cancelMeetingTemplate();++dialogRevision;notebookLock?.cancelPending();pdfDialogOperation?.abort();preparedPdfExport=null;});
function closePdfProgress(controller){if(pdfDialogOperation===controller){pdfDialogOperation=null;close();}}
function pdfProgressDialog(title,controller,message){
 const status=el('p',message,{role:'status','aria-live':'polite'}),bar=el('progress',undefined,{max:'100','aria-label':title});bar.style.width='100%';pdfDialogOperation=controller;
 modal(title,status,bar,actions(button('Cancel',()=>{controller.abort();status.textContent='Cancelling safely…';})));
 return (text,loaded,total)=>{if(pdfDialogOperation!==controller||controller.signal.aborted)return;status.textContent=text;if(Number.isFinite(total)&&total>0)bar.value=Math.max(0,Math.min(100,loaded/total*100));else bar.removeAttribute('value');};
}
const phaseLabel=p=>p.phase==='verifying'?'Verifying private PDF copy':['downloading','download'].includes(p.phase)?'Downloading PDF':p.phase==='reading'?'Preparing visible PDF pages':'Opening PDF';
$('dialogClose').onclick=close;
function actions(...buttons){const d=el('div',undefined,{class:'form-actions'});d.append(...buttons);return d;}
// On the web and on computers everything below the notebooks sits behind one button. Lines about finished work go with it.
const accountView=!android&&hasAccountView({embedded})?createAccountView({library:$('library'),el,icon,closed:()=>{if(!vaultJob)vaultStatus('');if(!exportJob)exportStatus('');}}):null;
// The Android drawer has a view of its own for the account; it says here how to show a person.
let androidPerson=null;
const accountPhoto=accountView||android?createAccountPhoto({link:id=>standaloneCloud.accountPhotoLink('google',{accountId:id}),picture:async url=>globalThis.somDesktop?.native&&native?.googlePhoto?(await native.googlePhoto({url})).picture:drawPhoto(url),changed:()=>void renderStorage()}):null;
const updatesUI=createUpdatesUI({modal,actions,button,el,close,entry:$('updatesOpen'),dialog:$('dialog'),report,available:yes=>accountView?.update(yes)});
$('updatesOpen').onclick=updatesUI.open;
if(!embedded)installAccountUI({entry:$('accountOpen'),modal,actions,button,el,close,report});
updatesUI.startForegroundChecks();
function currentPage(){return current?.pages?.[pageIndex];}
$('pageFrame').addEventListener('pointerdown',()=>{if(searchHighlight)clearSearchHighlight();},{capture:true});
function clearSearchHighlight(){document.querySelector('.search-hit-layer')?.remove();searchHighlight=null;}
function showSearchHighlight(boxes){clearSearchHighlight();if(!boxes?.length||!currentPage())return;const layer=el('div',undefined,{class:'search-hit-layer','aria-label':'Search match'});for(const r of boxes){const b=el('i');Object.assign(b.style,{left:r.x*100+'%',top:r.y*100+'%',width:r.w*100+'%',height:r.h*100+'%'});layer.append(b);}$('pageFrame').append(layer);searchHighlight={doc:current.id,page:currentPage().id};layer.firstElementChild?.scrollIntoView({block:'center',inline:'nearest'});}
async function searchNavigate(docId,pageId,boxes,scope){
 const allowed=async d=>d&&!d.deleted&&!d.trashed&&await searchUI.scopeFor(d,await cloud.listConnections().catch(()=>[]))===scope;
 const d=await library.get(docId);if(!await allowed(d))throw Error('Search result is no longer available.');
 if(!pageId){await openDoc(docId);if(current?.id===docId&&!await allowed(await library.get(docId)))await clearCourseView();return;}
 const target=d.pages.findIndex(p=>p.id===pageId);if(target<0)throw Error('Search page no longer exists.');
 pageIndex=target;zoom=1;
 if(!await openDoc(docId,{keepPage:true}))return;
 if(current?.id!==docId)return;if(!await allowed(await library.get(docId))){await clearCourseView();return;}
 if(currentPage()?.id!==pageId){const latest=current.pages.findIndex(p=>p.id===pageId);if(latest<0)throw Error('Search page no longer exists.');pageIndex=latest;await showPage();}
 if(current?.id===docId&&currentPage()?.id===pageId&&pencilReady)showSearchHighlight(boxes);
}

// Meetings (and any other structured block) are part of the page flow. Every
// block in the open notebook stays mounted above its first page.
const sectionPanels=new Map();
function stopSectionPanel(id=null){
 for(const [key,old] of [...sectionPanels]){if(id!==null&&key!==id)continue;sectionPanels.delete(key);old.controller.abort();try{old.cleanup?.();}catch(e){report(e);}old.inkListeners.clear();old.changeListeners.clear();continuous.setInset('section:'+key,null,null);}
 // The observer never reports a meeting that is gone, and the floating recording bar would stay hidden.
 if(!document.querySelector('.meeting-bar .meeting-live'))document.body.classList.remove('meeting-in-view');
}
let meetingAuthorityEpoch=0,processingScanGeneration=0,processingScanning=false,processingScanPending=false;const processingJournals=new Map();
function invalidateMeeting(reason,docId=null){driveComplete.clear();processingScanGeneration++;for(const journal of processingJournals.values())if(!docId||journal.docId===docId)journal.dispose();try{window.notebooksMeetingProcessing?.invalidate?.({docId,reason});}catch(e){report(e);}if(!docId||activeCapture()?.docId===docId)meetingAuthorityEpoch++;try{const task=window.notebooksMeetingLifecycle?.invalidate?.({docId,reason});task?.catch?.(report);}catch(e){report(e);}}
function renderSectionControls(){if(current?.type!=='notebook')stopSectionPanel();}
async function sectionAuthority(docId,sectionId=null,{write=false}={}){
 const live=await library.get(docId);
 if(!live||live.deleted||live.trashed||current?.id!==docId||sectionId&&!sectionsFor(current).some(s=>s.id===sectionId)||write&&!canEditWorkspace()||!await notebookLock.canRead(docId))throw Error('This notebook changed. Try again.');
 const auth=await reliability.authority(live);
 if(current?.id!==docId||write&&!canEditWorkspace()||!await notebookLock.canRead(docId))throw Error('Notebook, section or permissions changed.');
 return {doc:live,binding:auth.local?null:auth,lockTokens:[...(live.lockTokens||[])]};
}
function meetingUpdateRequired(){return updateRequired();}
async function processingQueue(){if(embedded||meetingUpdateRequired())return null;if(window.notebooksMeetingProcessing)return window.notebooksMeetingProcessing;try{const module=await import('./meeting-processing-queue.js');module.installMeetingProcessing?.();return window.notebooksMeetingProcessing||{enqueue:module.enqueueMeetingProcessing,invalidate:module.invalidateMeetingProcessing};}catch{return null;}}
async function makeProcessingJournal(docId,sectionId,recordingId,{grant=null}={}){
 if(embedded||meetingUpdateRequired())throw Error('Open an up-to-date standalone Notebooks app for processing');const key=JSON.stringify([docId,sectionId,recordingId]),old=processingJournals.get(key);if(old&&!old.signal.aborted)return old;
 const identity=membershipScope(),controller=new AbortController(),initialDoc=await library.get(docId);if(!initialDoc||initialDoc.deleted||initialDoc.trashed||!await notebookLock.canRead(docId))throw Error('Recording notebook unavailable');const a=await reliability.authority(initialDoc),binding=a.local?null:a,lockTokens=[...(initialDoc.lockTokens||[])];
 const start=sectionsFor(initialDoc).find(s=>s.id===sectionId)?.records?.meetingSessions?.[recordingId];if(!start)throw Error('Recording section unavailable');if(!grant){if(membership.requiresVerification())await refreshMembershipIdentity();grant=await membership.beginWriteSession();}
 if(identity!==membershipScope()||!grant?.writable||!grant.stillCurrent())throw Error('Recording account or entitlement changed');
 const check=async()=>{if(meetingUpdateRequired()||controller.signal.aborted||identity!==membershipScope()||!grant.stillCurrent()||!grant.writable)throw Error('Processing authority changed');const doc=await library.get(docId);if(!doc||doc.deleted||doc.trashed||!await notebookLock.canRead(docId))throw Error('Recording notebook unavailable');const scope=await reliability.authority(doc),now=scope.local?null:scope,section=sectionsFor(doc).find(s=>s.id===sectionId);if(controller.signal.aborted||identity!==membershipScope()||!grant.stillCurrent()||folderScope(now)!==folderScope(binding)||JSON.stringify(doc.lockTokens||[])!==JSON.stringify(lockTokens)||!section?.records?.meetingSessions?.[recordingId]||section.records?.meetingAudioDeletion?.[recordingId]||!section.pageIds.length)throw Error('Recording account, section or lock changed');return {doc,section,binding:now,lockTokens};};
 const journal={docId,sectionId,recordingId,binding,cloud,signal:controller.signal,dispose(){controller.abort();if(processingJournals.get(key)===journal)processingJournals.delete(key);},authorize:async()=>{const a=await check();return {docId,sectionId,binding:a.binding,lockTokens:a.lockTokens};},getRecords:async()=>{const records=(await check()).section.records||{},own={};for(const [collection,values] of Object.entries(records))own[collection]=Object.fromEntries(Object.entries(values).filter(([id,v])=>v?.recordingId===recordingId));return structuredClone(own);},
  putRecord:async(collection,id,value,expected)=>{if(!['meetingSessions','meetingTranscript','meetingTranscriptState','meetingText','meetingSummary'].includes(collection)||value?.recordingId!==recordingId||(['meetingSessions','meetingSummary'].includes(collection)&&id!==recordingId))throw Error('Invalid detached processing record');const a=await check(),existing=recordCurrent(a.doc,sectionId,collection,id);if(existing&&existing.recordingId!==recordingId)throw Error('Recording record belongs to another session');const updated=await library.putSectionRecord(docId,sectionId,collection,id,value,a,expected===undefined?existing:expected);await check();scheduleSync();refreshSoon();return structuredClone(recordCurrent(updated,sectionId,collection,id));},
  /** Rows of one kind of work at once: see putWhole in the queue. */
  putRecords:async rows=>{for(const r of rows)if(!['meetingTranscript','meetingTranscriptState'].includes(r.collection)||r.value?.recordingId!==recordingId)throw Error('Invalid detached processing record');const a=await check();await library.putSectionRecords(docId,sectionId,rows,a);await check();scheduleSync();refreshSoon();},
  // The other parts of this meeting, so a summary covers the whole of it.
  getOtherParts:async()=>{const r=(await check()).section.records||{};return {sessions:Object.values(r.meetingSessions||{}).filter(x=>x.recordingId!==recordingId).map(x=>({id:x.recordingId,startedAt:x.startedAt,elapsedMs:x.elapsedMs})),blocks:Object.values(r.meetingText||{}).filter(t=>t.recordingId!==recordingId).map(t=>({recordingId:t.recordingId,startMs:t.startMs,text:t.text})),info:meetingInfo(r),summary:latestSummary(r)};},
  getAudioContext:async()=>{const a=await check(),workspaceId=a.section.records?.meetingSessions?.[recordingId]?.audioWorkspaceId;if(!workspaceId)return null;const context=await createNativeMeetingAudioContext({library,docId,sectionId,authorize:check,create:false});if(context?.workspaceId!==workspaceId)throw Error('Original portable audio workspace unavailable');return context;},
  getSummaryNoteEvidence:({recordingId:id}={})=>{if(id!==recordingId)throw Error('Wrong processing session');return collectSectionNoteEvidence({docId,sectionId,recordingId,authorize:check,readInk:(d,p)=>ink.getPage(inkDocumentId(d),p),signal:controller.signal,language:cleanupLanguage,allowLocalOCR:true});}};
 await check();const competing=processingJournals.get(key);if(competing&&!competing.signal.aborted){journal.dispose();return competing;}processingJournals.set(key,journal);return journal;
}
async function enqueueDetachedProcessing(docId,sectionId,recordingId,grant){const queue=await processingQueue();if(!queue?.enqueue)return;const journal=await makeProcessingJournal(docId,sectionId,recordingId,{grant});const r=(await journal.getRecords()).meetingSessions?.[recordingId];if(!r?.processing||!['queued','running'].includes(r.processing.state)||!finalizedMeetingEligible(r)){journal.dispose();return;}void Promise.resolve(queue.enqueue(journal)).catch(()=>journal.dispose());}
async function scanMeetingProcessing(){if(embedded||meetingUpdateRequired()||document.visibilityState!=='visible'&&!worksHidden())return;if(processingScanning){processingScanPending=true;return;}processingScanning=true;const generation=processingScanGeneration;try{const queue=await processingQueue();for(const doc of await library.list()){if(generation!==processingScanGeneration)return;if(doc.type!=='notebook'||doc.trashed||doc.deleted||!await notebookLock.canRead(doc.id))continue;let authority;try{authority=await reliability.authority(doc);}catch{continue;}const binding=authority.local?null:authority;let origin;try{origin=localStorage.getItem('som-meeting-device');}catch{}if(!origin)continue;for(const section of sectionsFor(doc))for(const session of Object.values(section.records?.meetingSessions||{})){if(generation!==processingScanGeneration)return;if(!queue?.enqueue||!finalizedMeetingEligible(session)||!['queued','running'].includes(session.processing?.state)||session.processing.origin!==origin||section.records?.meetingAudioDeletion?.[session.recordingId])continue;try{const journal=await makeProcessingJournal(doc.id,section.id,session.recordingId);if(generation!==processingScanGeneration){journal.dispose();return;}void Promise.resolve(queue.enqueue(journal)).catch(()=>journal.dispose());}catch{/* locked, unavailable or read-only; resume after authorized reopen */}}}}finally{processingScanning=false;if(processingScanPending){processingScanPending=false;queueMicrotask(()=>void scanMeetingProcessing());}}}
function sectionSignature(section){return JSON.stringify([section.title,section.type,section.records,section.pageIds]);}
// Never cut through a word or a line of text: slide to the nearest clear gap.
async function occupiedBands(doc,pageId){
 const spot={pageId},busy=[];
 for(const o of doc.objects||[])if(o.pageId===spot.pageId&&!o.paperBackground)busy.push([o.y,o.y+o.h+captionShare(o)]);
 for(const s of await ink.getPage(inkDocumentId(doc),spot.pageId)){let a=1,z=0;for(const p of s.points){a=Math.min(a,p.y);z=Math.max(z,p.y);}busy.push([a-s.width,z+s.width]);}
 // Merge once per page. The drag loop should never re-sort every ink
 // stroke, or place the meeting inside a tall image or paragraph.
 const merged=[];
 for(const [start,end] of busy.sort((a,b)=>a[0]-b[0])){
  const a=Math.max(0,Math.floor(start*1e4)/1e4),z=Math.min(1,Math.ceil(end*1e4)/1e4),last=merged.at(-1);
  if(last&&last[1]>a)last[1]=Math.max(last[1],z);
  else merged.push([a,z]);
 }
 return merged;
}
async function clearSpot(doc,spot,up=false){
 if(!(spot.y>0))return spot;
 return snapSpot(doc,spot,await occupiedBands(doc,spot.pageId),up);
}
// A meeting let go over writing lands below it. Only the up arrow key goes to the top of it.
function snapSpot(doc,spot,busy,up=false){
 if(!spot?.y||!busy)return spot;
 const band=busy.find(([a,z])=>spot.y>a&&spot.y<z);
 if(!band)return spot;
 const [a,z]=band;
 const y=up?a:z;
 if(y<1)return {...spot,y};
 const next=doc.pages[doc.pages.findIndex(p=>p.id===spot.pageId)+1];
 return {pageId:next?.id||'@end',y:0};
}
/** Pages go to Trash, never straight to deletion. */
async function trashPages(ids,message,options={}){
 const doc=current;if(!canEditWorkspace()||!doc||viewRefreshBlocked()&&!objectEditor.editing)return;await objectEditor.commitText();if(!doc.pages.some(p=>!ids.includes(p.id)))await appendPage();
 const open=currentPage()?.id,at=pageIndex;let updated=current;for(const id of ids)updated=await library.trashPage(doc.id,id,options);if(current?.id!==doc.id)return;
 current=updated;const kept=current.pages.findIndex(p=>p.id===open);pageIndex=kept>=0?kept:Math.max(0,Math.min(at,current.pages.length-1));await showPage();await refreshLibrary();scheduleSync();toast(message);
}
$('removePage').onclick=safe(()=>trashPages([currentPage().id],'Page moved to Trash.'));
let draggingBlock=false;
async function moveBlock(session,spot,undoFrom=null,up=false){
 const doc=current,section=sectionsFor(doc).find(s=>s.id===session.sectionId);if(!section||!canEditWorkspace())return;
 const clear=undoFrom?spot:await clearSpot(doc,spot,up),old=blockSpot(doc,section);
 if(undoFrom&&(old.pageId!==undoFrom.pageId||old.y!==undoFrom.y))throw Error('This meeting has moved since your last edit.');
 if(clear.pageId!=='@end'&&!doc.pages.some(p=>p.id===clear.pageId))return;if(current?.id!==doc.id||old.pageId===clear.pageId&&old.y===clear.y)return;
 const openId=currentPage()?.id,auth=await sectionAuthority(doc.id,section.id,{write:true}),updated=await library.putSectionRecord(doc.id,section.id,'blockLayout','position',{pageId:clear.pageId,y:clear.y},auth,section.records?.blockLayout?.position??null);if(current?.id!==doc.id)return;
 if(!undoFrom)editOrder.note({sectionId:section.id,before:old,after:{pageId:clear.pageId,y:clear.y}},doc.id,openId);
 current=updated;pageIndex=Math.max(0,current.pages.findIndex(p=>p.id===openId));await ensureSectionPanel();scheduleSync();
}
function dragBlock(grip,session){
 const key='section:'+session.sectionId;
 // Arrow keys nudge by one ruled line.
 grip.addEventListener('keydown',e=>{const step={ArrowUp:-1,ArrowDown:1}[e.key];if(!step)return;e.preventDefault();e.stopPropagation();const v=continuous.insets.get(key);if(!v)return;const last=continuous.rows.at(-1),at=v.pageId==='@end'?last.top+last.h:continuous.topOf(v.pageId,v.y),spot=continuous.spotAt(step>0?at+26:Math.max(0,(v.y?at:at-v.element.offsetHeight-1)-(v.y?v.element.offsetHeight+26:26)));if(spot)void moveBlock(session,spot,null,step<0).catch(report);});
 grip.addEventListener('pointerdown',e=>{
  if(e.button!==0||draggingBlock||!canEditWorkspace())return;
  const v=continuous.insets.get(key),doc=current;if(!v)return;
  e.preventDefault();e.stopPropagation();grip.setPointerCapture(e.pointerId);
  const area=$('pageArea'),card=session.root,rect=card.getBoundingClientRect();
  const rows=continuous.withoutInset(key),start={pageId:v.pageId,y:v.y};
  const listeners=new AbortController(),options={signal:listeners.signal};
  const offsetX=e.clientX-rect.left,offsetY=e.clientY-rect.top;
  // Plain paper where the card would land. The card itself carries no paper with it.
  const gap=el('div',undefined,{class:'drop-gap'});let x=e.clientX,y=e.clientY,target,frame=0,moved=false,lastTime=0;
  draggingBlock=true;void objectEditor.commitText().catch(report);
  function preview(spot){
   if(continuous.insets.get(key)!==v||v.pageId===spot.pageId&&v.y===spot.y)return;
   v.pageId=spot.pageId;v.y=spot.y;continuous.relayout(null);
  }
  function paint(){
   const r=continuous.root.getBoundingClientRect(),top=y-offsetY-r.top;
   // The page opens where the card is and the card stays in that opening, so it never lies over
   // anything: held over the contents or another meeting, it waits below or above it.
   const spot=continuous.besideAt(top,rows);if(!spot)return;
   target=spot;preview(target);
   // Translate the real card, retaining focus, playback and pointer capture.
   const dx=x-offsetX-r.left-parseFloat(card.style.left);
   card.style.transform='translate3d('+dx+'px,0,0)';
   Object.assign(gap.style,{left:card.style.left,top:card.style.top,width:card.style.width,height:v.height+'px'});
  }
  function tick(now){
   if(!moved)return;
   const r=area.getBoundingClientRect(),edge=Math.min(70,r.height/5),dt=Math.min(32,now-lastTime);lastTime=now;
   const scroll=Math.min(0,y-r.top-edge)+Math.max(0,y-r.bottom+edge);
   if(scroll)area.scrollTop+=Math.sign(scroll)*Math.min(1,Math.abs(scroll)/edge)*dt;
   paint();frame=requestAnimationFrame(tick);
  }
  function end(m){
   if(m.pointerId!=null&&m.pointerId!==e.pointerId)return;
   const drop=m.type==='pointerup'&&moved&&current?.id===doc.id&&continuous.insets.get(key)===v;
   if(drop){x=m.clientX;y=m.clientY;paint();}
   cancelAnimationFrame(frame);listeners.abort();draggingBlock=false;
   if(grip.hasPointerCapture(e.pointerId))grip.releasePointerCapture(e.pointerId);
   card.classList.remove('moving');card.style.removeProperty('transform');gap.remove();
   if(!drop||!target){preview(start);return;}
   // Let go: below the writing it was held over (clearSpot).
   void moveBlock(session,target).then(()=>ensureSectionPanel()).catch(error=>{preview(start);report(error);});
  }
  grip.addEventListener('pointermove',m=>{
   if(m.pointerId!==e.pointerId)return;x=m.clientX;y=m.clientY;
   if(moved||Math.hypot(x-e.clientX,y-e.clientY)<4)return;
   moved=true;card.classList.add('moving');continuous.root.append(gap);lastTime=performance.now();tick(lastTime);
  },options);
  for(const name of ['pointerup','pointercancel','lostpointercapture'])grip.addEventListener(name,end,options);
  window.addEventListener('keydown',m=>{if(m.key==='Escape')end(m);},options);
  window.addEventListener('blur',end,options);window.addEventListener('resize',end,options);
  session.controller.signal.addEventListener('abort',end,options);
 });
}
const placePanel=(doc,section,root)=>{const spot=blockSpot(doc,section);continuous.setInset('section:'+section.id,spot.pageId,root,spot.y);};
async function ensureSectionPanel(){
 const doc=current;updateContents();if(doc?.type!=='notebook'||!continuous.enabled){stopSectionPanel();return;}
 const wanted=sectionsFor(doc).filter(s=>s.type!=='handwritten'&&s.pageIds.length);
 for(const [id,panel] of sectionPanels)if(panel.docId!==doc.id||!wanted.some(s=>s.id===id&&s.type===panel.type))stopSectionPanel(id);
 for(const section of wanted){
  const panel=sectionPanels.get(section.id);if(!panel){void mountSectionPanel(doc,section).catch(report);continue;}
  placePanel(doc,section,panel.root);
  tellPanel(panel,section);
 }
}
/** A block that is already on the page gets what has changed in it. */
function tellPanel(panel,section){
 const signature=sectionSignature(section);if(signature===panel.signature)return false;
 panel.signature=signature;panel.setRecords?.(section.records||{});for(const f of panel.changeListeners)try{f();}catch(e){report(e);}return true;
}
/** An open text box holds the page as it is, for as long as it stays open. A meeting beside it still shows what came in. */
async function refreshPanelsBesideText(){
 const id=current?.id,updated=id&&await library.get(id);if(!updated||updated.deleted||updated.trashed||!await notebookLock.canRead(id)||current?.id!==id)return;
 const box=objectEditor.editing?.box,top=box?.getBoundingClientRect().top;let told=false;
 for(const panel of sectionPanels.values()){const section=panel.docId===id&&sectionsFor(updated).find(s=>s.id===panel.sectionId&&s.type===panel.type&&s.pageIds.length);if(section&&tellPanel(panel,section))told=true;}
 // The notes push down what is below them; the line being typed stays where it is on the screen.
 if(told&&box)requestAnimationFrame(()=>requestAnimationFrame(()=>{if(objectEditor.editing?.box===box)$('pageArea').scrollTop+=box.getBoundingClientRect().top-top;}));
}
async function mountSectionPanel(doc,section){
 const controller=new AbortController(),root=el('div'),session={docId:doc.id,sectionId:section.id,type:section.type,signature:sectionSignature(section),revision:0,controller,root,inkListeners:new Set(),changeListeners:new Set(),cleanup:null},owns=()=>!controller.signal.aborted&&sectionPanels.get(section.id)===session;
 const host=el('div'),grip=el('div','⠿',{class:'block-grip',title:'Drag to move this meeting up or down','aria-label':'Move meeting. Use the up and down arrow keys.',role:'button',tabindex:'0'});const remove=button('×',()=>{const s=sectionsFor(current).find(x=>x.id===section.id);if(s&&true)return trashPages(s.pageIds,'Meeting moved to Trash.',{withBlock:true});},'block-remove');remove.title='Delete this meeting';remove.setAttribute('aria-label',remove.title);root.append(grip,host,remove);dragBlock(grip,session);
 sectionPanels.set(section.id,session);placePanel(doc,section,root);
 const initial=await sectionAuthority(doc.id,section.id);if(!owns())return;
 const check=async({write=false}={})=>{if(!owns())throw Error('This notebook was closed.');const now=await sectionAuthority(doc.id,section.id,{write});if(folderScope(now.binding)!==folderScope(initial.binding)||JSON.stringify(now.lockTokens)!==JSON.stringify(initial.lockTokens)||!owns())throw Error('Storage or lock changed. Reopen this notebook.');return now;};
 const records=structuredClone(section.records||{}),subscribe=(list,fn)=>{if(typeof fn!=='function')throw Error('Invalid section listener');list.add(fn);return ()=>list.delete(fn);};
 session.setRecords=next=>{session.revision++;for(const k of Object.keys(records))delete records[k];Object.assign(records,structuredClone(next));};
 function commit(updated,{own=true}={}){
  if(!owns())return;
  const live=sectionsFor(updated).find(s=>s.id===section.id);if(!live)return;
  const selected=currentPage()?.id,signature=sectionSignature(live),news=signature!==session.signature;current=updated;pageIndex=Math.max(0,current.pages.findIndex(p=>p.id===selected));session.signature=signature;
  if(own||news){session.setRecords(live.records||{});updateContents();}
  // Only looking whether something was written is no change, and costs nothing more.
  if(own){scheduleSync();refreshSoon();}
 }
 const ctx={doc,section,records,signal:controller.signal,library,cloud,notify:toast,report,embedded,allowRecording:!embedded,allowLocalSpeech:!embedded,isUpdateRequired:meetingUpdateRequired,syncDriveAudio:globalThis.somWeb?null:id=>syncDriveRecording(doc.id,section.id,id),trackStorageSync:operation=>{if(updateRequired())throw Error('Update required before syncing.');releasePolicy.assertNew();return syncQueueUI.track(operation);},
  canWrite:()=>owns()&&current?.id===doc.id&&canEditWorkspace(),
  authorize:async(options={})=>{const a=await check(options);return {docId:doc.id,sectionId:section.id,binding:a.binding,lockTokens:a.lockTokens};},
  putRecord:async(collection,id,value,expected)=>{const a=await check({write:true});const updated=await library.putSectionRecord(doc.id,section.id,collection,id,value,a,expected);commit(updated);return structuredClone(recordCurrent(updated,section.id,collection,id));},
  deleteRecord:async(collection,id,expected)=>{const a=await check({write:true});const updated=await library.deleteSectionRecord(doc.id,section.id,collection,id,a,expected);commit(updated);return true;},
  refresh:async()=>{const a=await check();commit(a.doc,{own:false});},
  // Counts up each time records above are brought up to date, whoever wrote them.
  recordsRevision:()=>session.revision,
  getSummaryNoteEvidence:({recordingId}={})=>collectSectionNoteEvidence({docId:doc.id,sectionId:section.id,recordingId,authorize:()=>check(),readInk:(d,id)=>ink.getPage(inkDocumentId(d),id),signal:controller.signal,language:cleanupLanguage,allowLocalOCR:!embedded}),
  createCaptureJournal:async recordingId=>{if(embedded)throw Error('Record in standalone Notebooks');const a=await check({write:true}),grant=editorWriteSession,epoch=meetingAuthorityEpoch,identity=membershipScope();
   const authorize=async()=>{if(epoch!==meetingAuthorityEpoch||identity!==membershipScope()||!grant?.writable||!grant.stillCurrent())throw Error('Recording account or permission changed');const live=await library.get(doc.id);if(!live||live.deleted||live.trashed||!sectionsFor(live).some(s=>s.id===section.id&&s.pageIds.length)||!await notebookLock.canRead(doc.id))throw Error('Recording notebook unavailable');const currentAuthority=await reliability.authority(live),binding=currentAuthority.local?null:currentAuthority;
    if(epoch!==meetingAuthorityEpoch||identity!==membershipScope()||!grant.stillCurrent()||folderScope(binding)!==folderScope(a.binding)||JSON.stringify(live.lockTokens||[])!==JSON.stringify(a.lockTokens))throw Error('Recording account or lock changed');return {doc:live,binding,lockTokens:[...(live.lockTokens||[])]};};
   const journal=createRecordingJournal({library,docId:doc.id,sectionId:section.id,recordingId,authorize}),putState=journal.putState.bind(journal);journal.putState=async state=>{const result=await putState(state);if(['stopped','interrupted'].includes(state.state))scheduleSync();if(state.state==='stopped'){void enqueueDetachedProcessing(doc.id,section.id,recordingId,grant).catch(()=>{});}return result;};return journal;},
  getNativeAudioContext:({create=false}={})=>{if(embedded)throw Error('Portable recording audio requires standalone Notebooks');return createNativeMeetingAudioContext({library,docId:doc.id,sectionId:section.id,authorize:()=>check({write:create}),create});},
  createProcessingJournal:async recordingId=>{await check({write:true});return makeProcessingJournal(doc.id,section.id,recordingId,{grant:editorWriteSession});},
  subscribeInk:fn=>subscribe(session.inkListeners,fn),subscribeChanges:fn=>subscribe(session.changeListeners,fn),
  jumpToPage:async id=>{await check();if(!sectionsFor(current).find(s=>s.id===section.id)?.pageIds.includes(id))throw Error('Page not in this section.');return jumpToPageId(id);}
 };
 let cleanup;try{cleanup=await mountSectionTemplate(host,ctx);}catch(e){if(!controller.signal.aborted)report(e);}
 if(!owns()){cleanup?.();return;}session.cleanup=cleanup;
}
function notifySectionStroke(d,stroke){
 const session=current&&sectionPanels.get(sectionForPage(current,d.page)?.id);if(!session||session.controller.signal.aborted||inkDocumentId(current)!==d.doc)return;
 const value={docId:current.id,sectionId:session.sectionId,pageId:d.page,strokeId:stroke.id,atMs:Date.now()};for(const f of session.inkListeners)try{Promise.resolve(f(value)).catch(report);}catch(e){report(e);}
}
async function addMeeting(position=null){
 // Finish what is being typed first; an open text box used to block this.
 await objectEditor.commitText();for(let i=0;i<20&&viewRefreshBlocked();i++)await new Promise(r=>setTimeout(r,50));
 if(!currentPage()||!canEditWorkspace()||viewRefreshBlocked())return;const target=current,area=$('pageArea'),openId=currentPage().id,middle=area.getBoundingClientRect().top+area.clientHeight/2-continuous.root.getBoundingClientRect().top,spot=position?.pageId?position:continuous.spotAt(middle);
 const last=current.pages.at(-1).id,section=sectionForPage(target,last),auth=await sectionAuthority(target.id,section.id,{write:true});
 const title='Meeting · '+new Date().toLocaleString([],{weekday:'long',day:'numeric',month:'long',year:'numeric',hour:'numeric',minute:'2-digit'}),before=new Set(current.pages.map(p=>p.id));
 let updated=await library.createSection(target.id,{title,type:'meeting',afterPageId:last,replacePlaceholder:false},auth);if(current?.id!==target.id)return;
 const added=updated.pages.find(p=>!before.has(p.id));
 if(current?.id!==target.id)return;current=updated;pageIndex=Math.max(0,current.pages.findIndex(p=>p.id===openId));
 const block=added&&sectionForPage(updated,added.id)?.id;if(block&&spot){const clear=await clearSpot(updated,spot);updated=await library.putSectionRecord(updated.id,block,'blockLayout','position',{pageId:clear.pageId,y:clear.y},await sectionAuthority(updated.id,block,{write:true}));}
 if(current?.id!==target.id)return;current=updated;pageIndex=Math.max(0,current.pages.findIndex(p=>p.id===openId));
 await showPage();await refreshLibrary();const top=continuous.insets.get('section:'+block)?.element;
 if(top){await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));area.scrollTop=Math.max(0,top.offsetTop-Math.max(12,(area.clientHeight-top.offsetHeight)/2));if(!matchMedia('(pointer:coarse)').matches)top.querySelector('.meeting-pad input')?.focus({preventScroll:true});}scheduleSync();
}
$('addMeeting').onclick=safe(addMeeting);
// The floating recorder is only needed while the meeting itself is off screen.
const meetingSight=new IntersectionObserver(entries=>{for(const e of entries)e.target.dataset.seen=String(e.isIntersecting);document.body.classList.toggle('meeting-in-view',Boolean(document.querySelector('.meeting-bar[data-seen="true"] .meeting-live')));},{root:$('pageArea')});
new MutationObserver(()=>{meetingSight.disconnect();for(const n of document.querySelectorAll('.meeting-bar'))meetingSight.observe(n);}).observe($('pageArea'),{childList:true,subtree:true});
// The notebook's name stands at its start, with every heading listed below it.
let contentsSignature='';
function goToHeading(h){
 const top=h.block?continuous.insets.get('section:'+h.block)?.element.offsetTop-8:continuous.topOf(h.pageId,h.y)-24;if(Number.isFinite(top))$('pageArea').scrollTo({top:Math.max(0,top),behavior:'smooth'});
}
/** Every heading and meeting of a notebook, from the top down. */
function contentsOf(doc){
 if(doc.type!=='notebook')return [];const order=new Map(doc.pages.map((p,i)=>[p.id,i])).set('@end',Infinity),meetings=sectionsFor(doc).filter(s=>s.type==='meeting'&&s.pageIds.length).map(s=>{const spot=blockSpot(doc,s);return {level:1,text:meetingInfo(s.records).title||'Untitled meeting',when:s.title,pageId:spot.pageId,y:spot.y||-1,x:0,block:s.id};});
 return [...headingsOf(doc),...meetings].sort((a,b)=>order.get(a.pageId)-order.get(b.pageId)||a.y-b.y||a.x-b.x);
}
const plainStart=(doc,list)=>!list.length||android&&list.length===1&&list[0].block&&list[0].pageId===doc.pages[0].id&&list[0].y===-1;
/** The same list for a PDF or a copy, with its numbers. */
function printedContents(doc){const list=contentsOf(doc);if(plainStart(doc,list))return [];const numbers=outlineNumbers(list.map(h=>h.level));return list.map((h,i)=>({number:numbers[i],level:numbers[i].split('.').length,text:h.text,when:h.when||''}));}
function updateContents(){
 if(!current?.pages.length||!continuous.enabled){contentsSignature='';if(continuous.insets.has('contents'))continuous.setInset('contents',null,null);return;}
 continuous.setInset('contents',current.pages[0].id,titleBlock);const list=contentsOf(current);
 const signature=JSON.stringify([current.id,list]);if(signature===contentsSignature)return;contentsSignature=signature;titleBlock.querySelector('nav')?.remove();if(plainStart(current,list))return;
 const nav=el('nav',undefined,{class:'contents','aria-label':'Contents'}),numbers=outlineNumbers(list.map(h=>h.level));nav.append(el('h2','Contents'));
 for(const [i,h] of list.entries()){const b=el('button',undefined,{type:'button',class:'level-'+numbers[i].split('.').length}),text=el('span',h.text);if(h.when)text.append(el('small',h.when,{class:'contents-when'}));b.append(el('span',numbers[i],{class:'contents-number'}),text);b.onclick=()=>goToHeading(h);nav.append(b);}
 titleBlock.append(nav);
}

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
// Text that grows moves the meetings below it down as it is typed. Where they end up is kept once the text is.
const pushed=new Map();
function pushMeetings(page,top,bottom){
 const at=current?.pages.findIndex(p=>p.id===page)??-1;if(at<0||draggingBlock||spacing)return;let moved=false;
 for(const [key,v] of continuous.insets){
  if(!key.startsWith('section:')||v.pageId!==page||v.y<=top||v.y>=bottom)continue;if(!pushed.has(key))pushed.set(key,{doc:current.id,from:{pageId:v.pageId,y:v.y}});
  const y=Math.ceil((bottom+.004)*1e4)/1e4;if(y<.985)v.y=y;else{v.pageId=current.pages[at+1]?.id||'@end';v.y=0;}moved=true;
 }
 if(moved)continuous.relayout(null);
}
async function keepPushed(){for(const [key,{doc,from}] of [...pushed]){pushed.delete(key);const v=continuous.insets.get(key);if(v&&current?.id===doc&&canEditWorkspace())await moveBlock({sectionId:key.slice(8)},{pageId:v.pageId,y:v.y},from);}}
// Something typed on the last page is followed by another page, as with the pen: once the box is closed. A long note that made
// its last page itself needs none: Undo takes the note and its pages back together.
let wordsOnLast=null,takingBack=false;
function noteWords(d){if(takingBack)return;const last=d.pages.at(-1)?.id,on=doc=>(doc?.objects||[]).filter(o=>o.pageId===last&&o.kind==='text'),now=on(d);if(now.length&&current.pages.some(p=>p.id===last)&&JSON.stringify(now)!==JSON.stringify(on(current))&&now.length>=on(current).length)wordsOnLast=last;}
const objectEditor=new ObjectEditor({library,canvas:$('objectCanvas'),getDoc:()=>current,getPage:currentPage,readAsset:(doc,o)=>sync.ensureAsset(doc.id,o),canEdit:canEditWorkspace,onChange:async (d,{textPage}={})=>{if(current?.id===d.id){noteWords(d);current=d;await keepPushed();
 if(textPage&&pencilReady&&!pendingOpen&&current?.id===d.id&&currentPage()?.id===textPage&&readyGeometry?.docId===d.id&&readyGeometry.pageId===textPage&&objectEditor.pageId===textPage){
  // Keep paper and ink mounted. Recompute neighbouring slices for overflowing text.
  updateHead();continuous.prepare(current,pageIndex,pdf,zoom);
  await objectEditor.show(current,currentPage(),objectEditor.rawInk);
  replayDeferredView();
 }else if(current?.id===d.id)await showPage();
 if(wordsOnLast===d.pages.at(-1)?.id&&!editOrder.madeWithLast(wordsOnLast))growNotebook(wordsOnLast);wordsOnLast=null;}await refreshLibrary();scheduleSync();},onSaved:d=>{if(current?.id===d.id){noteWords(d);current=d;updateContents();}scheduleSync();},onClosed:()=>{void keepPushed().catch(report);replayDeferredView();},onGrow:pushMeetings,onStyle:v=>showTextStyle(v),nextPage:pageAfter,turnTo:id=>jumpToPageId(id),takenOn:async(doc,id)=>(await thingsOn(doc,id)).map(t=>t.object?{...t.object,h:t.bottom-t.top}:{x:0,y:t.top,w:1,h:t.bottom-t.top}),roomAt:(id,y,h)=>roomAt(id,y,h),wayFor:(id,h,doc)=>wayFor(id,h,doc),pages:()=>continuous,together:run=>editOrder.together(run),onPinch:()=>{phoneEditor?.cancel();letHold();touches.clear();panStart=null;activePointer=null;},onRest:()=>replayDeferredView(),report,toast});
let letHold=()=>{};
// The page goes on by itself when it is let go. Which page is the one to write on is decided once it rests.
const glide=new Glide($('pageArea'),{ended:()=>continuous.schedule()}).guard();installTouchpadGlide($('pageArea'),glide);
const letGo=(speed,at,owner=current?.id)=>glide.start(speed.at(at),{while:()=>current?.id===owner&&!pendingOpen});
const continuous=new ContinuousPages({area:$('pageArea'),frame:$('pageFrame'),onSelect:id=>jumpToPageId(id),canSelect:()=>!glide.moving&&!fingerPan&&!draggingBlock&&!spacing&&!phoneEditor?.blocking()&&!viewRefreshBlocked()&&!busy&&!$('dialog').open&&!objectEditor.dialog.open,hasActiveInput:()=>Boolean(stray||objectEditor.editing||drawing||activePointer!==null||inputFinishing||objectEditor.drag||pinch),readInk:(doc,page)=>ink.getPage(inkDocumentId(doc),page.id),readAsset:(doc,o)=>library.asset(doc.id,o.assetHash),report,onPointer:previewPointer,onLayout:()=>findBar?.layout(),frameReady:()=>pencilReady});
watchHands($('pageArea'));
const noteJumps=scrollJumps($('pageArea'),{
 canShow:()=>!!current&&!pendingOpen&&!draggingBlock&&!spacing&&!objectEditor.editing&&!objectEditor.drag&&!drawing&&!pinch,
 otherPages:end=>!continuous.enabled&&pageIndex!==(end?current.pages.length-1:0),
 beforeJump:async end=>{
  const owner=current.id;
  await objectEditor.commitText();
  if(current?.id!==owner||pendingOpen)return false;
  if(!continuous.enabled){
   const target=end?current.pages.at(-1):current.pages[0];
   if(currentPage()?.id!==target.id&&!await jumpToPageId(target.id))return false;
  }
  return current?.id===owner;
 },report
});
$('editor').append(noteJumps.group);
let findBar=null;
findBar=mountFindBar({bar:$('findBar'),area:$('pageArea'),continuous,getDoc:()=>current,getPdf:()=>pdf,readInk:(doc,page)=>ink.getPage(inkDocumentId(doc),page.id),inkIds:doc=>ink.pageIds(inkDocumentId(doc)),panels:()=>[...sectionPanels.values()].map(p=>p.root),report});
$('findText').onclick=()=>findBar.open?findBar.close():findBar.start();
const study=createStudyUI({library,modal,close,report,canEdit:canEditWorkspace,getCurrent:()=>current,getPage:currentPage,onChange:async d=>{if(current?.id===d.id){current=d;updateHead();}await refreshLibrary();scheduleSync();},onJump:async i=>jumpToPageId(current?.pages[i]?.id),onInsertText:async text=>objectEditor.addText(text)});
$('studyOpen').onclick=study.showSources;
const manualCleanup=safe(async()=>{
 if(!canEditWorkspace()){blockedEdit();return;}
 if(!currentPage())return;const d=current.id,pg=currentPage().id,selected=selectedInk.length?strokes.filter(s=>selectedInk.includes(s.id)):strokes;
 if(!selected.length){toast('Write something or lasso handwriting first.');return;}
 const language=select([['en-US','English (US)'],['en-GB','English (UK)'],['hi','Hindi'],['en-IN','English (India)'],['fr-FR','French'],['de-DE','German'],['es-ES','Spanish']]);const status=el('p','Choose a language and recognize the selected ink. The original stays on the page.',{class:'muted'});
 const proceed=async(text='')=>{if(current?.id!==d||currentPage()?.id!==pg)throw Error('Return to the original page first.');close();await ensureHandwritingFont();selectTool('objects');await objectEditor.addText(text,{fontFamily:'handwriting'});};
 const recognize=button('Recognize',async()=>{recognize.disabled=true;try{status.textContent='Checking on-device recognition…';let state=await recognitionStatus(language.value);if(!state.available){status.textContent=(state.reason||'Automatic recognition is unavailable here.')+' You can enter the transcription manually.';return;}
 if(state.requiresDownload&&!state.ready){status.textContent='Reading handwriting needs one download of '+(state.bytes/1e9).toFixed(1)+' GB. Tap Download model to continue.';download.hidden=false;return;}
 status.textContent='Recognizing handwriting…';const result=await recognizeHandwriting(selected,{pageWidth:fitSize.w,pageHeight:fitSize.h,language:language.value,lines:true});await proceed(result.text);
 }catch(e){status.textContent=e.message;}finally{recognize.disabled=false;}},'primary');
 const download=button('Download model',async()=>{download.disabled=true;try{status.textContent='Downloading Gemma 4…';const state=await installRecognitionModel(language.value,{progress:p=>{status.textContent='Downloading Gemma 4 · '+Math.floor(p.loaded/p.total*100)+'%';}});status.textContent=state.ready?'Model ready. Tap Recognize.':'The model is not ready. Try again.';download.hidden=state.ready;}catch(e){status.textContent=e.message;}finally{download.disabled=false;}});download.hidden=true;
 language.onchange=()=>{download.hidden=true;status.textContent='Choose Recognize to check this language.';};
 modal('Clean up handwriting',status,field('Language',language),el('p',selected.length+' strokes. No ink is sent to a server.',{class:'small muted'}),actions(button('Type manually',()=>proceed()),download,recognize));
});

let cleanupLanguage='en-US';try{cleanupLanguage=localStorage.getItem('workspace.handwriting-language')||'en-US';}catch{}
searchUI=new SearchUI({library,ink,sync,cloud,embedded,getDocs:()=>docs.map(d=>isCoursePdf(d)&&!d.lockMasked?{...d,searchAliases:privateCourses.flatMap(c=>c.assets.filter(a=>a.docId===d.id).map(a=>a.title))}:!d.lockMasked&&folderUI.label(d)?{...d,searchAliases:[folderUI.label(d)]}:d),getActivePdf:()=>({id:current?.id,pdf}),getLanguage:()=>cleanupLanguage,dialog:$('dialog'),modal,closeModal:close,el,button,navigate:searchNavigate,onLock:()=>clearSearchHighlight(),canReadLocked:id=>notebookLock.canRead(id),authorizeDoc:async doc=>{if(isCoursePdf(doc))await privatePdfs.assertAccess(doc);else if(doc.course)await courses.assertAccess(doc);else if(embedded)await courses.assertDriveNotebook(doc);else await reliability.authority(doc);return await notebookLock.canRead(doc.id);}});
$('searchContent').onclick=safe(()=>searchUI.open());
const languages=[['en-US','English (US)'],['en-GB','English (UK)'],['hi','Hindi'],['en-IN','English (India)'],['fr-FR','French'],['de-DE','German'],['es-ES','Spanish']];
function cleanupLanguageDialog(){const choice=select(languages);choice.value=cleanupLanguage;modal('Handwriting language',field('Language',choice),actions(button('Cancel',close),button('Save',()=>{cleanupLanguage=choice.value;try{localStorage.setItem('workspace.handwriting-language',cleanupLanguage);}catch{}close();},'primary')));}
async function restoreCleanup(){
 if(!canEditWorkspace()){blockedEdit();return;}
 if(!currentPage()||busy)return;const doc=current,page=currentPage(),raw=await ink.getPage(inkDocumentId(doc),page.id),objects=(doc.objects||[]).filter(o=>o.pageId===page.id),projection=projectPageCleanup(objects,raw);
 const targets=objects.filter(o=>o.cleanup&&!projection.fallback.has(o.id));if(!targets.length){toast('No cleaned handwriting on this page.');return;}
 const updated=await library.removeCleanupObjects(doc.id,page.id,targets.map(o=>o.id));for(const target of targets)objectEditor.history.record(doc.id,page.id,target,null);objectEditor.clearSelection();
 if(current?.id===doc.id&&currentPage()?.id===page.id){current=updated;await showPage();selectTool('objects');toast('Original handwriting restored.');}await refreshLibrary();scheduleSync();
}
// Handwriting is read in the background. Without a graphics card a line takes about half a
// minute, so writing, other pages and other notebooks stay free meanwhile. The button shows
// how far it is, and stops it. Lines that were changed since are left as ink.
let reading=null;
const inkLabel=text=>{const b=$('cleanInk');b.querySelector('span').textContent=text||'Ink to text';b.setAttribute('aria-label',text||'Ink to text');b.title=text?'Stop reading':'Turn the handwriting on this page into text';b.classList.toggle('active',Boolean(text));};
function stopReading(){reading?.controller.abort();}
const quietPage=async(d,pg,signal)=>{while(!signal.aborted&&(busy||current?.id===d&&currentPage()?.id===pg&&viewRefreshBlocked()))await new Promise(r=>setTimeout(r,300));};
async function readPage(doc,page,geometry,language){
 const d=doc.id,pg=page.id,controller=new AbortController(),{signal}=controller,job=reading={docId:d,pageId:pg,controller};let model=null,started=0;inkLabel('Reading…');
 try{
  const raw=await ink.getPage(inkDocumentId(doc),pg),latest=await library.get(d);if(!latest||latest.deleted)return;
  const objects=(latest.objects||[]).filter(o=>o.pageId===pg),visible=projectPageCleanup(objects,raw).visible;model=await openReader({signal});
  const result=await buildPageCleanup(visible,{objects:objects.filter(o=>!o.paperBackground),pageWidth:geometry.width,pageHeight:geometry.height,language,check:()=>!signal.aborted,onProgress:(n,total)=>{started||=performance.now();inkLabel('Reading '+n+' of '+total);},recognize:(lines,g)=>recognizeHandwriting(lines,{...g,language,model})});
  if(started)logWork('handwriting',{ms:performance.now()-started,backend:lastTextBackend(),amount:result.attempted});
  if(signal.aborted||result.cancelled){toast('Stopped. The ink is unchanged.');return;}
  if(!result.object){toast(result.failed&&result.failed===result.attempted?'The handwriting could not be read.':'No words could be read.');return;}
  await ensureHandwritingFont();await quietPage(d,pg,signal);if(signal.aborted||!await notebookLock.canRead(d))return;
  const fresh=new Map((await ink.getPage(inkDocumentId(doc),pg)).map(s=>[s.id,s])),was=new Map(raw.map(s=>[s.id,JSON.stringify(s.points)])),now=await library.get(d);if(!now||now.deleted||!now.pages.some(p=>p.id===pg))return;
  const added=(now.objects||[]).filter(o=>o.pageId===pg&&!o.paperBackground&&!objects.some(x=>x.id===o.id)),clear=l=>!added.some(o=>l.x<o.x+o.w&&l.x+l.w>o.x&&l.y<o.y+o.h&&l.y+l.h>o.y);
  const lines=result.object.cleanup.lines.filter(l=>clear(l)&&l.ids.every(id=>fresh.has(id)&&JSON.stringify(fresh.get(id).points)===was.get(id))).map(l=>({...l,color:fresh.get(l.ids[0]).color||'#000000'}));
  if(!lines.length){toast('The page changed meanwhile, so the ink stays.');return;}
  await editOrder.together(async()=>{const updated=await objectEditor.addReadLines(doc,page,lines);await ink.erase(inkDocumentId(doc),pg,lines.flatMap(l=>l.ids));if(current?.id===d)current=updated;});
  if(current?.id===d){if(currentPage()?.id===pg)await showPage();else continuous.invalidate([pg]);}
  await refreshLibrary();scheduleSync();toast('Turned '+lines.length+' line'+(lines.length===1?'':'s')+' into text'+(current?.id===d?'. Undo brings the ink back.':' in '+doc.title+'.'));
 }catch(error){toast(signal.aborted?'Stopped. The ink is unchanged.':String(error?.message||error));}
 finally{model?.stop();if(reading===job){reading=null;inkLabel('');}}
}
async function autoCleanup(){
 if(reading){stopReading();return;}
 if(!canEditWorkspace()){blockedEdit();return;}
 if(!pencilReady||!currentPage())return;
 const doc=current,page=currentPage(),d=doc.id,pg=page.id,language=cleanupLanguage,here=()=>current?.id===d&&currentPage()?.id===pg;let geometry=pageGeometry(page);
 if(doc.type==='pdf'){if(!pdf){toast('Wait for the PDF page to load.');return;}geometry=(await pdf.getPage(pageIndex+1)).getViewport({scale:1});if(!here())return;}
 if(!strokes.length){toast('There is no handwriting on this page.');return;}
 if(!planTextRegions(strokes,{objects:(doc.objects||[]).filter(o=>o.pageId===pg&&!o.paperBackground)}).length){toast('No words were found on this page.');return;}
 if(ai&&ai.state.possible&&!ai.state.on){toast('Local AI is off on this device.');return;}
 const state=await recognitionStatus(language).catch(()=>({available:false}));
 if(!state.available){toast(state.reason||'Handwriting to text is in the installed apps.');return;}
 if(!state.ready){
  // One download, asked for once. The page is read by itself when it has arrived.
  if(!ai.state.progress){const go=await new Promise(done=>{modal('Ink to text needs Gemma 4',actions(button('Cancel',()=>{close();done(false);}),button('Download · '+sizeText(ai.state.remaining||state.bytes),()=>{close();done(true);},'primary')));$('dialog').addEventListener('close',()=>done(false),{once:true});});if(!go)return;}
  const watch=ai.onChange(s=>{if(!reading)inkLabel(s.progress?'Downloading '+Math.floor(s.progress.loaded/Math.max(1,s.progress.total)*100)+'%':'');});
  try{await ai.download();}finally{watch();if(!reading)inkLabel('');}
  if(!ai.state.on||reading||!(await recognitionStatus(language)).ready)return;
 }
 await stayAwake(()=>readPage(doc,page,geometry,language));
}
$('cleanInk').onclick=safe(autoCleanup);
$('insertText').onclick=()=>selectTool('objects');
$('insertImage').onclick=safe(()=>{selectTool('objects');return objectEditor.pickImage();});
$('recordAudio').onclick=safe(()=>{selectTool('objects');return objectEditor.recordAudio();});

const folderLocks=new FolderLocks(),inLockedFolder=doc=>folderLocks.locked(doc?.folderId)||!!folderLocks.shutInTrash(doc);
async function readFolderLocks(){const scopes=[null];for(const c of await cloud.listConnections().catch(()=>[]))if(['google','microsoft'].includes(c.provider)&&c.accountId)scopes.push({provider:c.provider,accountId:c.accountId});folderLocks.update((await Promise.all(scopes.map(async b=>reduceFolders(await library.folderEvents(b))))).flat());}
// The list after small changes that follow one another, such as notes that are being written.
let refreshTimer=0;const refreshSoon=()=>{refreshTimer||=setTimeout(()=>{refreshTimer=0;void refreshLibrary().catch(report);},2000);};
async function refreshLibrary(){
 const generation=++libraryGeneration;await readFolderLocks();const all=await library.list(),allowed=new Set((await (embedded?courses.listDrive():courses.list())).map(d=>d.id)),catalog=await privatePdfs.visibleCatalog();
 const pdfIds=new Set(catalog.flatMap(c=>c.assets.map(a=>a.docId)));
 if(generation!==libraryGeneration)return;
 privateCourses=catalog;
 const visible=[];for(const d of all){if(isCoursePdf(d)){if(pdfIds.has(d.id))visible.push(d);}else if(embedded||d.course){if(allowed.has(d.id))visible.push(d);}else try{await reliability.authority(d);visible.push(d);}catch{}}
 const masked=[];for(const d of visible){const allowed=!d.locked&&!inLockedFolder(d)||await notebookLock.canRead(d.id);if(!allowed){if(!maskedLockedIds.has(d.id)){maskedLockedIds.add(d.id);searchUI?.lockChanged(d.id);}masked.push(lockedSummary(d));}else{maskedLockedIds.delete(d.id);masked.push(d);}}if(generation!==libraryGeneration)return;docs=masked;docs.sort(sortStudy);if(current&&inLockedFolder(await library.get(current.id))){await objectEditor.commitText();await clearCourseView();return refreshLibrary();}
 await folderUI.refreshFolders(docs);if(generation!==libraryGeneration)return;
 const filter=$('folderFilter'),old=filter.value;filter.replaceChildren(new Option('All notebooks and PDFs',''),new Option('Pinned','@pinned'),...folderUI.listOptions().map(([id,name])=>new Option(name,id)),...privateCourses.map(c=>new Option(c.courseTitle+' · Course PDFs','course-pdfs:'+c.courseHash)));
 if(Array.from(filter.options).some(o=>o.value===old))filter.value=old;renderLibrary();searchUI?.refresh();document.body.classList.toggle('library-empty',!current);showDrawer();void renderStorage();if(current)setTimeout(firstTour,900);
}
const canDelete=()=>!embedded&&!updateRequired();
// Two columns: folders, then the notebooks and PDFs inside the chosen one.
let openFolder='';
const folderList=()=>{const unique=new Map();for(const f of folderUI.folders())if(!unique.has(f.id)||f.scope!=='local')unique.set(f.id,f);return ordered([...unique.values()].sort((a,b)=>a.name.localeCompare(b.name)),readOrder('folders'));};
const folderOf=doc=>folderUI.folderFor(doc)?.id||'';
async function moveToFolder(docId,folderId){
 const doc=await library.get(docId);if(!doc||!canDelete())return;const a=await reliability.authority(doc),binding=a.local?null:a;
 if(folderId){const folder=folderUI.folders().find(f=>f.id===folderId&&f.scope===folderScope(binding));if(!folder)throw Error('This folder is in a different storage account.');await folderUI.materialize(folder);}
 await library.setDocumentFolder(docId,folderId||null,{binding,lockTokens:doc.lockTokens||[]});await refreshLibrary();scheduleSync();
}
/** Nothing new goes into a folder whose password was not typed: nobody would see it again. It goes to All notes, and is said. */
function leaveLockedFolder(){if(!openFolder||!folderLocks.locked(openFolder))return;const name=folderList().find(f=>f.id===openFolder)?.name||'This folder';openFolder='';renderLibrary();toast('“'+name+'” is locked. This is in All notes.');}
async function fileIntoOpenFolder(docId){leaveLockedFolder();if(!openFolder||embedded)return;await adoptLocalWork();await folderUI.refreshFolders(docs);await moveToFolder(docId,openFolder);}
async function createFolder(){
 const active=await activeStorage(),binding=active&&active.provider!=='native'?{provider:active.provider,accountId:active.accountId}:null,names=new Set(folderList().map(f=>f.name));let name='New folder',n=2;while(names.has(name))name='New folder '+n++;
 const folder=await library.changeFolder(binding,'create',{name});openFolder=folder.id;await refreshLibrary();scheduleSync();const field=$('folderHead').querySelector('input');field?.focus();field?.select();
}
// Keep the original controls and handlers. Setup is a separate view in the drawer.
function androidLibrary(){
 const library=$('library'),head=library.querySelector('.asidehead'),title=head.querySelector('h1');
 const setup=button('Accounts',()=>switchView(!library.classList.contains('in-accounts')),'accounts-switch');
 setup.id='accountsMenu';setup.setAttribute('aria-expanded','false');
 // Who is signed in: the photo on the button, and photo and name above the account's own options.
 const face=()=>el('span',undefined,{class:'account-face','aria-hidden':'true'}),small=face(),large=face();title.before(large);
 let who={name:'',photo:''},inside=false;
 function people(){
  const known=Boolean(who.name||who.photo);large.hidden=!inside||!known;drawFace(small,who,el);drawFace(large,who,el);
  title.textContent=inside?who.name||'Accounts':'Notebooks';setup.replaceChildren(inside?icon('back'):known?small:icon('person'),inside?'Notes':'Accounts');
 }
 people();
 $('closeLibrary').before(setup);
 const create=library.querySelector('.create'),imports=el('div',undefined,{class:'note-imports'});
 const add=button('Import',()=>toggle(!imports.hidden),'note-import-button');
 add.id='noteImport';add.prepend(icon('export'));add.setAttribute('aria-expanded','false');
 function toggle(hide){imports.hidden=hide;add.setAttribute('aria-expanded',String(!hide));}
 $('importNotes').classList.remove('link');imports.append($('importPdf'),$('scanDocument'),$('importNotes'),$('linkForm'));toggle(true);create.append(add);create.after(imports);
 const picker=button('',()=>expand(!library.classList.contains('folders-open')),'folder-picker');
 picker.id='folderPicker';picker.setAttribute('aria-controls','folderColumn');picker.setAttribute('aria-expanded','false');
 picker.append(el('span','All notes'),icon('next'));
 const strip=el('div',undefined,{class:'folder-strip'});
 const sort=button('',()=>sortMenu(!library.classList.contains('sort-open')),'sort-picker');
 sort.id='sortPicker';sort.setAttribute('aria-controls','librarySort');sort.setAttribute('aria-expanded','false');
 function sortMenu(on){if(on)expand(false);library.classList.toggle('sort-open',on);sort.setAttribute('aria-expanded',String(on));}
 $('librarySort').addEventListener('click',()=>sortMenu(false));strip.append(picker,sort);$('folderColumn').before(strip);
 function expand(open){if(open)sortMenu(false);library.classList.toggle('folders-open',open);picker.setAttribute('aria-expanded',String(open));}
 $('folderColumn').addEventListener('click',e=>{const b=e.target.closest('button');if(b&&!b.dataset.held)expand(false);});
 function switchView(on){
  toggle(true);expand(false);library.classList.toggle('in-accounts',on);
  inside=on;people();
  setup.setAttribute('aria-expanded',String(on));library.scrollTop=0;
 }
 androidPerson=next=>{if(next.name===who.name&&next.photo===who.photo)return;who=next;people();};
 $('closeLibrary').addEventListener('click',()=>switchView(false));
 $('newNotebook').addEventListener('click',()=>toggle(true));
 library.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('dialog').open){switchView(false);setup.focus();}});
}
if(android)androidLibrary();
// Hold a folder or a notebook, or right-click it, for a small menu there.
function holdForMenu(row,open){
 let timer=0,x=0,y=0,touch=false;const stop=()=>{clearTimeout(timer);timer=0;},ask=at=>{stop();if(row.dataset.held)return;
  // Letting go of a held folder must not open it as well.
  if(touch){row.dataset.held='1';setTimeout(()=>delete row.dataset.held,700);}void safe(open)(at);};
 row.addEventListener('contextmenu',e=>{e.preventDefault();const r=row.getBoundingClientRect();ask(e.clientX||e.clientY?{x:e.clientX,y:e.clientY}:{x:r.left+20,y:r.bottom});});
 row.addEventListener('pointerdown',e=>{touch=e.pointerType!=='mouse';if(!touch||e.target.closest('.order-grip'))return;x=e.clientX;y=e.clientY;stop();timer=setTimeout(()=>ask({x,y}),550);});
 row.addEventListener('pointermove',e=>{if(timer&&Math.hypot(e.clientX-x,e.clientY-y)>10)stop();});for(const name of ['pointerup','pointercancel','pointerleave'])row.addEventListener(name,stop);
}
/** The same folder again, as it first came or as it is now, without what is written in it. */
async function folderMenu(id,at){
 const folder=folderList().find(f=>f.id===id);if(!folder||folderLocks.locked(id)||!canDelete()||embedded)return;
 const template=templateOf(id,await library.list({includeDeleted:true,includeTrashed:true})),copy=from=>safe(()=>duplicateStructure(folder,from))();
 openContextMenu(at,'Duplicate structure',[...(template?[['Copy original template',()=>copy(template)]]:[]),['Copy current template',()=>copy('')],['Delete folder',()=>safe(removeFolder)(folder),'danger']]);
}
/** Where this notebook or PDF is filed: every folder that is open, and none. */
function moveMenu(doc,at){
 const now=folderOf(doc)||'',folders=folderList().filter(f=>!folderLocks.locked(f.id));
 openContextMenu(at,'Move to',[['','No folder'],...folders.map(f=>[f.id,f.name])].map(([id,name])=>[(id===now?'✓ ':'')+name,()=>safe(async()=>{if(id===now)return;await moveToFolder(doc.id,id);toast(id?'Moved to '+name+'.':'Taken out of its folder.');})()]));
}
/** A folder is only deleted after a question, and what is in it goes to Trash with it. */
function removeFolder(folder){
 const count=folderNotes(folder).length,some=count===1?'1 notebook':count+' notebooks',yes=button('Delete',async()=>{close();await deleteFolder(folder);},'danger');
 modal('Delete “'+folder.name+'”?',el('p',count?'Its '+some+' will move to Trash.':'There are no notebooks in it.'),actions(button('Cancel',close),yes));
}
const folderNotes=folder=>docs.filter(d=>!isCoursePdf(d)&&!d.hiddenIn&&folderOf(d)===folder.id);
async function deleteFolder(folder){
 await objectEditor.commitText();const inside=folderNotes(folder);if(inside.some(d=>d.id===activeCapture()?.docId))throw Error('A meeting is being recorded in this folder. Stop it first.');
 for(const d of inside)await library.trashDocument(d.id);await folderUI.materialize(folder);await library.changeFolder(folder.binding,'delete',{id:folder.id});if(openFolder===folder.id)openFolder='';
 if(inside.some(d=>d.id===current?.id)){await clearCourseView();$('library').classList.add('open');}await refreshLibrary();scheduleSync();toast(inside.length?'Folder deleted. Its notebooks are in Trash.':'Folder deleted.');
}
async function duplicateStructure(folder,original=''){
 if(!await checkNewWorkspace())return;await objectEditor.commitText();await folderUI.materialize(folder);
 const inside=[];for(const d of docs)if(!isCoursePdf(d)&&!d.lockMasked&&!d.hiddenIn&&folderOf(d)===folder.id){const live=await library.get(d.id);if(live)inside.push(live);}inside.sort((a,b)=>b.createdAt-a.createdAt);
 const names=new Set(folderList().map(f=>f.name));let name=folder.name.slice(0,74)+' copy',n=2;while(names.has(name))name=folder.name.slice(0,72)+' copy '+n++;
 const template=original||templateOf(folder.id,await library.list({includeDeleted:true,includeTrashed:true})),made=await library.addPlan(({uuid,clock})=>planEvents(original?originalPlan(name,original,starterDevice()):structurePlan(name,inside,template),{uuid,clock}),{binding:folder.binding}),target=await activeStorage().catch(()=>null);
 if(folder.binding&&target)for(const d of [...made.docs].reverse())await target.bind(d.id);
 openFolder=made.folders[0].id;await refreshLibrary();scheduleSync(true);const field=$('folderHead').querySelector('input');field?.focus();field?.select();
}
function renderFolders(){
 const list=folderList();if(openFolder&&!list.some(f=>f.id===openFolder))openFolder='';if(document.activeElement!==$('linkFolder')&&!linkJob)linkFolders();
 const row=(id,name,count)=>{const b=button('',()=>{if(b.dataset.held||b.dataset.dragged)return;openFolder=id;renderLibrary();},'folder-row');if(id)holdForMenu(b,at=>folderMenu(id,at));b.append(el('span',name));if(folderLocks.locked(id)){b.append(icon('lock'));b.title='Locked';}else b.append(el('small',String(count)));if(id)enableOrdering(b,'folders',id,name,renderLibrary);b.dataset.folder=id;b.setAttribute('role','option');b.setAttribute('aria-selected',String(openFolder===id));return b;};
 const own=docs.filter(d=>!isCoursePdf(d)&&!d.hiddenIn),column=$('folderColumn'),choices=$('folderList');choices.replaceChildren(row('','All notes',docs.filter(d=>!d.hiddenIn).length),...list.map(f=>row(f.id,f.name,own.filter(d=>folderOf(d)===f.id).length)));column.replaceChildren(choices,...(canDelete()?[button('+ New folder',createFolder,'folder-new')]:[]));
 if(android)$('folderPicker').querySelector('span').textContent=column.querySelector('[aria-selected=true] span').textContent;
 const head=$('folderHead'),folder=list.find(f=>f.id===openFolder),typing=document.activeElement;
 // A name or password being typed survives a sync; a button just pressed does not keep the old row.
 if(head.dataset.id===openFolder&&folder&&!folderLocks.locked(folder.id)&&(typing===head.querySelector('input')||!$('folderDoor').hidden&&$('folderDoor').contains(typing)))return;head.hidden=!folder||folderLocks.locked(folder.id);head.dataset.id=openFolder;head.replaceChildren();showFolderDoor(folder);if(head.hidden)return;
 const name=input(folder.name);name.maxLength=80;name.setAttribute('aria-label','Folder name');name.onkeydown=e=>{if(e.key==='Enter')name.blur();};name.onchange=safe(async()=>{if(!name.value.trim()){name.value=folder.name;return;}await folderUI.materialize(folder);await library.changeFolder(folder.binding,'rename',{id:folder.id,name:name.value.trim()});await refreshLibrary();scheduleSync();});
 const tool=(glyph,title,fn)=>{const b=button('',fn,'icon');b.append(icon(glyph));b.title=title;b.setAttribute('aria-label',title);return b;};
 head.append(name,...(folder.lock?[tool('lock','Lock this folder now',async()=>{folderLocks.close(folder.id);await refreshLibrary();}),tool('unlock','Remove the password',()=>showFolderDoor(folder,'remove'))]:[tool('lock','Protect this folder with a password',()=>showFolderDoor(folder,'set'))]),...(canDelete()&&!embedded?[tool('more','Duplicate or delete this folder',()=>{const r=head.lastElementChild.getBoundingClientRect();return folderMenu(folder.id,{x:r.left,y:r.bottom});})]:[]));
}
// The password form sits where the folder's notebooks would be.
function showFolderDoor(folder,mode=null){
 folder=folder&&(folderList().find(f=>f.id===folder.id)||folder);
 const door=$('folderDoor');mode??=folder&&folderLocks.locked(folder.id)?'open':null;if(mode==='open'&&door.dataset.key===mode+folder.id&&!door.hidden)return;door.replaceChildren();door.hidden=!mode;$('documents').hidden=$('librarySort').hidden=!!mode;door.dataset.key=mode?mode+folder.id:'';if(!mode)return;
 const words={open:['This folder is locked','Open'],set:['Protect “'+folder.name+'”','Protect'],remove:['Remove the password','Remove']}[mode],secret=label=>{const f=input('','password');f.placeholder=label;f.setAttribute('aria-label',label);f.autocomplete='off';f.maxLength=200;return f;},first=secret(mode==='set'?'New password':'Password'),again=mode==='set'?secret('Type it again'):null,note=el('p',mode==='set'?'Hides this folder in Notebooks on all your devices. It does not encrypt the files in your Drive. A forgotten password cannot be recovered.':'',{class:'muted small',role:'status'}),go=el('button',words[1],{type:'submit',class:'primary'});
 door.append(el('strong',words[0]),first,...(again?[again]:[]),note,el('div',undefined,{class:'door-actions'}));door.lastChild.append(go,...(mode==='open'?[]:[button('Cancel',()=>showFolderDoor(folder))]));first.focus();
 door.onsubmit=e=>{e.preventDefault();void (async()=>{
  if(go.disabled)return;const password=first.value;if(mode==='set'&&password!==again.value){note.textContent='The two passwords are different.';again.select();return;}go.disabled=true;
  try{
   if(mode==='open'){if(!await folderLocks.unlock(folder.id,password)){note.textContent='That password is not right.';first.select();return;}}
   else if(mode==='remove'){if(!await folderLocks.check(folder.id,password)){note.textContent='That password is not right.';first.select();return;}await library.changeFolder(folder.binding,'lock',{id:folder.id,lock:null});}
   else{
    const lock=await makeLock(password);await folderUI.materialize(folder);
    // Notebooks filed by an older version get their folder written down, so none stays visible.
    const rows=[];for(const d of docs)if(!isCoursePdf(d)&&!d.lockMasked&&folderOf(d)===folder.id&&d.folderId!==folder.id)rows.push({id:d.id,binding:folder.binding,lockTokens:d.lockTokens||[]});for(let i=0;i<rows.length;i+=200)await library.setDocumentsFolder(rows.slice(i,i+200),folder.id);
    await library.changeFolder(folder.binding,'lock',{id:folder.id,lock});folderLocks.opened(folder.id,lock);toast('Protected. It locks when you close Notebooks, or with the lock button.');
   }
   door.hidden=true;door.dataset.key='';await refreshLibrary();scheduleSync();
  }catch(error){note.textContent=String(error?.message||error);}finally{go.disabled=false;}
 })();};
}
import {ordered,readOrder,enableOrdering} from './library-order.js';
function dragToFolder(node,doc){
 enableOrdering(node,'documents',doc.id,doc.title,()=>{
  sorting={by:'manual',desc:false};localStorage.setItem(SORT_KEY,JSON.stringify(sorting));renderLibrary();
 },id=>{
  if(!canDelete())return;
  if(folderLocks.locked(id)){toast('“'+(folderList().find(f=>f.id===id)?.name||'This folder')+'” is locked.');return;}
  void moveToFolder(doc.id,id).catch(report);
 });
}
const SORT_KEY='som-library-sort';let sorting={by:'modified',desc:true};try{const v=JSON.parse(localStorage.getItem(SORT_KEY));if(['name','created','modified','manual'].includes(v?.by))sorting={by:v.by,desc:v.desc===true};}catch{}
const nameOrder=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
function sortDocs(list){if(sorting.by==='manual')return ordered(list,readOrder('documents'));const {by,desc}=sorting,k=by==='created'?'createdAt':'updatedAt';return [...list].sort((a,b)=>(by==='name'?nameOrder.compare(a.title,b.title):(a[k]||0)-(b[k]||0))*(desc?-1:1)||nameOrder.compare(a.title,b.title));}
function showSort(){for(const b of document.querySelectorAll('[data-sort]')){const on=b.dataset.sort===sorting.by,name={name:'Name',created:'Created',modified:'Modified',manual:'Manual'}[b.dataset.sort];b.setAttribute('aria-pressed',String(on));b.textContent=name+(on&&sorting.by!=='manual'?sorting.desc?' ↓':' ↑':'');b.title=b.dataset.sort==='manual'?'Use drag order':on?'Reverse the order':'Sort by '+(b.dataset.sort==='name'?'name':'date '+b.dataset.sort);}}
for(const b of document.querySelectorAll('[data-sort]'))b.onclick=()=>{const by=b.dataset.sort;sorting={by,desc:sorting.by===by?!sorting.desc:by!=='name'};try{localStorage.setItem(SORT_KEY,JSON.stringify(sorting));}catch{}renderLibrary();};
/** What was just made or brought in is in sight in the list. */
function showCurrentInList(){
 const list=$('documents'),card=list.querySelector('[aria-current=true]');if(!card)return;const a=list.getBoundingClientRect(),b=card.getBoundingClientRect();
 if(b.top<a.top)list.scrollTop-=a.top-b.top+6;else if(b.bottom>a.bottom)list.scrollTop+=b.bottom-a.bottom+6;
}
function renderLibrary(){
 renderFolders();showSort();showExportSize();
 if(android){const active=$('librarySort').querySelector('[aria-pressed=true]');$('sortPicker').textContent=active.textContent;$('sortPicker').setAttribute('aria-label','Sort by '+active.textContent);}
 const q=fold($('search').value).trim(),category='',shut=folderLocks.locked(openFolder)&&!q;$('documents').hidden=$('librarySort').hidden=shut||!q&&!$('folderDoor').hidden;if(shut){$('documents').replaceChildren();return;}const list=$('documents'),byId=new Map(docs.map(d=>[d.id,d]));list.replaceChildren();list.parentElement.classList.toggle('searching',Boolean(q));
 const card=(doc,title,open)=>{const b=el('button',undefined,{class:'document','aria-current':String(current?.id===doc.id)}),glyph=el('span',undefined,{class:doc.type==='pdf'?'doc-icon pdf':'doc-icon'}),info=el('div',undefined,{class:'document-info'});if(doc.type==='pdf')glyph.append(el('span','PDF',{'aria-hidden':'true'}));else glyph.append(icon('notebook'));info.append(el('strong',(doc.study?.pinned?'★ ':'')+title));b.append(glyph,info);if(!doc.lockMasked&&!doc.course&&!isCoursePdf(doc)){if(!q)dragToFolder(b,doc);b.title='Drag to reorder or drop onto a folder';if(canDelete())holdForMenu(b,at=>{if(!b.dataset.dragged)moveMenu(doc,at);});}b.onclick=safe(async()=>{if(b.dataset.dragged||b.dataset.held)return;await objectEditor.commitText();closeDrawer();await open();});const row=el('div',undefined,{class:'document-row'});row.append(b);if(!doc.lockMasked&&!isCoursePdf(doc)&&canDelete()){const x=button('×',async()=>{await library.trashDocument(doc.id);if(current?.id===doc.id){await clearCourseView();$('library').classList.add('open');}await refreshLibrary();scheduleSync();toast('Moved to Trash.');},'icon');x.setAttribute('aria-label','Move '+title+' to Trash');x.title='Move to Trash';
 row.append(x);}list.append(row);};
 // Found by its name, folder or headings here. Words inside a notebook are found below, with their page.
 const named=d=>q&&fold(d.title).includes(q)?0:1;
 for(const doc of sortDocs(docs.filter(d=>!isCoursePdf(d)&&!d.hiddenIn&&matchesStudy({...d,...(q.length>1?{objects:[]}:{}),study:{...d.study,folder:folderUI.label(d)}},q)&&(q||!openFolder||folderOf(d)===openFolder))).sort((a,b)=>named(a)-named(b))){
  card(doc,doc.title,()=>openDoc(doc.id));
 }
 if(!openFolder||q)for(const c of privateCourses){
  if(category&&category!=='@pinned'&&category!=='course-pdfs:'+c.courseHash)continue;
  const rows=c.assets.map(a=>({a,doc:byId.get(a.docId)})).filter(({a,doc})=>doc&&(!category||category!=='@pinned'||doc.study?.pinned)&&(!q||(!doc.lockMasked&&(fold(a.title).includes(q)||fold(c.courseTitle).includes(q)))||matchesStudy(doc,q)));
  if(!rows.length)continue;list.append(el('h3',c.courseTitle,{class:'course-section-title'}));
  for(const {a,doc} of rows)card(doc,doc.lockMasked?'Locked notebook':a.title,()=>openPrivatePdf({courseHash:c.courseHash,assetId:a.id}));
 }
 if(!list.querySelector('button.document')&&q.length<2)list.append(el('p',q?'Nothing found.':openFolder?'Drag notebooks here from All notes, or create one.':'No notebooks yet.',{class:'muted'}));
}
$('search').oninput=renderLibrary;let inside=0;$('search').addEventListener('input',()=>{clearTimeout(inside);inside=setTimeout(()=>{if($('search').value.trim().length>1)void safe(()=>searchUI.openInline($('search'),$('insideResults')))();else{searchUI?.close();$('insideResults').hidden=true;}},350);});$('folderFilter').onchange=renderLibrary;
// The drawer floats over the page, or is pinned beside it on wide screens.
const DRAWER_KEY='som-drawer',wideEnough=matchMedia('(min-width:900px)'),stillness=matchMedia('(prefers-reduced-motion:reduce)');
const drawer=(()=>{let v={};try{v=JSON.parse(localStorage.getItem(DRAWER_KEY)||'{}')||{};}catch{}return {open:v.open!==false,width:Number(v.width)>=300?Number(v.width):android?458:400,over:false};})();
const saveDrawer=()=>{try{localStorage.setItem(DRAWER_KEY,JSON.stringify({open:drawer.open,width:drawer.width}));}catch{}};
// Beside the page on wide screens, where it stays as it was left. Over it on small ones.
// Until the last notebook has opened, a phone waits with the list, so that it does not
// slide away under a finger.
let openingLast=!embedded;
function showDrawer(){
 const wide=wideEnough.matches,empty=document.body.classList.contains('library-empty')&&!openingLast,shown=wide?drawer.open||empty:drawer.over||empty,library=$('library');if(shown&&!library.classList.contains('open'))accountView?.close({focus:false});
 document.body.classList.toggle('drawer-beside',wide&&shown);library.classList.toggle('open',shown);const most=Math.round(Math.max(300,Math.min(900,innerWidth*(wide?.5:1)))),now=Math.min(drawer.width,most),edge=$('drawerEdge');library.style.setProperty('--drawer',now+'px');for(const [k,v] of [['valuemin',300],['valuemax',most],['valuenow',now],['valuetext',now+' pixels']])edge.setAttribute('aria-'+k,v);$('closeLibrary').hidden=wide||empty;$('libraryToggle').setAttribute('aria-expanded',String(shown));
}
/** Lay everything out in its final place at once, then glide there from where it was. */
function slideDrawer(change){
 const main=$('main'),area=$('pageArea'),library=$('library'),was=main.getBoundingClientRect(),before=library.getBoundingClientRect(),opts={duration:240,easing:'cubic-bezier(.3,.7,.2,1)'};
 change();showDrawer();const now=main.getBoundingClientRect(),moved=was.left-now.left;if(!moved||stillness.matches||!library.animate)return;
 const opening=moved<0,width=opening?library.offsetWidth:before.width;document.body.classList.add('drawer-moving');
 if(!opening)library.classList.add('leaving');void resizeNow().catch(report);
 const runs=[library.animate(opening?[{transform:`translateX(${-width}px)`},{transform:'none'}]:[{transform:'none'},{transform:`translateX(${-width}px)`}],opts),document.querySelector('.bar').animate([{transform:`translateX(${moved}px)`},{transform:'none'}],opts),area.animate([{transformOrigin:'0 0',transform:`translateX(${moved}px) scale(${was.width/now.width})`},{transformOrigin:'0 0',transform:'none'}],opts)];
 void Promise.allSettled(runs.map(r=>r.finished)).then(()=>{library.classList.remove('leaving');document.body.classList.remove('drawer-moving');});
}
const closeDrawer=()=>{if(!wideEnough.matches&&drawer.over){drawer.over=false;showDrawer();}};
$('closeLibrary').onclick=closeDrawer;
{const edge=$('drawerEdge'),set=w=>{drawer.width=Math.round(Math.max(300,Math.min(900,w)));showDrawer();};
 edge.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();edge.setPointerCapture(e.pointerId);const move=m=>set(m.clientX-$('library').getBoundingClientRect().left),end=()=>{edge.removeEventListener('pointermove',move);edge.removeEventListener('pointerup',end);edge.removeEventListener('pointercancel',end);saveDrawer();};edge.addEventListener('pointermove',move);edge.addEventListener('pointerup',end);edge.addEventListener('pointercancel',end);});
 edge.addEventListener('keydown',e=>{const d={ArrowLeft:-20,ArrowRight:20}[e.key];if(d){e.preventDefault();set(drawer.width+d);saveDrawer();}});edge.addEventListener('dblclick',()=>{set(400);saveDrawer();});}
wideEnough.addEventListener('change',showDrawer);window.addEventListener('resize',showDrawer);showDrawer();
$('libraryToggle').onclick=()=>{if(!wideEnough.matches){drawer.over=!drawer.over;showDrawer();return;}slideDrawer(()=>{drawer.open=!drawer.open;saveDrawer();});};
$('main').addEventListener('pointerdown',e=>{if(!e.target.closest('#libraryToggle'))closeDrawer();},true);$('back').onclick=()=>{drawer.over=true;drawer.open=true;showDrawer();};
async function openDoc(id,{keepPage=false,privatePdf=null,onUnlocked=null,initial=false}={}){stopPlacing();noteJumps.hide();phoneEditor?.close();notebookLock.cancelPending();const previous=current,previousGrant=editorWriteSession,wasReady=pencilReady,authority={id,controller:new AbortController()};pendingOpen?.controller?.abort();pendingOpen=authority;continuous.clear();exitWritingWindow(false);let openDelay,openingProgress;pencilAdapter?.cancel();setPageReady(false);const version=++renderVersion;try{if(!embedded){if(membership.requiresVerification())await refreshMembershipIdentity();else void refreshMembershipIdentity();const grant=await membership.beginWriteSession();if(version!==renderVersion)return;editorWriteSession=grant;}const d=await library.get(id);if(version!==renderVersion)return;if(!d||d.deleted||d.trashed)throw Error('Document no longer exists.');let pdfContext=null,pdfAsset=null,pdfAlias=null;
 if(isCoursePdf(d)){
  const available=await privatePdfs.list();
  const course=privatePdf?available.find(c=>c.courseHash===privatePdf.course.courseHash):available.find(c=>c.assets.some(a=>a.docId===d.id));
  pdfAsset=course?.assets.find(a=>a.docId===d.id&&(!privatePdf||a.id===privatePdf.asset.id));
  if(!pdfAsset)throw Error('Course PDF removed or unavailable.');pdfContext={courseHash:course.courseHash,assetId:pdfAsset.id};pdfAlias={...pdfContext,title:pdfAsset.title,courseTitle:course.courseTitle};
  await privatePdfs.assertAccess(d,null,pdfContext);
 }else if(d.course)await courses.assertAccess(d);else if(embedded)await courses.assertDriveNotebook(d);else await reliability.authority(d);if(version!==renderVersion)return;
 if(!await notebookLock.canRead(id)){if(version!==renderVersion)return;if(current?.id===id)await clearCourseView();else if(previous&&wasReady){editorWriteSession=previousGrant;setPageReady(true);}if(!initial)showLocked(d,onUnlocked||(()=>openDoc(id,{keepPage,privatePdf})));return false;}if(version!==renderVersion)return;if(previous&&previous.id!==id)syncSchedule.hurry();if(!keepPage){const saved=d.type==='notebook'?null:await library.cacheState('resume:'+id);if(version!==renderVersion)return;pageIndex=Math.max(0,d.pages.findIndex(p=>p.id===saved?.pageId));zoom=Number.isFinite(saved?.zoom)?Math.max(.5,Math.min(4,saved.zoom)):1;continuous.setEnabled(true);}current=d;currentPrivatePdf=pdfAlias;const reusable=d.type==='pdf'&&previous?.id===id&&previous.contentHash===d.contentHash&&pdf;
if(!reusable){const oldPdf=pdf;pdf=null;if(oldPdf)await oldPdf.destroy().catch(()=>{});}
if(d.type==='pdf'&&!reusable){
 const signal=authority.controller.signal;
 if(d.size>8*1024*1024&&!pdfDialogOperation)openDelay=setTimeout(()=>{if(pendingOpen===authority&&!signal.aborted)openingProgress=pdfProgressDialog('Opening PDF',authority.controller,'Preparing verified private PDF pages…');},350);
 const onProgress=p=>openingProgress?.(phaseLabel(p),p.loaded,p.total);
 const options={signal,onProgress,localOnly:true,onError:report};
 let loaded=await loadPdfFromLibrary(library,d,options);
 if(!loaded){openingProgress?.('Downloading and verifying the private original…',0,0);await sync.ensurePdf(id,{signal,onProgress});abortIfNeeded(signal);if(version!==renderVersion)return;loaded=await loadPdfFromLibrary(library,d,options);}
 if(!loaded)throw Error('The verified private PDF is unavailable.');
 if(version!==renderVersion||signal.aborted){await loaded.destroy();return;}
 if(pdfAsset&&loaded.numPages!==pdfAsset.pageCount){await loaded.destroy();throw Error('Private PDF page count does not match course manifest');}pdf=loaded;void tellLockedPdf(d,loaded).catch(()=>{});
}
if(d.type==='pdf'&&privatePdf?.page!=null){if(privatePdf.page<1||privatePdf.page>pdf.numPages)throw Error('PDF page outside document');pageIndex=privatePdf.page-1;}
if(d.type==='pdf'&&d.pages.length!==pdf.numPages){current=await library.update(id,{pages:Array.from({length:pdf.numPages},(_,i)=>({id:'pdf-'+(i+1),template:null}))});}pageIndex=Math.max(0,Math.min(pageIndex,current.pages.length-1));$('editor').hidden=false;$('welcome').hidden=true;document.body.classList.remove('library-empty');if(!initial)closeDrawer();updateHead();await refreshLibrary();if(version!==renderVersion||pendingOpen!==authority)return;const selected=currentPage()?.id,syncEpoch=syncViewEpoch,latest=await library.get(id);if(version!==renderVersion||pendingOpen!==authority)return;if(!latest||latest.deleted||latest.trashed||!await notebookLock.canRead(id)){await clearCourseView();throw Error('Document no longer exists.');}if(isCoursePdf(latest)||latest.course||embedded||(webDrive?.available&&latest.provider==='google'||webOneDrive?.available&&latest.provider==='microsoft')){try{if(isCoursePdf(latest))await privatePdfs.assertAccess(latest,null,pdfContext);else if(latest.course)await courses.assertAccess(latest);else if(embedded)await courses.assertDriveNotebook(latest);else await reliability.authority(latest);}catch(error){if(version===renderVersion&&pendingOpen===authority)await clearCourseView();throw error;}if(version!==renderVersion||pendingOpen!==authority)return;}current=latest;pageIndex=Math.max(0,current.pages.findIndex(p=>p.id===selected));if(syncViewEpoch===syncEpoch)syncViewPending=false;await showPage(authority);
 if(!keepPage&&pendingOpen===authority&&current?.id===id&&current.type==='notebook'){
  $('pageArea').scrollTo(0,0);
 }
 return Boolean(pencilReady&&pendingOpen===authority&&current?.id===id);}catch(error){if(pendingOpen===authority){if(authority.controller.signal.aborted){if(current===previous&&wasReady){editorWriteSession=previousGrant;setPageReady(true);}else setPageReady(false,'PDF opening cancelled. Open it again when ready.',false);return false;}if(version===renderVersion){if(current===previous&&wasReady){editorWriteSession=previousGrant;setPageReady(true);}else setPageReady(false,'Unable to load this page. Open it again to retry.',false);}}throw error;}finally{clearTimeout(openDelay);closePdfProgress(authority.controller);if(pendingOpen===authority){pendingOpen=null;replayDeferredView();}}}
function updateHead(){if(!current)return;
 if(phonePaper()){zoom=1;$('pageArea').scrollLeft=0;}
 phoneEditor?.layout();
 const context=currentPage()?.context;
 $('courseContext').hidden=!context&&!currentPrivatePdf;$('courseContext').replaceChildren();
 if(currentPrivatePdf){$('courseContext').append(el('strong',currentPrivatePdf.courseTitle+' · Private course PDF'));const url='https://learn.societyofmind.co/c++/?course=drive-'+currentPrivatePdf.courseHash.slice(0,32)+'#/books';$('courseContext').append(el('a','Course materials ↗',{href:url,target:'_blank',rel:'noopener noreferrer'}));}
 if(context){const title=el('strong',context.dayTitle+(context.topicTitle?' · '+context.topicTitle:''));$('courseContext').append(title);
 if(context.sourceUrl){const link=el('a','Course source ↗',{href:context.sourceUrl,target:'_blank',rel:'noopener noreferrer'});$('courseContext').append(link);}
 if(context.conceptIds?.length)$('courseContext').append(el('span','Concepts: '+context.conceptIds.join(' · '),{class:'muted small'}));}
$('rename').disabled=Boolean(currentPrivatePdf)||!canEditWorkspace();if(document.activeElement!==docName)docName.value=currentPrivatePdf?.title||current.title;docName.disabled=Boolean(currentPrivatePdf)||!canEditWorkspace();showPaper();$('paperStyle').hidden=$('extraSpace').hidden=$('addMeeting').hidden=$('lineSpacing').hidden=current.type!=='notebook';$('pages').hidden=current.type==='notebook'&&!phonePaper();{const own=sectionForPage(current,currentPage()?.id);$('removePage').hidden=current.type!=='notebook'||Boolean(current.course)||!canEditWorkspace()||current.pages.length<2||own?.type!=='handwritten'&&own?.pageIds.length<2;}$('docSub').textContent=(current.type==='pdf'?'PDF · original unchanged':'Notebook')+(current.provider?' · '+providerName(current.provider):'')+(canEditWorkspace()?'':' · Read-only');$('addPage').hidden=current.type==='pdf';$('paperStyle').hidden=current.type==='pdf';$('capturePdf').hidden=current.type!=='pdf';$('findPdf').hidden=current.type!=='pdf';$('pageLabel').textContent=current.pages.length?(pageIndex+1)+' / '+current.pages.length:'No pages';$('prev').disabled=pageIndex===0;$('next').disabled=pageIndex>=current.pages.length-1;renderSectionControls();renderLibrary();}
function pageDimensions(w,h){if(continuous.enabled)return continuous.fit(w,h,zoom);const area=$('pageArea'),aw=Math.max(100,area.clientWidth-30),ah=Math.max(100,area.clientHeight-30);
 if(writingMode){
  // Keep width-fit magnification, but tall viewports and landscape paper also
  // need genuine vertical room for line navigation. Reserve two physical lines
  // (bounded to half a short page); pageRatio bounds the canvas.
  const spacing=currentPage()?.paper?.spacing||w/24,reserve=Math.min(h/2,2*spacing),baseScale=aw/w,scale=Math.max(baseScale*zoom,(ah+2)/(h-reserve));
  return {w:w*scale,h:h*scale,magnification:scale/baseScale};
 }
 const scale=Math.min(aw/w,ah/h)*zoom;return {w:w*scale,h:h*scale};
}
async function showPage(authority=null){if(searchHighlight&&(searchHighlight.doc!==current?.id||searchHighlight.page!==currentPage()?.id))clearSearchHighlight();if(authority?.controller?.signal.aborted)return;if((pendingOpen&&authority!==pendingOpen)||(authority&&authority!==pendingOpen))return;pencilAdapter?.cancel();setPageReady(false);if(!current)return;const version=++renderVersion;try{renderTask?.cancel();renderTask=null;drawing=null;selectedInk=[];clearSheetSelection();inkMove=null;updateHead();const doc=current,pg=currentPage();if(!await notebookLock.canRead(doc.id)){if(current?.id===doc.id)await clearCourseView();return;}const ownsRender=()=>version===renderVersion&&current?.id===doc.id&&currentPage()?.id===pg?.id&&(!pendingOpen||authority===pendingOpen)&&!authority?.controller?.signal.aborted;if(!pg){$('pageFrame').style.width='0px';$('pageFrame').style.height='0px';return;}continuous.prepare(doc,pageIndex,pdf,zoom);let pdfPage,dim=pageGeometry(pg);if(doc.type==='pdf'){if(!pdf)return;pdfPage=await pdf.getPage(pageIndex+1);dim=pdfPage.getViewport({scale:1});}if(!ownsRender())return;continuous.setDimensions(pg.id,{width:dim.width,height:dim.height});fitSize=pageDimensions(dim.width,dim.height);const r=pageRatio(fitSize.w,fitSize.h);const w=Math.max(1,Math.round(fitSize.w*r)),h=Math.max(1,Math.round(fitSize.h*r));if(!continuous.enabled){const enlarged=(fitSize.magnification??zoom)>1;$('pageFrame').style.margin=enlarged?'0 auto':'0';$('pageArea').style.justifyContent=enlarged?'flex-start':'center';}$('pageFrame').style.width=fitSize.w+'px';$('pageFrame').style.height=fitSize.h+'px';for(const c of [paper,$('objectCanvas'),base,canvas]){c.width=w;c.height=h;}if(pdfPage){const vp=pdfPage.getViewport({scale:w/dim.width});const task=pdfPage.render({canvasContext:paper.getContext('2d'),viewport:vp});renderTask=task;try{await task.promise;}catch(e){if(e?.name!=='RenderingCancelledException')throw e;return;}}else drawPaper(paper.getContext('2d'),w,h,pg.template,pg.paper);if(pdfPage)pdfPage.cleanup();if(!ownsRender())return;const rawStrokes=await ink.getPage(inkDocumentId(doc),pg.id);if(!ownsRender())return;await objectEditor.show(doc,pg,rawStrokes);if(!ownsRender())return;if(syncViewPending){const epoch=syncViewEpoch,latest=await library.get(doc.id);if(!ownsRender())return;if(!latest||latest.deleted){await clearCourseView();await refreshLibrary();return;}current=latest;pageIndex=Math.max(0,current.pages.findIndex(p=>p.id===pg.id));if(epoch===syncViewEpoch)syncViewPending=false;return showPage(authority);}let newestFit=pageDimensions(dim.width,dim.height);if(Math.abs(newestFit.w-fitSize.w)>=.5||Math.abs(newestFit.h-fitSize.h)>=.5){if(!await waitForResizeQuiet(ownsRender))return;newestFit=pageDimensions(dim.width,dim.height);if(Math.abs(newestFit.w-fitSize.w)>=.5||Math.abs(newestFit.h-fitSize.h)>=.5){resizePending=false;return showPage(authority);}}strokes=objectEditor.cleanupProjection.visible;rememberRenderedInk(doc,pg,rawStrokes);syncAssetRefreshKeys.clear();paint();readyGeometry={docId:doc.id,pageId:pg.id,width:dim.width,height:dim.height};if(writingMode?.resetScroll){$('pageArea').scrollLeft=0;$('pageArea').scrollTop=0;writingMode.resetScroll=false;}setPageReady(true);void safe(ensureSectionPanel)();if(!pendingOpen)replayDeferredView();library.setCacheState('resume:'+doc.id,{pageId:pg.id,zoom:writingMode?writingMode.oldZoom:zoom,viewMode:continuous.enabled||writingMode?.wasContinuous?'continuous':'single'}).catch(report);library.setCacheState('resume:library',doc.id).catch(report);}catch(error){if(version===renderVersion)setPageReady(false,'Unable to load this page. Open it again to retry.',false);throw error;}}
function paint(live){baseCtx.clearRect(0,0,base.width,base.height);renderInk(baseCtx,strokes,base.width,base.height);ctx.clearRect(0,0,canvas.width,canvas.height);if(live)preview(live);else drawSelection();}
let previewFrame=0;
function preview(d){if(previewFrame)return;previewFrame=requestAnimationFrame(()=>{previewFrame=0;if(drawing!==d)return;ctx.clearRect(0,0,canvas.width,canvas.height);
if(d.tool==='lasso'){ctx.save();ctx.strokeStyle='#6b60ad';ctx.lineWidth=2;ctx.setLineDash([6,4]);ctx.beginPath();d.points.forEach((p,i)=>i?ctx.lineTo(p.x*canvas.width,p.y*canvas.height):ctx.moveTo(p.x*canvas.width,p.y*canvas.height));ctx.stroke();ctx.restore();}
else if(d.tool==='partial-eraser'){const last=d.points.at(-1),r=Number(width.value)*canvas.width/fitSize.w;ctx.save();ctx.strokeStyle='#8b81bc';ctx.lineWidth=2;ctx.beginPath();ctx.arc(last.x*canvas.width,last.y*canvas.height,Math.max(4,r),0,Math.PI*2);ctx.stroke();ctx.restore();}
else if(['line','rectangle','ellipse','arrow'].includes(d.tool))renderInk(ctx,[{...d,tool:'pen',points:shapePoints(d.tool,d.points[0],d.points.at(-1),{width:fitSize.w,height:fitSize.h})}],canvas.width,canvas.height);
else{renderInk(ctx,[d.ahead?.length?{...d,points:[...d.points,...d.ahead]}:d],canvas.width,canvas.height,{live:true});for(const run of d.stray?.runs||[])if(run.key===continuous.activeKey)renderInk(ctx,[{...run,tool:d.tool,color:d.color}],canvas.width,canvas.height,{live:true});}});}

function point(e){const r=canvas.getBoundingClientRect();if(tool==='pencil')return {x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height)),...pencilPoint(e)};return {x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height)),pressure:tool==='pen'?penStroke(e,1).pressure:e.pointerType==='pen'?Math.max(.05,e.nativePencil?Math.min(1,e.pressure):e.pressure||.5):.5};}
const pagePoints=id=>{const d=continuous.dimensions.get(id)||pageGeometry(current.pages.find(p=>p.id===id));return Math.min(d.width,d.height);};
// A new notebook is two pages long.
const NEW_PAGES=2,strokeSizes=new StrokeSizes();
const strokeWidth=(kind,id)=>(kind==='highlighter'?MARKER_POINTS/pagePoints(id):penStroke({},pagePoints(id)).width)*strokeSizes.factor(SIZED.includes(kind)?kind:'pen');
function eraseNear(p){const threshold=Math.max(10,Number(width.value)*2)/Math.min(fitSize.w,fitSize.h);const sx=fitSize.w/Math.min(fitSize.w,fitSize.h),sy=fitSize.h/Math.min(fitSize.w,fitSize.h);for(const s of strokes){if(drawing.erased.has(s.id))continue;let hit=false;for(let i=0;i<s.points.length;i++){const a=s.points[i],b=s.points[i+1]||a,dx=(b.x-a.x)*sx,dy=(b.y-a.y)*sy,px=(p.x-a.x)*sx,py=(p.y-a.y)*sy,t=Math.max(0,Math.min(1,(px*dx+py*dy)/(dx*dx+dy*dy||1)));if(Math.hypot(px-t*dx,py-t*dy)<threshold+s.width/2){hit=true;break;}}if(hit)drawing.erased.add(s.id);}if(drawing.erased.size!==drawing.lastErased){drawing.lastErased=drawing.erased.size;baseCtx.clearRect(0,0,base.width,base.height);renderInk(baseCtx,strokes.filter(s=>!drawing.erased.has(s.id)),base.width,base.height);}}
function drawSelection(){
 if(!selectedInk.length)return;const b=selectionBounds(strokes,selectedInk);if(!Number.isFinite(b.xmin))return;
 ctx.save();ctx.setLineDash([6,4]);ctx.strokeStyle='#6b60ad';ctx.lineWidth=2;ctx.strokeRect(b.xmin*canvas.width-4,b.ymin*canvas.height-4,(b.xmax-b.xmin)*canvas.width+8,(b.ymax-b.ymin)*canvas.height+8);ctx.restore();
}
async function reloadInk({slices=true}={}){if(!currentPage())return;const d=current.id,pg=currentPage().id,raw=await ink.getPage(inkDocumentId(current),pg);if(current?.id!==d||currentPage()?.id!==pg)return;strokes=objectEditor.refreshCleanup(raw);rememberRenderedInk(current,currentPage(),raw);paint();if(slices)continuous.invalidate([pg]);scheduleSync();}
let sheetSelection=null;
function clearSheetSelection(){
 sheetSelection?.overlay.remove();sheetSelection=null;
}
function sheetOverlay(){
 const overlay=document.createElementNS('http://www.w3.org/2000/svg','svg');
 overlay.setAttribute('aria-hidden','true');overlay.classList.add('lasso-overlay');
 continuous.root.append(overlay);return overlay;
}
function showSheetLasso(g){
 const path=g.items?null:g.points;
 const pos=p=>{
  const i=Math.min(g.pages.length-1,Math.max(0,Math.floor(p.y))),id=g.pages[i].id;
  const b=continuous.boxOf(id,{x:p.x,y:p.y-i,w:0,h:0});return b?b.left+','+b.top:'';
 };
 let points=path;
 if(!points){
  const {xmin,xmax,ymin,ymax}=g.bounds,dx=g.dx||0,dy=g.dy||0;
  points=[{x:xmin,y:ymin},{x:xmax,y:ymin},{x:xmax,y:ymax},{x:xmin,y:ymax}].map(p=>({x:p.x+dx,y:p.y+dy}));
 }
 const line=g.overlay.firstChild||document.createElementNS(g.overlay.namespaceURI,'polygon');
 line.setAttribute('points',points.map(pos).join(' '));if(!line.parentNode)g.overlay.append(line);
}
function startSheetLasso(e){
 const start=sheetPoint(continuous,e),pages=current.pages,doc=inkDocumentId(current);
 const g=sheetSelection;
 if(g?.items&&g.doc===doc){
  const b=g.bounds;
  if(start.x>=b.xmin-.025&&start.x<=b.xmax+.025&&start.y>=b.ymin-.025&&start.y<=b.ymax+.025){g.start=start;return g;}
 }
 clearSheetSelection();selectedInk=[];
 return sheetSelection={doc,pages,points:[start],overlay:sheetOverlay()};
}
function moveSheetLasso(g,e){
 if(g!==sheetSelection)return;
 const p=sheetPoint(continuous,e);
 if(g.items){g.dx=p.x-g.start.x;g.dy=p.y-g.start.y;}
 else if(g.points.length<8192)g.points.push(p);
 if(!g.frame)g.frame=requestAnimationFrame(()=>{g.frame=0;if(g===sheetSelection)showSheetLasso(g);});
}
function sheetStillOpen(g){
 return g===sheetSelection&&canEditWorkspace()&&current&&inkDocumentId(current)===g.doc&&g.pages.length===current.pages.length&&g.pages.every((p,i)=>current.pages[i].id===p.id);
}
async function applySheetSelection(g,transform){
 if(!sheetStillOpen(g))return;
 const changes=sheetChanges(g.items,g.pages,transform);
 clearSheetSelection();selectedInk=[];
 const result=await ink.changeSelection(g.doc,changes);
 await editOrder.together(()=>{for(const id of result.keys())editOrder.note('ink',g.doc,id);});
 scheduleSync();if(!current||inkDocumentId(current)!==g.doc)return;
 continuous.invalidate([...changes.keys()]);await reloadInk();
 const last=current.pages.at(-1).id;if(result.get(last)?.length)growNotebook(last);
}
async function finishSheetLasso(g,e,cancelled){
 if(!sheetStillOpen(g)||cancelled){if(g===sheetSelection)clearSheetSelection();return;}
 moveSheetLasso(g,e);
 if(g.items){
  const {dx,dy}=g;g.dx=g.dy=0;
  if(Math.hypot(dx,dy)>.006)return applySheetSelection(g,{dx,dy});
  const amount=input('100','number');amount.min='10';amount.max='400';
  modal('Selected handwriting',el('p',g.items.length+' strokes selected.'),field('Scale (%)',amount),actions(button('Cancel',close),button('Delete',()=>{close();return applySheetSelection(g,{remove:true});},'danger'),button('Resize',()=>{
   const v=Number(amount.value);if(!Number.isFinite(v)||v<10||v>400)throw Error('Enter 10–400 percent.');
   close();return applySheetSelection(g,{scale:v/100});
  },'primary')));return;
 }
 const items=await sheetPick(g.pages,g.points,async id=>projectPageCleanup(current.objects.filter(o=>o.pageId===id),await ink.getPage(g.doc,id)).visible);
 if(!sheetStillOpen(g))return;
 if(!items.length){clearSheetSelection();toast('No ink selected.');return;}
 g.items=items;g.bounds=sheetBounds(items);g.points=[];showSheetLasso(g);
 selectedInk=items.filter(s=>s.page===currentPage()?.id).map(s=>s.id);
 toast('Drag selection to move it; tap inside to resize or delete.');
}
function selectionDialog(){
 if(!canEditWorkspace()||!selectedInk.length)return;
 const amount=input('100','number');amount.min='10';amount.max='400';
 const apply=async changes=>{await ink.replaceStrokes(inkDocumentId(current),currentPage().id,changes);selectedInk=[];close();await reloadInk();};
 modal('Selected handwriting',el('p',selectedInk.length+' strokes selected. Drag inside the selection to move it, or resize here.'),field('Scale (%)',amount),actions(button('Cancel',close),button('Delete',()=>apply(selectedInk.map(id=>({id,fragments:[]}))),'danger'),button('Resize',()=>{const v=Number(amount.value);if(v<10||v>400)throw Error('Enter 10–400 percent.');return apply(transformSelection(strokes,selectedInk,{scale:v/100}));},'primary')));
}
// A stroke that starts on, or crosses into, a neighbouring page is stored on
// each page it touches, so writing ignores page joins.
let stray=null;
function strayPoint(s,e){
 const hit=continuous.locate(e.clientX,e.clientY);if(!hit)return;const nib=s.tool==='pencil'?pencilPoint(e):{pressure:s.tool==='pen'?penStroke(e,1).pressure:.5};let run=s.runs.at(-1);
 if(run?.key!==hit.key){
  const rows=continuous.rows,at=key=>rows.findIndex(r=>r.key===key),to=at(hit.key),from=at(run?.key||s.from),next={page:hit.id,key:hit.key,points:[],width:strokeWidth(s.tool,hit.id)};
  // Meet at the join, so the line has no gap between two pages or slices.
  const last=run?.points.at(-1)||s.last;if(from>=0&&last&&to>=0&&Math.abs(from-to)===1){const down=to>from,A=rows[from],Z=rows[to],leave=down?A.end:A.start,enter=down?Z.start:Z.end,a=Math.abs(leave-last.y)*A.fullH,z=Math.abs(hit.y-enter)*Z.fullH,x=last.x+(hit.x-last.x)*(a/((a+z)||1));(run?.points||s.points).push({x,y:leave,...nib});next.points.push({x,y:enter,...nib});}
  s.runs.push(run=next);
 }
 run.points.push({x:hit.x,y:hit.y,...nib});
 s.frame||=requestAnimationFrame(()=>showStray(s));
}
// The whole line each time, on the page as it was before it. Laid down piece by piece, a see-through tool gets darker
// wherever two pieces meet, and the line looks like a string of beads until the pen is lifted.
function showStray(s){
 cancelAnimationFrame(s.frame);s.frame=0;
 for(const run of s.runs){
  if(run.shown===run.points.length)continue;const target=continuous.views.get(run.key)?.canvas||(run.key===continuous.activeKey?canvas:null);if(!target)continue;run.shown=run.points.length;
  if(target===canvas&&drawing?.stray===s){preview(drawing);continue;}const x=target.getContext('2d');
  if(run.target!==target||run.under.width!==target.width||run.under.height!==target.height){run.target=target;run.under=Object.assign(document.createElement('canvas'),{width:target.width,height:target.height});run.under.getContext('2d').drawImage(target,0,0);}
  x.clearRect(0,0,target.width,target.height);x.drawImage(run.under,0,0);renderInk(x,[{...run,tool:s.tool,color:s.color}],target.width,target.height,{live:true});
 }
}
async function commitStray(s,joined=false){
 showStray(s);for(const run of s.runs)run.target=run.under=null;const doc=current,one=joined?run=>run():run=>editOrder.together(run);await one(async()=>{for(const run of s.runs){const saved=await ink.addStroke(inkDocumentId(doc),run.page,{points:run.points,color:s.color,width:run.width,tool:s.tool});notifySectionStroke({doc:inkDocumentId(doc),page:run.page},saved);if(current?.id!==doc.id)return;if(run.page===currentPage()?.id)await reloadInk({slices:false});growNotebook(run.page);}});
 scheduleSync();
}
// Erasing goes on over the edge of a page: what it meets on other pages goes with the rest, as one step.
function rubAt(rub,e){const hit=continuous.locate(e.clientX,e.clientY);if(!hit)return;let on=rub.get(hit.id);if(!on){on=[];rub.set(hit.id,on);}on.push({x:hit.x,y:hit.y});}
async function rubOut(rub,tool,doc){
 const inkId=inkDocumentId(doc);for(const [page,points] of rub){
  const all=await ink.getPage(inkId,page),row=continuous.rowAt(page),size={width:row?.w||fitSize.w,height:row?.fullH||fitSize.h};if(points.length===1)points.push(points[0]);
  const changes=erasePath(all,points,tool==='eraser'?Math.max(10,Number(width.value)*2):Math.max(4,Number(width.value)),size);if(!changes.length)continue;
  if(tool==='eraser')await ink.erase(inkId,page,changes.map(c=>c.id));else await ink.replaceStrokes(inkId,page,changes);
  if(current?.id!==doc.id)return;if(page===currentPage()?.id)await reloadInk();else continuous.invalidate([page]);
 }scheduleSync();
}
function previewPointer(id,e,key=null){
 if(!canEditWorkspace()||e.button!==0||stray||drawing||activePointer!==null||e.pointerType==='touch'||e.pointerType==='tap'&&glide.caught!==null||(android||e.pointerType==='tap')&&e.pointerType!=='pen'&&tool!=='objects')return false;
 if(tool==='lasso'&&current.type==='notebook'){
  const g=startSheetLasso(e);stray={tool,runs:[]};
  const move=m=>{if(m.pointerId===e.pointerId)moveSheetLasso(g,m);};
  const end=m=>{if(m.pointerId!==e.pointerId)return;
   window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',end);window.removeEventListener('pointercancel',end);
   void finishSheetLasso(g,m,m.type==='pointercancel').catch(report).finally(()=>{stray=null;replayDeferredView();});};
  window.addEventListener('pointermove',move);window.addEventListener('pointerup',end);window.addEventListener('pointercancel',end);return true;
 }
 if(['eraser','partial-eraser'].includes(tool)){
  const s=stray={tool,runs:[]},rub=new Map(),doc=current;rubAt(rub,e);const move=m=>{if(m.pointerId===e.pointerId)for(const x of m.getCoalescedEvents?.()||[m])rubAt(rub,x);},end=m=>{if(m.pointerId!==e.pointerId)return;for(const [k,f] of [['pointermove',move],['pointerup',end],['pointercancel',end]])window.removeEventListener(k,f);void editOrder.together(()=>rubOut(rub,s.tool,doc)).catch(report).finally(()=>{stray=null;replayDeferredView();});};
  window.addEventListener('pointermove',move);window.addEventListener('pointerup',end);window.addEventListener('pointercancel',end);return true;
 }
 if(!['pen','pencil','highlighter'].includes(tool)){
  const {clientX,clientY}=e;void (async()=>{await objectEditor.commitText();await continuous.request(id,true,key);if(tool==='objects'&&currentPage()?.id===id){const hit=continuous.locate(clientX,clientY);if(hit?.id===id)objectEditor.clickAt(hit);}})().catch(report);return true;
 }
 const s=stray={tool,color:color.value,runs:[]};strayPoint(s,e);
 const move=m=>{if(m.pointerId===e.pointerId)for(const x of m.getCoalescedEvents?.()||[m])strayPoint(s,x);},end=m=>{if(m.pointerId!==e.pointerId)return;for(const [k,f] of [['pointermove',move],['pointerup',end],['pointercancel',end]])window.removeEventListener(k,f);void commitStray(s).catch(report).finally(()=>{stray=null;replayDeferredView();});};
 window.addEventListener('pointermove',move);window.addEventListener('pointerup',end);window.addEventListener('pointercancel',end);return true;
}
let activePointer=null;let fingerPan=null,panStart=null,temporaryEraser=null,priorTool='pen',drawTool='pen';const touches=new Map();let pinch=null;
function beginPointer(e){
 if(e.pointerType!=='touch'&&!canEditWorkspace()&&!['pan','objects'].includes(tool))return;
 const barrel=canEditWorkspace()&&e.pointerType==='pen'&&!e.nativePencil&&(e.button===2||e.button===5||(e.buttons&34)!==0);
 if(!pencilReady||!current||!currentPage()||(e.button!==0&&!barrel)||busy)return;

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
 if(e.pointerType==='touch'||android&&e.pointerType!=='pen'&&tool!=='objects'){
  e.preventDefault();activePointer=e.pointerId;if(!e.nativePencil)canvas.setPointerCapture(e.pointerId);panStart={tap:tool==='objects',caught:glide.caught===e.pointerId,speed:new Speed(),x:e.clientX,y:e.clientY,left:$('pageArea').scrollLeft,top:$('pageArea').scrollTop};return;
 }
 if(tool==='objects'){objectEditor.pointerDown(e);return;}
 // A to-do box can be ticked with the pen in hand.
 if(['pen','pencil','highlighter'].includes(tool)&&objectEditor.toggleTodoAt(objectEditor.point(e))){e.preventDefault();return;}
 e.preventDefault();activePointer=e.pointerId;if(!e.nativePencil)canvas.setPointerCapture(e.pointerId);
 if(tool==='pan'){panStart={speed:new Speed(),x:e.clientX,y:e.clientY,left:$('pageArea').scrollLeft,top:$('pageArea').scrollTop};return;}
 const p=point(e);
 if(tool==='lasso'&&current.type==='notebook'&&continuous.enabled){
  drawing={tool,sheet:startSheetLasso(e)};return;
 }
 if(tool==='lasso'&&selectedInk.length){const b=selectionBounds(strokes,selectedInk);if(p.x>=b.xmin-.025&&p.x<=b.xmax+.025&&p.y>=b.ymin-.025&&p.y<=b.ymax+.025){inkMove={start:p,point:p};return;}selectedInk=[];}
 drawing={doc:inkDocumentId(current),page:currentPage().id,tool,points:[p],color:color.value,width:strokeWidth(tool,currentPage().id),erased:new Set()};
 if(tool==='eraser')eraseNear(p);else{if(previewFrame){cancelAnimationFrame(previewFrame);previewFrame=0;}ctx.clearRect(0,0,canvas.width,canvas.height);preview(drawing);}
}
// A pencil reports its lean and pressure all the time; samples that add nothing to see are left out.
const crowded=(a,b)=>Math.hypot((a.x-b.x)*fitSize.w,(a.y-b.y)*fitSize.h)<.4&&Math.abs(a.pressure-b.pressure)<.06&&Math.abs(a.tilt-b.tilt)<6;
function movePointer(e){
 if(e.pointerType==='touch'&&touches.has(e.pointerId)){touches.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pinch){if(touches.size>=2){const [a,b]=touches.values();pinch.scale=Math.hypot(a.x-b.x,a.y-b.y)/pinch.distance;}e.preventDefault();return;}}
 if(tool==='objects'&&!panStart){objectEditor.pointerMove(e);return;}if(activePointer!==e.pointerId)return;
 if(panStart){
  if(panStart.tap&&Math.hypot(e.clientX-panStart.x,e.clientY-panStart.y)<8)return;
  panStart.tap=false;panStart.speed.add(e.timeStamp,-e.clientX,-e.clientY);$('pageArea').scrollLeft=panStart.left+panStart.x-e.clientX;$('pageArea').scrollTop=panStart.top+panStart.y-e.clientY;return;}
 if(inkMove){inkMove.point=point(e);const changes=transformSelection(strokes,selectedInk,{dx:inkMove.point.x-inkMove.start.x,dy:inkMove.point.y-inkMove.start.y});const ids=new Set(selectedInk);baseCtx.clearRect(0,0,base.width,base.height);renderInk(baseCtx,[...strokes.filter(s=>!ids.has(s.id)),...changes.flatMap(c=>c.fragments)],base.width,base.height);ctx.clearRect(0,0,canvas.width,canvas.height);return;}
 if(!drawing)return;e.preventDefault();
 if(drawing.sheet){moveSheetLasso(drawing.sheet,e);return;}
 for(const m of (e.getCoalescedEvents?.()||[e])){if(['pen','pencil','highlighter'].includes(drawing.tool)&&continuous.enabled&&(drawing.stray||continuous.locate(m.clientX,m.clientY)?.key!==continuous.activeKey)){drawing.stray??={tool:drawing.tool,color:drawing.color,runs:[],from:continuous.activeKey,last:drawing.points.at(-1),points:drawing.points};strayPoint(drawing.stray,m);continue;}if(['eraser','partial-eraser'].includes(drawing.tool)&&continuous.enabled){const hit=continuous.locate(m.clientX,m.clientY);if(hit&&hit.id!==drawing.page){rubAt(drawing.rub??=new Map(),m);continue;}}const p=point(m);if(drawing.tool==='eraser')eraseNear(p);else if(drawing.points.length<250000&&!(drawing.tool==='pencil'&&crowded(drawing.points.at(-1),p)))drawing.points.push(p);}if(e.nativePencil)drawing.ahead=!drawing.stray&&['pen','highlighter'].includes(drawing.tool)?e.getPredictedEvents().map(point):[];if(drawing.tool!=='eraser')preview(drawing);
}
async function finish(e,cancelled=false){
 if(e.pointerType==='touch'){
  touches.delete(e.pointerId);
  if(pinch){if(touches.size===0){const next=Math.max(.5,Math.min(4,pinch.zoom*pinch.scale));pinch=null;if(!cancelled&&Math.abs(next-zoom)>.03){zoom=next;await showPage();}}return;}
 }
 if(panStart&&activePointer===e.pointerId){
  const start=panStart;panStart=null;activePointer=null;
  // Nothing glides on: which page is in view is settled now that the finger is off it.
  if(start.tap||cancelled||!letGo(start.speed,e.timeStamp))continuous.schedule();
  if(start.tap&&!start.caught&&!cancelled&&tool==='objects'&&Math.hypot(e.clientX-start.x,e.clientY-start.y)<8){
   const p=objectEditor.point(e),page=currentPage();if(objectEditor.editing)await objectEditor.commitText();
   // With an item selected, a tap beside it only lets go of it.
   if(page===currentPage()){if(objectEditor.getSelection()&&!objectAt(objectEditor.objects.filter(o=>!o.paperBackground),p.x,p.y))objectEditor.clearSelection();else objectEditor.clickAt(p);}
  }
  return;
 }
 if(tool==='objects'){if(e.pointerType!=='touch')await objectEditor.pointerUp(e,cancelled);return;}
 if(activePointer!==e.pointerId)return;activePointer=null;

 if(drawing?.sheet){const g=drawing.sheet;drawing=null;return finishSheetLasso(g,e,cancelled);}
 if(inkMove){const move=inkMove;inkMove=null;if(!cancelled){const dx=move.point.x-move.start.x,dy=move.point.y-move.start.y;if(Math.hypot(dx,dy)<.006){selectionDialog();paint();return;}const b=selectionBounds(strokes,selectedInk),middle=(b.ymin+b.ymax)/2+dy,here=currentPage().id,to=middle<0||middle>1?current.pages[current.pages.findIndex(p=>p.id===here)+(middle<0?-1:1)]?.id:null;
  // Let go over the edge of the page, it goes on to the page there.
  if(to&&current.type==='notebook'){const inkId=inkDocumentId(current),ids=selectedInk,moved=transformSelection(strokes,ids,{dx,dy:dy-Math.sign(middle)});selectedInk=[];await editOrder.together(async()=>{await ink.addStrokes(inkId,to,moved.flatMap(m=>m.fragments));await ink.erase(inkId,here,ids);});continuous.invalidate([to]);growNotebook(to);}
  else{const result=await ink.replaceStrokes(inkDocumentId(current),here,transformSelection(strokes,selectedInk,{dx,dy}));selectedInk=result.map(s=>s.id);}}await reloadInk();return;}
 if(!drawing)return;const d=drawing;drawing=null;if(!cancelled&&!d.stray&&e.type==='pointerup'&&d.points.length<250000){const end=point(e),last=d.points.at(-1);/* A lifted pencil presses and leans no more; its last mark stays as it was. */d.points.push(d.tool==='pencil'?{...end,pressure:last.pressure,tilt:last.tilt}:end);}
 if(cancelled&&d.points.length<=1&&!d.erased.size){paint();return;}
 let committed=null;try{
 if(d.tool==='lasso'){selectedInk=selectLasso(strokes,d.points);paint();if(selectedInk.length)toast('Drag selection to move it; tap inside to resize or delete.');else toast('No ink selected.');return;}
 if(d.rub)await editOrder.together(async()=>{if(d.tool==='eraser'){if(d.erased.size)await ink.erase(d.doc,d.page,[...d.erased]);}else{const changes=erasePath(strokes,d.points,Math.max(4,Number(width.value)),{width:fitSize.w,height:fitSize.h});if(changes.length)await ink.replaceStrokes(d.doc,d.page,changes);}await rubOut(d.rub,d.tool,current);});
 else if(d.tool==='eraser'){if(d.erased.size)await ink.erase(d.doc,d.page,[...d.erased]);}
 else if(d.tool==='partial-eraser'){const changes=erasePath(strokes,d.points,Math.max(4,Number(width.value)),{width:fitSize.w,height:fitSize.h});if(changes.length)await ink.replaceStrokes(d.doc,d.page,changes);}
 else if(d.points.length)await editOrder.together(async()=>{const shape=['line','rectangle','ellipse','arrow'].includes(d.tool);committed=await ink.addStroke(d.doc,d.page,{points:shape?shapePoints(d.tool,d.points[0],d.points.at(-1),{width:fitSize.w,height:fitSize.h}):d.points,color:d.color,width:d.width,tool:shape?'pen':d.tool,...(shape?{nonHandwriting:true}:{})});if(d.stray)await commitStray(d.stray,true);});
 if(committed){notifySectionStroke(d,committed);growNotebook(d.page);}
 if(current&&inkDocumentId(current)===d.doc&&currentPage()?.id===d.page){const raw=await ink.getPage(d.doc,d.page);if(current&&inkDocumentId(current)===d.doc&&currentPage()?.id===d.page){const before=strokes,next=objectEditor.refreshCleanup(raw);const append=committed&&next.length===before.length+1&&next.at(-1)?.id===committed.id&&before.every((stroke,i)=>stroke.id===next[i]?.id);strokes=next;rememberRenderedInk(current,currentPage(),raw);if(append){renderInk(baseCtx,[committed],base.width,base.height);ctx.clearRect(0,0,canvas.width,canvas.height);if(drawing)preview(drawing);else drawSelection();}else paint(drawing);if(writingMode?.auto&&!drawing&&d.points.at(-1)?.x>.9)writingMode.advance=true;}}scheduleSync();
 }catch(e){report(e);paint();}
}
async function finishAndReplayResize(e,cancelled=false){inputFinishing++;try{await finish(e,cancelled);}finally{if(temporaryEraser?.id===e.pointerId){const previous=temporaryEraser.tool;temporaryEraser=null;selectTool(previous);}inputFinishing--;if(!inputFinishing){if(updateRequired())applyReleaseReadOnly();if(writingMode?.advance&&!drawing){writingMode.advance=false;writingLine(1);}replayDeferredView();}}}
const pencilKey=()=>current&&currentPage()?JSON.stringify([inkDocumentId(current),currentPage().id]):'';
const pencilActive=()=>Boolean(canEditWorkspace()&&pencilReady&&current&&currentPage()&&!busy&&!$('editor').hidden&&!$('dialog').open&&!objectEditor.dialog.open&&document.visibilityState!=='hidden'&&!['objects','pan'].includes(tool));
pencilAdapter=installPencilAdapter(canvas,{key:pencilKey,active:pencilActive,begin:beginPointer,move:movePointer,finish:e=>finishAndReplayResize(e),action:nativeToolAction,cancel:id=>{if(activePointer!==id)return;activePointer=null;drawing=null;inkMove=null;panStart=null;paint();replayDeferredView();},report});
// A drag on the page must never extend a text selection: that auto-scrolls the
// notebook under the pen.
$('pageArea').addEventListener('mousedown',e=>{if(e.target.closest('.page-inset,.text-box,.caption-field'))return;e.preventDefault();if(!objectEditor.editing)document.activeElement?.blur?.();});
const allowDOMPointer=e=>!pencilAdapter.suppressDOM(e)||activePointer===e.pointerId;
canvas.addEventListener('pointerdown',e=>{if(allowDOMPointer(e))beginPointer(e);});
canvas.addEventListener('pointermove',e=>{if(allowDOMPointer(e))movePointer(e);});
canvas.addEventListener('pointerup',e=>{if(allowDOMPointer(e))safe(finishAndReplayResize)(e);});
canvas.addEventListener('pointercancel',e=>{if(allowDOMPointer(e))safe(finishAndReplayResize)(e,true);});
canvas.addEventListener('lostpointercapture',e=>{if(allowDOMPointer(e))safe(finishAndReplayResize)(e,true);});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'){pencilAdapter.cancel();}pencilAdapter.refresh();});
document.addEventListener('close',e=>{if(e.target===$('dialog'))disposeThumbnails();pencilAdapter.refresh();},true);
canvas.addEventListener('contextmenu',e=>{if(e.pointerType==='pen'||temporaryEraser)e.preventDefault();});
function nativeToolAction(action){if(!canEditWorkspace()||!pencilReady||current==null||busy||viewRefreshBlocked()||$('dialog').open||objectEditor.dialog.open)return;if(action==='switchEraser'){if(['eraser','partial-eraser'].includes(tool))selectTool(priorTool);else selectTool('eraser');}else if(action==='switchPrevious')selectTool(priorTool);else if(['showColorPalette','showInkAttributes','showContextualPalette'].includes(action))$('customColor').click();}
// The colours of Apple's pencil palette, as Apple documents them.
const toolColors={pen:'#000000',highlighter:'#ffcc00'};
function selectTool(id){
 // The pencil has a button on phones and tablets only. Elsewhere nothing could show that it is the tool in hand.
 if(id==='pencil'&&!android)id='pen';
 if(!drawAvailable&&!['objects','pan'].includes(id))return;
 if(!canEditWorkspace()&&!['pan','objects'].includes(id)){blockedEdit();return;}
 if(activePointer!==null||drawing)return;
 if(id!=='lasso'){selectedInk=[];clearSheetSelection();}
 if(id!=='objects')objectEditor.clearSelection();
 if(id!=='objects')void objectEditor.commitText();
 if(toolColors[id==='pencil'?'pen':id])color.value=toolColors[id==='pencil'?'pen':id];
 if(id!=='objects'&&!temporaryEraser&&canEditWorkspace())drawTool=id;
 if(id!==tool)priorTool=tool;tool=id;canvas.style.cursor=id==='pan'?'grab':id==='objects'?'move':'crosshair';
 for(const v of ['pen','pencil','highlighter','eraser','pan','lasso'])$(v).setAttribute('aria-pressed',String(v===id));$('insertText').setAttribute('aria-pressed',String(id==='objects'));showColor(id==='objects'?objectEditor.textColor||'#000000':color.value);
 if(!['line','rectangle','ellipse','arrow'].includes(id))$('shapeKind').value='';
 showStrokeSize();paint();pencilAdapter?.refresh();
}
function showColor(value){let known=false;for(const b of document.querySelectorAll('.swatch[data-color]')){const on=b.dataset.color===value;known||=on;b.setAttribute('aria-pressed',String(on));}const custom=$('customColor');if(!known&&/^#[\da-f]{6}$/i.test(value||''))custom.style.setProperty('--swatch',value);custom.setAttribute('aria-pressed',String(!known));}
// One colour for pen and text. The marker keeps its own.
function setColor(value){
 if(tool==='highlighter'){toolColors.highlighter=value;selectTool('highlighter');return;}
 toolColors.pen=value;if(tool==='objects'||objectEditor.editing){objectEditor.setTextColor(value);showColor(value);return;}objectEditor.textColor=value;selectTool(tool==='pencil'||drawTool==='pencil'?'pencil':'pen');
}
for(const b of document.querySelectorAll('.swatch')){b.addEventListener('pointerdown',e=>e.preventDefault());if(b.dataset.color)b.onclick=()=>setColor(b.dataset.color);}
// The width button belongs to whichever of the three was used last, and its line shows how thick that is.
const sizedTool=()=>SIZED.includes(tool)?tool:SIZED.includes(drawTool)?drawTool:'pen';
function showStrokeSize(){$('strokeSize').querySelector('path').style.strokeWidth=(1+strokeSizes.of(sizedTool())*.95)+'px';}
$('strokeSize').onclick=()=>{const kind=sizedTool();if(tool!==kind)selectTool(kind);openStrokeSize($('strokeSize'),{tool:kind,color:color.value,sizes:strokeSizes,onChange:showStrokeSize});};
$('customColor').onclick=()=>{const c=$('customColor').style.getPropertyValue('--swatch').trim();setColor(c);openColorPicker($('customColor'),c,setColor);};
// Font and size belong to a whole text box and are remembered for the next one.
const TEXT_KEY='som-text-style-2',SIZES=[6,7,8,9,10,11,12,14,16,18,20,24,28,32,36,48,60,72],pageUnit=()=>{const p=currentPage(),g=p?pageGeometry(p):null;return g?Math.min(g.width,g.height):595;};
try{const v=JSON.parse(localStorage.getItem(TEXT_KEY));if(isFont(v?.fontFamily)&&v.fontSize>=.008&&v.fontSize<=.2)Object.assign(objectEditor.textStyle,{fontFamily:v.fontFamily,fontSize:v.fontSize});}catch{}
void ensureFonts([DEFAULT_FONT,objectEditor.textStyle.fontFamily]);
function showTextStyle({fontFamily,fontSize,color,editing,bold,underline}){const face=FONTS[fontFamily]||FONTS[DEFAULT_FONT];$('textFont').textContent=face.label;$('textFont').style.fontFamily=face.css;$('textFont').dataset.font=fontFamily;$('textBold').setAttribute('aria-pressed',String(!!bold));$('textUnderline').setAttribute('aria-pressed',String(!!underline));$('textColor').style.setProperty('--text-color',color);if(document.activeElement!==$('textSize'))$('textSize').value=String(Math.round(fontSize*pageUnit()));if(editing||tool==='objects')showColor(color);
 if(phoneEditor&&phonePaper()&&bar.classList.contains('phone-typing')!==editing){
  bar.classList.toggle('phone-typing',editing);bar.classList.toggle('tools-folded',!editing);
  if(editing){showTab('insert');bar.querySelector('.phone-format').scrollLeft=0;}
 }
}
function setTextStyle(patch){objectEditor.setTextStyle(patch);try{localStorage.setItem(TEXT_KEY,JSON.stringify(objectEditor.textStyle));}catch{}if(tool!=='objects')selectTool('objects');}
const setSize=pt=>setTextStyle({fontSize:Math.max(.008,Math.min(.2,pt/pageUnit()))}),stepSize=by=>{const now=Math.round((objectEditor.activeStyle().fontSize)*pageUnit());setSize(by>0?SIZES.find(n=>n>now)||now:[...SIZES].reverse().find(n=>n<now)||now);};
for(const b of document.querySelectorAll('#textSmaller,#textLarger,#textColor,#textFont,#textBold,#textUnderline'))b.addEventListener('pointerdown',e=>e.preventDefault());
$('textFont').onclick=()=>openFontMenu($('textFont'),$('textFont').dataset.font,fontFamily=>{setTextStyle({fontFamily});objectEditor.focusText();});
for(const [id,mark] of [['textBold','bold'],['textUnderline','underline']])$(id).onclick=()=>{if(!objectEditor.toggleMark(mark)&&tool!=='objects')selectTool('objects');};
document.addEventListener('selectionchange',()=>objectEditor.rememberRange());
$('textColor').onclick=()=>openColorPicker($('textColor'),objectEditor.activeStyle().color,value=>{toolColors.pen=value;objectEditor.setTextColor(value);if(tool!=='objects')selectTool('objects');objectEditor.showStyle();},{current:()=>objectEditor.activeStyle().color,presets:[...document.querySelectorAll('.swatch[data-color]')].map(b=>[b.dataset.color,b.title])});
$('textSmaller').onclick=()=>stepSize(-1);$('textLarger').onclick=()=>stepSize(1);
$('textSize').onfocus=()=>$('textSize').select();$('textSize').onkeydown=e=>{e.stopPropagation();if(e.key==='Enter')$('textSize').blur();};$('textSize').onchange=()=>{const n=parseFloat($('textSize').value);$('textSize').blur();if(n>0)setSize(n);else objectEditor.showStyle();objectEditor.focusText();};
for(const [id,block] of [['heading1',{level:1}],['heading2',{level:2}],['heading3',{level:3}],['bulletList',{list:'bullet'}],['numberList',{list:'number'}],['todoList',{list:'todo'}]]){const b=$(id);b.addEventListener('pointerdown',e=>e.preventDefault());b.onclick=()=>{if(objectEditor.setBlock(block))return;selectTool('objects');objectEditor.pending=block;};}
$('insertTable').onclick=safe(()=>{selectTool('objects');return objectEditor.insertTable();});
$('insertCamera').onclick=safe(()=>{selectTool('objects');return objectEditor.takePhoto();});
// When the tools no longer fit in one row they are grouped into three tabs.
const bar=document.querySelector('.bar'),showTab=name=>{if(!drawAvailable&&name==='draw')name='insert';bar.dataset.active=name;for(const b of bar.querySelectorAll('[data-show]'))b.setAttribute('aria-pressed',String(b.dataset.show===name));fitBar();};
/** In one go, before anything is drawn: opening a tab never shows two rows first. */
function fitBar(){
 bar.classList.remove('tabbed','flow','tight','snug','slim');bar.classList.toggle('tabbed',android||bar.clientWidth>0&&bar.scrollWidth>bar.clientWidth+1);
 // One row leaves more of the page. Where the tools need two, they flow on one by one, so the first row is filled before the
 // second begins. The way that needs the fewest rows, and of those the one with the most in the first: as it is, without the
 // gap after the tabs, a little narrower. The narrowest only where it saves a row.
 let first=0;const rows=()=>{let n=0,last=-Infinity;first=0;for(const y of [...bar.querySelectorAll('button,input')].filter(e=>e.offsetWidth).map(e=>{const r=e.getBoundingClientRect();return r.top+r.height/2;}).sort((a,b)=>a-b)){if(y>last+18){n++;last=y;}if(n===1)first++;}return n;};
 if(!bar.classList.contains('tabbed')||rows()<2)return;
 const ways=[['flow'],['flow','snug'],['flow','tight'],['flow','snug','tight'],['flow','snug','tight','slim']],use=way=>{bar.classList.remove('flow','snug','tight','slim');bar.classList.add(...way);return rows();};
 let best=ways[0],least=use(best),most=first;for(const way of ways.slice(1)){const n=use(way);if(n<least||n===least&&first>most&&!way.includes('slim')){least=n;most=first;best=way;}}use(best);
}
for(const b of bar.querySelectorAll('[data-show]')){b.addEventListener('pointerdown',e=>e.preventDefault());b.onclick=()=>{const to=b.dataset.show;
 if(android)bar.classList.toggle('tools-folded',bar.dataset.active===to&&!bar.classList.contains('tools-folded'));
 showTab(to);if(!canEditWorkspace())return;/* Insert types; Draw goes back to the tool last used there; Page changes nothing */if(to==='insert'&&tool!=='objects')selectTool('objects');else if(to==='draw'&&tool==='objects')selectTool(drawTool);};}showTab('draw');
if(android){
 const textTab=bar.querySelector('[data-show=insert]');textTab.textContent='Text';
 bar.classList.add('tools-folded');
 $('insertText').setAttribute('aria-pressed','true');
 const revealPen=()=>{
  if(drawAvailable)return;
  drawAvailable=true;document.body.classList.remove('no-pen');fitBar();
 };
 // Real S Pen events also identify devices that do not advertise a digitizer at startup.
 for(const event of ['pointerover','pointerdown'])window.addEventListener(event,e=>{if(e.pointerType==='pen')revealPen();},true);
 const probe=()=>{if(!drawAvailable&&native?.stylusSupport)void native.stylusSupport().then(r=>{if(r.supported)revealPen();}).catch(()=>{});};
 probe();window.addEventListener('focus',probe);
 $('addMeeting').addEventListener('click',()=>bar.classList.add('tools-folded'));
 phoneEditor=installPhoneEditor({enabled:phonePaper,doc:()=>current,page:currentPage,area:$('pageArea'),bar,editor:objectEditor,pages:continuous,icon,
  prepare:()=>{if(tool!=='objects')selectTool('objects');showTab('insert');bar.classList.add('tools-folded');},
  openSpace,glide,letGo,meeting:addMeeting,ready:()=>pencilReady&&!busy&&!pendingOpen&&!drawing&&!objectEditor.drag&&activePointer===null,report,canEdit:canEditWorkspace,afterGesture:replayDeferredView});
 phoneSize.addEventListener('change',()=>phoneEditor.layout());
 if(phoneSize.matches&&objectEditor.textStyle.fontSize===.0165)objectEditor.textStyle.fontSize=16/Math.max(320,Math.min(innerWidth,innerHeight));

}
// Fitting changes the bar's own height, so it waits for the next frame: a size may not change while sizes are told.
let barFrame=0;new ResizeObserver(()=>{cancelAnimationFrame(barFrame);barFrame=requestAnimationFrame(fitBar);}).observe(bar);void document.fonts?.ready.then(fitBar);new MutationObserver(fitBar).observe(bar,{subtree:true,attributes:true,attributeFilter:['hidden']});
$('pen').onclick=()=>selectTool('pen');
$('pencil').onclick=()=>selectTool('pencil');
$('penKind').onchange=()=>selectTool($('penKind').value);
$('highlighter').onclick=()=>selectTool('highlighter');

$('eraser').onclick=()=>selectTool('eraser');
$('eraseKind').onchange=()=>selectTool($('eraseKind').value);
$('pan').onclick=()=>selectTool('pan');
$('lasso').onclick=()=>selectTool('lasso');
$('shapeKind').onchange=()=>{if($('shapeKind').value)selectTool($('shapeKind').value);else selectTool($('penKind').value);};
const editOrder=new EditOrder({ink,history:objectEditor.history});
// Presses in quick succession wait their turn, so that each of them counts and Redo finds what Undo took back.
let lastStep=Promise.resolve();
function takeBack(redo){const step=lastStep.then(async()=>{takingBack=true;try{await takeStep(redo);}finally{takingBack=false;}});lastStep=step.catch(()=>{});return step;}
async function takeStep(redo){
 if(!canEditWorkspace()||!currentPage())return;await objectEditor.commitText();selectedInk=[];clearSheetSelection();const doc=current,inkId=inkDocumentId(doc),open=()=>currentPage()?.id,spots=[];
 const top=s=>Math.min(...s.points.map(p=>p.y)),stroke=async(page=open())=>{
  const before=await ink.getPage(inkId,page);await ink[redo?'redo':'undo'](inkId,page);const after=await ink.getPage(inkId,page),other=(a,b)=>{const ids=new Set(b.map(s=>s.id));return a.filter(s=>!ids.has(s.id));},changed=[...other(before,after),...other(after,before)];if(changed.length)spots.push([page,Math.min(...changed.map(top))]);
  if(page===open())await reloadInk();else{continuous.invalidate([page]);scheduleSync();}},
  typed=async page=>{const done=()=>{const e=objectEditor.history._state(doc.id,page)[redo?'past':'future'].at(-1),o=e?.before||e?.after;if(o)spots.push([page,o.y]);};if(page===open()){const out=await objectEditor.changeHistory(redo);if(out)done();return out;}const updated=await objectEditor.history[redo?'redo':'undo'](doc.id,page);if(updated){done();await objectEditor.onChange(updated);}};
 if(!await editOrder.step(redo,[doc.id,inkId],(kind,page)=>kind.on?null:kind.addedPage?undoAddedPage(kind.addedPage,redo):kind.removedPage?undoAddedPage(kind.removedPage,!redo):typeof kind==='object'?moveBlock(kind,redo?kind.after:kind.before,redo?kind.before:kind.after):kind==='ink'?stroke(page):typed(page))){
  // Marks from an earlier session are not in the order list; ink still remembers its own, on whichever page was written on last.
  if(redo&&editOrder.knows(doc.id))return;const last=redo?open():await ink.lastPage(inkId);if(last&&doc.pages.some(p=>p.id===last))await stroke(last);
 }
 // What changed is brought into sight when it is somewhere else in the notebook.
 if(current?.id===doc.id&&continuous.enabled&&spots.length&&!spots.some(([id,y])=>continuous.inSight(id,y))){const [id,y]=spots[0],at=continuous.topOf(id,y);if(at!==null)$('pageArea').scrollTop=Math.max(0,at-$('pageArea').clientHeight*.3);}
}
$('undo').onclick=safe(()=>takeBack(false));$('redo').onclick=safe(()=>takeBack(true));
document.addEventListener('keydown',e=>{if(e.key==='Tab')document.body.classList.add('by-keys');},true);document.addEventListener('pointerdown',()=>document.body.classList.remove('by-keys'),true);
document.addEventListener('keydown',e=>{if($('dialog').open||/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName)||e.target?.isContentEditable||!currentPage())return;if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();$((e.shiftKey||e.key.toLowerCase()==='y')?'redo':'undo').click();}});
let writingMode=null;
function exitWritingWindow(restore=true){if(!writingMode)return;const old=writingMode;writingMode=null;$('writingWindow').hidden=true;document.body.classList.remove('writing-window');zoom=old.oldZoom;if(restore)continuous.setEnabled(old.wasContinuous);}
async function toggleWritingWindow(){
 if(!current||viewRefreshBlocked()||busy)return;
 if(writingMode){exitWritingWindow();setPageReady(false);await showPage();return;}
 writingMode={oldZoom:zoom,wasContinuous:continuous.enabled,auto:false,advance:false,resetScroll:true};$('writingAuto').checked=false;pencilAdapter?.cancel();setPageReady(false);continuous.setEnabled(false);zoom=2.5;$('writingWindow').hidden=false;updateWritingLineControls(false);document.body.classList.add('writing-window');await showPage();
}
function updateWritingLineControls(ready=pencilReady){const area=$('pageArea'),max=Math.max(0,area.scrollHeight-area.clientHeight);$('writingPrev').disabled=!ready||area.scrollTop<=.5;$('writingNext').disabled=!ready||area.scrollTop>=max-.5;}
$('pageArea').addEventListener('scroll',()=>{if(writingMode)updateWritingLineControls();},{passive:true});
function writingLine(direction){if(!writingMode||viewRefreshBlocked())return;const area=$('pageArea'),dim=readyGeometry||pageGeometry(currentPage()),spacing=currentPage()?.paper?.spacing||dim.width/24;area.scrollLeft=0;area.scrollTop=Math.max(0,area.scrollTop+direction*spacing*fitSize.h/dim.height);updateWritingLineControls();}
$('writingNext').onclick=()=>writingLine(1);$('writingPrev').onclick=()=>writingLine(-1);$('writingDone').onclick=safe(toggleWritingWindow);
$('writingAuto').onchange=()=>{if(writingMode)writingMode.auto=$('writingAuto').checked;};

async function zoomBy(step){if(pendingOpen||!pencilReady||drawing)return;const levels=[.5,.67,.8,1,1.25,1.5,2,3,4],i=levels.reduce((b,v,k)=>Math.abs(v-zoom)<Math.abs(levels[b]-zoom)?k:b,0),next=levels[Math.max(0,Math.min(levels.length-1,i+step))];if(next!==zoom){await objectEditor.commitText();zoom=next;await showPage();}}
$('zoomIn').onclick=safe(()=>zoomBy(1));$('zoomOut').onclick=safe(()=>zoomBy(-1));
function zoomDialog(){const z=select([['1','Fit page'],['1.25','125%'],['1.5','150%'],['2','200%'],['3','300%'],['4','400%']]);z.value=String([1,1.25,1.5,2,3,4].reduce((a,b)=>Math.abs(b-zoom)<Math.abs(a-zoom)?b:a,1));modal('Zoom',field('Magnification',z),actions(button('Cancel',close),button('Apply',async()=>{zoom=Number(z.value);close();await showPage();},'primary')));}
$('fit').onclick=safe(async()=>{if(pendingOpen||!pencilReady)return;zoom=zoom===1?1.6:1;await showPage();});$('fit').oncontextmenu=e=>{e.preventDefault();zoomDialog();};
$('pageArea').addEventListener('wheel',e=>{if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();if(pendingOpen||!pencilReady||drawing||objectEditor.drag)return;const next=Math.max(.5,Math.min(4,zoom*Math.exp(-e.deltaY*.002)));if(next===zoom)return;zoom=next;clearTimeout(wheelZoom);wheelZoom=setTimeout(()=>safe(showPage)(),80);},{passive:false});let wheelZoom;
async function jumpToPageId(id){if(!current||pendingOpen||!pencilReady||drawing||activePointer!==null||panStart||objectEditor.drag||pinch||inputFinishing||busy)return false;const i=current.pages.findIndex(p=>p.id===id);if(i<0)return false;if(i===pageIndex){if(continuous.enabled)continuous.scrollTo(id);return true;}pageIndex=i;await showPage();return true;}
async function step(by){if(!current)return;return jumpToPageId(current.pages[Math.max(0,Math.min(current.pages.length-1,pageIndex+by))]?.id);}
async function toggleContinuous(){if(!current||viewRefreshBlocked()||busy)return;exitWritingWindow(false);pencilAdapter?.cancel();setPageReady(false);continuous.setEnabled(!continuous.enabled);await showPage();toast(continuous.enabled?'Continuous pages · scroll to read and write on the active page.':'Single page view');}

$('prev').onclick=safe(()=>step(-1));$('next').onclick=safe(()=>step(1));$('pageArea').addEventListener('keydown',e=>{if((e.key==='ArrowRight'||e.key==='ArrowLeft')&&!e.defaultPrevented&&!e.target.closest?.('input,textarea,select,audio,video,[contenteditable]:not([contenteditable=false])')){e.preventDefault();safe(()=>step(e.key==='ArrowRight'?1:-1))();}});
let resizing;
async function waitForResizeQuiet(ownsRender){let epoch=resizeEpoch;while(ownsRender()){await new Promise(resolve=>setTimeout(resolve,100));if(!ownsRender())return false;if(epoch===resizeEpoch)return true;epoch=resizeEpoch;}return false;}
async function resizeNow(){if(current&&continuous.enabled&&pencilReady&&!pendingOpen&&!objectEditor.editing&&!drawing&&activePointer===null){clearTimeout(resizing);resizePending=false;await showPage();}}
function schedulePageResize(){clearTimeout(resizing);resizing=setTimeout(()=>{
 if(!current||$('editor').hidden||(!current.type.includes('pdf')?false:!pdf)){resizePending=false;return;}
 if(pendingOpen||!pencilReady||stray||objectEditor.editing||drawing||activePointer!==null||panStart||objectEditor.drag||pinch||inputFinishing){resizePending=true;return;}
 const g=readyGeometry;if(g?.docId===current.id&&g.pageId===currentPage()?.id){const next=pageDimensions(g.width,g.height);if(Math.abs(next.w-fitSize.w)<.5&&Math.abs(next.h-fitSize.h)<.5&&paper.width===Math.round(next.w*pageRatio(next.w,next.h))){resizePending=false;return;}}
 resizePending=false;safe(showPage)();
},100);}
new ResizeObserver(()=>{resizeEpoch++;resizePending=true;schedulePageResize();}).observe($('pageArea'));
// Moving the window to a screen with more or fewer dots draws the pages again.
(function watchScreen(){matchMedia('(resolution:'+devicePixelRatio+'dppx)').addEventListener('change',()=>{continuous.relayout();resizeEpoch++;resizePending=true;schedulePageResize();watchScreen();},{once:true});})();
// A local reading preference. Keep the original, saved template and exported pixels intact.
const warmthKey='som-paper-warmth';
function setWarmth(value){
 const n=Math.max(-50,Math.min(100,Number(value)||0)),area=$('pageArea');
 area.classList.toggle('tinted',n!==0);
 const rgb=n<0?[255+n*.62,255+n*.24,255]:[255,255-n*.19,255-n*.53];
 area.style.setProperty('--paper-light','rgb('+rgb.map(Math.round).join(' ')+')');
 area.style.setProperty('--note-paper','rgb('+[255,253,248].map((c,i)=>Math.min(c,Math.round(rgb[i]))).join(' ')+')');
 return n;
}
let warmth=setWarmth(localStorage.getItem(warmthKey));
$('paperWarmth').onclick=()=>{
 const range=input(String(warmth),'range'),labels=el('div',null,{class:'light-labels'});
 range.min='-50';range.max='100';range.value=String(warmth);range.setAttribute('aria-label','Paper warmth');
 for(const [label,n] of [['Cool',-50],['Neutral',0],['Warm',50],['Ivory',100]]){
  labels.append(button(label,()=>{range.value=String(n);range.oninput();},'link'));
 }
 range.oninput=()=>{
  warmth=setWarmth(range.value);
  range.setAttribute('aria-valuetext',warmth===0?'Neutral':Math.abs(warmth)+(warmth<0?' cooler':' warmer'));
  localStorage.setItem(warmthKey,String(warmth));
 };
 modal('Paper warmth',range,labels,el('p','On this device only. Exports keep their original colors.',{class:'muted small'}),actions(button('Done',close,'primary')));
};
async function imagePaperDialog(){
 const target=current,pg=currentPage();if(!target||target.type!=='notebook'||!pg||viewRefreshBlocked())return;
 const file=el('input',undefined,{type:'file',accept:'application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg'});const match=el('input',undefined,{type:'checkbox'});match.checked=true;
 modal('Use an image or PDF as paper',el('p','The first page of a PDF or a PNG/JPEG becomes the background of every page in this notebook. Original files and ink remain unchanged.',{class:'muted'}),field('Template PDF or image',file),field('Match paper to image proportions',match),actions(button('Cancel',close),button('Apply template',async()=>{
  if(current?.id!==target.id||currentPage()?.id!==pg.id)throw Error('Page changed');let selected=file.files?.[0];if(!selected)throw Error('Select a PDF or image first');if(busy)return;busy=true;
  try{
   let dim=null;
   if(selected.type==='application/pdf'||/\.pdf$/i.test(selected.name)){
    if(selected.size>32*1024*1024)throw Error('Use a template PDF smaller than 32 MiB');const source=await loadPdf(new Uint8Array(await selected.arrayBuffer()));
    try{const first=await source.getPage(1);dim=first.getViewport({scale:1});const scale=Math.min(2.5,1800/Math.max(dim.width,dim.height)),vp=first.getViewport({scale}),c=el('canvas');c.width=Math.ceil(vp.width);c.height=Math.ceil(vp.height);await first.render({canvasContext:c.getContext('2d'),viewport:vp}).promise;const raster=await new Promise((ok,fail)=>c.toBlob(b=>b?ok(b):fail(Error('Unable to prepare PDF paper')),'image/png'));selected=new File([raster],selected.name.replace(/\.pdf$/i,'.png'),{type:'image/png'});}finally{await source.destroy();}
   }
   const image=await prepareImage(selected),previous=pg.paper||{...NOTE_SIZE,color:'#fffdf8',margin:NOTE_SIZE.width/16,spacing:DEFAULT_SPACING};
   let width=previous.width,height=previous.height;if(match.checked){const ratio=(dim?.width||image.pixelWidth)/(dim?.height||image.pixelHeight);if(dim){width=dim.width;height=dim.height;}else height=width/ratio;const scale=Math.min(1440/Math.max(width,height),Math.max(1,144/Math.min(width,height)));width*=scale;height*=scale;if(Math.min(width,height)<144||Math.max(width,height)>1440)throw Error('Template aspect ratio is too extreme');}
   const spec=cleanPaper({...withoutBackground(previous),width,height,margin:Math.min(previous.margin,Math.min(width,height)/4)});
   if(!canEditWorkspace()||current?.id!==target.id||currentPage()?.id!==pg.id)throw Error('Page changed or read-only during template preparation');if(embedded)await courses.assertDriveNotebook(target);else if(target.course)await courses.assertAccess(target);
   if(!canEditWorkspace())throw Error('Read-only workspace');current=await library.setNotebookPaper(target.id,'blank',spec,{object:{...image,kind:'image'},bytes:image.bytes});close();await showPage();await refreshLibrary();scheduleSync();toast('Private paper template applied.');
  }finally{busy=false;pencilAdapter?.refresh();}
 },'primary')));
}
let quickCreating=false;
const quickTitle=()=>new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date());
async function quickNote(requestId=crypto.randomUUID()){
 if(quickCreating||updateRequired()){if(updateRequired())blockedEdit();return;}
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
   if(updateRequired()){blockedEdit();return;}
   const selected=destination==='local'?null:available.find(c=>c.provider===destination);
   if(destination!=='local'&&!selected)throw Error('Storage connection changed. Try Quick note again.');
   if(embedded&&!selected)throw Error('Connect private Google Drive to create a note.');
   if(selected){const now=(await cloud.listConnections()).find(c=>c.provider===selected.provider);if(now?.accountId!==selected.accountId)throw Error('Storage account changed. Try Quick note again.');}
   if(embedded&&generation!==routeGeneration)throw Error('Learn account or lesson changed. Try Quick note again.');
   if(drawing||activePointer!==null||inputFinishing||objectEditor.drag||pendingOpen||objectEditor.dialog.open||busy)throw Error('Finish the current edit, then tap Quick note again.');
   const binding=selected?{provider:selected.provider,accountId:selected.accountId}:null;
   const receipt=await library.cacheState('quick-note:'+requestId);let newGrant=null;
   if(!receipt){
    if(embedded){if(!await checkNewWorkspace())return;newGrant={stillCurrent:()=>hostWritable&&generation===routeGeneration};}
    else {if(membership.requiresVerification())await refreshMembershipIdentity();else void refreshMembershipIdentity();newGrant=await membership.beginWriteSession();if(!newGrant.writable){openMembership();return;}}
   }
   const doc=await library.createQuickNote(requestId,'Quick note · '+quickTitle(),{binding,authorizeCreate:()=>!updateRequired()&&Boolean(newGrant?.stillCurrent())});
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
 if(!await checkNewWorkspace()||busy)return;await objectEditor.commitText();const style=lastPaper(),drive=embedded?(await cloud.listConnections()).find(c=>c.provider==='google'):null;if(embedded&&!drive){hostSend({type:'som-notebooks:connect'});return;}
 let d=embedded?await courses.createDriveNotebook('Untitled notebook',style,drive.accountId,{paper:newPaper(),pages:NEW_PAGES}):await library.createNotebook('Untitled notebook',style,{paper:newPaper(),pages:NEW_PAGES});
 if(!embedded){
  leaveLockedFolder();
  // Establish the storage scope before a quick Record tap can create local-only audio.
  if(!openFolder){
   try{const target=await activeStorage();if(target?.provider==='google')await target.bind(d.id);}
   catch{toast('Saved locally. Reconnect Drive to sync.');}
  }
  await fileIntoOpenFolder(d.id);
 }
 close();await openDoc(d.id);showCurrentInList();docName.focus();docName.select();scheduleSync(true);
}
$('newNotebook').onclick=safe(newNotebook);$('welcomeCreate').onclick=safe(newNotebook);
docName.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();e.target.blur();}};docName.onfocus=()=>{void objectEditor.commitText();};
docName.onchange=safe(async()=>{const title=docName.value.replace(/\s+/g,' ').trim(),doc=current;if(!doc||!title||!canEditWorkspace()||isCoursePdf(doc)){updateHead();return;}const updated=await library.update(doc.id,{title});if(current?.id===doc.id)current=updated;await refreshLibrary();scheduleSync();});
$('importPdf').onclick=safe(async()=>{if(await checkNewWorkspace())$('pdfInput').click();});
$('pdfInput').onchange=safe(async()=>{const files=[...$('pdfInput').files];$('pdfInput').value='';if(files.length)await importPdfs(files);});
/** One PDF opens once it is in; several only go into the folder. No folder given means the open one. */
async function importPdfs(files,folder,others=0){
 if(busy||!await checkNewWorkspace()||busy)return;const many=files.length>1,failed=[];let done=0;
 const destination=await pdfDestination();
 const controller=new AbortController(),{signal}=controller,progress=pdfProgressDialog('Importing PDF',controller,'Reading the selected file…');busy=true;
 try{
  for(const [i,f] of files.entries()){
   const step=many?i+1+' of '+files.length+' · ':'';
   try{
    if(f.size>MAX_PDF_BYTES)throw Error('PDF exceeds 200 MiB.');if(many)progress(step+f.name);const bytes=new Uint8Array(await f.arrayBuffer());abortIfNeeded(signal);
    await importBytes(f.name,bytes,{signal,folder,destination,open:!many,onProgress:p=>progress(step+phaseLabel(p),p.loaded,p.total)});done++;
   }catch(e){if(signal.aborted||!many)throw e;console.error(e);failed.push(f.name);}
  }
  toast((many?done+(done===1?' PDF':' PDFs')+' imported.'+(failed.length?' Could not import: '+failed.slice(0,5).join(', ')+(failed.length>5?' and '+(failed.length-5)+' more':'')+'.':''):'Private PDF imported. Original unchanged.')+(others?' Only PDFs can be added; the rest was left out.':''));
 }catch(e){if(signal.aborted)toast('Import cancelled. Any committed private copy is retained.');else throw e;}
 finally{busy=false;closePdfProgress(controller);if(many)await refreshLibrary();scheduleSync(true);}
}
// PDFs dragged in from the computer: onto a folder, or anywhere else for the open one.
takeDroppedFiles({
 spot:node=>{
  if(embedded||document.querySelector('dialog[open]'))return null;
  const rows=[...$('folderColumn').querySelectorAll('[data-folder]')],id=(node?.closest?.('#folderColumn [data-folder]')||{dataset:{folder:openFolder}}).dataset.folder,folder=folderList().find(f=>f.id===id),name=folder?'“'+folder.name+'”':'All notes';
  return {id:folder?.id||'',name,row:rows.find(r=>r.dataset.folder===id)||null,refused:folderLocks.locked(id)?name+' is locked.':''};
 },
 take:safe(async(files,{id,refused})=>{
  if(refused)throw Error(refused);const pdfs=files.filter(f=>f.type==='application/pdf'||/\.pdf$/i.test(f.name));if(!pdfs.length)throw Error('Only PDFs can be added.');
  // What is being typed is saved first, as when another notebook is pressed.
  document.activeElement?.blur?.();await objectEditor.commitText();
  if(id){const active=await activeStorage();if(active?.provider!=='native'){await adoptLocalWork();await folderUI.refreshFolders(docs);if(!folderUI.folders().some(f=>f.id===id&&f.scope===folderScope(active)))throw Error('This folder is in a different storage account.');}}
  await importPdfs(pdfs,id,files.length-pdfs.length);
 })
});
// Capture the storage choice before reading bytes. A link can finish after
// logout or an account switch. Never let automatic sync adopt it elsewhere.
async function pdfDestination(){
 const key=t=>t?.provider==='native'?'folder:'+t.folder.token:folderScope(t);
 const target=await activeStorage(),scope=key(target);
 return {
  binding:target&&target.provider!=='native'?{provider:target.provider,accountId:target.accountId}:null,
  async check(){if(key(await activeStorage())!==scope)throw Error('Storage changed. Please import the PDF again.');}
 };
}
/** Said before anything is written on it, so that nobody finds out only at the end. */
async function tellLockedPdf(d,opened){
 if(!(await opened.getMetadata())?.info?.EncryptFilterName||(await ink.pageIds(inkDocumentId(d))).length||d.objects?.some(o=>!o.paperBackground))return;
 // After the word about the import, which comes first.
 await new Promise(r=>setTimeout(r,3500));if(current?.id===d.id)toast('This PDF is locked by its maker. You can write on it here, but not export it with your notes.');
}
async function importBytes(name,bytes,options={}){
 if(!await checkNewWorkspace())throw Error('Membership is required to import a new PDF. Existing files remain available.');
 const {signal,onProgress}=options;abortIfNeeded(signal);const probe=await loadPdf(bytes,{signal,onProgress});const count=probe.numPages;let title=name.replace(/\.pdf$/i,'');
 try{if(options.webUrl){const meta=await probe.getMetadata().catch(()=>null);title=options.captureTitle||publicPdfTitle(name,options.webUrl,meta?.info?.Title||'');}}finally{await probe.destroy();}
 abortIfNeeded(signal);if(!await checkNewWorkspace())throw Error('Read-only workspace: new PDF not imported');const d=await library.importPdf(title,bytes,{...options,pageCount:count});
 // Finish the initial page-ID manifest even if cancellation arrives in the
 // atomic commit; a committed private copy is never left with absent pages.
 const updated=options.destination?.binding?d:await library.update(d.id,{pages:Array.from({length:count},(_,i)=>({id:'pdf-'+(i+1),template:null}))});abortIfNeeded(signal);
 await options.destination?.check();
 if(options.quiet)return updated;if(options.folder===undefined)await fileIntoOpenFolder(updated.id);else if(options.folder){await adoptLocalWork();await folderUI.refreshFolders(docs);await moveToFolder(updated.id,options.folder);}if(options.open!==false){await openDoc(updated.id);showCurrentInList();}return updated;
}
async function selectedCloudAccount(provider,accountId){
 return Boolean(accountId&&(await cloud.listConnections()).some(c=>c.provider===provider&&c.accountId===accountId));
}
async function bindImportedCloud(doc,provider,accountId){
 // A completed public download remains an independent local copy if the
 // selected storage connection disappeared or changed while importing.
 if(!await selectedCloudAccount(provider,accountId))throw Error('Storage account changed or disconnected. PDF remains on this device; no cloud copy was sent.');
 try{return await sync.bindDoc(doc.id,provider,accountId);}
 catch(error){if(!await selectedCloudAccount(provider,accountId))throw Error('Storage account changed or disconnected. PDF remains on this device; no cloud copy was sent.');throw error;}
}
// Copy an Obsidian vault into the library. The vault itself is only read.
let vaultJob=null;
const vaultStatus=text=>{const p=$('importStatus');p.hidden=!text;p.textContent=text||'';$('importObsidian').textContent=vaultJob?'Stop import':'Import Obsidian';$('importNotes').textContent=vaultJob?'Stop import':'Import notes';};
async function fileImported(items){
 await adoptLocalWork();const active=await activeStorage(),binding=active&&active.provider!=='native'?{provider:active.provider,accountId:active.accountId}:null,known=reduceFolders(await library.folderEvents(binding)).filter(f=>f.created&&!f.deleted),groups=new Map();
 for(const {id,folder} of items){const name=folder.trim().slice(0,80).trim();if(name)groups.set(name,[...(groups.get(name)||[]),id]);}
 // A locked folder is passed over: nobody would see the notes in there. They go to a second one of that name.
 for(const [wanted,ids] of groups){let name=wanted;for(let n=2;known.some(f=>f.name===name&&folderLocks.locked(f.id));n++)name=wanted.slice(0,76).trim()+' '+n;const folder=known.find(f=>f.name===name)||await library.changeFolder(binding,'create',{name});for(let i=0;i<ids.length;i+=200){const rows=[];for(const id of ids.slice(i,i+200)){const d=await library.get(id);if(d&&!d.deleted)rows.push({id,binding,lockTokens:d.lockTokens||[]});}if(rows.length)await library.setDocumentsFolder(rows,folder.id);}}
}
async function runVaultImport(vault,files){
 const controller=new AbortController(),{signal}=controller;vaultJob={controller};vaultStatus('Reading '+vault+'…');
 try{
  if(!files.some(f=>/\.(md|markdown)$/i.test(f.path)))throw Error('There are no Markdown notes in this folder. Choose the vault folder itself.');
  const r=await importVault({files,vault,library,template:lastPaper(),paper:newPaper(),signal,file:fileImported,importPdf:(title,bytes,source)=>importBytes(title,bytes,{source,quiet:true}),onProgress:(n,total,title)=>vaultStatus(n+1+' of '+total+' · '+title)}),many=(n,word)=>n+' '+word+(n===1?'':'s');
  const parts=[(r.cancelled?'Stopped. ':'')+'Imported '+many(r.notes,'note')+(r.pdfs?' and '+many(r.pdfs,'PDF'):'')+'.'];if(r.unchanged)parts.push(r.unchanged+' already imported.');if(r.missing)parts.push(many(r.missing,'picture')+' could not be read.');if(r.skipped)parts.push(many(r.skipped,'file')+' of other kinds left out.');if(r.failed.length)parts.push('Could not import: '+r.failed.slice(0,5).join(', ')+(r.failed.length>5?' and '+(r.failed.length-5)+' more':'')+'.');
  vaultJob=null;vaultStatus(parts.join(' '));
 }catch(e){vaultJob=null;vaultStatus(String(e?.message||'The vault could not be imported.'));}
 finally{await refreshLibrary();scheduleSync(true);}
}
async function nativeFolder(say){
 const root=await native.pickFolder();if(!root?.token)return null;const files=[];
 const walk=async path=>{for(const f of (await native.listFolder({token:root.token,path})).files||[]){if(f.name.startsWith('.'))continue;if(f.isFolder)await walk(f.path);else files.push({path:f.path,read:async()=>new File([await readTransfer(native,await native.openFolderFile({token:root.token,path:f.path}))],f.name)});}};
 say();await walk('');return {name:root.name||'',files};
}
async function nativeVault(){const got=await nativeFolder(()=>vaultStatus('Reading the folder…'));if(got)await runVaultImport(got.name||'Vault',got.files);}
$('importObsidian').onclick=safe(async()=>{
 if(vaultJob){vaultJob.controller.abort();return;}if(!await checkNewWorkspace())return;
 // A phone's or tablet's file picker cannot return a folder to the page, so it uses the system folder picker.
 const choose=async()=>{close();if(phoneApp&&native?.pickFolder)await nativeVault().catch(e=>{vaultStatus('');throw e;});else $('vaultInput').click();};
 modal('Bring your Obsidian notes',...vaultGuide({el,icon,browser:!globalThis.somDesktop?.native&&!globalThis.Capacitor?.isNativePlatform?.()}),actions(button('Cancel',close),button('Choose folder',choose,'primary')));$('dialogBody').querySelector('.primary').focus({preventScroll:true});
});
$('vaultInput').onchange=safe(async()=>{const list=[...$('vaultInput').files];$('vaultInput').value='';if(!list.length||vaultJob)return;await runVaultImport(list[0].webkitRelativePath.split('/')[0],list.map(f=>({path:f.webkitRelativePath.split('/').slice(1).join('/'),read:async()=>f})));});
// Import notes: the one button for every other app. Its code is loaded when it is pressed, and only then.
$('importNotes').onclick=safe(async()=>{
 if(vaultJob){vaultJob.controller.abort();return;}if(busy||!await checkNewWorkspace()||busy)return;
 const {openNotesImport}=await import('./notes-import-ui.js');
 await openNotesImport({el,icon,button,actions,modal,close,library,ink,phone:phoneApp,platform:globalThis.Capacitor?.getPlatform?.()||'web',browser:!globalThis.somDesktop?.native&&!globalThis.Capacitor?.isNativePlatform?.(),appleNotes:globalThis.somDesktop?.mac?.notes||null,
  obsidian:()=>$('importObsidian').click(),filesInput:$('notesInput'),folderInput:$('notesFolder'),pickFolder:phoneApp&&native?.pickFolder?nativeFolder:null,
  file:fileImported,importPdf:(title,bytes,source)=>importBytes(title,bytes,{source,quiet:true}),template:lastPaper(),paper:newPaper(),finished:async()=>{await refreshLibrary();scheduleSync(true);}});
});
// Paste a link in the library: a PDF is copied, a web page is printed to PDF.
let linkJob=null;
const linkFolders=()=>{const pick=$('linkFolder'),old=pick.value;pick.replaceChildren(new Option('No folder',''),...folderList().filter(f=>!folderLocks.locked(f.id)).map(f=>new Option(f.name,f.id)));pick.value=[...pick.options].some(o=>o.value===old)&&document.activeElement===pick?old:openFolder;};
const linkState=text=>{$('linkStatus').textContent=text||'';$('linkSave').textContent=linkJob?'Cancel':'Import';$('linkAddress').disabled=$('linkFolder').disabled=Boolean(linkJob);};
async function importLink(){
 if(linkJob){linkJob.controller.abort();return;}let address=$('linkAddress').value.trim();if(!address)return;if(!/^[a-z][a-z0-9+.-]*:/i.test(address))address='https://'+address;
 if(busy||!await checkNewWorkspace())return;const folder=$('linkFolder').value,controller=new AbortController(),{signal}=controller,capture=globalThis.somDesktop?.capture;linkJob={controller};linkState('Opening the link…');
 try{
  const destination=await pdfDestination();abortIfNeeded(signal);
  let copy;if(capture){
   const requestId=crypto.randomUUID(),off=capture.onProgress(p=>{if(p?.requestId===requestId)linkState(p.stage+(p.total?' · '+Math.round(p.loaded/p.total*100)+'%':'…'));});signal.addEventListener('abort',()=>void capture.cancel({requestId}).catch(()=>{}),{once:true});
   try{copy=await capture.capture({requestId,url:address});}finally{off();}
  }else copy=await prepareLink(checkedLink(address).href,{signal,onProgress:p=>linkState(phaseLabel(p))});
  abortIfNeeded(signal);linkState('Saving…');
  await importBytes(copy.name,copy.bytes,{destination,webUrl:copy.sourceUrl,captureTitle:copy.title||null,source:{captureKind:copy.kind,capturedAt:copy.capturedAt||new Date().toISOString()},signal,folder});
  $('linkAddress').value='';linkJob=null;linkState('');scheduleSync(true);toast('Imported.');
 }catch(e){linkJob=null;linkState(signal.aborted?'Import cancelled.':String(e?.message||'The link could not be imported.').replace(/^Error invoking remote method '[^']*': (?:Error: )?/,''));}
}
$('linkForm').onsubmit=e=>{e.preventDefault();void importLink().catch(report);};$('linkFolder').onpointerdown=linkFolders;


async function scanDocument(){
 if(busy||embedded||!await checkNewWorkspace())return;
 let nativeScan=typeof window.notebooksDevice?.scanDocument==='function'?()=>window.notebooksDevice.scanDocument():null;
 const pages=[],name=input('Scanned document'),connections=await cloud.listConnections(),targets=[['local','On this device']];for(const c of connections)targets.push([c.provider,providerName(c.provider)+' · private app folder']);if(native?.pickFolder)targets.push(['native','A private Files folder…']);const target=select(targets);let token=0,controller=new AbortController(),previewUrl=null;
 const revoke=()=>{if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=null;};controller.signal.addEventListener('abort',()=>{++token;revoke();pages.length=0;},{once:true});const discard=()=>{controller.abort();revoke();pages.length=0;close();};
 const save=async bytes=>{if(!await checkNewWorkspace())return;if(!bytes?.length)throw Error('No scan pages to save.');const selected=target.value,title=name.value.trim()||'Scanned document',expected=connections.find(c=>c.provider===selected)?.accountId;let folder=null;if(selected==='native'){if(!window.confirm('Choose a private folder that only you can access. Continue?')){await show(0);return;}folder=await native.pickFolder();if(!folder?.token){await show(0);return;}}pdfDialogOperation=null;const progress=pdfProgressDialog('Saving private scan',controller,'Creating annotatable PDF…');busy=true;try{const doc=await importBytes(title+'.pdf',bytes,{signal:controller.signal,onProgress:p=>progress(phaseLabel(p),p.loaded,p.total)});if(selected!=='local'){abortIfNeeded(controller.signal);if(selected==='native'){await sync.bindNativeFolder(doc.id,folder,true);current=await library.get(doc.id);await sync.syncNativeFolder(folder,true);}else{if(!expected)throw Error('Storage account changed. Scan was saved on this device.');await sync.bindDoc(doc.id,selected,expected);current=await library.get(doc.id);await runSync(selected,expected);}}toast('Private scan saved.');revoke();pages.length=0;}catch(e){if(controller.signal.aborted)toast('Scan cancelled. Any committed private copy is retained.');else throw e;}finally{busy=false;closePdfProgress(controller);}};
 const nativeBridge=()=>native;
 const nativeCapture=async()=>{const mine=++token;let result;try{result=await nativeScan();if(result?.cancelled||result?.unavailable){if(result?.unavailable)toast('Native scanner unavailable. Use the camera or image picker instead.');return;}if(!result?.token||result.mimeType!=='application/pdf'||!Number.isSafeInteger(result.pageCount)||result.pageCount<1||result.pageCount>SCAN_LIMITS.pages){if(result?.token)await nativeBridge().releaseTransfer({token:result.token});throw Error('Invalid scanner result.');}const bytes=await readTransfer(nativeBridge(),result,SCAN_LIMITS.outputBytes,{signal:controller.signal});if(mine!==token||controller.signal.aborted)return;revoke();pages.length=0;/* The scanner has shown and cropped the pages already: here they become the PDF at once. */await save(bytes);}catch(e){if(!controller.signal.aborted)throw e;}};
 const picker=(camera=false)=>{const i=el('input',undefined,{type:'file',accept:camera?'image/*':'image/jpeg,image/png,.jpg,.jpeg,.png'});if(camera)i.setAttribute('capture','environment');else i.multiple=true;i.onchange=safe(async()=>{const files=[...i.files];if(pages.length+files.length>SCAN_LIMITS.pages)throw Error('Scan supports at most 40 pages.');i.disabled=true;try{for(const file of files){const next=await scanImage(file,{signal:controller.signal});if(pages.reduce((n,p)=>n+p.blob.size,0)+next.blob.size>SCAN_LIMITS.outputBytes)throw Error('Scan exceeds the 100 MiB local preview budget. Save the current pages first.');pages.push(next);}await show(Math.max(0,pages.length-1));}finally{i.disabled=false;}});return i;};
 async function show(selected=0){
  revoke();const mine=++token;const panel=el('div');let renderPreview=null;panel.append(el('p','Camera and image picker work on this device only. Preview and adjust pages before saving. JPEG/PNG, up to 40 pages, 100 MiB output.',{class:'muted'}));
  if(nativeScan)panel.append(button('Use document scanner',nativeCapture,'primary'));
  panel.append(field('Take page photo',picker(true)),field('Add page images',picker(false)));
  if(pages.length){selected=Math.max(0,Math.min(selected,pages.length-1));const pg=pages[selected],pageSelect=select(pages.map((p,i)=>[String(i),'Page '+(i+1)+' · '+p.name]));pageSelect.value=String(selected);pageSelect.onchange=()=>show(Number(pageSelect.value));panel.append(field('Preview page',pageSelect));const img=el('img',undefined,{alt:'Cropped scan preview',style:'display:block;width:100%;max-height:320px;object-fit:contain;background:#ddd;'});panel.append(img);
   const cropPanel=el('div');for(const key of ['left','top','right','bottom']){const n=el('input',undefined,{type:'number',min:0,max:90,step:1,value:pg.crop[key]});n.onchange=safe(async()=>{const old=pg.crop;try{pg.crop=validateCrop({...old,[key]:Number(n.value)});await show(selected);}catch(e){pg.crop=old;n.value=String(old[key]);throw e;}});cropPanel.append(field('Crop '+key+' (%)',n));}panel.append(cropPanel);
   const up=button('Move earlier',async()=>{[pages[selected-1],pages[selected]]=[pages[selected],pages[selected-1]];await show(selected-1);});up.disabled=!selected;const down=button('Move later',async()=>{[pages[selected+1],pages[selected]]=[pages[selected],pages[selected+1]];await show(selected+1);});down.disabled=selected===pages.length-1;panel.append(actions(button('Rotate 90°',async()=>{pg.rotation=(pg.rotation+90)%360;await show(selected);}),up,down,button('Remove page',async()=>{pages.splice(selected,1);await show(selected);})));
   renderPreview=async()=>{const canvas=await renderScanPage(pg,{signal:controller.signal,maxEdge:560});try{const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.82));if(mine!==token||controller.signal.aborted)return;if(blob){previewUrl=URL.createObjectURL(blob);img.src=previewUrl;}}finally{canvas.width=canvas.height=0;}};
  }
  const create=button('Create PDF',async()=>{if(busy)return;busy=true;const progress=pdfProgressDialog('Creating scan',controller,'Processing pages on this device…');try{const bytes=await buildScannedPdf(pages,{signal:controller.signal,onProgress:(n,total)=>progress('Creating PDF pages…',n,total)});await save(bytes);}catch(e){/* The pages are still here for another try. */if(!controller.signal.aborted&&pages.length)await show(selected);throw e;}finally{busy=false;if($('dialogTitle').textContent==='Creating scan')closePdfProgress(controller);}},'primary');create.disabled=pages.length===0;
  modal('Scan document',panel,field('Document name',name),actions(button('Cancel',discard),create));pdfDialogOperation=controller;if(renderPreview)await renderPreview();
 }
 await show();
}
$('scanDocument').onclick=safe(scanDocument);$('scanDocument').hidden=embedded||typeof window.notebooksDevice?.scanDocument!=='function';

const PAPER_KEY='som-last-paper';
const SPACING_KEY='som-line-spacing';
const lastSpacing=()=>{let n=NaN;try{n=Number(localStorage.getItem(SPACING_KEY));}catch{}return n>=5&&n<=72?Math.max(MIN_SPACING,Math.min(MAX_SPACING,n)):DEFAULT_SPACING;};
// null keeps the standard A4 page; anything else is the same page with its own spacing.
const newPaper=()=>Math.abs(lastSpacing()-DEFAULT_SPACING)<.05?null:{...NOTE_SIZE,color:'#fffdf8',margin:NOTE_SIZE.width/16,spacing:lastSpacing()};
const lastPaper=()=>{let saved=null;try{saved=localStorage.getItem(PAPER_KEY);}catch{}return PAPER_STYLES.some(([id])=>id===saved)?saved:'ruled';};
function showPaper(){const style=currentPage()?.template||lastPaper();for(const b of document.querySelectorAll('[data-paper]'))b.setAttribute('aria-pressed',String(b.dataset.paper===style));document.querySelector('.papers').hidden=current?.type==='pdf';const s=$('lineSpacing');s.disabled=!canEditWorkspace();if(document.activeElement!==s)s.value=String(Math.min(MAX_SPACING,currentPage()?.paper?.spacing??DEFAULT_SPACING));objectEditor.showStyle();}
const spacedPaper=(page,spacing)=>({...(page.paper||{...NOTE_SIZE,color:'#fffdf8',margin:NOTE_SIZE.width/16}),spacing});
$('lineSpacing').oninput=()=>{const page=currentPage();if(current?.type!=='notebook'||!page||page.paper?.backgroundId)return;const p=spacedPaper(page,Number($('lineSpacing').value));drawPaper(paper.getContext('2d'),paper.width,paper.height,page.template,p);};
$('lineSpacing').onchange=safe(async()=>{
 const value=Number($('lineSpacing').value),doc=current;$('lineSpacing').blur();if(!canEditWorkspace()||doc?.type!=='notebook'||pendingOpen||!pencilReady)return;try{localStorage.setItem(SPACING_KEY,String(value));}catch{}
 await objectEditor.commitText();const updated=await library.setNotebookPaper(doc.id,currentPage().template,spacedPaper(currentPage(),value));if(current?.id!==doc.id)return;current=updated;await showPage();scheduleSync();
});
for(const b of document.querySelectorAll('[data-paper]'))b.onclick=safe(async()=>{
 const style=b.dataset.paper;if(!canEditWorkspace()||pendingOpen||!pencilReady||current?.type!=='notebook')return;try{localStorage.setItem(PAPER_KEY,style);}catch{}
 await objectEditor.commitText();current=await library.setNotebookPaper(current.id,style,withoutBackground(currentPage().paper));await showPage();scheduleSync();
});
// Extra space: hold on empty paper, then drag down, or up to close empty space. Everything below the line moves with the finger:
// typed, handwritten and meetings. What no longer fits goes on to the next page.
const SPACE='open-space',captionShare=o=>o.caption?objectEditor.measure(c=>captionLayout(c,o,Math.max(1,$('objectCanvas').width),Math.max(1,$('objectCanvas').height)).height):0;
let spacing=null;
async function openSpace(hit,clientY){
 const doc=current;if(spacing||!hit||!canEditWorkspace()||doc?.type!=='notebook'||!continuous.enabled||busy||!pencilReady||pendingOpen)return null;
 const area=$('pageArea'),mine=spacing={},gone=()=>spacing!==mine||current?.id!==doc.id;let frame=0,rows=0,at=clientY;const more=new Set();
 const cancel=()=>{cancelAnimationFrame(frame);if(spacing===mine)spacing=null;continuous.setInset(SPACE,null,null);for(const key of more)continuous.setInset(key,null,null);};
 try{
  await objectEditor.commitText();const bands=gone()?[]:await occupiedBands(current,hit.id);if(gone()){cancel();return null;}
  const page=current.pages.find(p=>p.id===hit.id);if(!page){cancel();return null;}
  // A line drawn through writing, a picture or a paragraph means its nearer edge.
  let y=hit.y;const band=bands.find(([a,z])=>y>a&&y<z);if(band)y=y-band[0]<=band[1]-y?band[0]:band[1];y=Math.max(0,Math.min(.998,y));
  // Right at a meeting: the side the finger is on.
  const beside=[...continuous.insets.values()].find(v=>v.pageId===hit.id&&v.y>0&&Math.abs(v.y-y)<.002);if(beside)y=hit.y<beside.y?beside.y-.002:beside.y+.002;
  const row=rowShare(page),height=continuous.rowAt(hit.id,y).fullH*row,most=Math.floor(.9/row),from=clientY+area.scrollTop,gap=el('div',undefined,{class:'open-space','aria-hidden':'true'});
  continuous.setInset(SPACE,hit.id,gap,y);
  // Down opens space at the line. Up closes the empty space around it, down to a row, and never takes anything else.
  let empty=null,sheet=null,up=0;void sheetFrom(current,hit.id,y,true).then(found=>{if(gone())return;sheet=found.pages;empty=emptyAround(sheet,found.y,row);up=Math.min(empty.rows,most);size();}).catch(report);
  // What goes is hidden right above what comes next, on as many pages as it lies on.
  const close=n=>{const end=empty.edge,start=end-n*row,keys=new Set();for(let p=Math.ceil(end-1e-9)-1,first=true;p>=0&&p+1>start+1e-9;p--,first=false){const z=Math.min(1,end-p),cut=Math.min(.998,z-Math.max(0,start-p)),key=first?SPACE:SPACE+p;if(!first){keys.add(key);more.add(key);}continuous.setInset(key,sheet[p].id,first?gap:continuous.insets.get(key)?.element||el('div',undefined,{'aria-hidden':'true'}),z);continuous.sizeInset(key,0,cut);}for(const key of more)if(!keys.has(key)){continuous.setInset(key,null,null);more.delete(key);}};
  const size=()=>{const next=Math.max(-up,Math.min(most,Math.round((at+area.scrollTop-from)/height)));if(next===rows)return;if(next<0)close(-next);else{for(const key of more)continuous.setInset(key,null,null);more.clear();if(rows<0)continuous.setInset(SPACE,hit.id,gap,y);continuous.sizeInset(SPACE,next*height,0);}rows=next;};
  const tick=()=>{const r=area.getBoundingClientRect(),edge=Math.min(60,r.height/6),by=Math.max(0,at-r.bottom+edge)-Math.max(0,r.top+edge-at);if(rows&&by){area.scrollTop+=Math.max(-14,Math.min(14,by/4));size();}frame=requestAnimationFrame(tick);};frame=requestAnimationFrame(tick);
  return {get rows(){return rows;},move(y){at=y;size();},cancel,
   async commit(least=0){
    cancelAnimationFrame(frame);const n=rows<0?rows:Math.max(rows,least);if(!n||gone()){cancel();return;}
    busy=true;try{if(n<0)await closeRoom({id:hit.id,y},-n*row,row);else await makeRoom({id:hit.id,y},n*row,row);}finally{busy=false;cancel();replayDeferredView();}
   }};
 }catch(e){cancel();throw e;}
}
/** Everything on a page. at: from that height on, a line above it means that it stands below. */
async function thingsOn(doc,pageId){
 const out=[];
 const g=pageGeometry(doc.pages.find(p=>p.id===pageId)),unit=Math.min(g.width,g.height)/g.height;
 for(const o of doc.objects||[])if(o.pageId===pageId&&!o.paperBackground&&!objectEditor.leaving.has(o.id)){
  const t={top:o.y,bottom:Math.min(1,o.y+o.h+captionShare(o)),at:o.y+.005,object:o,fixed:Boolean(o.cleanup)};out.push(t);if(o.kind!=='text'||o.cleanup||doc.type!=='notebook')continue;
  // A note is one thing, over as many pages as it has.
  const chain=objectEditor.chainOf(o,doc);if(chain[0].id!==o.id)t.rest=chain[0].id;else Object.assign(t,{note:o.id,chain,tall:chain.reduce((n,x)=>n+x.h,0)+captionShare(o),line:o.fontSize*unit*1.35});
 }
 // A stroke goes with the side its middle is on.
 for(const s of await ink.getPage(inkDocumentId(doc),pageId)){let low=1,high=0;for(const p of s.points){low=Math.min(low,p.y);high=Math.max(high,p.y);}out.push({top:low,bottom:Math.min(1,high+s.width/2),at:(low+high)/2,stroke:s});}
 for(const s of sectionsFor(doc))if(s.type!=='handwritten'&&s.pageIds.length){const spot=blockSpot(doc,s);if(spot.pageId===pageId)out.push({top:spot.y,bottom:spot.y,at:spot.y,section:s,spot});}
 return out;
}
/** This page and those after it, as far as a change here can reach. back: from the page of what stands above the line, when that
 * is an earlier one. y: the line, as a height on the sheet that begins with the first of these pages. */
async function sheetFrom(doc,id,y,back=false){
 const held=new Set(sectionsFor(doc).filter(s=>s.type!=='handwritten').flatMap(s=>s.pageIds)),at=doc.pages.findIndex(p=>p.id===id),known=new Map(),on=async i=>{if(!known.has(i))known.set(i,await thingsOn(doc,doc.pages[i].id));return known.get(i);},out=[];
 let from=at;if(back)while(from>0&&at-from<8&&!(await on(from)).some(t=>from<at||t.at<y))from--;
 let found=-1;for(let i=from;i<doc.pages.length&&i<from+18;i++){const p=doc.pages[i],g=pageGeometry(p),things=await on(i);out.push({id:p.id,things,size:[g.width,g.height],held:held.has(p.id)});if(found<0&&i>=at&&things.some(t=>i>at||t.at>=y))found=i;if(found>=0&&i>found+8)break;}
 return {pages:out,y:y+at-from};
}
const unmovable=plan=>{if(plan.fixed)throw Error('Text made from handwriting by an earlier version can’t be moved.');};
/** The pages a plan needs, made. */
async function pagesMade(plan,pages,doc){const added=[];for(let i=0,after=pages[plan.add]?.id;after&&i<plan.news;i++){after=await appendPage(after);if(!after||current?.id!==doc.id)return null;added.push(after);}return added;}
const jobsFor=(plan,pages,added)=>{const name=n=>typeof n==='string'?added[Number(n.slice(3)||0)]:pages[n].id;return plan.jobs.map(j=>[name(j.from),name(j.to),j.things,j.by]);};
async function makeRoom({id,y},delta,row){
 const doc=current,{pages}=await sheetFrom(doc,id,y);if(current?.id!==doc.id||!canEditWorkspace())return;const plan=openPlan(pages,y,delta,row);unmovable(plan);
 const added=plan.add===null?[]:await pagesMade(plan,pages,doc);if(!added||plan.add!==null&&!added.length||current?.id!==doc.id)return;
 // Nothing stands below anywhere: the room is a blank page after this one. Nobody is asked; one Undo takes it back.
 if(!plan.jobs.length){await editOrder.together(async()=>{for(const page of added)editOrder.note({addedPage:page},doc.id,id);});return;}
 const jobs=jobsFor(plan,pages,added);await moveThings(doc,pages[plan.at].id,jobs,{added,on:id});if(current?.id===doc.id&&jobs.some(([from,to])=>from!==to))growNotebook(current.pages.at(-1).id===jobs[0][1]?jobs[0][1]:null);
}
/** A note goes on to the page after this one, so far down: what stands there makes way. Null where it cannot. */
async function wayFor(id,down,owner){
 const doc=current,next=doc?.pages[doc.pages.findIndex(p=>p.id===id)+1];if(doc?.id!==owner||doc.type!=='notebook'||!next)return null;
 const {pages}=await sheetFrom(doc,next.id,0),plan=wayPlan(pages,down,rowShare(next));if(plan.fixed||plan.add===-1)return null;
 const added=plan.add===null?[]:await pagesMade(plan,pages,doc);if(!added)return null;
 if(plan.jobs.length)await moveThings(doc,next.id,jobsFor(plan,pages,added),{added,grouped:true,quiet:true});return next.id;
}
/** Empty space goes; what comes after it moves up, over the edge of a page too. A page left with nothing goes to Trash. */
async function closeRoom({id,y},delta,row){
 const doc=current,{pages,y:line}=await sheetFrom(doc,id,y,true);if(current?.id!==doc.id||!canEditWorkspace())return;
 const plan=closePlan(pages,line,delta,row,pages.at(-1).id===doc.pages.at(-1).id);unmovable(plan);
 await editOrder.together(async()=>{
  if(!plan.jobs.length&&plan.removes.length)editOrder.note({on:true},doc.id,id);
  if(plan.jobs.length)await moveThings(doc,id,jobsFor(plan,pages,[]),{grouped:true});if(!plan.removes.length||current?.id!==doc.id)return;
  let updated=current;for(const n of [...plan.removes].reverse()){const gone=pages[n].id;if(updated.objects.some(o=>o.pageId===gone)||(await ink.getPage(inkDocumentId(doc),gone)).length)continue;updated=await library.trashPage(doc.id,gone);editOrder.note({removedPage:gone},doc.id,id);}if(current?.id!==doc.id)return;
  const open=currentPage()?.id;current=updated;pageIndex=Math.min(current.pages.length-1,Math.max(0,current.pages.findIndex(p=>p.id===open)));await showPage();await refreshLibrary();scheduleSync();
 });
}
/** jobs: [from page, to page, things, how far down]. Everything in them is one step for Undo, noted on the page called at. */
async function moveThings(doc,at,jobs,{added=[],grouped=false,on=at,quiet=false}={}){
 const inkId=inkDocumentId(doc);selectedInk=[];const pages=[...new Set(jobs.flatMap(j=>[j[0],j[1]]))],together=grouped?run=>run():run=>editOrder.together(run);
 await together(async()=>{
  // Undo belongs to the page the finger was on, also when only the page after it changed.
  editOrder.note({on:true},doc.id,on);
  for(const page of added)editOrder.note({addedPage:page},doc.id,at);
  // A note that lies over the edge of a page, before or after, is laid out anew from where it begins.
  const flows=(t,by)=>t.chain&&(t.chain.length>1||t.object.y+by+t.tall>FOOT+.004);
  const objects=jobs.flatMap(([from,to,list,by])=>list.filter(t=>t.object&&!flows(t,by)).map(t=>({item:t.object,pageId:to,from,y:Math.max(0,Math.min(1-t.object.h,t.object.y+by))})));
  if(objects.length){
   const {doc:updated,moved}=await library.movePageItems(doc.id,objects,doc.lockTokens||[]),now=new Map(updated.objects.map(o=>[o.id,o]));
   for(const m of objects){const fresh=now.get(moved.get(m.item.id));if(m.from===m.pageId)objectEditor.history.record(doc.id,m.from,m.item,fresh);else{objectEditor.history.record(doc.id,m.from,m.item,null);objectEditor.history.record(doc.id,m.pageId,null,fresh);}}
   if(current?.id===doc.id)current=updated;
  }
  for(const [,to,list,by] of jobs)for(const t of list.filter(t=>flows(t,by)).reverse()){const o=t.object,{updated}=await objectEditor.settle(doc.id,t.chain,to,{x:o.x,w:o.w,y:Math.max(0,Math.min(.98,o.y+by))},{planned:true});if(current?.id===doc.id)current=updated;}
  for(const [from,to,list,by] of jobs){
   const strokes=list.filter(t=>t.stroke).map(t=>t.stroke);if(!strokes.length)continue;const ids=strokes.map(s=>s.id),moved=transformSelection(strokes,ids,{dy:by});
   if(from===to)await ink.replaceStrokes(inkId,from,moved);else{await ink.addStrokes(inkId,to,moved.flatMap(m=>m.fragments));await ink.erase(inkId,from,ids);}
  }
  for(const [,to,list,by] of jobs)for(const {section,spot} of list.filter(t=>t.section)){const after={pageId:to,y:Math.round(Math.max(0,Math.min(.999,spot.y+by))*1e4)/1e4};await moveBlock({sectionId:section.id},after,spot);editOrder.note({sectionId:section.id,before:spot,after},doc.id,at);}
 });
 if(current?.id!==doc.id)return;
 if(quiet){continuous.invalidate(pages);return;}
 await objectEditor.onChange(current);continuous.invalidate(pages);await reloadInk();
}
/** Room for something h tall where someone tapped a full page. Returns the height it starts at. */
async function roomAt(pageId,y,h){
 const doc=current,page=doc?.pages.find(p=>p.id===pageId);if(!page||busy||doc.type!=='notebook')return null;
 const band=(await occupiedBands(doc,pageId)).find(([a,z])=>y>a&&y<z),row=rowShare(page);if(band)y=y-band[0]<=band[1]-y?band[0]:band[1];y=Math.max(0,Math.min(.94,y));
 busy=true;try{await makeRoom({id:pageId,y},Math.ceil(h/row)*row,row);}finally{busy=false;replayDeferredView();}
 return current?.id===doc.id&&currentPage()?.id===pageId?y:null;
}
/** Undo and redo for the page that was added to take what no longer fitted. */
async function undoAddedPage(id,redo){
 const doc=current;if(!redo&&((doc.objects||[]).some(o=>o.pageId===id)||(await ink.getPage(inkDocumentId(doc),id)).length||doc.pages.length<2))return;
 const open=currentPage()?.id,updated=redo?await library.restoreTrash(doc.id,'page',id):await library.trashPage(doc.id,id);if(current?.id!==doc.id)return;
 current=updated;pageIndex=Math.max(0,current.pages.findIndex(p=>p.id===open));await showPage();await refreshLibrary();scheduleSync();
}
// On a computer the Extra space button arms the pointer, so that a pen or mouse can keep drawing otherwise.
let placing=null;
function stopPlacing(){placing?.abort();placing=null;}
async function placeSpace(){
 if(placing){stopPlacing();return;}
 if(!canEditWorkspace()||current?.type!=='notebook'||!continuous.enabled||busy||!pencilReady)return;
 await objectEditor.commitText();if(placing||!current)return;
 const area=$('pageArea'),line=el('div',undefined,{class:'insert-point'}),run=placing=new AbortController(),options={signal:run.signal,capture:true};
 area.classList.add('placing-space');$('extraSpace').setAttribute('aria-pressed','true');
 run.signal.addEventListener('abort',()=>{line.remove();area.classList.remove('placing-space');$('extraSpace').setAttribute('aria-pressed','false');});
 area.addEventListener('pointermove',e=>{const at=continuous.locate(e.clientX,e.clientY);if(!at){line.remove();return;}line.style.top=continuous.topOf(at.id,at.y)+'px';if(!line.isConnected)continuous.root.append(line);},options);
 window.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();stopPlacing();}},options);
}
// The gesture itself, for fingers on tablets, for the mouse in text and hand mode, and after the button.
// Phones have their own finger handling (phone-editor.js) and call openSpace from there.
{
 const area=$('pageArea'),HOLD=420,ROWS=8;let hold=null;
 const own=e=>{e.preventDefault();e.stopPropagation();};
 const drop=()=>{const h=hold;hold=null;if(h){clearTimeout(h.timer);h.space?.cancel();if(h.lifted)void objectEditor.pointerUp({pointerId:h.id},true).catch(report);}};
 letHold=drop;
 function begin(h){
  h.on=true;stopPlacing();try{area.setPointerCapture(h.id);}catch{/* the pointer has just been lifted */}
  // Whatever this finger had started, scrolling or a new text box, ends here.
  if(activePointer===h.id){activePointer=null;panStart=null;}touches.delete(h.id);fingerPan?.();
  void openSpace(h.hit,h.y).then(space=>{if(!space){if(hold===h)hold=null;return;}h.space=space;if(hold!==h){if(h.up)finish(h);else space.cancel();return;}space.move(h.last);if(!h.armed)navigator.vibrate?.(12);}).catch(e=>{if(hold===h)hold=null;report(e);});
 }
 // Held on something that is on the page: it comes along with the finger, on to other pages too.
 async function carry(h,item){
  h.on=h.item=true;stopPlacing();try{area.setPointerCapture(h.id);}catch{/* the pointer has just been lifted */}
  if(activePointer===h.id){activePointer=null;panStart=null;}touches.delete(h.id);fingerPan?.();
  await objectEditor.commitText();await continuous.request(h.hit.id,true,h.hit.key);const found=objectEditor.objects.find(o=>o.id===item.id);
  if(hold!==h||!found||currentPage()?.id!==h.hit.id){if(hold===h)hold=null;return;}objectEditor.beginTouchDrag(found,h.hit,h.id,area);h.lifted=true;navigator.vibrate?.(15);
 }
 function finish(h){void h.space.commit(h.armed?ROWS:0).catch(report);}
 area.addEventListener('pointerdown',e=>{
  if(hold){if(hold.on)own(e);drop();return;}
  const armed=Boolean(placing),paper=e.target.closest('#inkCanvas,.continuous-preview');
  if(phonePaper()||!paper||!e.isPrimary||e.button!==0||spacing||current?.type!=='notebook'||!canEditWorkspace()||!continuous.enabled||busy||!pencilReady)return;
  if(!armed&&e.pointerType!=='touch'&&!(e.pointerType==='mouse'&&['objects','pan'].includes(tool)))return;
  const hit=continuous.locate(e.clientX,e.clientY);if(!hit)return;
  const item=armed?null:objectAt((current.objects||[]).filter(o=>o.pageId===hit.id&&!o.paperBackground),hit.x,hit.y);if(item&&(item.cleanup||e.pointerType!=='touch'||tool!=='objects'||objectEditor.drag))return;
  const h=hold={id:e.pointerId,x:e.clientX,y:e.clientY,last:e.clientY,hit,armed};
  if(armed){own(e);begin(h);}else h.timer=setTimeout(()=>{if(hold!==h||pinch||drawing||objectEditor.drag)return;if(item)void carry(h,item).catch(e=>{if(hold===h)hold=null;report(e);});else begin(h);},HOLD);
 },true);
 area.addEventListener('pointermove',e=>{const h=hold;if(!h||e.pointerId!==h.id)return;h.last=e.clientY;if(h.on){own(e);if(h.lifted)objectEditor.pointerMove(e);else h.space?.move(e.clientY);}else if(Math.hypot(e.clientX-h.x,e.clientY-h.y)>=8)drop();},true);
 area.addEventListener('pointerup',e=>{const h=hold;if(!h||e.pointerId!==h.id)return;if(!h.on){drop();return;}own(e);hold=null;h.up=true;h.last=e.clientY;if(h.item){if(h.lifted)void objectEditor.pointerUp(e).catch(report).finally(replayDeferredView);return;}if(h.space){h.space.move(e.clientY);finish(h);}},true);
 for(const name of ['pointercancel','lostpointercapture'])area.addEventListener(name,e=>{if(hold?.id===e.pointerId&&(name==='pointercancel'||e.target===area))drop();},true);
 area.addEventListener('touchmove',e=>{if(hold?.on)e.preventDefault();},{passive:false,capture:true});
 area.addEventListener('contextmenu',e=>{if(hold)e.preventDefault();},true);
 window.addEventListener('keydown',e=>{if(e.key==='Escape'&&hold?.on){own(e);drop();}},true);window.addEventListener('blur',drop);
}
// A finger on a page beside the active one moves the paper the same way as on the active page, and lets it glide.
$('pageArea').addEventListener('pointerdown',e=>{
 if(e.pointerType!=='touch'||e.defaultPrevented||phonePaper()||!e.target.closest?.('.continuous-preview'))return;
 if(fingerPan||!e.isPrimary){fingerPan?.();return;}if(activePointer!==null||drawing||stray||spacing)return;
 const area=$('pageArea'),x=e.clientX,y=e.clientY,left=area.scrollLeft,top=area.scrollTop,speed=new Speed(),owner=current?.id,stop=new AbortController(),options={signal:stop.signal,capture:true};let moved=false;
 // On the window: the page under the finger may be put away while it moves.
 const end=fingerPan=up=>{stop.abort();fingerPan=null;if(!moved||!up||!letGo(speed,up.timeStamp,owner))continuous.schedule();};
 window.addEventListener('pointermove',m=>{
  if(m.pointerId!==e.pointerId||!moved&&Math.hypot(m.clientX-x,m.clientY-y)<8)return;if(drawing||stray||spacing||activePointer!==null||current?.id!==owner){end();return;}
  moved=true;speed.add(m.timeStamp,-m.clientX,-m.clientY);area.scrollLeft=left+x-m.clientX;area.scrollTop=top+y-m.clientY;
 },options);
 window.addEventListener('pointerup',m=>{if(m.pointerId===e.pointerId)end(m);},options);window.addEventListener('pointercancel',m=>{if(m.pointerId===e.pointerId)end();},options);
},true);
$('extraSpace').onclick=safe(placeSpace);
keepCaretInView({area:$('pageArea')});
/** Add a page after the last one, or after the open one, with the last paper used. */
async function appendPage(afterId=current?.pages.at(-1)?.id){
 const doc=current,openId=currentPage()?.id,before=new Set(doc.pages.map(p=>p.id)),anchor=doc.pages.find(p=>p.id===afterId)||doc.pages[0],options={paper:withoutBackground(anchor?.paper)},updated=doc.course?await courses.addPage(doc.id,anchor?.context,afterId,anchor?.template,options):await library.addPage(doc.id,anchor?.template,afterId,options);
 if(current?.id!==doc.id)return null;current=updated;pageIndex=Math.max(0,current.pages.findIndex(p=>p.id===openId));continuous.prepare(current,pageIndex,pdf,zoom);scheduleSync();return current.pages.find(p=>!before.has(p.id))?.id||null;
}
/** The page after this one, made when there is none. clear: one with nothing on it yet, and Undo takes back one made for that. */
async function pageAfter(id,clear=false,owner=current?.id){
 // The last words of a note may be saved when another notebook is already open.
 const open=current?.id===owner,doc=open?current:await library.get(owner),i=doc?.pages.findIndex(p=>p.id===id)??-1;if(i<0||doc.type!=='notebook')return null;const next=doc.pages[i+1]?.id;
 if(next&&!(clear&&(await thingsOn(doc,next)).length))return next;
 if(!open){if(doc.course)return null;const had=new Set(doc.pages.map(p=>p.id)),updated=await library.addPage(doc.id,doc.pages[i].template,id,{paper:withoutBackground(doc.pages[i].paper)});return updated.pages.find(p=>!had.has(p.id))?.id||null;}
 const made=await appendPage(id);if(made&&clear)editOrder.note({addedPage:made},doc.id,id);return made;
}
let growing=false;
function growNotebook(pageId){if(growing||current?.type!=='notebook'||current.pages.at(-1)?.id!==pageId)return;growing=true;void appendPage().catch(report).finally(()=>{growing=false;});}
$('addPage').onclick=safe(async()=>{if(!canEditWorkspace()||!current||pendingOpen||!pencilReady||current.type!=='notebook')return;await objectEditor.commitText();const id=await appendPage(currentPage()?.id);if(id){await jumpToPageId(id);await refreshLibrary();}});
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
 const move=async(p,index)=>{if(!canEditWorkspace()||current?.id!==doc.id)throw Error('Document changed or read-only');const selected=currentPage()?.id;current=await library.movePage(doc.id,p.id,index);pageIndex=Math.max(0,current.pages.findIndex(x=>x.id===selected));await showPage();reopen();scheduleSync();};
 const meta=async(p,patch)=>{if(!canEditWorkspace()||current?.id!==doc.id)throw Error('Document changed or read-only');current=await library.setPageMeta(doc.id,p.id,patch);updateHead();continuous.prepare(current,pageIndex,pdf,zoom);scheduleSync();};
 for(const {page:p,index:i} of all.slice(offset,offset+per)){
   if(p.context&&(i===0||doc.pages[i-1].context?.dayId!==p.context.dayId||doc.pages[i-1].context?.topicId!==p.context.topicId))list.append(el('h3',p.context.dayTitle+(p.context.topicTitle?' · '+p.context.topicTitle:''),{class:'course-section-title'}));
   const row=el('div',undefined,{class:'page-row page-nav-row'}),go=button('',async()=>{close();await jumpToPageId(p.id);},'page-nav-go');
   const thumb=el('span',undefined,{class:'page-thumb'}),c=el('canvas',undefined,{'aria-hidden':'true'});c.width=1;c.height=1;c.hidden=true;thumb.append(c);
   const label=el('span',(p.id===activeId?'✓ ':'')+'Page '+(i+1)+(doc.type==='notebook'&&PAPER_STYLES.some(([k])=>k===p.template&&k!=='blank')?' · '+PAPER_STYLES.find(([k])=>k===p.template)?.[1]:'')+(p.outlineTitle?' · '+p.outlineTitle:''));go.append(thumb,label);go.setAttribute('aria-label','Page '+(i+1)+(p.outlineTitle?' · '+p.outlineTitle:''));row.append(go);items.push({host:thumb,canvas:c,index:i,active:false,running:false,task:null});
   const controls=el('div',undefined,{class:'page-nav-actions'});
   const star=button(p.bookmarked?'★':'☆',async()=>{await meta(p,{bookmarked:!p.bookmarked});reopen();});star.setAttribute('aria-label',(p.bookmarked?'Remove bookmark from':'Bookmark')+' page '+(i+1));star.title=p.bookmarked?'Remove bookmark':'Bookmark';if(canEditWorkspace())controls.append(star);
   const title=button('Title',()=>{const name=input(p.outlineTitle||'');name.maxLength=180;modal('Outline heading',field('Heading',name),actions(button('Cancel',reopen),button('Save',async()=>{await meta(p,{outlineTitle:name.value.trim()||null});reopen();},'primary')));name.focus();});title.setAttribute('aria-label','Outline title for page '+(i+1));if(canEditWorkspace())controls.append(title);
   if(canEditWorkspace()&&doc.type==='notebook'&&(!doc.course||!p.id.startsWith('section-'))){
    const sameSection=q=>!doc.course||(q&&!q.id.startsWith('section-')&&q.context?.dayId===p.context?.dayId&&q.context?.topicId===p.context?.topicId);
    const up=button('↑',()=>move(p,i-1)),down=button('↓',()=>move(p,i+1));up.disabled=i===0||!sameSection(doc.pages[i-1]);down.disabled=i===doc.pages.length-1||!sameSection(doc.pages[i+1]);up.setAttribute('aria-label','Move page up');down.setAttribute('aria-label','Move page down');
    const del=button('×',async()=>{if(!canEditWorkspace()||current?.id!==doc.id)throw Error('Document changed or read-only');const selected=currentPage()?.id;if(!await notebookLock.canRead(doc.id))throw Error('Unlock notebook first');current=await library.trashPage(doc.id,p.id);const existing=current.pages.findIndex(x=>x.id===selected);pageIndex=existing>=0?existing:Math.min(i,current.pages.length-1);await refreshLibrary();await showPage();reopen();scheduleSync();toast('Moved to Trash.');});del.disabled=doc.pages.length<=1;del.setAttribute('aria-label','Move page '+(i+1)+' to Trash');controls.append(up,down,del);
   }
   row.append(controls);list.append(row);
 }
 const prev=button('Previous pages',()=>pagesDialog({filter,offset:Math.max(0,offset-per)})),next=button('More pages',()=>pagesDialog({filter,offset:offset+per}));prev.disabled=offset===0;next.disabled=offset+per>=all.length;
 const count=el('p',all.length?(offset+1)+'–'+Math.min(offset+per,all.length)+' of '+all.length:'No '+(filter==='all'?'pages':filter==='bookmarks'?'bookmarks':'outline headings')+'.',{class:'muted small'});
 modal('Pages',tabs,count,list,actions(prev,next));mountThumbnails(doc,pdf,items);
}
$('pages').onclick=pagesDialog;
$('pageLabel').onclick=()=>{if(!current||pendingOpen||!pencilReady)return;const n=input(String(pageIndex+1),'number');n.min='1';n.max=String(current.pages.length);modal('Go to page',field('Page number',n),actions(button('Cancel',close),button('Go',async()=>{const pg=Number(n.value);if(!Number.isInteger(pg)||pg<1||pg>current.pages.length)throw Error('Page number out of range.');close();await jumpToPageId(current.pages[pg-1]?.id);},'primary')));n.select();};
$('findPdf').onclick=safe(()=>current?.type==='pdf'?searchUI.open(current.id):null);
$('capturePdf').onclick=safe(async()=>{
 if(!canEditWorkspace()||!current||current.type!=='pdf'||!pdf)return;const source=current.title,sourcePage=pageIndex+1;
 const targets=docs.filter(d=>d.type==='notebook'&&!d.course);if(!targets.length){toast('Create a notebook first, then capture this PDF page.');return;}
 const dst=select(targets.map(d=>[d.id,d.title]));
 modal('Capture PDF page',el('p','Add a private image of this page, including your visible notes, to a new page in a notebook.'),field('Notebook',dst),actions(button('Cancel',close),button('Capture',async()=>{
 const c=document.createElement('canvas');c.width=paper.width;c.height=paper.height;const x=c.getContext('2d');x.drawImage(paper,0,0);x.drawImage($('objectCanvas'),0,0);x.drawImage(base,0,0);
 const blob=await new Promise(r=>c.toBlob(r,'image/png'));if(!blob)throw Error('Capture failed.');
 const dest=await library.get(dst.value);if(dest.course)throw Error('Choose a regular notebook for this capture, or insert the image in a course page.');current=await library.addPage(dest.id,dest.pages.at(-1)?.template,dest.pages.at(-1)?.id,{paper:withoutBackground(dest.pages.at(-1)?.paper)});pageIndex=current.pages.length-1;close();await openDoc(dest.id,{keepPage:true});selectTool('objects');
 await objectEditor.insertImage(new File([blob],source+' - page '+sourcePage+'.png',{type:'image/png'}));toast('PDF page captured in your notebook.');
 },'primary')));
});
$('paperStyle').onclick=()=>{if(!canEditWorkspace()||pendingOpen||!pencilReady||current?.type!=='notebook')return;const list=el('div',undefined,{class:'paper-options'});for(const [id,label] of PAPER_STYLES){const b=button('',async()=>{if(!canEditWorkspace())return blockedEdit();current=await library.setNotebookPaper(current.id,id,withoutBackground(currentPage().paper));close();await showPage();scheduleSync();},'paper-option');b.setAttribute('aria-pressed',String(currentPage().template===id));const c=el('canvas');c.width=110;c.height=130;drawPaper(c.getContext('2d'),110,130,id);b.append(c,el('span',label));list.append(b);}const wanted=current,pg=currentPage();list.append(button('Use PDF or image as paper…',()=>{close();return imagePaperDialog();}));if(pg.paper?.backgroundId)list.append(button('Remove paper image',async()=>{if(!canEditWorkspace()||current?.id!==wanted.id||currentPage()?.id!==pg.id)throw Error('Page changed');current=await library.setNotebookPaper(wanted.id,pg.template,withoutBackground(pg.paper));close();await showPage();scheduleSync();}));modal('Notebook paper',el('p','Applies to all existing and future pages.',{class:'muted small'}),list);};

function exportPdfMenu(){
 if(!current||busy||pendingOpen)return;const doc=current,scope=select([['all','Whole document'],['current','Current page'],['selection','Selected pages']]),range=input('');range.placeholder='1, 3-5';const rangeField=field('Page numbers or ranges',range);rangeField.hidden=true;scope.onchange=()=>{rangeField.hidden=scope.value!=='selection';};
 const format=select([['flattened','Exactly as it looks here'],['editable','Notes editable in other PDF apps']]);
 const pages=async()=>({selection:scope.value==='all'?await usedPages(doc):scope.value==='current'?[pageIndex+1]:pageSelection(doc.pages.length,range.value),mode:format.value,whole:scope.value==='all'}),
  copy=copiesFiles()?button('Copy PDF',async()=>preparePdfExport(doc,{...await pages(),copy:true})):null;if(copy)copy.title='Copy the PDF, to paste it in Gmail or wherever you like';
 modal('Export PDF',field('Pages',scope),rangeField,field('Format',format),actions(button('Cancel',close),...(copy?[copy]:[]),button(onPhone()?'Prepare PDF':'Save PDF',async()=>{
  await preparePdfExport(doc,await pages());
 },'primary')));
}
async function authorizePdfExport(id,binding){
 if(current?.id!==id)throw Error('Document or account changed. Export again.');
 const doc=await library.get(id);if(!doc||doc.deleted||doc.trashed||!await notebookLock.canRead(id))throw Error('Document is locked or no longer available.');
 if(isCoursePdf(doc)||doc.course||embedded){if(isCoursePdf(doc))await privatePdfs.assertAccess(doc,null,currentPrivatePdf);else if(doc.course)await courses.assertAccess(doc);else await courses.assertDriveNotebook(doc);}
 await reliability.authority(doc);const latest=await sync.bindingFor(id);if(JSON.stringify(latest)!==JSON.stringify(binding))throw Error('Storage account changed. Export again.');
}
async function preparePdfExport(doc,{selection,mode,share=false,copy=false,whole=share}){
 if(busy||current?.id!==doc.id)return;busy=true;$('exportPDF').disabled=true;
 const controller=new AbortController(),signal=controller.signal,progress=pdfProgressDialog('Preparing PDF',controller,'Checking private document…');
 try{
  const binding=await sync.bindingFor(doc.id),authorize=()=>authorizePdfExport(doc.id,binding);await authorize();const snapshot=await library.get(doc.id);abortIfNeeded(signal);
  let bytes=null;if(snapshot.type==='pdf'){bytes=await library.bytes(snapshot.id);if(!bytes){progress('Downloading and verifying the private original…',0,0);bytes=await sync.ensurePdf(snapshot.id,{signal,onProgress:p=>progress(phaseLabel(p),p.loaded,p.total)});}}
  abortIfNeeded(signal);await authorize();
  const output=await exportAnnotated(snapshot,bytes,ink,(i,n,info)=>{progress(info?.phase==='saving'?'Finalizing PDF…':'Preparing page '+i+' of '+n,i,n);},(d,o)=>sync.ensureAsset(d.id,o),{selection,mode,signal,authorize,whole,contents:printedContents(snapshot)});
  bytes=null;abortIfNeeded(signal);await authorize();
  const name=(currentPrivatePdf?.title||snapshot.title).replace(/[\\/:*?"<>|]/g,'_')+(share||copy?'':selection&&selection.length<doc.pages.length&&JSON.stringify(selection)!==JSON.stringify(await usedPages(doc))?'-selected':'-annotated')+'.pdf';
  // Final explicit click supplies Web Share's transient activation even for
  // a long export. No external service or recipient is contacted automatically.
  pdfDialogOperation=null;preparedPdfExport={output,name,authorize,id:doc.id};
  const deliver=async mode=>{
   const saved=preparedPdfExport;if(!saved)return;const sendController=new AbortController();pdfDialogOperation=sendController;
   const status=pdfProgressDialog(share?'Share':'Export PDF',sendController,mode==='share'?'Preparing share options…':mode==='copy'?'Copying PDF…':'Saving PDF…');
   try{const result=await shareOutput(saved.output,{name:saved.name,mime:'application/pdf',mode,signal:sendController.signal,authorize:saved.authorize,progress:(i,n)=>status('Preparing file…',i,n)});
    if(result?.unavailable){pdfDialogOperation=null;preparedPdfExport=saved;showPreparedPdf('Sharing is unavailable on this device. Choose Save PDF.');return;}
    pdfDialogOperation=null;preparedPdfExport=null;close();if(!share)toast(exportResultMessage(result));
   }catch(e){if(sendController.signal.aborted)toast('Export cancelled. Original unchanged.');else throw e;}
   finally{closePdfProgress(sendController);}
  };
  const showPreparedPdf=message=>modal('PDF ready',el('p',message||'Your PDF is ready. Choose Save to download it, or Share to choose an installed email, messaging or files app.'),el('p',Math.max(.01,output.length/1048576).toFixed(2)+' MiB · original unchanged',{class:'muted small'}),actions(button('Cancel',close),button('Save PDF',()=>deliver('save'),'primary'),button('Share PDF',()=>deliver('share'))));
  // A phone offers saving and sharing; elsewhere the file is simply saved.
  if(share)await deliver('share');else if(copy)await deliver('copy');else if(onPhone())showPreparedPdf();else await deliver('save');
 }catch(e){if(signal.aborted)toast('Export cancelled. Original unchanged.');else throw e;}
 finally{busy=false;$('exportPDF').disabled=false;closePdfProgress(controller);}
}
// In the Android app this is Share: one press, the whole notebook as a PDF that looks like the page, and Android's own
// menu with every app that takes one.
const sharesPdf=Boolean(phoneApp&&native?.presentTransferExport);
async function sharePdf(){
 if(!current||busy||pendingOpen)return;const doc=current;await objectEditor.commitText();if(current?.id!==doc.id)return;
 await preparePdfExport(current,{selection:await usedPages(current),mode:'flattened',share:true});
}
if(sharesPdf){$('exportPDF').textContent='Share';$('exportPDF').title='Share as PDF';}
$('exportPDF').onclick=sharesPdf?safe(sharePdf):exportPdfMenu;
// Everything in the library as one zip of PDFs, in the library's own folders.
let exportJob=null;
const exportStatus=text=>{const p=$('exportStatus');p.hidden=!text;p.textContent=text||'';showExportSize();};
/** Every page up to the last one in use. The empty page a notebook keeps ready is not exported. */
async function usedPages(doc){
 if(doc.type!=='notebook')return null;const used=new Set((await ink.pageIds(inkDocumentId(doc))).map(String));for(const o of doc.objects||[])used.add(o.pageId);
 // A meeting counts where it stands. The page it was made with is often still empty, further down.
 for(const s of sectionsFor(doc))if(s.pageIds.length&&(s.type!=='handwritten'||Object.values(s.records||{}).some(r=>Object.keys(r||{}).length)))used.add(blockSpot(doc,s).pageId);
 let last=doc.pages.length;while(last>1&&!used.has(doc.pages[last-1].id))last--;return last===doc.pages.length?null:Array.from({length:last},(_,i)=>i+1);
}
/** Roughly how large the zip becomes: PDFs and pictures as stored, about 60 KB for a written page. */
const exportEstimate=list=>list.reduce((n,d)=>n+(d.type==='pdf'?Number(d.size)||0:d.pages.length*6e4)+(d.objects||[]).reduce((m,o)=>m+(Number(o.assetSize||o.bytes)||0),0),0);
const exportSize=list=>{const n=exportEstimate(list);return n<1e6?'under 1 MB':'about '+sizeText(n);};
/** The size stands beside Export all, so it is known before the press. */
function showExportSize(){const list=docs.filter(d=>!isCoursePdf(d)&&!d.lockMasked&&d.pages);$('exportAll').textContent=exportJob?'Stop export':'Export all'+(list.length?' · '+exportSize(list):'');}
async function exportLibrary(){
 if(exportJob){exportJob.abort();return;}const controller=exportJob=new AbortController(),{signal}=controller;exportStatus('Preparing…');
 try{
  await objectEditor.commitText();await refreshLibrary();const list=[],locked=[];
  for(const d of sortDocs(docs.filter(d=>!isCoursePdf(d)))){if(d.lockMasked||!await notebookLock.canRead(d.id))locked.push(d.title);else list.push(d);}
  if(!list.length)throw Error(locked.length?'Unlock your notebooks to export them.':'There is nothing to export yet.');
  const check=async id=>{signal.throwIfAborted();const d=await library.get(id);if(!d||d.deleted||d.trashed||!await notebookLock.canRead(id))throw Error('Notebook is locked or was removed.');if(d.course)await courses.assertAccess(d);return d;},file=d=>sync.ensurePdf(d.id,{signal});
  const render=async({id})=>{
   const d=await check(id);let bytes=null;
   if(d.type==='pdf'){bytes=await library.bytes(id)||await file(d);if(!d.objects?.length&&!(await ink.pageIds(inkDocumentId(d))).length&&!sectionsFor(d).some(s=>Object.keys(s.records||{}).length))return bytes;}
   return exportAnnotated(d,bytes,ink,()=>{},(doc,o)=>sync.ensureAsset(doc.id,o),{selection:await usedPages(d),mode:'flattened',signal,authorize:()=>check(id),whole:true,contents:printedContents(d)});
  };
  const about=exportSize(list).replace(/^./,c=>c.toUpperCase());exportStatus(about);
  const now=new Date(),day=[now.getFullYear(),now.getMonth()+1,now.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
  const r=await exportEverything({docs:list,folderName:d=>folderUI.folderFor(d)||null,render,original:async d=>d.type==='pdf'?await library.bytes(d.id):null,mayExport:async d=>{const live=await library.get(d.id);return !!live&&!live.deleted&&!live.trashed&&await notebookLock.canRead(d.id);},native,signal,name:'Notebooks '+day+'.zip',onProgress:(n,total,title)=>exportStatus(n<total?about+' · '+(n+1)+' of '+total+' · '+title:'Choose where to save the zip…')});
  exportJob=null;const names=a=>a.slice(0,4).join(', ')+(a.length>4?' and '+(a.length-4)+' more':''),notes=[];
  if(r.unmarked.length)notes.push('Without your marks: '+names(r.unmarked)+'.');if(r.failed.length)notes.push('Could not export: '+names(r.failed)+'.');if(locked.length)notes.push(locked.length+' locked, left out.');if(r.leftOut)notes.push(r.leftOut+' locked or removed during the export, left out.');
  exportStatus(r.cancelled?'Export cancelled.':['Exported '+r.count+(r.count===1?' document.':' documents.'),...notes].join(' '));
 }catch(e){exportJob=null;exportStatus(signal.aborted?'Export stopped.':e?.name==='TooLargeError'?e.message+' Export notebooks one at a time instead.':String(e?.message||'The export failed.').replace(/^Error invoking remote method '[^']*': (?:Error: )?/,''));}
}
$('exportAll').onclick=()=>void exportLibrary();
const reliability=createReliabilityUI({restored:async id=>{const doc=await library.get(id);if(!doc||isCoursePdf(doc))return;const a=await reliability.authority(doc),to=await folderUI.bringBack(doc,a.local?null:a);if(to?.lock)folderLocks.opened(to.id,to.lock);/* a password still shuts it when Notebooks closes */toast(to?'Restored to '+to.name+'.':'Restored.');},hiddenDoc:d=>inLockedFolder(d),shutInTrash:d=>folderLocks.shutInTrash(d),openInTrash:(id,password)=>folderLocks.unlock(id,password),library,ink,sync,cloud,embedded,modal,close,el,button,actions,input,toast,refreshLibrary,clearCurrent:async()=>{await clearCourseView();await pdf?.destroy();pdf=null;$('library').classList.add('open');},openDoc,getCurrent:()=>current,scheduleSync,refreshCurrent:refreshCurrentFromSync,canRead:id=>notebookLock.canRead(id),unlock:id=>notebookLock.unlock(id),assertDocAccess:async doc=>{if(isCoursePdf(doc))await privatePdfs.assertAccess(doc);else if(doc.course&&!doc.trashed)await courses.assertAccess(doc);}});
const notebookLock=new NotebookLock({library,owner:async doc=>sha256(new TextEncoder().encode(JSON.stringify(await reliability.authority(doc)))),folderLocked:inLockedFolder,onRelock:id=>{cancelMeetingTemplate();maskedLockedIds.add(id);searchUI?.lockChanged(id);if(current?.id===id){void clearCourseView();}invalidateMeeting('relock',id);docs=docs.map(d=>d.id===id?lockedSummary(d):d);renderLibrary();void refreshLibrary();},onUnlock:id=>{maskedLockedIds.delete(id);void refreshLibrary();if(!embedded)void scanMeetingProcessing();}});
courses.canReadLocked=id=>notebookLock.canRead(id);
if(!embedded){followMeetings(window);window.addEventListener('online',()=>void scanMeetingProcessing());document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void scanMeetingProcessing();});}
if(!embedded)mountRecordingIndicator($('recordingIndicator'),{report,canResume:()=>!meetingUpdateRequired(),open:async active=>{
 await active.capture.authorize?.();
 const d=await library.get(active.docId),anchor=sectionsFor(d).find(s=>s.id===active.sectionId)?.pageIds[0];
 if(!anchor)throw Error('Recording section unavailable');
 if(active!==activeCapture()||active.capture.closed)return;
 if(android&&continuous.enabled&&current?.id===d.id&&continuous.insets.has('section:'+active.sectionId)){
  closeDrawer();goToHeading({block:'section:'+active.sectionId});return;
 }
 pageIndex=d.pages.findIndex(p=>p.id===anchor);if(!await openDoc(d.id,{keepPage:true}))return;
 if(current?.id===d.id&&currentPage()?.id!==anchor)await jumpToPageId(anchor);
 if(android&&current?.id===d.id&&continuous.insets.has('section:'+active.sectionId))goToHeading({block:'section:'+active.sectionId});
}});
const folderUI=createFolderUI({library,sync,cloud,embedded,modal,close,el,button,field,input,select,actions,toast,report,getDocs:()=>docs,authorizeDoc:d=>reliability.authority(d),canRead:id=>notebookLock.canRead(id),canCreate:checkNewWorkspace,refresh:async()=>{await refreshLibrary();scheduleSync();},providerName,isVisible:id=>docs.some(d=>d.id===id&&!d.lockMasked)});
async function libraryFolderSelect(){return folderUI.folderSelect();}
async function assignImportedFolder(docId,choice){return folderUI.assignImported(docId,choice);}
$('foldersOpen').onclick=safe(()=>folderUI.showFolderManager());$('folderMove').onclick=safe(()=>folderUI.moveDocuments($('folderFilter').value));
function lockedSummary(d){return {id:d.id,...(inLockedFolder(d)?{hiddenIn:d.folderId}:{}),type:d.type,title:"Locked notebook",locked:true,lockMasked:true,pages:[],study:{folder:"",tags:[],references:[],pinned:false},objects:[],updatedAt:d.updatedAt};}
function showLocked(doc,reopen){const supported=notebookLock.supported();modal("Locked notebook",el("p",supported?"Authenticate with your device to open this notebook.":"Unlock or disable the lock in a supported mobile app and sync. Your own Drive or Files copy stays accessible outside this app."),actions(button("Cancel",close),...(supported?[button("Unlock",async()=>{await notebookLock.unlock(doc.id);close();await reopen();},"primary")]:[])));}

$('trashOpen').onclick=safe(reliability.showTrash);
$('archiveImport').hidden=embedded;
$('archiveImport').onclick=safe(async()=>{if(await checkNewWorkspace())$('archiveInput').click();});
$('archiveInput').onchange=safe(async e=>{const f=e.target.files[0];e.target.value='';if(f&&await checkNewWorkspace())await reliability.showImport(f);});
async function docActions(){
 if(pendingOpen||!current)return;
 if(updateRequired()){modal('Recovery · existing work',el('p','Update before editing or synchronizing. You can export a private copy of this document.'),actions(button('Cancel',close),button('Export editable archive…',()=>reliability.showExport(current)),button('Export PDF…',()=>{close();return exportPdfMenu();},'primary')));return;}
 const body=el('div');body.append(button(continuous.enabled?'Single page view':'Continuous pages',()=>{close();return toggleContinuous();}),button(writingMode?'Exit writing window':'Writing window',()=>{close();return toggleWritingWindow();}),button('Study sources',study.showSources));if(canEditWorkspace())body.append(button('Organize · folder, tags and pin',study.showOrganize),button('Move to folder…',()=>folderUI.moveDocuments('',current?.id)),button('Restore original handwriting',()=>{close();return restoreCleanup();}),button('Handwriting language…',()=>{close();cleanupLanguageDialog();}),button('Selected handwriting / manual text…',()=>{close();manualCleanup();}));else body.append(button('Membership',openMembership));body.append(el('p','Choose where this document is kept. The local copy remains available offline.',{class:'muted'}));
 if(isCoursePdf(current)){body.append(el('p','This PDF belongs to your private Learn course. It is already shared through your own Google Drive. Removing a course in Learn hides its materials; it does not delete notes used by another course.',{class:'muted'}));body.append(button('Make available offline',()=>reliability.offline(current)),button('Export editable archive…',()=>reliability.showExport(current)),button('Remove this device’s cached PDF',async()=>{const id=current.id;await privatePdfs.assertAccess(current,null,currentPrivatePdf);await clearCourseView();await library.evictPdfBytes(id);await refreshLibrary();$('library').classList.add('open');toast('Local PDF cache removed. Your annotations and Drive original are unchanged.');}));modal('Document options',body);return;}
 const snapshot=current,optionsRevision=dialogRevision,connections=await cloud.listConnections();
 if(current?.id!==snapshot.id||optionsRevision!==dialogRevision)return;
 for(const c of connections.filter(c=>!snapshot.course||c.provider==='google'))body.append(button('Sync with '+providerName(c.provider),async()=>{
  if(current?.id!==snapshot.id||!await selectedCloudAccount(c.provider,c.accountId))throw Error('Storage account or document changed. Reopen document options.');
  const bound=await sync.bindDoc(snapshot.id,c.provider,c.accountId);if(current?.id===snapshot.id)current=bound;close();await refreshLibrary();scheduleSync(true);
 }));
 if(native?.pickFolder&&!current.course&&!embedded)body.append(button('Sync in a private Files folder…',()=>{
  modal('Private storage folder',el('p','Choose a folder that only you can access. Notebooks cannot verify sharing permissions of system folders. Never choose a shared folder for private annotations.'),
    actions(button('Cancel',docActions),button('Choose private folder',async()=>{const owner=dialogRevision,f=await native.pickFolder();if(!ownsDialog(owner)||current?.id!==snapshot.id)throw Error('Document or folder selection changed. Reopen document options.');await sync.bindNativeFolder(snapshot.id,f,true);if(current?.id===snapshot.id)current=await library.get(snapshot.id);close();await refreshLibrary();scheduleSync(true);},'primary')));
 }));
 if(snapshot.locked){body.append(button('Lock now',async()=>{close();notebookLock.relock(snapshot.id);await clearCourseView();await refreshLibrary();}),button('Disable notebook lock…',()=>modal('Disable notebook lock?',el('p','Authenticate with your device. This removes the in-app lock across compatible synced devices.'),actions(button('Cancel',docActions),button('Authenticate and disable',async()=>{await notebookLock.disable(snapshot.id);close();await refreshLibrary();scheduleSync();},'primary')))));}
 else if(notebookLock.supported())body.append(button('Lock notebook with device authentication…',()=>modal('Lock notebook?',el('p','This is an in-app privacy lock on compatible devices. It does not encrypt your Drive/Files copy, and older apps or external Drive tools may still read it. Browsers without device authentication cannot unlock it: use a compatible mobile app to disable the lock and sync before opening it on the web. Unlock on a supported device to disable the lock; device PIN/passcode is available if biometrics are unavailable.'),actions(button('Cancel',docActions),button('Authenticate and lock',async()=>{current=await notebookLock.enable(snapshot.id);close();notebookLock.relock(snapshot.id);await clearCourseView();await refreshLibrary();scheduleSync();toast('Notebook lock enabled.');},'primary')))));
 body.append(button('Make available offline',()=>reliability.offline(snapshot)),button('Export editable archive…',()=>reliability.showExport(snapshot)),button('Move to Trash…',()=>reliability.moveDocument(snapshot)));
 modal('Document options',body);
}
$('docActions').onclick=safe(docActions);
function providerName(p){return p==='google'?'Google Drive':p==='onedrive'||p==='microsoft'?'OneDrive':p==='native'?'Selected folder':p;}
const syncQueueUI=new StorageSyncQueueUI(()=>syncSchedule.halt('Sync paused'));
/** On a computer the sign-in is a page in the browser, which someone may simply close. */
const signingInOutside=pending=>pending?.label==='Connecting '+providerName('google')&&globalThis.somDesktop?.native===true&&Boolean(native?.googleCancel);
function storagePendingText(pending){
 if(!pending)return 'Storage action finished. Refresh connections to continue.';
 if(signingInOutside(pending))return 'Finish signing in to Google in your browser.';
 return pending.label+'…'+(pending.label.startsWith('Disconnecting ')?' New sync requests are paused. Already-dispatched provider requests cannot be reversed.':'');
}
function updateStorageActionStatus(pending,{insert=false}={}){
 const entry=$('cloudOpen');entry.setAttribute('aria-busy',String(Boolean(pending)));entry.title=pending?storagePendingText(pending):'Storage connections';
 $('storageActionBadge').hidden=!pending;$('storageActionStatus').textContent=storagePendingText(pending);
 if(pending){for(const item of document.querySelectorAll('[data-storage-action]'))item.disabled=true;if(insert&&$('dialog').open&&!$('dialogBody').querySelector('[data-storage-pending-status]'))$('dialogBody').prepend(el('p','',{role:'status','data-storage-pending-status':'true'}));}
 for(const status of document.querySelectorAll('[data-storage-pending-status]'))status.textContent=storagePendingText(pending);
 for(const refresh of document.querySelectorAll('[data-storage-refresh]'))refresh.disabled=Boolean(pending);
}
const storageActionUI=new StorageActionUI(pending=>{updateStorageActionStatus(pending,{insert:Boolean(pending)});/* the panel says at once what is happening */if(pending)void renderStorage().catch(report);});
function storageButton(text,fn,klass=''){const b=button(text,async()=>{if(updateRequired()){blockedEdit();return;}if(storageActionUI.pending){toast('A storage action is already in progress.');return;}return fn();},klass);b.dataset.storageAction='true';b.disabled=Boolean(storageActionUI.pending);return b;}
async function storageAction(label,operation,after,{onError}={}){
 const owner=dialogRevision;if(!ownsDialog(owner))return;
 let outcome;
 try{outcome=await storageActionUI.run(label,()=>operation(owner));}
 catch(error){if(ownsDialog(owner)&&!storageActionUI.pending){if(onError&&await onError(error))return;await cloudDialog();}throw error;}
 if(!outcome.started){toast('A storage action is already in progress.');return;}
 if(ownsDialog(owner)&&!storageActionUI.pending)await after?.(outcome.value,owner);
}
// One storage at a time. Everything on this device joins it automatically, and
// nothing ever asks where to save.
const FOLDER_KEY='som-storage-folder';
const savedFolder=()=>{try{const f=JSON.parse(localStorage.getItem(FOLDER_KEY)||'null');return typeof f?.token==='string'?f:null;}catch{return null;}};
async function activeStorage(){
 const c=(await cloud.listConnections()).find(c=>['google','microsoft'].includes(c.provider)&&c.accountId);if(c)return {provider:c.provider,accountId:c.accountId,person:c.displayName,name:providerName(c.provider),bind:id=>sync.bindDoc(id,c.provider,c.accountId)};
 const f=native?.pickFolder?savedFolder():null;return f?{provider:'native',name:f.name||'Folder',folder:f,bind:id=>sync.bindNativeFolder(id,f,true)}:null;
}
const audioStore=new MeetingStorage();let adopting=null;
// A recording can finish after the meeting has closed. Keep the transfer tied
// to its storage owner and lock state, independently of the visible page.
const driveTransfers=new Map(),driveComplete=new Map();
async function syncDriveRecording(docId,sectionId,id){
 const epoch=meetingAuthorityEpoch,identity=membershipScope();
 const binding=await sync.bindingFor(docId);
 if(embedded||binding?.provider!=='google'||syncStop())return 'pending';
 const scope=await meetingScopeHash({docId,sectionId,binding}),key=scope+'/'+id;
 if(driveTransfers.has(key))return driveTransfers.get(key);
 const task=syncQueueUI.track(async()=>{
  const authorize=async()=>{
   const doc=await library.get(docId);
   if(!doc||doc.trashed||doc.deleted||!await notebookLock.canRead(docId))throw Error('Recording notebook unavailable');
   const owner=await reliability.authority(doc);
   const section=sectionsFor(doc).find(s=>s.id===sectionId&&s.pageIds.length),records=section?.records;
   const session=records?.meetingSessions?.[id];
   if(epoch!==meetingAuthorityEpoch||identity!==membershipScope()||syncStop()||folderScope(owner)!==folderScope(binding)
     ||!session?.syncAudio||session.audioOmitted||session.audioWorkspaceId||!['stopped','interrupted'].includes(session.state)
     ||records.meetingAudioDeletion?.[id])throw Error('Recording access changed');
   return {scope,binding,records,session};
  };
  const {records,session}=await authorize(),chunks=meetingRecords(records,MEETING_CHUNKS,id);
  const transport=new MeetingCloud({cloud,storage:audioStore,scope,authority:authorize});
  // An open meeting shows how far its sound is, whoever began the transfer.
  const onProgress=p=>window.dispatchEvent(new CustomEvent('som-meeting-audio',{detail:{docId,sectionId,recordingId:id,...p}}));
  const result=await transport.reconcile(id,chunks,{origin:session.deviceKey===localStorage.getItem('som-meeting-device'),onProgress});
  if(result==='synced')driveComplete.set(key,chunks.length);
  return result;
 }).finally(()=>driveTransfers.delete(key));
 driveTransfers.set(key,task);return task;
}
// Sound is large and notes are small: it travels beside the sync of the notes, which never waits for it.
let recordingsJob=null,recordingsAgain=false,recordingsTries=0;
function recordingsBeside(){
 if(recordingsJob){recordingsAgain=true;return recordingsJob;}
 return recordingsJob=syncDriveRecordings().then(()=>{recordingsTries=0;},error=>{console.error(error);if(recordingsTries<6)setTimeout(()=>void recordingsBeside(),15000*2**recordingsTries++);}).finally(()=>{recordingsJob=null;if(recordingsAgain){recordingsAgain=false;void recordingsBeside();}});
}
async function syncDriveRecordings(){
 if(globalThis.somWeb||embedded||syncStop()||(await activeStorage())?.provider!=='google')return;
 let failure;
 for(const doc of await library.list()){
  if(doc.type!=='notebook'||doc.trashed||doc.deleted||doc.course||!await notebookLock.canRead(doc.id))continue;
  for(const section of sectionsFor(doc))for(const session of Object.values(section.records?.meetingSessions||{})){
   const id=session.recordingId;
   if(!session.syncAudio||session.audioWorkspaceId||session.audioOmitted||section.records.meetingAudioDeletion?.[id]||!['stopped','interrupted'].includes(session.state))continue;
   const binding=await sync.bindingFor(doc.id);
   if(binding?.provider!=='google')continue;
   const scope=await meetingScopeHash({docId:doc.id,sectionId:section.id,binding});
   if(driveComplete.get(scope+'/'+id)===meetingRecords(section.records,MEETING_CHUNKS,id).length)continue;
   try{await syncDriveRecording(doc.id,section.id,id);}catch(e){failure??=e;}
  }
 }
 if(failure)throw failure;
}
/** Whether this account's own storage already has notebooks or PDFs in it. */
async function holdsNotebooks({provider,accountId}){
 for(const prefix of ['n/','m/','p/'])if((await cloud.listPrivate(provider,prefix,{accountId})).some(f=>typeof f?.path==='string'&&!f.path.startsWith('n/folders/')))return true;return false;
}
function adoptLocalWork(){return adopting||=(async()=>{
 if(embedded||updateRequired())return 0;const target=await activeStorage();if(!target||agreeing)return 0;let count=0,binding=target.provider==='native'?null:{provider:target.provider,accountId:target.accountId};
 const had=binding?(await library.list()).length:0,waiting=binding?await settleStarters({library,ink,bindingFor:id=>sync.bindingFor(id),holds:()=>holdsNotebooks(target),onRemove:async id=>{if(current?.id===id)await clearCourseView();}}):new Set();
 // They made way for notebooks in that account. Should those all be in its Trash, the first sync finds nothing: welcome again.
 if(had&&!hello?.open&&!(await library.list()).length){await forgetWelcome(library);unsure=true;}
 // The oldest first: joining is a change to each, and the list stays in the order it had.
 for(const doc of (await library.list()).reverse()){
  if(waiting.has(doc.id)||doc.course||isCoursePdf(doc)||doc.deleted||await sync.bindingFor(doc.id)||activeCapture()?.docId===doc.id||[...processingJournals.values()].some(j=>j.docId===doc.id))continue;
  await target.bind(doc.id);count++;const bound=await sync.bindingFor(doc.id);binding??={provider:bound.provider,accountId:bound.accountId};
  // Recorded audio is filed under its storage account, so it moves too.
  for(const s of sectionsFor(doc))for(const id of Object.keys(s.records?.meetingSessions||{})){const scope=b=>meetingScopeHash({docId:doc.id,sectionId:s.id,binding:b});await audioStore.move(await scope(null),await scope(binding),id);}
  if(current?.id===doc.id){current=await library.get(doc.id);stopSectionPanel();void safe(ensureSectionPanel)();}
 }
 if(binding){const events=await joiningFolders(library,waiting.size>0);if(events.length)await library.mergeFolderEvents(binding,events);}
 return count;
})().finally(()=>{adopting=null;});}
async function afterConnect(){const n=await adoptLocalWork();if(!(await library.list()).length)unsure=true;await refreshLibrary();scheduleSync(true);toast(n?'Connected. Your notebooks are syncing.':'Connected.');}
const openLink=url=>native?.openExternalLink?native.openExternalLink({url}).catch(report):window.open(url,'_blank','noopener');
const agreement=createAgreement({cloud,said:(account,yes)=>want(account,yes.news),ask:(open,o)=>askForAgreement({el,modal,close,dialog:$('dialog'),openLink},open,o)});
const people=createPeople({withPass:standaloneCloud.withPass,choose:devices=>chooseDevice({el,modal,close,dialog:$('dialog')},devices)});
/** At sign-in: the yes to the terms, then a place for this device among the person's ten. */
async function enrolled(account){
 for(let i=0;i<2;i++){if(!await agreement.ensure(account))return false;const r=await people.visit(account,{agreed:agreement.versions(),fresh:true});if(r!=='ask')return r!=='full';agreement.forget(account);}
 return true;
}
// Whoever is signed in already is asked about a new version of the terms once per start, when nothing else is open. No changes
// nothing: sync goes on, and the next start asks again. After that our server hears once a day that this device is in use.
let askedTerms=false,standing=null;
const quietMoment=()=>document.visibilityState==='visible'&&!document.querySelector('dialog[open]')&&!window.notebooksBusy?.()&&!drawing&&!busy;
const inGoodStanding=()=>standing??=(async()=>{
 if(embedded||agreeing||updateRequired()||!navigator.onLine)return true;const mine=await activeStorage().catch(()=>null);if(mine?.provider!=='google')return true;
 const id=mine.accountId,web=globalThis.somWeb;if(!quietMoment())return false;
 if(web?!web.agreed():!agreement.has(id)){if(web||askedTerms)return true;askedTerms=true;if(!await agreement.ensure(id))return true;void renderStorage();}
 const known=await people.news(id),r=await people.visit(id,{agreed:agreement.versions()});if(r==='ok'&&known===null)void renderStorage(); // the button for product news
 if(r==='ask'){if(web)web.forgetYes();else agreement.forget(id);}
 else if(r==='full'&&(await activeStorage().catch(()=>null))?.accountId===id){await disconnectStorage('google');toast('Logged out. Your notes stay here.');}
 return true;
})().catch(()=>true).finally(()=>{standing=null;});
function watchStanding(){let last=0;const look=async()=>{if(Date.now()-last<36e5)return;if(await inGoodStanding())last=Date.now();};setTimeout(look,3000);setInterval(look,15000);}
// From the moment an account is connected until its terms are answered nothing is fetched, sent or put in order: a sync
// in between once cleared the page, closed the question with it, and that counted as a no.
const ASKING='som-terms-open';
// Read before anyone can press anything: what is written later belongs to the question that is open now.
let leftOpen=false;try{leftOpen=Boolean(localStorage.getItem(ASKING));}catch{/* then nothing was left open */}
const asking=on=>{agreeing=on;try{if(on)localStorage.setItem(ASKING,'1');else localStorage.removeItem(ASKING);}catch{/* only matters if the app is closed right now */}};
async function agreed(provider){
 const mine=await activeStorage();if(provider!=='google'||!mine||await enrolled(mine.accountId)){asking(false);return true;}
 await cloud.disconnect(provider);asking(false);toast('Not signed in.');return false;
}
/** The app was closed while the terms were open: they come first the next time. */
async function termsLeftOpen(){
 if(agreeing)return true;if(!leftOpen)return false;leftOpen=false;const mine=await activeStorage().catch(()=>null);if(mine?.provider!=='google'){asking(false);return false;}
 agreeing=true;void safe(async()=>{if(await agreed('google'))await afterConnect();else{await refreshLibrary();await firstStart();}})().finally(renderStorage);return true;
}
async function connectStorage(provider){
 if(agreeing||await activeStorage())return;
 await storageActionUI.run('Connecting '+providerName(provider),async()=>{
  asking(true);
  try{
   const room=async()=>{if(!await placeLeft())throw Error(FULL);};
   try{await cloud.connect(provider,'selected',{beforeCreate:room});}catch(error){if(provider!=='google'||!String(error?.message).startsWith('No private workspace is visible.'))throw error;await room();await cloud.connect('google','selected',{allowCreate:true});}
   if(!await agreed(provider))return;
  }catch(error){if(error?.message===FULL||await activeStorage().catch(()=>null))await cloud.disconnect(provider).catch(()=>{});asking(false);throw error;}
  await afterConnect();
 }).finally(renderStorage);
}
/** The photo and name on the account button. Without a photo, or a connection, it is the first letter. */
function showPerson(active){
 if(!accountPhoto)return;const google=active?.provider==='google',photo=accountPhoto.of(google?active.accountId:null),name=google&&active.person!=='Google Drive'?active.person:'';
 (accountView?accountView.person:androidPerson)?.({name,photo});if(google)void accountPhoto.look();
}
async function signInChoices(){
 const desktop=globalThis.somDesktop?.native===true,phone=!desktop&&!browserOnly?globalThis.Capacitor?.getPlatform?.():null;
 return {google:desktop?globalThis.somDesktop.cloudConfigured===true:phone?cloudConfig.googlePhones.includes(phone)&&(phone!=='ios'||(await native?.googleReady?.().catch(()=>null))?.ready===true):Boolean(webDrive?.available),microsoft:!desktop&&(phone?Boolean(cloudConfig.microsoftClientId):Boolean(webOneDrive?.available))};
}
let storageRender=0;
async function renderStorage(){
 const host=$('storagePanel'),mine=++storageRender;if(embedded){host.hidden=true;return;}
 // The drawer must still open when the device's secure storage cannot be read.
 const active=await activeStorage().catch(()=>null);if(mine!==storageRender)return;showPerson(active);
 const busyNow=Boolean(storageActionUI.pending),add=(label,fn)=>{const b=button(label,async()=>{if(updateRequired()){blockedEdit();return;}await fn();});b.disabled=busyNow;host.append(b);return b;};host.replaceChildren();
 if(busyNow){host.append(el('p',storagePendingText(storageActionUI.pending)));if(signingInOutside(storageActionUI.pending))host.append(button('Cancel',()=>native.googleCancel()));return;}
 if(active){
  host.append(el('p','Saved in '+active.name));const runtime=active.provider==='google'?webDrive:active.provider==='microsoft'?webOneDrive:null;
  const again=()=>add('Sign in again',()=>storageActionUI.run('Connecting '+active.name,()=>cloud.connect(active.provider,'selected',{})).finally(()=>{scheduleSync(true);return renderStorage();}));
  if(active.provider==='google'&&globalThis.somDesktop?.native&&native?.googleStatus&&!(await native.googleStatus()).signedIn){if(mine!==storageRender)return;again();}
  if(runtime?.available&&runtime.needsAuthorization()){void runtime.prepare().catch(report);again();}
  add('Logout',async()=>{if(active.provider==='native'){localStorage.removeItem(FOLDER_KEY);await renderStorage();toast('New notebooks stay on this device. Existing ones keep syncing with the folder.');}else await disconnectStorage(active.provider);});
  if(active.provider==='google')add('Withdraw consent',async()=>{await people.leave(active.accountId);await agreement.withdraw(active.accountId);await disconnectStorage('google');toast('Withdrawn, and signed out. Your notes stay.');}).className='link';
  if(active.provider==='google'){const news=await people.news(active.accountId);if(mine!==storageRender)return;if(news!==null)add(news?'Stop product news':'Get product news',async()=>{toast(await people.setNews(active.accountId,!news)?'Product news is on.':'Product news is off.');await renderStorage();}).className='link';}
  return;
 }
 // An account is offered only where this build can really sign in to it. A Google client file
 // already kept with the app still counts; how to add one is in docs/cloud.md.
 const {google,microsoft}=await signInChoices();if(mine!==storageRender)return;
 host.append(el('p',google||microsoft?'Sync your notebooks and meeting recordings':'Saved on this device'));
 if(google){if(webDrive?.available)void webDrive.prepare().catch(()=>{});add('Google Drive',()=>connectStorage('google'));}
 if(microsoft){if(webOneDrive?.available)void webOneDrive.prepare().catch(()=>{});add('OneDrive',()=>connectStorage('microsoft'));}
}
async function disconnectStorage(provider){
 await storageActionUI.run('Logging out of '+providerName(provider),async()=>{
  const hold=syncQueueUI.pause();let disconnected=false;if(provider==='google'){const id=(await activeStorage().catch(()=>null))?.accountId;if(id)await Promise.race([people.bye(id),new Promise(r=>setTimeout(r,2500))]);}
  // Logging out stops all sync, also one that is under way. What it had not sent yet is on this device and goes after the next sign-in.
  try{sync.stop();standaloneCloud.stopTransfers(provider);await syncQueueUI.settled(3000);cancelMeetingTemplate();invalidateMeeting('storage-disconnect');folderUI.clear();searchUI?.close({purge:true});notebookLock.relock();if(webDrive?.available||webOneDrive?.available)pendingOpen?.controller?.abort();await cloud.disconnect(provider);disconnected=true;await forgetWelcome(library);if(current)await reconcileDriveView();await refreshLibrary();}
  finally{sync.go();syncQueueUI.finish(hold,disconnected);if(disconnected)scheduleSync(true);else syncSchedule.say('Sync paused');}
 }).finally(renderStorage);
 // Signed out with nothing left: from the beginning. The web app closes here and asks who comes next.
 if(!globalThis.somWeb&&!globalThis.notebooksQuiet&&!await activeStorage().catch(()=>null)&&await isNew(library)){accountView?.close({focus:false});await showWelcome();}
}
async function cloudDialog(){if(embedded){hostSend({type:'som-notebooks:connect'});return;}await renderStorage();}
$('cloudOpen').onclick=safe(cloudDialog);
// Local AI, beside sign-in. Only installed apps have it; see local-ai.js.
let ai=null;const aiReady=embedded?Promise.resolve(null):localAI().catch(()=>null).then(found=>{ai=found;const host=$('localAIPanel');if(!ai||!host)return ai;host.hidden=false;mountLocalAIPanel(host,ai,{el,button,toast});ai.whenOff(stopReading);
 // Transcription arrived while nobody looked: meetings that waited for it need not wait for the app to be opened.
 let could=ai.state.speech.ready;ai.onChange(s=>{const now=s.speech.ready===true;if(now&&!could&&document.visibilityState!=='visible')void scanMeetingProcessing();could=now;});return ai;});
// ---- The first start: a welcome, one choice, and a library to work in. Only for someone who has nothing here and
// never had. With an account connected that is known only after the first sync, so it waits for one that worked.
let hello=null,unsure=false,early=false,choosing=false,sawFirstSync=[];
const starterDevice=()=>({device:android?phoneSize.matches?'phone':drawAvailable?'tablet':'touch':'computer',web:Boolean(globalThis.somWeb),mac:/Mac/.test(navigator.platform||'')});
/** What transcription is about to download by itself. Not waited for long: the notebooks matter more. */
const speechDownload=()=>Promise.race([aiReady.then(async a=>{if(!a)return '';if(!a.checked)await a.refresh();const s=a.state.speech;return s.possible&&!s.ready?sizeText(s.bytes):'';}).catch(()=>''),new Promise(r=>setTimeout(()=>r(''),1500))]);
async function firstStart(){
 if(globalThis.notebooksQuiet)return;// set by checks of other things
 const target=await activeStorage().catch(()=>null);
 // In the web app everyone who comes through its sign-in starts afresh, whatever was chosen before signing out.
 if(globalThis.somWeb?.arrived)await forgetWelcome(library);
 if(updateRequired()||!await isNew(library))return;
 if(target){unsure=true;void quickLook(target).catch(report);}else await showWelcome();
}
/** The first sync fetches and sends everything, also what is in the Trash. The list of files says much sooner that
 * nothing else is there. */
async function quickLook({provider,accountId}){
 if(!accountId||typeof cloud.mayHoldNotebooks!=='function')return;const gone=(await library.list({includeDeleted:true,includeTrashed:true})).filter(d=>d.trashed||d.deleted).map(d=>d.id);
 if(await cloud.mayHoldNotebooks(provider,{accountId,gone}).catch(()=>true))return;
 if(unsure&&!hello?.open&&!current&&!busy&&!updateRequired()&&await isNew(library)){unsure=false;early=true;await showWelcome();}
}
/** After every sync that worked. The first one says whether this account is new. */
async function afterFirstSync(){
 for(const tell of sawFirstSync.splice(0))tell();
 // Welcomed by the list alone, and now a notebook arrived all the same: then this is no new start.
 if(early){early=false;if(hello?.open&&!choosing&&(await library.list()).length){hello.close();const first=docs.find(d=>!d.lockMasked);if(first&&!current)await openDoc(first.id,{initial:true});}}
 if(!unsure||globalThis.notebooksQuiet)return;if(busy){setTimeout(()=>void afterFirstSync().catch(report),400);return;}unsure=false;
 if(!hello?.open&&!current&&!busy&&!updateRequired()&&await isNew(library))await showWelcome();
}
async function showWelcome(){
 if(hello?.open)return;const connected=Boolean(await activeStorage().catch(()=>null)),choices=connected?{}:await signInChoices().catch(()=>({}));
 const settle=async persona=>{tour.finish();await welcomed(library,persona);};
 hello=openWelcome({report,
  choose:async persona=>{choosing=true;try{
   const target=await activeStorage().catch(()=>null),made=await makeStarters(library,persona,{...starterDevice(),download:await speechDownload()},{settled:Boolean(target)});await settle(persona);
   if(target)await adoptLocalWork().catch(()=>{});await refreshLibrary();const first=made?.docs[0]||docs[0];if(first&&!current)await openDoc(first.id);
   drawer.open=true;if(!wideEnough.matches)drawer.over=true;showDrawer();if(made?.folders.length&&android&&!$('library').classList.contains('folders-open'))$('folderPicker').click();scheduleSync(true);if(made)toast('Your notebooks are ready.');
  }finally{choosing=false;}},
  signIn:choices.google||choices.microsoft?async say=>{
   const synced=new Promise(ok=>sawFirstSync.push(()=>ok(true)));await connectStorage(choices.google?'google':'microsoft');
   const target=await activeStorage();if(!target)return 'stayed';say('Looking for your notebooks…');
   if(target.accountId&&!await cloud.mayHoldNotebooks?.(target.provider,{accountId:target.accountId}).catch(()=>true)&&typeof cloud.mayHoldNotebooks==='function'&&await isNew(library))return 'empty';
   if(!await Promise.race([synced,new Promise(r=>setTimeout(()=>r(false),45000))]))throw Error('Signed in. Your notebooks are still on their way.');
   if(await isNew(library))return 'empty';await settle(null);await refreshLibrary();const first=docs.find(d=>!d.lockMasked);if(first&&!current)await openDoc(first.id,{initial:true});
   drawer.open=true;if(!wideEnough.matches)drawer.over=true;showDrawer();return 'found';
  }:null});
}
const mobileTour=()=>[
 {title:'Write anywhere',text:'Tap to type'+(drawAvailable?', or write with your pen':'')+'. Hold blank paper to insert something there.',tab:'insert',targets:['[data-show=insert]']},
 {title:'Record a meeting',text:'Insert, Meeting, Record. The transcript and summary appear on the page.',targets:['#phoneAdd','#addMeeting','[data-show=insert]']},
 {title:'Your library',text:'Folders, notebooks and PDFs. Google Drive and Export all are under Accounts.',drawer:true,targets:['#accountsMenu','.columns']}
];
const tour=createTour({steps:android?mobileTour:TOUR,
 showTab:name=>{if(android)bar.classList.remove('tools-folded');showTab(name);},
 showDrawer:(open,account)=>{if(!wideEnough.matches){drawer.over=open;showDrawer();}else if(open&&!drawer.open)slideDrawer(()=>{drawer.open=true;});accountView?.[account?'open':'close']({focus:false});},ended:()=>accountView?.close({focus:false})});
$('tourOpen').onclick=()=>{if(android&&$('library').classList.contains('in-accounts'))$('accountsMenu').click();closeDrawer();tour.start(accountView?.button||$('tourOpen'));};
// Shown once by itself to whoever used the app before it had a welcome, when there is a notebook to point at.
const firstTour=()=>{if(!embedded&&!tour.open&&!tour.seen()&&current&&usedBeforeWelcome()&&!document.querySelector('dialog[open]'))tour.start(null,{quiet:true});};
$('privacyOpen').onclick=()=>modal('Privacy & storage',el('p','Notebooks stores your documents and ink locally for offline use. When you connect a storage provider, copies and annotation operations are synced to a private app location in your own account. Imported originals are never edited. Cloud providers handle account authorization and their own privacy terms.'),el('p','Disconnecting stops future access. Export your work before removing local copies. Public PDF addresses are fetched directly from their source. No notebook content is sent to a Notebooks server. Optional Society of Mind account and membership use a separate identity service. Delete your account from Account settings; private provider files remain yours.'),el('p','Scanning requires explicit capture and Save. Notebook locks require device authentication, but do not encrypt external provider files.'),el('p','Meeting recording requires your explicit start and required participant consent. Installed apps may keep recording in the background while the operating system permits it; browsers may suspend capture. Audio stays on your device until you connect Google Drive or another storage account. From then on, new and imported meeting recordings are copied to your own storage automatically, along with your notebooks. Optional speech recognition and summary run on-device; only fixed public model files are downloaded. No automatic personal AI upload. You may delete recording audio while keeping your transcript and notes.'),el('a','Full Notebooks privacy notice',{href:'https://learn.societyofmind.co/privacy/#notebooks',target:'_blank',rel:'noopener'}),actions(button('Done',close,'primary')));
async function reconcileDriveView(){
 const doc=current;if(!doc)return true;
 try{const updated=await library.get(doc.id);if(!updated||updated.deleted||updated.trashed){if(current?.id===doc.id){await clearCourseView();toast('This notebook was deleted on another device.');hostSend({type:'som-notebooks:error',message:'This notebook was deleted on another device.'});}return false;}
  if(isCoursePdf(updated))await privatePdfs.assertAccess(updated,null,currentPrivatePdf);else if(updated.course)await courses.assertAccess(updated);else if(embedded)await courses.assertDriveNotebook(updated);else await reliability.authority(updated);if(!await notebookLock.canRead(doc.id)){if(current?.id===doc.id)await clearCourseView();return false;}return true;
 }catch{if(current?.id===doc.id){await clearCourseView();const message=isCoursePdf(doc)?'Course PDF removed or unavailable. Your private annotations have not been deleted.':'Reconnect the notebook’s original private Drive account.';toast(message);hostSend({type:'som-notebooks:error',message});}return false;}
}
function viewRefreshBlocked(){return Boolean(!current||pendingOpen||!pencilReady||stray||spacing||objectEditor.editing||drawing||activePointer!==null||objectEditor.drag||pinch||inputFinishing);}
function replayDeferredView(){continuous.replay();if(resizePending&&pencilReady&&!pendingOpen)schedulePageResize();if(syncViewPending&&!syncViewRefreshing&&!viewRefreshBlocked())void safe(refreshCurrentFromSync)();}
async function refreshCurrentFromSync({asset=false}={}){
 syncViewEpoch++;if(!current){syncViewPending=false;syncAssetRefreshKeys.clear();return;}
 if(asset&&currentPage())syncAssetRefreshKeys.add(viewKey(current.id,currentPage().id));
 if(syncViewRefreshing||viewRefreshBlocked()){syncViewPending=true;if(objectEditor.editing)await refreshPanelsBesideText();return;}
 syncViewRefreshing=true;syncViewPending=false;
 try{
  const id=current.id,page=currentPage()?.id,version=renderVersion,previous=current;
  const owns=()=>current===previous&&current?.id===id&&currentPage()?.id===page&&renderVersion===version&&!viewRefreshBlocked();
  const defer=()=>{if(current?.id===id)syncViewPending=true;};
  const updated=await library.get(id);
  if(!owns()){defer();return;}
  if(!updated||updated.deleted||updated.trashed||!await notebookLock.canRead(id)){await clearCourseView();await refreshLibrary();return;}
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
  else{updateHead();void safe(ensureSectionPanel)();continuous.prepare(current,pageIndex,pdf,zoom);}
 }finally{syncViewRefreshing=false;if(syncViewPending&&!viewRefreshBlocked())queueMicrotask(replayDeferredView);}
}
const syncStop=()=>updateRequired()?'Update required':syncQueueUI.paused||agreeing?'Sync paused':navigator.onLine?null:'Offline';
const syncSchedule=new SyncSchedule({stop:syncStop,busy:()=>Boolean(drawing||objectEditor.drag||pinch),linked:()=>Boolean(current?.provider),tell:toast,sync:syncAllStorage,show:(label,reason)=>{const node=$('networkState');node.textContent=label;accountView?.sync([FAILED,SIGN_IN].includes(label)?label:'');node.title=label===WAITING_PDF?reason:label==='Sync paused'?'New automatic uploads are paused. Local work is saved. Retry after the disconnect finishes.':label===FAILED?'Local work is saved. '+reason.replace(/[.\s]*$/,'.')+' Select to try again.':label===SIGN_IN?'Local work is saved. Select to sign in again.':label==='Offline'?'Local work is saved. Select to retry storage sync.':'Storage synchronization status';}});
$('networkState').onclick=safe(async()=>{if(!navigator.onLine){toast('Offline. Work remains saved locally.');return;}if(!syncQueueUI.retry()){toast('Disconnect in progress. New sync requests are paused.');return;}if(syncSchedule.label===SIGN_IN){await signInToSync();return;}cloud.lookAfresh?.('google');syncSchedule.ask({now:true,asked:true});});
async function signInToSync(){
 if(embedded){await cloudDialog();return;}
 const c=(await cloud.listConnections()).find(c=>['google','microsoft'].includes(c.provider));if(!c){await renderStorage();accountView?.open();$('storagePanel').querySelector('button')?.focus();return;}
 try{await storageActionUI.run('Connecting '+providerName(c.provider),()=>cloud.connect(c.provider,'selected',{}));}finally{scheduleSync(true);void safe(renderStorage)();}
}
// Local writes already rendered when they committed, so a sync that only sent things needs no new
// view. A fault while showing what came in is reported, but it is not a failed sync.
async function afterSync(error,work){try{if(error){await reconcileDriveView();await refreshLibrary();if(current)await refreshCurrentFromSync();}else await work();}catch(e){report(e);}}
const driveNews=new DriveNews({ask:accountId=>cloud.anyNews('google',{accountId})});
let folderToWatch=false;
/** The Google account notebooks go to, when it can be asked what is new. */
const newsAccount=async()=>typeof cloud.anyNews==='function'&&!folderToWatch?(await cloud.listConnections()).find(c=>c.provider==='google')?.accountId||null:null;
/** Another device wrote with a date far ahead. Said once: which date, so that the device can be found. */
let wrongDateSaid=0;
function tellWrongDate(at){if(!at||at===wrongDateSaid)return;wrongDateSaid=at;toast('One of your devices has the wrong date ('+dateWords(at)+'). Its changes wait in Drive. Everything else is synced.');}
async function syncAllStorage(){
 // A sync someone else started may have read this device before the latest change.
 while(sync.running.size)await Promise.allSettled([...sync.running.values()]);
 driveNews.look();let results,folders;try{({results,folders}=await syncQueueUI.track(async()=>{await adoptLocalWork();if(agreeing)return {results:[],folders:{}};return {results:await sync.syncAll(),folders:await folderUI.syncCatalog()};}));}catch(error){await afterSync(error);return {error};}
 const bad=results.find(r=>r.status==='rejected'),error=bad?Object.assign(Error(bad.error),{status:bad.code}):folders.error||null;
 // A folder on this device has nobody to ask, so with one of those a look stays a whole one.
 folderToWatch=results.some(r=>r.provider!=='google');if(results.some(r=>r.result?.downloaded)){driveNews.came();tellTabs();}
 await afterSync(null,async()=>{
  const access=await reconcileDriveView();
  // Incoming changes in other documents or pages must not suspend the user's active page.
  if(!access||error||folders.changed||results.some(r=>r.result?.downloaded||r.result?.uploaded||r.result?.courseCatalogChanged||r.result?.coursePdfIssues))await refreshLibrary();
  const impacts=results.map(r=>syncViewImpact(r.result));if(current&&(error||impacts.some(x=>x.refresh)))await refreshCurrentFromSync({asset:impacts.some(x=>x.asset)});
 });
 if(!error)tellWrongDate(Math.max(folders.late||0,...results.map(r=>r.result?.late||0)));
 if(!error&&results.length)await afterFirstSync().catch(report);
 if(!error&&results.length)void recordingsBeside();
 if(!results.length&&!folders.changed&&!error)return ['google','microsoft'].includes(current?.provider)?{error:Error('Connect your cloud account first')}:current?.provider?{error:Error('The folder this notebook is saved in is not connected.')}:{local:true};
 return {error,pendingPdfs:results.reduce((n,r)=>n+(r.result?.pendingPdfs||0),0)};
}
async function runSync(provider,expectedAccountId=null){
 const stop=syncStop();if(stop){syncSchedule.say(stop);return false;}syncSchedule.say(SYNCING);
 const {error}=await syncSchedule.run(async()=>{let result;try{result=await syncQueueUI.track(async()=>{const result=await sync.sync(provider,expectedAccountId),folders=await folderUI.syncCatalog(provider,expectedAccountId);if(folders.error)throw folders.error;return result;});}catch(error){await afterSync(error);return {error};}
  await afterSync(null,async()=>{await reconcileDriveView();await refreshLibrary();const impact=syncViewImpact(result);if(impact.refresh)await refreshCurrentFromSync(impact);});if(provider==='google')void recordingsBeside();return {pendingPdfs:result?.pendingPdfs};});
 if(error)throw error;return true;
}
function scheduleSync(immediate=false){syncSchedule.ask({now:immediate});tellTabs();}
// Two tabs of the web app share what is saved in this browser. Each says when it changed something,
// and the other reads it again once it is looked at, and once it has opened: two readings at a start would undo each other.
const tabs=globalThis.somWeb&&globalThis.BroadcastChannel?{line:new BroadcastChannel('som-notebooks:'+globalThis.somWeb.account),timer:0,news:false,hearing:false,later:false}:null;
function tellTabs(){if(!tabs)return;if(tabs.hearing){tabs.later=true;return;}tabs.timer||=setTimeout(()=>{tabs.timer=0;tabs.line.postMessage('changed');},300);}
async function hearTabs(){
 if(!tabs?.news||tabs.hearing||openingLast||document.visibilityState!=='visible')return;tabs.hearing=true;
 try{while(tabs.news){tabs.news=false;await refreshLibrary();if(current)await refreshCurrentFromSync();}}finally{tabs.hearing=false;if(tabs.later){tabs.later=false;tellTabs();}}
}
if(tabs){tabs.line.onmessage=()=>{tabs.news=true;void hearTabs().catch(report);};document.addEventListener('visibilitychange',()=>void hearTabs().catch(report));}
/** Nothing changed here; see whether another device has something new. */
async function lookForChanges(ticking=false){
 // Trouble, or nothing synced yet: the whole look, which also says what is wrong.
 if(syncSchedule.label===SYNCED&&!syncStop()&&!syncSchedule.running&&!await driveNews.due(await newsAccount().catch(()=>null),{ticking}))return;
 if(ticking&&syncSchedule.label!==SYNCED&&Date.now()-driveNews.looked<APART)return;
 syncSchedule.ask({now:true,quiet:true});
}
window.addEventListener('online',()=>{scheduleSync(true);membershipForeground();});window.addEventListener('offline',()=>{syncSchedule.halt('Offline');});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){void lookForChanges();membershipForeground();}else{syncSchedule.hurry();notebookLock.background();}});window.addEventListener('blur',()=>syncSchedule.hurry());window.addEventListener('pagehide',()=>syncSchedule.hurry());
// On its way to the tab's cross, perhaps. A pen leaves the screen after every stroke, so only a mouse counts.
document.documentElement.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')syncSchedule.hurry();});
for(const name of ['pointerdown','pointermove','keydown','wheel'])window.addEventListener(name,()=>{if(driveNews.touch())void lookForChanges();},{capture:true,passive:true});
setInterval(()=>{if(current?.locked)void notebookLock.canRead(current.id);},15000);setInterval(()=>{if(document.visibilityState==='visible'&&!drawing&&!objectEditor.drag)void lookForChanges(true);},OFTEN);
async function clearCourseView(){clearSheetSelection();stopPlacing();noteJumps.hide();phoneEditor?.close();findBar?.close();stopSectionPanel();contentsSignature='';invalidateMeeting('privacy-clear',current?.id||null);searchUI?.close();clearSearchHighlight();disposeThumbnails();reliability.stop();pendingOpen?.controller?.abort();pdfDialogOperation?.abort();preparedPdfExport=null;continuous.clear();continuous.setEnabled(false);exitWritingWindow(false);renderedRawInk=null;syncAssetRefreshKeys.clear();pendingOpen=null;resizePending=false;readyGeometry=null;syncViewPending=false;syncViewEpoch++;clearTimeout(resizing);stopReading();pencilAdapter?.cancel();setPageReady(false);++libraryGeneration;++renderVersion;renderTask?.cancel();drawing=null;selectedInk=[];inkMove=null;current=null;currentPrivatePdf=null;editorWriteSession=null;if(embedded)hostWritable=false;const oldPdf=pdf;pdf=null;if(oldPdf)void oldPdf.destroy().catch(()=>{});strokes=[];objectEditor.version++;objectEditor.objects=[];objectEditor.docId=null;objectEditor.pageId=null;objectEditor.drag=null;objectEditor.clearSelection();objectEditor.cancelRecording();objectEditor.closePlayer();if(objectEditor.dialog.open)objectEditor.dialog.close();for(const image of objectEditor.images.values())image.close?.();objectEditor.images.clear();activePointer=null;touches.clear();pinch=null;panStart=null;for(const c of [paper,$('objectCanvas'),base,canvas])c.width=c.width;
 $('editor').hidden=true;$('welcome').hidden=false;docName.value='';$('docSub').textContent='';$('courseContext').replaceChildren();$('courseContext').hidden=true;if(!agreeing)close();}
let routeGeneration=0,routeQueue=Promise.resolve();
async function openCourseContext(context,readOnly=false){
 const generation=++routeGeneration;
 routeQueue=routeQueue.catch(()=>{}).then(async()=>{
  if(generation!==routeGeneration)return;
  try{if(drawing||objectEditor.drag||objectEditor.dialog.open||$('dialog').open){throw Error('Finish the current stroke or note edit before switching lessons.');}readOnly=readOnly||updateRequired();hostWritable=!readOnly;const result=await courses.open(context,{readOnly});if(generation!==routeGeneration)return;
   const target=result.document.pages.findIndex(p=>p.id===result.pageId);pageIndex=target;zoom=1;const opened=await openDoc(result.document.id,{keepPage:true,onUnlocked:()=>openCourseContext(context,readOnly)});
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
   if(embedded)hostWritable=!readOnly;const result=await privatePdfs.open(context,{materialize:false});if(generation!==routeGeneration)return;
   const opened=await openDoc(result.document.id,{privatePdf:result,onUnlocked:()=>openPrivatePdf(context,readOnly)});if(generation!==routeGeneration||!opened)return;
   hostSend({type:'som-notebooks:pdf-opened',requestId,courseHash:result.course.courseHash,assetId:result.asset.id,docId:result.document.id,page:pageIndex+1});scheduleSync(true);
  }catch(error){if(generation===routeGeneration){report(error);hostSend({type:'som-notebooks:error',requestId,message:error.message});}}
 });return routeQueue;
}
if(embedded){
 document.body.classList.add('embedded-notebooks');$('membershipOpen').hidden=true;$('newNotebook').hidden=false;$('importPdf').hidden=true;$('scanDocument').hidden=true;$('linkForm').hidden=true;$('importNotes').hidden=$('importObsidian').hidden=$('exportAll').hidden=$('tourOpen').hidden=true;$('updatesOpen').hidden=true;$('accountOpen').hidden=true;$('welcomeCreate').textContent='New Drive notebook';$('welcomeCreate').onclick=safe(newNotebook);
 window.addEventListener('message',event=>{if(event.origin!==location.origin||event.source!==window.parent||!event.data||typeof event.data!=='object')return;
 if(event.data.type==='som-notebooks:open')openCourseContext(event.data.context,event.data.readOnly===true);
 else if(event.data.type==='som-notebooks:open-pdf')openPrivatePdf(event.data.context,event.data.readOnly===true);
 else if(event.data.type==='som-notebooks:quick-note'&&typeof event.data.requestId==='string'&&/^[-\w]{1,90}$/.test(event.data.requestId)){hostWritable=event.data.readOnly===false;void safe(()=>quickNote(event.data.requestId))();}
 else if(event.data.type==='som-notebooks:reference'){const doc=current,page=currentPage(),context=event.data.context,generation=routeGeneration;void(async()=>{try{if(!canEditWorkspace())throw Error('This document is open in read-only mode.');if(!doc||!page||!await notebookLock.canRead(doc.id))throw Error('Open a notebook page before adding a source.');const updated=await courses.addReference(doc.id,page.id,context,{explicit:true});if(generation!==routeGeneration)return;if(current?.id===doc.id){current=updated;updateHead();}scheduleSync();hostSend({type:'som-notebooks:referenced',docId:doc.id,pageId:page.id});}catch(e){if(generation===routeGeneration){report(e);hostSend({type:'som-notebooks:error',message:e.message});}}})();}
 else if(event.data.type==='som-notebooks:clear'){cancelMeetingTemplate();invalidateMeeting('account-change');folderUI.clear();searchUI?.close({purge:true});++routeGeneration;notebookLock.relock();docs=[];privateCourses=[];renderLibrary();clearCourseView().catch(report);}
 });
 window.parent.addEventListener('learn-release-required',applyReleaseReadOnly);await refreshLibrary();hostSend({type:'som-notebooks:ready'});
}else{
 $('membershipOpen')?.addEventListener('click',openMembership);
 window.addEventListener('som-account-change',async()=>{cancelMeetingTemplate();invalidateMeeting('account-change');folderUI.clear();membershipIdentity=null;searchUI?.close({purge:true});notebookLock.relock();await membershipForeground();void scanMeetingProcessing();if(current&&!drawing&&!objectEditor.drag){updateHead();updateReadOnly();}});
 if(membership.requiresVerification())await refreshMembershipIdentity();void membershipForeground();
 await refreshLibrary();if(docs.length){const last=await library.cacheState('resume:library');const auto=docs.find(d=>d.id===last&&!d.lockMasked)||docs.find(d=>!d.lockMasked);if(auto)await openDoc(auto.id,{initial:true}).catch(report);}openingLast=false;void hearTabs().catch(report);showDrawer();if(!await termsLeftOpen())await firstStart().catch(report);if(!embedded){watchStanding();void countInstall();}void aiReady.then(a=>a?.begin()).catch(()=>{});installSpeechChipTrial({busy:()=>Boolean(busy||drawing||window.notebooksMeetingProcessing?.active?.()||activeCapture()&&!activeCapture().capture.closed)});scheduleSync();void scanMeetingProcessing();}
await installIncomingShares({native,dialog:$('dialog'),modal,close,report,getCurrent:()=>current,...(window.Capacitor?.getPlatform?.()==='ios'?{textAction:'Add to page',textNote:()=>'Goes on the open page of '+current.title+'.',onText:async link=>{if(!canEditWorkspace()){blockedEdit();return;}const title=current.title;if(link.url)await study.keep(link);await objectEditor.placeShared(link);toast('Added to '+title+'.');}}:{onText:study.showAdd}),onPdf:async r=>importBytes(r.name,await readTransfer(native,r)),onImage:async r=>{if(!canEditWorkspace())throw Error('Membership is required for new image edits.');const file=new File([await readTransfer(native,r,20*1024*1024)],r.name,{type:r.mimeType});selectTool('objects');await objectEditor.insertImage(file);}});

if(!embedded&&window.parent===window&&typeof window.notebooksDevice?.takeQuickNote==='function'){window.addEventListener('quickNoteRequested',()=>void consumeQuickNote());void consumeQuickNote();}

function releaseWorkDrained(){return !drawing&&activePointer===null&&!inputFinishing&&!objectEditor.drag&&!objectEditor.recording&&!busy&&!pendingOpen&&!syncQueueUI.active.size&&!storageActionUI.pending&&!(activeCapture()&&!activeCapture().capture.closed)&&!window.notebooksMeetingProcessing?.active?.()&&!captureJournalBusy();}
window.notebooksCanReload=()=>releaseWorkDrained()&&!objectEditor.editing&&!objectEditor.saving&&!spacing&&!draggingBlock&&!document.querySelector('dialog[open]')&&!document.activeElement?.matches?.('input,textarea,[contenteditable]')&&!openingLast;
window.notebooksBusy=()=>Boolean(activeCapture()&&!activeCapture().capture.closed||window.notebooksMeetingProcessing?.active?.()||captureJournalBusy()||objectEditor.recording);
function applyReleaseReadOnly(){
 if(!updateRequired())return;
 syncSchedule.halt('Update required');
 for(const id of ['newNotebook','welcomeCreate','importPdf','importObsidian','importNotes','scanDocument','foldersOpen','trashOpen','addMeeting'])if($(id))$(id).disabled=true;
 // Existing stroke/voice recording commits retain their captured authority.
 if(!drawing&&activePointer===null&&!inputFinishing&&!objectEditor.drag&&!objectEditor.recording){updateReadOnly();renderSectionControls();}
}
if(!embedded){mountReleasePolicyBanner({gate:releasePolicy,container:document.body,onRequired:applyReleaseReadOnly,update:async()=>{
 if(!releaseWorkDrained())return {message:'Finish the current recording, save or export first. Nothing will be reloaded.'};
 if(window.Capacitor?.isNativePlatform?.()){await updatesUI.open();return;}
 const registration=await navigator.serviceWorker?.getRegistration();
 const result=await prepareWebRelease({registration,drained:releaseWorkDrained,confirmReload:()=>window.confirm('Reload after confirming your local work is saved?')});
 if(!result.ready)return {message:result.reason==='waiting-close-other-app-windows'?'Close the other Notebooks app windows and reopen after saving.':'Update not opened. Your existing work remains available.'};
}});await releasePolicy.start();}
