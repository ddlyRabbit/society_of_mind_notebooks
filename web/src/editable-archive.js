// Versioned, editable snapshot: original PDF (if any), exact pagewise ink
// journal, typed/media objects, paper, references, organization and Trash.
// Credentials, provider bindings, account identifiers and sync keys omitted.
// Imported copies get a fresh document identity; no remote overwrite.
import {sha256,validatePdf,uuid,cleanCourseContext} from './library.js';
import {encodeOps,decodeOps} from './ink.js';
import {inkDocumentId} from './sync.js';
import {cleanObject,validateAsset} from './object-model.js';
import {cleanReference,cleanOrganization} from './study.js';
import {packStoredZip,readStoredZip,MAX_ARCHIVE_BYTES} from './stored-zip.js';
const utf8=new TextEncoder(),decode=new TextDecoder('utf-8',{fatal:true});
const HASH=/^[a-f0-9]{64}$/,ID=/^[-\w]{1,80}$/,MAX_MANIFEST=8*1024*1024,MAX_TOTAL_POINTS=2_000_000;
const check=(ok,msg='Invalid editable notebook archive')=>{if(!ok)throw Error(msg);};
const abort=signal=>{if(signal?.aborted)throw new DOMException('Aborted','AbortError');};
const pagesOf=doc=>{const pages=[...doc.pages,...(doc.trashPages||[])],byId=new Map(pages.map(p=>[p.id,p]));return doc.pageOrder?doc.pageOrder.map(id=>byId.get(id)):pages;};
const refsOf=doc=>[...doc.study.references,...(doc.trashReferences||[]),...(doc.hiddenPageReferences||[])];
function snapshotPage(p){
 check(p&&ID.test(p.id)&&['blank','ruled','grid','dot','cornell','isometric','music','blackboard'].includes(p.template));
 return {id:p.id,template:p.template,...(p.context?{context:cleanCourseContext(p.context,{page:true})}:{}),...(p.bookmarked===true?{bookmarked:true}:{}),...(typeof p.outlineTitle==='string'?{outlineTitle:p.outlineTitle.slice(0,180)}:{}),...(p.paper&&typeof p.paper==='object'?{paper:p.paper}:{})};
}
export async function createEditableArchive(doc,{library,ink,ensurePdf=id=>library.bytes(id),ensureAsset=(id,o)=>library.asset(id,o.assetHash),signal,onProgress=()=>{},authorize=async()=>{}}={}){
 check(doc&&!doc.deleted,'Document unavailable');const pages=pagesOf(doc).map(snapshotPage);check(pages.length>0&&pages.length<=3000);
 const entries=[],descriptors=[];let total=0;
 const add=async(name,bytes)=>{abort(signal);check(bytes instanceof Uint8Array&&bytes.length<=MAX_ARCHIVE_BYTES);total+=bytes.length;check(total<=MAX_ARCHIVE_BYTES,'Archive exceeds 200 MiB');entries.push({name,bytes});descriptors.push({name,size:bytes.length,sha256:await sha256(bytes)});};
 const before=JSON.stringify(await library.events(doc.id));await authorize();
 let points=0;const inkVersions=new Map();
 for(const [i,page] of pages.entries()){abort(signal);await authorize();const ops=await ink.getOperations(inkDocumentId(doc),page.id);inkVersions.set(page.id,ops.map(o=>o.id).sort());for(const op of ops)if(op.kind==='add')points+=op.stroke.points.length;check(points<=MAX_TOTAL_POINTS,'Archive has too much ink for a safe export');if(ops.length)await add('ink/'+page.id+'.wink',await encodeOps(ops));onProgress(i+1,pages.length);}
 const objects=doc.objects.map(cleanObject),refs=refsOf(doc).map(cleanReference),seen=new Set();
 for(const o of objects){if(!o.assetHash||seen.has(o.assetHash))continue;abort(signal);await authorize();const bytes=validateAsset(await ensureAsset(doc.id,o),o);check(await sha256(bytes)===o.assetHash,'Media failed integrity verification');await add('media/'+o.assetHash+'.bin',bytes);seen.add(o.assetHash);}
 if(doc.type==='pdf'){await authorize();const bytes=validatePdf(await ensurePdf(doc.id));check(await sha256(bytes)===doc.contentHash&&bytes.length===doc.size,'PDF failed integrity verification');await add('pdf/original.pdf',bytes);}
 await authorize();for(const [pageId,ids] of inkVersions){abort(signal);check(JSON.stringify(ids)===JSON.stringify(await ink.operationIds(inkDocumentId(doc),pageId)),'Ink changed during export. Please retry.');}check(before===JSON.stringify(await library.events(doc.id)),'Document changed during export. Please retry.');
 const manifest={format:'som-notebook',version:1,document:{type:doc.type,title:doc.title,pages,objects,references:refs,organization:cleanOrganization(doc.study),...(doc.course||doc.archiveCourse?{archiveCourse:cleanCourseContext(doc.course||doc.archiveCourse)}:{}),trash:[...(doc.trashed?[{scope:'document'}]:[]),...(doc.trashPages||[]).map(p=>({scope:'page',id:p.id})),...(doc.trashReferences||[]).map(r=>({scope:'reference',id:r.id}))]},entries:descriptors};
 const data=utf8.encode(JSON.stringify(manifest));check(data.length<=MAX_MANIFEST,'Archive metadata exceeds size limit');
 return packStoredZip([{name:'manifest.json',bytes:data},{name:'manifest.sha256',bytes:utf8.encode(await sha256(data))},...entries]);
}
export async function inspectEditableArchive(file,{signal,onProgress=()=>{}}={}){
 const entries=await readStoredZip(file);abort(signal);
 check(entries.has('manifest.json')&&entries.get('manifest.json').length<=MAX_MANIFEST&&entries.get('manifest.sha256')?.length===64);
 const raw=await entries.get('manifest.json').read(),digest=decode.decode(await entries.get('manifest.sha256').read());check(HASH.test(digest)&&await sha256(raw)===digest,'Archive manifest integrity mismatch');
 const m=JSON.parse(decode.decode(raw)),d=m.document;check(m.format==='som-notebook'&&m.version===1&&d&&['pdf','notebook'].includes(d.type)&&typeof d.title==='string'&&d.title.length<=180&&Array.isArray(d.pages)&&d.pages.length>0&&d.pages.length<=3000&&Array.isArray(d.objects)&&d.objects.length<=10000&&Array.isArray(d.references)&&d.references.length<=10000&&Array.isArray(d.trash)&&Array.isArray(m.entries)&&entries.size===m.entries.length+2);
 const pages=d.pages.map(snapshotPage),ids=new Set(pages.map(p=>p.id));check(ids.size===pages.length);
 const objects=d.objects.map(cleanObject),objectIds=new Set(objects.map(o=>o.id)),references=d.references.map(cleanReference),refIds=new Set(references.map(r=>r.id));check(objectIds.size===objects.length&&refIds.size===references.length&&objects.every(o=>ids.has(o.pageId))&&references.every(r=>r.pageId===null||ids.has(r.pageId)));
 const trashKeys=new Set();const trash=d.trash.map(t=>{const k=t.scope+':'+(t.id||'');check(!trashKeys.has(k)&&((t.scope==='document'&&t.id==null)||(t.scope==='page'&&d.type==='notebook'&&ids.has(t.id))||(t.scope==='reference'&&refIds.has(t.id))));trashKeys.add(k);return t.scope==='document'?{scope:t.scope}:{scope:t.scope,id:t.id};});
 const expected=new Set(['manifest.json','manifest.sha256']),assets=new Map(),pageOps=new Map(),media=new Map();for(const o of objects.filter(o=>o.assetHash)){if(!media.has(o.assetHash))media.set(o.assetHash,[]);media.get(o.assetHash).push(o);}
 let bytes=null,points=0,operations=0,sourceDoc=null;
 for(const [i,e] of m.entries.entries()){
  abort(signal);check(e&&typeof e.name==='string'&&HASH.test(e.sha256)&&Number.isSafeInteger(e.size)&&!expected.has(e.name)&&entries.get(e.name)?.length===e.size);
  expected.add(e.name);const data=await entries.get(e.name).read();check(await sha256(data)===e.sha256,'Archive entry SHA-256 mismatch');
  if(e.name==='pdf/original.pdf'){check(d.type==='pdf'&&!bytes);bytes=validatePdf(data);}
  else if(e.name.startsWith('ink/')){const pageId=e.name.slice(4,-5);check(ids.has(pageId)&&!pageOps.has(pageId));const ops=await decodeOps(data),opIds=new Set();operations+=ops.length;check(operations<=100000,'Too many archived operations');for(const op of ops){check(op.page===pageId&&!opIds.has(op.id)&&(!sourceDoc||op.doc===sourceDoc));sourceDoc=op.doc;opIds.add(op.id);if(op.kind==='add')points+=op.stroke.points.length;}check(points<=MAX_TOTAL_POINTS,'Too much archived ink');pageOps.set(pageId,ops);}
  else if(e.name.startsWith('media/')){const hash=e.name.slice(6,-4);check(media.has(hash)&&e.sha256===hash&&!assets.has(hash));for(const o of media.get(hash))validateAsset(data,o);assets.set(hash,data);}
  else throw Error('Unexpected archive entry');onProgress(i+1,m.entries.length);
 }
 check(expected.size===entries.size&&assets.size===media.size&&Boolean(bytes)===(d.type==='pdf'));
 if(d.type==='pdf')check(pages.every((p,i)=>p.id==='pdf-'+(i+1)&&p.template==='blank'),'Invalid PDF page order');
 return {type:d.type,title:d.title,pages,objects,references,organization:cleanOrganization(d.organization||{}),archiveCourse:d.archiveCourse?cleanCourseContext(d.archiveCourse):null,trash,bytes,assets,pageOps};
}
// Older than 24 hours: never clean an active multi-tab import. A published
// document (even if subsequently trashed) is never removed by stage recovery.
export async function recoverInterruptedArchives({library,ink,now=Date.now()}){
 for(const [key,stage] of await library.importStages()){
  if(!stage||key!=='archive-stage:'+stage.id||!Number.isFinite(stage.time)||now-stage.time<86400000)continue;
  if(!await library.get(stage.id))await ink.discardImportStage(stage.inkId,stage.pages);
  await library.removeCacheState(key);
 }
}
export async function importEditableArchive(file,{library,ink,signal,onProgress,authorize=async()=>{}}={}){
 const snapshot=await inspectEditableArchive(file,{signal,onProgress});abort(signal);await authorize();
 const id=uuid(),inkId=snapshot.type==='pdf'?id+':'+await sha256(snapshot.bytes):id,key='archive-stage:'+id,pages=[...snapshot.pageOps.keys()];
 await library.setCacheState(key,{id,inkId,pages,time:Date.now()});
 try{
  for(const [pageId,ops] of snapshot.pageOps){abort(signal);await authorize();await ink.importPageOperations(inkId,pageId,ops.map(op=>({...op,doc:inkId})));}
  abort(signal);await authorize();const doc=await library.importArchiveSnapshot(id,snapshot);await library.removeCacheState(key).catch(()=>{});return doc;
 }catch(error){if(!await library.get(id)){try{await ink.discardImportStage(inkId,pages);await library.removeCacheState(key);}catch{/* Keep marker for later recovery. */}}throw error;}
}
