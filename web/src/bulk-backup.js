import {BulkZipWriter,planBackupPaths,estimateBulkBackup,MAX_BULK_ZIP,MAX_BUFFERED_ZIP,MIB} from './bulk-zip.js';
import {createEditableArchive} from './editable-archive.js';
import {inkDocumentId} from './sync.js';
import {archiveSections} from './section-model.js';
import {validatePdf,sha256,bytesBase64} from './library.js';
import {exportAnnotated} from './reader.js';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const abort=signal=>{if(signal?.aborted)throw new DOMException('Cancelled','AbortError');};
export const bulkSizeText=n=>n>=1024*MIB?(n/1024/MIB).toFixed(2)+' GiB':Math.ceil(n/MIB)+' MiB';
export function nativeBulkAvailable(native){return ['beginBulkExport','appendBulkExport','finishBulkExport','presentBulkExport','abortBulkExport'].every(k=>typeof native?.[k]==='function');}
export function modeForBulk(native){
 if(nativeBulkAvailable(native))return 'native';
 if(native)return 'unsupported-native';
 return typeof globalThis.showSaveFilePicker==='function'?'stream':'buffer';
}
export function bulkPreflight(items){
 const docs=items.map(item=>({...item.doc,sections:item.doc.type==='notebook'?archiveSections(item.doc):[]}));
 return {estimate:estimateBulkBackup(docs),paths:planBackupPaths(items.map(({doc,folderKey,folderName})=>({id:doc.id,type:doc.type,title:doc.title,folderKey,folderName})))};
}
export async function openBulkSink({mode,native,name,authorize,estimate}){
 if(mode==='unsupported-native')throw Error('Update this native app to use the new large private ZIP save bridge. Use the web app on a supported desktop for now.');
 if(mode==='stream'){
  // Invoke from the explicit Save click, before asynchronous content work.
  const handle=await globalThis.showSaveFilePicker({suggestedName:name,types:[{description:'Notebook backup ZIP',accept:{'application/zip':['.zip']}}]});
  await authorize();const writable=await handle.createWritable();try{await authorize();}catch(e){await writable.abort().catch(()=>{});throw e;}
  return {limit:MAX_BULK_ZIP,write:bytes=>writable.write(bytes),commit:async()=>{await authorize();await writable.close();return {saved:true};},abort:()=>writable.abort().catch(()=>{})};
 }
 if(mode==='native'){
  await authorize();const r=await native.beginBulkExport({name,maxBytes:MAX_BULK_ZIP});const token=r?.token;check(typeof token==='string'&&token.length>0,'Native ZIP staging unavailable');
  let offset=0,done=false;
  try{await authorize();if(Number.isSafeInteger(r.freeBytes)&&r.freeBytes<Math.min(estimate.freeSpace,2*MAX_BULK_ZIP))throw Error('Not enough free staging space for the conservative backup reserve. Free space or use a different device.');}
  catch(error){await native.abortBulkExport({token}).catch(()=>{});throw error;}
  return {limit:MAX_BULK_ZIP,write:async bytes=>{await authorize();await native.appendBulkExport({token,offset,base64:bytesBase64(bytes)});offset+=bytes.length;},commit:async result=>{
   await authorize();check(offset===result.size,'Native backup size mismatch');await native.finishBulkExport({token,size:result.size,sha256:result.sha256});await authorize();const value=await native.presentBulkExport({token});done=true;return value;
  },abort:async()=>{if(!done)await native.abortBulkExport({token}).catch(()=>{});}};
 }
 if(mode!=='buffer')throw Error('ZIP save unavailable');
 const chunks=[];let size=0;
 return {limit:MAX_BUFFERED_ZIP,write:async bytes=>{size+=bytes.length;check(size<=MAX_BUFFERED_ZIP,'This browser supports up to 200 MiB per buffered backup. Use a desktop browser with streamed Save.');chunks.push(bytes);},commit:async result=>{
  await authorize();check(size===result.size,'Backup size mismatch');const blob=new Blob(chunks,{type:'application/zip'});chunks.length=0;
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.rel='noopener';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);return {downloadStarted:true};
 },abort:async()=>{chunks.length=0;}};
}
function pageIds(doc){return [...(doc.pages||[]),...(doc.trashPages||[])].map(p=>p.id);}
async function revision({library,ink},doc,guard){await guard();const events=JSON.stringify(await library.events(doc.id)),pages=[];for(const id of pageIds(doc)){await guard();pages.push([id,await ink.operationIds(inkDocumentId(doc),id)]);}await guard();return JSON.stringify([events,pages]);}
/** Export exclusively the preflight scope; every failure aborts the whole ZIP. */
export async function writeBulkBackup({items,preflight,library,ink,ensurePdf,ensureAsset,sink,signal,authorizeAll,authorizeDoc,onProgress=()=>{},render=exportAnnotated,archive=createEditableArchive}){
 const map=new Map(items.map(i=>[i.doc.id,i])),documents=[],revisions=new Map();
 let activeGuard=authorizeAll,committed=false;
 const guard=async()=>{abort(signal);await activeGuard();abort(signal);};
 const zip=new BulkZipWriter(sink,{authorize:guard,signal,maxBytes:sink.limit});
 try{
  await authorizeAll();
  for(const [n,path] of preflight.paths.entries()){
   const item=map.get(path.id);check(item,'Backup plan changed');activeGuard=async()=>{await authorizeAll({quick:true});await authorizeDoc(item);};
   await guard();const doc=await library.get(path.id);check(doc&&!doc.deleted&&!doc.trashed&&doc.type===path.type&&doc.title===path.title,'Notebook changed. Reopen the backup.');
   const version=await revision({library,ink},doc,guard),entries=[];revisions.set(doc.id,version);
   onProgress({index:n+1,total:items.length,title:doc.title,stage:'Preparing editable copy'});
   let original=null;
   if(doc.type==='pdf'){
    original=validatePdf(await ensurePdf(doc.id,{signal}));await guard();check(original.length===doc.size&&await sha256(original)===doc.contentHash,'Original PDF integrity failed');await guard();
   }
   const asset=async(id,o)=>{await guard();const bytes=await ensureAsset(id,o);await guard();return bytes;};
   const editable=await archive(doc,{library,ink,ensurePdf:async()=>original,ensureAsset:asset,signal,authorize:guard,includeMeetingAudio:true,onProgress:(page,count)=>onProgress({index:n+1,total:items.length,title:doc.title,stage:'Editable pages '+page+'/'+count})});
   await guard();check(editable.size<=200*MIB,'Editable archive exceeds 200 MiB per document');entries.push({kind:'editable',...await zip.add(path.path+'.somnb',editable)});
   if(original)entries.push({kind:'original',...await zip.add(path.path+' - original.pdf',original)});
   onProgress({index:n+1,total:items.length,title:doc.title,stage:'Preparing readable PDF'});
   const output=await render(doc,original,ink,(page,count)=>onProgress({index:n+1,total:items.length,title:doc.title,stage:'Readable PDF '+page+'/'+count}),(document,o)=>asset(document.id,o),{selection:null,mode:'flattened',signal,authorize:guard});
   await guard();check(output?.byteLength>0&&output.byteLength<=200*MIB,'Readable PDF exceeds 200 MiB per document. No incomplete backup saved.');
   entries.push({kind:'readable',...await zip.add(path.path+' - annotated.pdf',output)});
   await guard();check(version===await revision({library,ink},doc,guard),'Notebook changed while exporting. Reopen the backup.');
   documents.push({title:doc.title,type:doc.type,folder:path.folder,entries});
  }
  activeGuard=authorizeAll;await authorizeAll();
  for(const item of items){await authorizeDoc(item);const live=await library.get(item.doc.id);check(live&&!live.deleted&&!live.trashed&&revisions.get(live.id)===await revision({library,ink},live,async()=>{await authorizeAll({quick:true});await authorizeDoc(item);abort(signal);}), 'Library changed during export. Reopen the backup.');}
  const manifest={format:'som-notebooks-library-backup',version:1,includes:'active-library',documents};const raw=JSON.stringify(manifest,null,2);check(new TextEncoder().encode(raw).length<=MIB,'Backup manifest exceeds safe size');
  await zip.add('manifest.json',raw);
  const result=await zip.finish();await authorizeAll();abort(signal);const saved=await sink.commit(result);committed=true;return {...result,...saved};
 }finally{if(!committed)await sink.abort();}
}
