import {hasMeetingAudio,createEditableArchive,importEditableArchive,recoverInterruptedArchives} from './editable-archive.js';
import {shareOutput,exportResultMessage} from './share-output.js';
import {MAX_ARCHIVE_BYTES} from './stored-zip.js';
export function createReliabilityUI({restored,hiddenDoc=()=>false,shutInTrash=()=>null,openInTrash=async()=>false,library,ink,sync,cloud,embedded,modal,close,el,button,actions,input,toast,refreshLibrary,clearCurrent,openDoc,getCurrent,scheduleSync,refreshCurrent,canRead=async()=>true,unlock=null,assertDocAccess=async()=>{}}){
 let task=null;void recoverInterruptedArchives({library,ink}).catch(()=>{});
 // Snapshot scope, then recheck after every async phase and before exposing data.
 async function authority(doc){
  await assertDocAccess(doc);const binding=await sync.bindingFor(doc.id);
  if(!binding){if(embedded||doc.provider)throw Error('Connect the original private storage account.');return {local:true};}
  if(binding.provider==='native'){if(embedded)throw Error('Private Files documents are not available here.');return binding;}
  const connected=(await cloud.listConnections()).find(c=>c.provider===binding.provider&&c.accountId===binding.accountId);
  if(!connected)throw Error('Connect the original private storage account.');
  if(embedded&&binding.provider!=='google')throw Error('Notebook belongs to a different storage account.');
  return binding;
 }
 async function guard(doc){const initial=JSON.stringify(await authority(doc));return async()=>{if(initial!==JSON.stringify(await authority(doc)))throw Error('Storage account changed. Reopen this action.');const live=await library.get(doc.id);if(!live||live.deleted)throw Error('Document no longer available.');if(!await canRead(doc.id))throw Error('Unlock this notebook first.');};}
 const stop=()=>{task?.abort();task=null;};
 async function progressTask(title,run,done){stop();const controller=new AbortController();task=controller;const p=el('p','Preparing…',{role:'status'});modal(title,p,actions(button('Cancel',()=>{controller.abort();close();})));try{const value=await run(controller.signal,(i,n)=>{if(task===controller)p.textContent=n?'Processed '+i+' of '+n:'Preparing…';});if(!controller.signal.aborted&&task===controller){close();await done(value);}}finally{if(task===controller)task=null;}}
 async function showTrash(){
  const eligible=[];
  const every=await library.list({includeTrashed:true}),candidates=every.filter(d=>!hiddenDoc(d)),body=el('div');let count=0;
  body.append(el('p','Recover notebooks, notebook pages and source references. Original PDFs and private cloud history are never deleted here. Permanent removal hides the item on all compatible synced devices.',{class:'muted'}));
  for(const doc of candidates){if(!doc.trashed&&!doc.trashPages?.length&&!doc.trashReferences?.length)continue;try{await authority(doc);}catch{continue;}if(!await canRead(doc.id)){count++;const locked=el('div',undefined,{class:'storage-row'});locked.append(el('strong','Locked item in Trash'),el('p','Unlock this notebook to restore or export it.',{class:'muted'}));if(unlock)locked.append(button('Unlock',async()=>{await unlock(doc.id);await showTrash();}));body.append(locked);continue;}
   const row=el('div',undefined,{class:'storage-row'});row.append(el('strong',doc.title));const add=(scope,id,label)=>{count++;
    const observed=doc.trashTokens?.[scope==='document'?scope:scope+':'+id]||[];
    eligible.push({doc,scope,id,observed});
    const line=el('div',undefined,{class:'page-row'});line.append(el('span',label),button('Restore',async()=>{const authorize=await guard(doc);await authorize();await library.restoreTrash(doc.id,scope,id);if(scope==='document')await restored?.(doc.id);await refreshLibrary();if(getCurrent()?.id===doc.id)await refreshCurrent();scheduleSync();await showTrash();}),button('Remove permanently…',async()=>{const authorize=await guard(doc),confirm=input('');modal('Remove permanently',el('p','Type DELETE PERMANENTLY to remove this item from the app. This cannot be undone here. Immutable private storage history is retained; no original source file is erased.'),confirm,actions(button('Cancel',showTrash),button('Remove permanently',async()=>{await authorize();await library.purgeTrash(doc.id,scope,id,confirm.value);await refreshLibrary();scheduleSync();await showTrash();},'danger')));}));row.append(line);};
   if(doc.trashed){add('document',null,'Whole document');row.append(button('Export recovery copy…',()=>showExport(doc)));}
   else {for(const p of doc.trashPages||[])add('page',p.id,'Page '+(doc.pageOrder?.includes(p.id)?doc.pageOrder.indexOf(p.id)+1+' ':'')+'· '+(p.outlineTitle||p.context?.topicTitle||p.template));for(const r of doc.trashReferences||[])add('reference',r.id,'Source · '+r.title);}
   body.append(row);
  }
  // What went with a folder that had a password is not named before the password is typed.
  const shut=new Map();for(const doc of every){const f=shutInTrash(doc);if(!f||shut.has(f.id))continue;try{await authority(doc);}catch{continue;}shut.set(f.id,f);}
  for(const f of shut.values()){
   count++;const row=el('div',undefined,{class:'storage-row'}),field=input(''),note=el('p','Deleted folder with a password.',{class:'muted'});field.type='password';field.autocomplete='off';field.setAttribute('aria-label','Password of '+f.name);
   const open=async()=>{if(!field.value)return;if(await openInTrash(f.id,field.value)){await refreshLibrary();await showTrash();return;}note.textContent='That password is not right.';field.select();};
   field.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();void open().catch(e=>toast(String(e?.message||e)));}});row.append(el('strong',f.name),note,field,button('Unlock',open));body.append(row);
  }
  if(!count)body.append(el('p','Trash is empty for your accessible storage accounts.'));
  if(eligible.length)body.prepend(button('Empty Trash…',()=>{
   const field=input(''),remove=button('Empty Trash',async()=>{
    if(field.value!=='DELETE PERMANENTLY'){field.focus();return;}
    remove.disabled=true;
    try{
     for(const {doc,scope,id,observed} of eligible){
      const authorize=await guard(doc);await authorize();
      await library.purgeTrash(doc.id,scope,id,field.value,observed);
     }
    }finally{scheduleSync();await refreshLibrary();await showTrash();}
   },'danger');
   modal('Empty Trash',el('p',`Type DELETE PERMANENTLY to permanently remove ${eligible.length} visible, unlocked item(s) across synced devices. Locked items, original PDFs and private cloud history are kept. This cannot be undone.`),field,actions(button('Cancel',showTrash),remove));
  },'danger'));
  modal('Trash',body);
 }
 async function moveDocument(doc){const authorize=await guard(doc);await authorize();await library.trashDocument(doc.id);if(getCurrent()?.id===doc.id)await clearCurrent();await refreshLibrary();scheduleSync();toast('Moved to Trash.');}
 async function showExport(doc){
  const authorize=await guard(doc),includeRecordings=el('input',undefined,{type:'checkbox'});includeRecordings.checked=true;
  const prepare=async mode=>progressTask('Preparing editable archive',async(signal,onProgress)=>{
   await authorize();const latest=await library.get(doc.id),blob=await createEditableArchive(latest,{library,ink,ensurePdf:id=>sync.ensurePdf(id),ensureAsset:(id,o)=>sync.ensureAsset(id,o),signal,onProgress,authorize,includeMeetingAudio:includeRecordings.checked});await authorize();
   if(mode==='save')return shareOutput(blob,{name:latest.title+'.somnb',mime:'application/zip',mode,signal,authorize});
   return {blob,name:latest.title+'.somnb'};
  },async result=>{
   if(mode==='save'){toast(exportResultMessage(result));return;}
   const deliver=async choice=>{
    try{await authorize();const output=await shareOutput(result.blob,{name:result.name,mime:'application/zip',mode:choice,authorize});if(output?.unavailable){showReady('Sharing is unavailable here. Choose Save archive.');return;}close();toast(exportResultMessage(output));}
    catch(e){if(choice==='share'&&e?.name==='NotAllowedError'){showReady('Sharing is unavailable here. Choose Save archive.');return;}throw e;}
   };
   const showReady=message=>modal('Archive ready',el('p',message||'Your recovery archive is ready. Select Share to choose an installed email, messaging or files app. Nothing is sent automatically.'),actions(button('Cancel',close),button('Save archive',()=>deliver('save'),'primary'),button('Share archive',()=>deliver('share'))));
   showReady();
  });
  const audioChoice=el('label');audioChoice.append(includeRecordings,el('span',' Include original meeting recordings (larger archive). Turning this off preserves transcripts and summaries but explicitly marks audio omitted.'));audioChoice.hidden=!hasMeetingAudio(doc);
  modal('Export editable notebook',el('p','A .somnb recovery copy includes editable ink, pages, text, media, PDF original, sections, references and recoverable Trash. It does not include storage credentials or sync identity. Save or share only with people you trust.'),audioChoice,actions(button('Cancel',close),button('Save archive',()=>prepare('save'),'primary'),button('Share archive',()=>prepare('share'))));
 }
 async function showImport(file){
  if(embedded)throw Error('Import recovery archives in the standalone Notebooks app.');if(!file||file.size>MAX_ARCHIVE_BYTES)throw Error('Archive exceeds 200 MiB.');
  // The archive is an independent local recovery copy, never a merge into
  // existing document/cloud IDs. User explicitly selects it; no sync binding.
  modal('Restore editable archive',el('p','Verify this .somnb file and restore it as a new local notebook or PDF. Existing documents and storage connections stay unchanged.'),actions(button('Cancel',close),button('Restore local copy',()=>progressTask('Verifying and restoring archive',(signal,onProgress)=>importEditableArchive(file,{library,ink,signal,onProgress}),async doc=>{await refreshLibrary();if(!doc.trashed)await openDoc(doc.id);else await showTrash();toast('Archive restored as an independent local copy.');}),'primary')));
 }
 async function offline(doc){
  const authorize=await guard(doc);await progressTask('Prepare offline copy',async(signal,onProgress)=>{
   const check=async()=>{if(signal.aborted)throw new DOMException('Aborted','AbortError');await authorize();};
   await check();const binding=await sync.bindingFor(doc.id);
   if(binding&&binding.provider!=='native'&&navigator.onLine)await sync.sync(binding.provider);
   await check();const latest=await library.get(doc.id);const media=latest.objects.filter(o=>o.assetHash),total=media.length+(latest.type==='pdf'?1:0);let n=0;
   if(latest.type==='pdf'){await sync.ensurePdf(latest.id);await check();onProgress(++n,total);}
   for(const o of media){await check();await sync.ensureAsset(latest.id,o);onProgress(++n,total);}
   await check();await library.setCacheState('offline-ready:'+doc.id,{time:Date.now(),binding:binding||null});return true;
  },()=>toast('Current copy is available offline. New remote changes may still need internet.'));
 }
 return {showTrash,moveDocument,showExport,showImport,offline,authority,guard,stop};
}
