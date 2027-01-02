import {abortIfNeeded} from './pdf-byte-source.js';
import * as cloud from './cloud.js';
import {encodeOps,decodeOps} from './ink.js';
import {notebookFiles} from './notebook-files.js';
import {reduceFolders,folderPath,folderScope,FAR_AHEAD} from './folder-model.js';
import {driveName as cloudName} from './cloud.js';
import {isCoursePdfId,isCoursePdf,coursePdfRecord,invalidPrivateWorkspace} from './course-pdfs.js';
import {sha256,base64Bytes,bytesBase64,readTransfer,writeTransfer} from './library.js';

const textEncoder=new TextEncoder(),textDecoder=new TextDecoder('utf-8',{fatal:true});
const sameBinding=(x,y)=>x&&y&&x.provider===y.provider&&x.accountId===y.accountId;
const normalized=p=>p==='onedrive'?'microsoft':p==='gdrive'?'google':p;
const docKey=id=>`binding:${id}`;
export const inkDocumentId=doc=>doc.type==='pdf'?`${doc.id}:${doc.contentHash}`:doc.id;
const assetPath=(doc,hash)=>`a/${doc.id}/${hash}`;
const pdfPath=doc=>`p/${doc.id}/${doc.contentHash}.pdf`;
const metadataPath=e=>`m/${e.docId}/${e.id}.json`;
const opPath=(doc,page,hash)=>`i/${doc.id}/${page}/${hash.slice(0,32)}.bin`;
const cleanSegment=s=>typeof s==='string'&&/^[-\w]{1,80}$/.test(s);
const parsePath=path=>String(path).split('/');
const safeEntry=e=>e&&typeof e.path==='string'&&typeof e.hash==='string'&&/^[a-f0-9]{64}$/.test(e.hash);
const nativeBridge=()=>globalThis.Capacitor?.Plugins?.WorkspaceNative;
// Let outstanding requests settle before the scheduler can start another
// round. A rejected Promise.all used to leave the other workers running.
async function parallelEach(items,limit,fn){
 let cursor=0,failure;
 await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{
  while(!failure&&cursor<items.length){
   try{await fn(items[cursor++]);}catch(error){failure??=error;}
  }
 }));
 if(failure)throw failure;
}
function chunkOperations(ops){const chunks=[];let current=[],budget=0;for(const op of ops){const size=1024+(op.stroke?.points?.length||0)*24+(op.targets?.length||0)*100;if(current.length&&(current.length>=64||budget+size>4*1024*1024)){chunks.push(current);current=[];budget=0;}current.push(op);budget+=size;}if(current.length)chunks.push(current);return chunks;}
function safeNativePath(path){if(!path.split('/').every(x=>/^[\w.-]+$/.test(x)&&x!=='.'&&x!=='..'))throw new Error('Invalid private storage path');return path.replaceAll('/','~');}

/** A date as people read it, for the sentence about a device whose date is wrong. */
export const dateWords=at=>new Date(at).toLocaleDateString([],{day:'numeric',month:'long',year:'numeric'});
export class SyncEngine {
 constructor(library,inkStore,{cloudAdapter=cloud,onDiscovery=null,admitSync=()=>true}={}) {this.admitSync=admitSync;this.library=library;this.ink=inkStore;this.cloud=cloudAdapter;this.running=new Map();this.onDiscovery=onDiscovery;this.stops=0;this.stopped=false;}
 /** Logging out: no sync goes on from here, and none begins before go(). What was not sent waits on this device. */
 stop(){this.stops++;this.stopped=true;}
 go(){this.stopped=false;}
 async _connection(provider){provider=normalized(provider);const found=(await this.cloud.listConnections()).find(c=>c.provider===provider);if(!found)throw new Error('Connect this cloud account first');return {provider,accountId:found.accountId};}
 async _nativeBinding(folder,confirmed){if(!confirmed||!folder?.token)throw new Error('Select a dedicated private folder and confirm that it is not shared.');const accountId=await sha256(textEncoder.encode(folder.token)),bridge=nativeBridge();let audioWorkspaceId;if(bridge?.resolveFolderIdentity){const marker=await bridge.resolveFolderIdentity({token:folder.token,create:true});if(marker?.status==='portable'&&/^[a-f0-9]{64}$/.test(marker.workspaceId))audioWorkspaceId=marker.workspaceId;else if(!['legacy','missing'].includes(marker?.status))throw Error('Private folder identity unavailable');}return {provider:'native',accountId,folder:{token:folder.token,name:folder.name||'Private folder'},...(audioWorkspaceId?{audioWorkspaceId}:{})};}
 async bindDoc(id,provider,expectedAccountId=null){if(!this.admitSync())throw Error('Update required before changing storage binding');const binding=await this._connection(provider);if(expectedAccountId&&binding.accountId!==expectedAccountId)throw Error("Storage account changed. Document remains on this device.");return this._bind(id,binding);}
 async bindNativeFolder(id,folder,confirmed=false){if(!this.admitSync())throw Error('Update required before changing storage binding');const binding=await this._nativeBinding(folder,confirmed);return this._bind(id,binding);}
 async _bind(id,binding){const doc=await this.library.get(id);if(!doc||doc.deleted)throw new Error('Document not found');const old=await this.library.cacheState(docKey(id));if(old&&!sameBinding(old,binding))throw new Error('This document belongs to a different storage account. Export a copy instead.');if(old?.audioWorkspaceId&&binding.provider==='native'){if(binding.audioWorkspaceId&&binding.audioWorkspaceId!==old.audioWorkspaceId)throw Error('Private folder identity changed. Keep the original private workspace.');if(!binding.audioWorkspaceId)binding={...binding,audioWorkspaceId:old.audioWorkspaceId};}await this.library.setCacheState(docKey(id),binding);if(doc.provider!==binding.provider)return this.library.update(id,{provider:binding.provider});return doc;}
 async bindingFor(id){const value=await this.library.cacheState(docKey(id));return value?{provider:value.provider,accountId:value.accountId,name:value.folder?.name||null}:null;}
 async _backend(binding){
  const round=this.stops,going=()=>{if(this.stopped||round!==this.stops)throw new DOMException('Stopped by logging out','AbortError');};going();
  if(binding.provider!=='native'){
   const c=this.cloud,provider=binding.provider,options={accountId:binding.accountId,recent:true};
   const check=async()=>{going();const now=await this._connection(provider);going();if(!sameBinding(binding,now))throw new Error('Storage account changed during sync. Nothing further will be uploaded.');};
   return notebookFiles({/* Every sync begins with everything: there it asks what is new, however short ago the last answer was. */list:async prefix=>{await check();return c.listPrivate(provider,prefix,prefix?options:{...options,afresh:true});},read:async (path,entry,transfer={})=>{await check();abortIfNeeded(transfer.signal);return c.readPrivate(provider,path,{...options,entry,...transfer});},upload:async(path,bytes,{latest=false}={})=>{await check();return c.uploadPrivate(provider,path,bytes,{...options,knownAbsent:true,...(c.arrangePrivate?{place:await this._place(binding,path,latest)}:{})});},...(provider==='google'&&c.removePrivate?{remove:async change=>{await check();return c.removePrivate(provider,change,options);}}:{})},{scope:provider+':'+binding.accountId,name:(this.library.name||'notebooks')+'-drive-files'});
  }
  const bridge=nativeBridge();if(!bridge?.listFolder||!bridge?.readFolder||!bridge?.writeFolder)throw new Error('Native cloud folder access is unavailable');
  const token=binding.folder.token;
  let nativeInventory;
  const list=async prefix=>{going();if(!nativeInventory){const result=await bridge.listFolder({token,path:''});nativeInventory=(result.files||[]).filter(f=>!f.isFolder&&typeof f.name==='string').map(f=>{const match=f.name.match(/^somws~(.+)~([a-f0-9]{64})$/);if(!match)return null;const path=match[1].replaceAll('~','/');try{safeNativePath(path);}catch{return null;}return {path,hash:match[2],id:f.path||f.name,size:f.size};}).filter(Boolean);}return nativeInventory.filter(e=>e.path.startsWith(prefix));};
  const read=async(path,entry,transfer={})=>{going();abortIfNeeded(transfer.signal);const matches=entry?[entry]:(await list(path)).filter(e=>e.path===path);if(!matches.length)return null;if(matches.length>1)throw new Error('Conflicting private folder file');const response=bridge.openFolderFile?await bridge.openFolderFile({token,path:matches[0].id}):await bridge.readFolder({token,path:matches[0].id});const bytes=await readTransfer(bridge,response,undefined,transfer);abortIfNeeded(transfer.signal);if(await sha256(bytes)!==matches[0].hash)throw new Error('Private file integrity error');return bytes;};
  const upload=async(path,bytes)=>{going();const hash=await sha256(bytes),matches=(await list(path)).filter(e=>e.path===path);if(matches.length){if(matches.some(x=>x.hash!==hash))throw new Error('Conflicting immutable private file');const old=await read(path);if(await sha256(old)!==hash)throw new Error('Private file integrity error');return matches[0];}const filename=`somws~${safeNativePath(path)}~${hash}`;if(bridge.createTransfer&&bridge.commitFolderFile){const transfer=await writeTransfer(bridge,filename,bytes);try{await bridge.commitFolderFile({token:transfer,folderToken:token,path:filename});}finally{await bridge.releaseTransfer?.({token:transfer}).catch(()=>{});}}else{await bridge.writeFolder({token,path:filename,base64:bytesBase64(bytes)});}const entry={path,hash,id:filename,size:bytes.length};nativeInventory.push(entry);return entry;};
  return {list,read,upload};
 }
 /** The date as Google has it, where it said so. */
 today(binding){
  const ahead=binding.provider==='google'?this.cloud.dateAhead?.()||0:0;
  if(ahead>FAR_AHEAD-3600000)throw Error('This device’s date is wrong ('+dateWords(Date.now())+'). Set the right date to sync.');return Date.now()-ahead;
 }
 // Where a file belongs in Drive and what it is called: notebooks and PDFs under the person's own
 // folders, the marks on a PDF and everything else in Annotations.
 async _placer(binding){
  const docs=new Map((await this.library.list({includeDeleted:true})).map(d=>[d.id,d])),folders=new Map(reduceFolders(await this.library.folderEvents(binding)).filter(f=>f.created&&!f.deleted).map(f=>[f.id,f]));
  return (path,latest=false)=>{const [kind,id]=path.split('/');if(kind!=='n'&&kind!=='p')return null;const extra=latest?' (latest changes)':'';if(kind==='n'&&id==='folders')return {name:'Folder names'+extra+'.som',folder:'annotations'};const doc=docs.get(id);if(!doc)return kind==='n'?{name:cloudName('Notebook',extra+'.som'),folder:'annotations'}:null;
   const pdf=doc.type==='pdf',gone=doc.deleted||doc.trashed,f=folders.get(doc.folderId),home=gone?'annotations':f?{id:f.id,name:f.name}:'notebooks';
   return kind==='p'?{name:cloudName(doc.title.replace(/\.pdf$/i,''),'.pdf'),folder:home}:{name:cloudName(doc.title,extra+'.som'),folder:pdf?'annotations':home};};
 }
 async _place(binding,path,latest){return (await (this.placing??=this._placer(binding)))(path,latest);}
 async ensurePdf(id,{signal,onProgress}={}){abortIfNeeded(signal);const doc=await this.library.get(id);if(!doc||doc.type!=='pdf'||doc.deleted||doc.trashed)throw new Error('PDF not found');if(isCoursePdf(doc)){if(!this.coursePdfs)throw Error('Private course PDF access unavailable');await this.coursePdfs.assertAccess(doc);}const cached=await this.library.bytes(id);if(cached){if(isCoursePdf(doc))await this.coursePdfs.assertAccess(doc);return cached;}const binding=await this.library.cacheState(docKey(id));if(!binding)throw new Error('This PDF is not available on this device.');const backend=await this._backend(binding),bytes=await backend.read(pdfPath(doc),undefined,{signal,onProgress});abortIfNeeded(signal);if(!bytes)throw new Error('The private PDF copy is missing from cloud storage.');if(isCoursePdf(doc))await this.coursePdfs.assertAccess(doc);await this.library.putBytes(id,bytes,{signal,onProgress});abortIfNeeded(signal);if(isCoursePdf(doc))await this.coursePdfs.assertAccess(doc);return bytes;}
 async ensureAsset(id,object){const doc=await this.library.get(id);if(!doc||doc.deleted||!doc.objects?.some(o=>o.id===object.id&&o.assetHash===object.assetHash))throw Error('Image not found');const cached=await this.library.asset(id,object.assetHash);if(cached)return cached;const binding=await this.library.cacheState(docKey(id));if(!binding)throw Error('Image is missing locally');const backend=await this._backend(binding),bytes=await backend.read(assetPath(doc,object.assetHash));if(!bytes)throw Error('Image is not available offline yet');await this.library.putAsset(id,object,bytes);return bytes;}
 async listNativeBindings(){const unique=new Map();for(const doc of await this.library.list({includeDeleted:true})){const b=await this.library.cacheState(docKey(doc.id));if(b?.provider==='native'&&b.folder?.token)unique.set(b.accountId,b);}return [...unique.values()].map(b=>({accountId:b.accountId,name:b.folder.name}));}
 async syncAll(){const bindings=new Map();for(const c of await this.cloud.listConnections()){const b={provider:c.provider,accountId:c.accountId};bindings.set(b.provider+':'+b.accountId,b);}for(const doc of await this.library.list({includeDeleted:true})){const b=await this.library.cacheState(docKey(doc.id));if(b?.provider==='native'&&b.folder?.token)bindings.set(b.provider+':'+b.accountId,b);}return Promise.all([...bindings.values()].map(async b=>{try{return {provider:b.provider,accountId:b.accountId,status:'fulfilled',result:await this._start(b)}}catch(e){return {provider:b.provider,accountId:b.accountId,status:'rejected',error:e.message||String(e),code:e.status}}}));}
 async sync(provider,expectedAccountId=null){const binding=await this._connection(provider);if(expectedAccountId&&binding.accountId!==expectedAccountId)throw Error('Storage account changed. Reconnect the original account to sync.');return this._start(binding);}
 async syncNativeFolder(folder,confirmed=false){return this._start(await this._nativeBinding(folder,confirmed));}
 async _start(binding){if(!this.admitSync())throw Error('Update required before starting storage sync');const key=`${binding.provider}:${binding.accountId}`;if(this.running.has(key))return this.running.get(key);const run=this._sync(binding).finally(()=>this.running.delete(key));this.running.set(key,run);return run;}
 async _sync(binding){
  this.placing=null;const backend=await this._backend(binding),key=`sync:${binding.provider}:${binding.accountId}:`,stats={uploaded:0,downloaded:0,documents:0,changes:{documents:[],inkPages:[],assetPages:[]}};
  // Only durable incoming changes can invalidate an already rendered page.
  // Uploading local events does not change local content. Keep page identity
  // in the summary instead of waking every open editor after each sync.
  const impactKeys=new Set();
  const pageImpact=(kind,docId,pageId)=>{const k=JSON.stringify([kind,docId,pageId]);if(!impactKeys.has(k)){impactKeys.add(k);stats.changes[kind].push({docId,pageId});}};
  const inventory=async (prefix,options)=>{const entries=await backend.list(prefix,options),map=new Map();for(const e of entries){if(!safeEntry(e))continue;if(map.has(e.path)&&map.get(e.path).hash!==e.hash)throw new Error('Conflicting cloud data for '+e.path);map.set(e.path,e);}return map;};
  const checkedRead=async entry=>{const bytes=await backend.read(entry.path,entry);if(!bytes||await sha256(bytes)!==entry.hash)throw new Error('Private cloud file failed integrity check');return bytes;};
  // Where a notebook is one file, what this device already took in is remembered with that file,
  // not record by record, and a notebook nobody touched is not looked at.
  const packs=backend.packs===true,counts=packs?await this.library.eventCounts():null,taken=(path,hash)=>states.get(key+path)===hash||packs&&backend.knows(path,hash),learn=rows=>packs?rows.filter(([k])=>!k.startsWith(key)):rows;
  let states=new Map(),allEntries;try{allEntries=await inventory('',{events:counts});}catch(error){if(binding.provider==='google'&&this.coursePdfs&&invalidPrivateWorkspace(error))await this.coursePdfs.invalidate(binding);throw error;}
  // A device whose date is far ahead would date its changes so that no other device can take them in. It waits until the
  // date is right. Everything it wrote stays on it, and goes then.
  const today=this.today(binding);
  const bindings=await this.library.statesUnder(docKey(''));await this.library.settleDates(today,(e,scope)=>scope===undefined?allEntries.has(metadataPath(e))||backend.isQuiet?.(e.docId)===true||!!bindings.get(docKey(e.docId))&&!sameBinding(bindings.get(docKey(e.docId)),binding):allEntries.has(folderPath(e))||![folderScope(null),folderScope(binding)].includes(scope));
  // Course manifests are authoritative membership, not independent copies.
  // On removal or missing original, exclude that canonical PDF from both
  // incoming/outgoing sync without deleting its previously saved local ink.
  const courseRegistry=binding.provider==='google'&&this.coursePdfs?await this.coursePdfs.refreshInventory(binding,[...allEntries.values()],backend.quietRecord):null;
  const canSyncDoc=id=>!isCoursePdfId(id)||(binding.provider==='google'&&!!courseRegistry?.allowed.has(id));
  if(courseRegistry?.changed)stats.courseCatalogChanged=true;if(courseRegistry?.issues.length)stats.coursePdfIssues=courseRegistry.issues.length;
  const snapshot=await this.library.syncSnapshot(key);states=snapshot.states;
  const group=prefix=>new Map([...allEntries].filter(([path])=>path.startsWith(prefix)));
  const meta=group('m/'),remoteGroups=new Map(),late=new Map();
  await parallelEach([...meta.values()],4,async e=>{
   const [,docId,eventFile]=parsePath(e.path);if(!canSyncDoc(docId)||!cleanSegment(docId)||!eventFile?.endsWith('.json')||!cleanSegment(eventFile.slice(0,-5)))return;
   const current=states.get(docKey(docId)),local=snapshot.docs.get(docId);
   if((local&&!current)||(current&&!sameBinding(current,binding)))return; // isolate every account including local-only documents
   if(taken(e.path,e.hash)&&local)return;
   if(e.size>2*1024*1024)throw new Error('Cloud metadata record is too large');const metadataBytes=await checkedRead(e);if(metadataBytes.length>2*1024*1024)throw new Error('Cloud metadata record is too large');let ev=JSON.parse(textDecoder.decode(metadataBytes));
   if(ev.docId!==docId||metadataPath(ev)!==e.path)throw new Error('Metadata identity mismatch');
   // From a device whose date is far ahead. It stays in Drive, untouched, and the rest goes on.
   if(ev.clock>today+FAR_AHEAD){late.set(docId,Math.max(late.get(docId)||0,ev.clock));return;}
   if(!remoteGroups.has(docId))remoteGroups.set(docId,[]);remoteGroups.get(docId).push({ev,e});
  });
  for(const [id,group] of remoteGroups){
   // The initial snapshot is an optimization only: it must never authorize
   // writes after a concurrent account switch or document binding change.
   if(binding.provider!=='native'&&!sameBinding(binding,await this._connection(binding.provider)))throw Error('Storage account changed during sync');
   const live=await this.library.cacheState(docKey(id)),local=await this.library.get(id);
   if((local&&!live)||(live&&!sameBinding(live,binding)))continue;
   await this.library.setCacheState(docKey(id),binding);
   const affected=await this.library.mergeEvents(group.map(x=>x.ev),{now:today});
   if(!Array.isArray(affected)||affected.includes(id))stats.changes.documents.push(id);
   const doc=await this.library.get(id);if(!doc)continue; // eventually visible create record can arrive next sync
   const learned=[[docKey(id),binding]];for(const {e} of group){learned.push([key+e.path,e.hash]);states.set(key+e.path,e.hash);stats.downloaded++;}
   await this.library.setCacheStates(learn(learned));
  }
  const docs=(await this.library.list({includeDeleted:true}));const ours=[],bound=await this.library.statesUnder(docKey(''));for(const doc of docs){if(canSyncDoc(doc.id)&&sameBinding(binding,bound.get(docKey(doc.id))))ours.push(doc);}
  stats.documents=ours.filter(d=>!d.deleted).length;if(remoteGroups.size&&this.onDiscovery)try{await this.onDiscovery();}catch{/* UI refresh failure must not interrupt durable sync */}
  const originals=group('p/'),assets=group('a/'),waitingForPdf=new Set();
  for(const doc of ours){
   // The marks on a PDF and the original are separate Drive files. A
   // settled annotation pack says nothing about whether the original is
   // present. Check its inventory entry even on an otherwise quiet device.
   if(doc.type==='pdf'&&!doc.deleted){
    const entry=originals.get(pdfPath(doc));
    if(entry&&entry.hash!==doc.contentHash)throw new Error('Remote original PDF version changed');
    if(!entry&&isCoursePdf(doc))throw Error('Private course PDF original is no longer available');
    if(!entry){
     const bytes=await this.library.bytes(doc.id);
     // Another device can see the metadata before Drive lists the original.
     // Leave outgoing changes for that PDF pending and try on the next sync.
     if(!bytes){waitingForPdf.add(doc.id);continue;}
     if(await sha256(bytes)!==doc.contentHash)throw new Error('Local PDF version mismatch');
     await backend.upload(pdfPath(doc),bytes);stats.uploaded++;
    }
   }
   if(packs&&backend.isQuiet(doc.id))continue;
   let whole=!late.has(doc.id);
   // Upload live immutable assets before metadata. Download new remote assets
   // to make received page objects available offline, without duplicating
   // image bytes on every position or style edit.
   if(!doc.deleted){
    const referenced=new Map((doc.objects||[]).filter(o=>o.kind==='image'||o.kind==='audio').map(o=>[o.assetHash,o]));
    await parallelEach([...referenced.values()],3,async object=>{
     const path=assetPath(doc,object.assetHash),entry=assets.get(path),cached=await this.library.asset(doc.id,object.assetHash);
     if(entry&&entry.hash!==object.assetHash)throw Error('Remote image version changed');
     if(cached){if(await sha256(cached)!==object.assetHash||cached.length!==object.assetSize)throw Error('Local image version changed');if(!entry){await backend.upload(path,cached);stats.uploaded++;}}
     else if(entry){const bytes=await checkedRead(entry);await this.library.putAsset(doc.id,object,bytes);stats.downloaded++;for(const item of doc.objects||[])if(item.kind==='image'&&item.assetHash===object.assetHash)pageImpact('assetPages',doc.id,item.pageId);}
     else whole=false;
     // Remote inventories may become visible asynchronously; missing asset
     // will be fetched on the next sync. Never fabricate image data.
    });
   }
   const learned=[];
   const fresh=[],events=await this.library.events(doc.id);if(packs&&whole)backend.settled(doc.id,events.length);
   for(const ev of events.sort((a,b)=>Number(b.kind==='create')-Number(a.kind==='create')||a.clock-b.clock||a.id.localeCompare(b.id))){
    const path=metadataPath(ev),existing=meta.get(path);
    // Library event IDs are immutable. Skip repeated encoding/hashing only
    // when the remote inventory still matches the previously checked hash.
    // New, missing or changed entries must be encoded and verified below.
    if(existing&&taken(path,existing.hash))continue;
    const bytes=textEncoder.encode(JSON.stringify(ev)),hash=await sha256(bytes);
    if(existing&&existing.hash!==hash)throw new Error('Conflicting metadata event');if(!existing){if(packs)fresh.push([path,bytes]);else await backend.upload(path,bytes);stats.uploaded++;}
    learned.push([key+path,hash]);states.set(key+path,hash);
   }
   if(fresh.length)await backend.uploadAll(fresh);await this.library.setCacheStates(learn(learned));
  }
  const docsById=new Map(ours.filter(x=>!x.deleted).map(d=>[d.id,d])),docByInk=new Map(ours.filter(x=>!x.deleted).map(d=>[inkDocumentId(d),d]));
  const inkEntries=group('i/'),learnedInk=[];
  await parallelEach([...inkEntries.values()],4,async e=>{
    const [,id,pageId,file]=parsePath(e.path),doc=docsById.get(id);if(!doc||!cleanSegment(pageId)||!file?.endsWith('.bin')||taken(e.path,e.hash))return;
    if(file.slice(0,-4)!==e.hash.slice(0,32))throw new Error('Ink file hash mismatch');
    const ops=await decodeOps(await checkedRead(e)),inkId=inkDocumentId(doc);if(ops.some(o=>o.doc!==inkId||String(o.page)!==pageId))throw new Error('Ink document or page identity mismatch');
    await this.ink.mergeRemote(inkId,ops[0]?.page??pageId,ops);pageImpact('inkPages',doc.id,pageId);learnedInk.push([key+e.path,e.hash]);stats.downloaded++;
  });
  await this.library.setCacheStates(learn(learnedInk));
  for(const {doc:inkId,page} of await this.ink.pendingPages()){
    const doc=docByInk.get(inkId);if(!doc||waitingForPdf.has(doc.id)||!cleanSegment(String(page)))continue;
    const ops=await this.ink.pending(inkId,page);
    for(const chunk of chunkOperations(ops)){const bytes=await encodeOps(chunk),hash=await sha256(bytes),path=opPath(doc,page,hash);const existing=inkEntries.get(path);if(existing&&existing.hash!==hash)throw new Error('Ink file hash collision');if(!existing){await backend.upload(path,bytes);stats.uploaded++;}if(!packs)await this.library.setCacheState(key+path,hash);await this.ink.markSynced(inkId,page,chunk.map(o=>o.id));}
  }
  if(binding.provider!=='native'&&!sameBinding(binding,await this._connection(binding.provider)))throw Error('Storage account changed during sync');
  await backend.flush?.();
  if(packs&&this.cloud.arrangePrivate){const placer=await this._placer(binding),place=path=>placer(path,backend.latest(path)),files=backend.standing(),mark=()=>sha256(textEncoder.encode(JSON.stringify(files.map(e=>[e.id,e.name,e.parent,place(e.path)]).sort())));
   // Only when a file, a title or a folder is not where it was left.
   if(await this.library.cacheState('arranged:'+key)!==await mark()){await this.cloud.arrangePrivate(binding.provider,files,place,{accountId:binding.accountId,recent:true});await this.library.setCacheState('arranged:'+key,await mark());}}
  if(waitingForPdf.size)stats.pendingPdfs=waitingForPdf.size;
  if(late.size)stats.late=Math.max(...late.values());
  // Notes this device kept about the small files of an older version.
  if(packs)for(const kind of ['m/','i/'])await this.library.dropStatesUnder(key+kind);
  return stats;
 }
}
