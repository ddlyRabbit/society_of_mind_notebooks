import {watchClosed,isClosed} from './idb.js';
import {cleanPaper,cleanPageMeta,applyPageMeta,withoutBackground,NOTE_SIZE,DEFAULT_SPACING} from './paper.js';
import {VerifiedPdfByteSource,validatePdfRangeMeta,abortIfNeeded} from './pdf-byte-source.js';
import {lockEvent,reduceNotebookLock} from './notebook-lock.js';
import {validTrashEvent,reduceTrash,trashTarget} from './trash-model.js';
import {STUDY_KINDS,cleanReference,cleanOrganization,validateStudyEvent,reduceStudy,sourceUrl} from './study.js';
import {cleanObject,cleanObjectPatch,objectChange,validateObjectEvent,reduceObjects,validateAsset} from './object-model.js';
import {DEFAULT_SECTION,cleanSectionOperation,validateSectionEvent,reduceSections,sectionsFor,sectionForPage,canConvertSection,recordCurrent,recordMatches,recordHistory,cleanSectionTitle,sectionType,knownSectionType,cleanArchiveSections} from './section-model.js';
import {folderScope,cleanFolderName,cleanFolderEvent,reduceFolders,mergeFolderEvents,FAR_AHEAD} from './folder-model.js';
const DB = 'workspace-library-v1';
const allowedTemplate = new Set(['blank','ruled','grid','dot','cornell','isometric','music','blackboard']);
const req = r => new Promise((ok, fail) => {r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);});
const done = t => {const p=new Promise((ok,fail)=>{t.oncomplete=ok;t.onabort=t.onerror=()=>fail(t.error || new Error('Your notes could not be read or saved just now. Try again.'));});p.catch(()=>{});return p;};
export const uuid=()=>crypto.randomUUID();
export const asBytes=value=>value instanceof Uint8Array?value:new Uint8Array(value);
export async function sha256(bytes){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',asBytes(bytes)))].map(x=>x.toString(16).padStart(2,'0')).join('');}
export const MAX_PDF_BYTES=200*1024*1024;
export function validatePdf(bytes,maxBytes=MAX_PDF_BYTES){bytes=asBytes(bytes);if(!bytes.length||bytes.length>maxBytes)throw new Error('PDF is empty or exceeds the file limit');const head=new TextDecoder('ascii').decode(bytes.subarray(0,1024));if(!/%PDF-[12]\.\d/.test(head))throw new Error('This file is not a PDF');return bytes;}
const safeTitle=s=>String(s||'Untitled').trim().slice(0,180)||'Untitled';
const tpl=t=>allowedTemplate.has(t)?t:'blank';
export function cleanCourseContext(raw,{page=false}={}){
 const id=(v,label)=>{if(typeof v!=='string'||!/^[-\w.:]{1,180}$/.test(v))throw Error('Invalid '+label+' ID');return v;};
 if(!raw||typeof raw!=='object')throw Error('Missing course context');
 const context={courseId:id(raw.courseId,'course'),courseTitle:safeTitle(raw.courseTitle)};
 if(!page&&raw.generation!=null){if(!Number.isSafeInteger(raw.generation)||raw.generation<0||raw.generation>1000)throw Error('Invalid notebook generation');if(raw.generation)context.generation=raw.generation;}
 if(page){context.dayId=id(raw.dayId,'day');context.dayTitle=safeTitle(raw.dayTitle);
 if(raw.topicId!=null){context.topicId=id(raw.topicId,'topic');context.topicTitle=safeTitle(raw.topicTitle);}
 if(raw.sourceUrl){const url=new URL(sourceUrl(raw.sourceUrl));if(url.origin!=='https://learn.societyofmind.co'||url.pathname!=='/c++/'||[...url.searchParams.keys()].some(k=>!['course','item','source','notePage','noteTime'].includes(k))||(url.searchParams.has('course')&&url.searchParams.get('course')!==context.courseId))throw Error('Use a canonical Learn course source URL');context.sourceUrl=url.href;if(raw.sourceLabel)context.sourceLabel=safeTitle(raw.sourceLabel);if(raw.sourceVideo===true)context.sourceVideo=true;
 if(raw.sourcePage!=null){if(!Number.isSafeInteger(raw.sourcePage)||raw.sourcePage<1||raw.sourcePage>100000)throw Error('Invalid PDF source page');context.sourcePage=raw.sourcePage;}
 if(raw.sourceTime!=null){if(!Number.isSafeInteger(raw.sourceTime)||raw.sourceTime<0||raw.sourceTime>3599999)throw Error('Invalid video source time');context.sourceTime=raw.sourceTime;}}
 if(raw.conceptIds!=null){if(!Array.isArray(raw.conceptIds)||raw.conceptIds.length>100)throw Error('Invalid concept IDs');context.conceptIds=[...new Set(raw.conceptIds.map(v=>id(v,'concept')))];}}
 return context;
}
const page=(template='blank',id=uuid(),context=null,paper=null)=>({id,template:tpl(template),...(context?{context:cleanCourseContext(context,{page:true})}:{}),...(paper?{paper:cleanPaper(paper)}:{})});
const morePages=(count,template,paper)=>Array.from({length:Math.max(0,count-1)},()=>page(template,uuid(),null,paper));
const storedPage=p=>{if(!p||typeof p.id!=='string'||!/^[-\w]{1,80}$/.test(p.id))throw new Error('Invalid page ID');return applyPageMeta(page(p.template,p.id,p.context,p.paper),cleanPageMeta({id:p.id,...('bookmarked'in p?{bookmarked:p.bookmarked}:{}),...('outlineTitle'in p?{outlineTitle:p.outlineTitle}:{})}));};
const sortEvents=(a,b)=>a.clock-b.clock||a.id.localeCompare(b.id);
function safeEvent(e){if(!e||!['create','patch','page-add','page-delete','page-move','page-template','course-template','remove','object-add','object-patch','object-remove',...STUDY_KINDS].includes(e.kind)||typeof e.docId!=='string'||!/^[-\w]{1,90}$/.test(e.docId)||typeof e.id!=='string'||!/^[-\w]{1,90}$/.test(e.id)||!Number.isSafeInteger(e.clock)||e.clock<0||typeof e.payload!=='object'||e.payload===null)throw new Error('Invalid library event');if(e.kind==='patch'&&'pageMeta'in e.payload)cleanPageMeta(e.payload.pageMeta);return validateSectionEvent(lockEvent(validTrashEvent(validateStudyEvent(validateObjectEvent(e)))));}
// One patch covers pages created offline, added to sections or restored later.
// Keep only one image manifest in the event and share the content-addressed bytes.
function notebookPaper(template,paper,background){
 if(!allowedTemplate.has(template))throw Error('Invalid paper style');
 const base=withoutBackground(paper);
 if(!background)return {template,paper:base};
 if(!base)throw Error('Missing paper geometry');
 const image=cleanObject({...background,id:'paper',pageId:'paper',kind:'image',x:0,y:0,w:1,h:1,paperBackground:true});
 return {template,paper:base,background:image};
}
export function reduceEvents(events){
 const sorted=[...events].map(safeEvent).sort(sortEvents), create=sorted.find(e=>e.kind==='create');
 if(!create)return null;
 const p=create.payload; if(!['pdf','notebook'].includes(p.type))throw new Error('Invalid document type'); if(p.type==='pdf'&&(!/^[a-f0-9]{64}$/.test(p.contentHash)||!Number.isSafeInteger(p.size)||p.size<1||p.size>MAX_PDF_BYTES))throw new Error('Invalid PDF manifest');
 const doc={id:create.docId,type:p.type,title:safeTitle(p.title),createdAt:create.clock,updatedAt:create.clock,provider:p.provider||null,source:p.source||null,pages:Array.isArray(p.pages)?p.pages.map(storedPage):[],contentHash:p.contentHash||null,size:p.size||0,deleted:false};
 if(p.archiveCourse)doc.archiveCourse=cleanCourseContext(p.archiveCourse);
 if(p.course){if(doc.type!=='notebook')throw Error('Invalid course document');doc.course=cleanCourseContext(p.course);}
 const removed=new Set(sorted.filter(e=>e.kind==='page-delete').map(e=>e.payload.id));
 const known=new Set(doc.pages.map(x=>x.id)); doc.pages=doc.pages.filter(x=>!removed.has(x.id));
 for(const e of sorted){doc.updatedAt=Math.max(doc.updatedAt,e.clock); const q=e.payload;
 if(e.kind==='remove'){doc.deleted=true;if(q.confirmed===true)doc.purged=true;continue;} // delete permanently wins, independent of ordering
 if(e.kind==='patch'){
   if('title'in q)doc.title=safeTitle(q.title);
   if('provider'in q)doc.provider=q.provider||null;
   if('source'in q)doc.source=q.source||null;
   if(q.pageMeta){const meta=cleanPageMeta(q.pageMeta),target=doc.pages.find(x=>x.id===meta.id);if(target)applyPageMeta(target,meta,{notebook:doc.type==='notebook'});}
   // Only initial PDF layout uses page assignment. Notebook page modifications are events.
   if(doc.type==='pdf'&&Array.isArray(q.pages)&&doc.pages.length===0)doc.pages=q.pages.map(x=>storedPage({...x,template:'blank'})).filter(x=>!removed.has(x.id));
 }
 if(doc.type!=='notebook')continue; if(e.kind==='course-template'){
  if(!doc.course||!Array.isArray(q.pages)||q.pages.length>100)throw Error('Invalid course section template');
  let after=q.afterId;
  for(const raw of q.pages){
   const pg=storedPage(raw);if(!pg.context||pg.context.courseId!==doc.course.courseId||!pg.id.startsWith('section-'))throw Error('Course template identity mismatch');
   if(!known.has(pg.id)&&!removed.has(pg.id)){
    known.add(pg.id);const pos=after==null?-1:doc.pages.findIndex(x=>x.id===after),before=q.beforeId?doc.pages.findIndex(x=>x.id===q.beforeId):-1;
    doc.pages.splice(pos>=0?pos+1:before>=0?before:doc.pages.length,0,pg);
   }
   if(!removed.has(pg.id))after=pg.id;
  }
 }

 if(e.kind==='page-add'&&q.page?.context&&(!doc.course||q.page.context.courseId!==doc.course.courseId))throw Error('Course page identity mismatch');
 if(e.kind==='page-add'&&q.page&&typeof q.page.id==='string'&&!known.has(q.page.id)&&!removed.has(q.page.id)){known.add(q.page.id);const pos=q.afterId==null?-1:doc.pages.findIndex(x=>x.id===q.afterId);doc.pages.splice(pos<0?doc.pages.length:pos+1,0,storedPage(q.page));}
 if(e.kind==='page-template'){const target=doc.pages.find(x=>x.id===q.id);if(target&&allowedTemplate.has(q.template))target.template=q.template;}
 if(e.kind==='page-move'&&Number.isInteger(q.index)){
  const index=doc.pages.findIndex(x=>x.id===q.id);
  if(index>=0){
   if(doc.course){const from=doc.pages[index],to=doc.pages.find(p=>p.id===q.targetId);
    if(!to||from.id.startsWith('section-')||to.id.startsWith('section-')||from.context?.dayId!==to.context?.dayId||from.context?.topicId!==to.context?.topicId||from.id===to.id||!['before','after'].includes(q.direction))continue;
    doc.pages.splice(index,1);const pos=doc.pages.findIndex(p=>p.id===to.id);doc.pages.splice(pos+(q.direction==='after'?1:0),0,from);
   }else if(q.targetId&&['before','after'].includes(q.direction)&&q.targetId!==q.id&&doc.pages.some(p=>p.id===q.targetId)){const [m]=doc.pages.splice(index,1);const pos=doc.pages.findIndex(p=>p.id===q.targetId);doc.pages.splice(pos+(q.direction==='after'?1:0),0,m);}else{const [m]=doc.pages.splice(index,1);doc.pages.splice(Math.max(0,Math.min(doc.pages.length,q.index)),0,m);}
  }
 }
 }
 const rule=doc.type==='notebook'&&sorted.findLast(e=>e.kind==='patch'&&e.payload.notebookPaper)?.payload.notebookPaper;
 const images=[];
 if(rule){
  doc.sharedPaper=true;
  const {template,paper,background}=notebookPaper(rule.template,rule.paper,rule.background);
  for(const pg of doc.pages){
   const id='paper-'+pg.id;
   if(background)images.push({...background,id,pageId:pg.id});
   applyPageMeta(pg,{id:pg.id,template,paper:background?{...paper,backgroundId:id}:paper});
  }
 }
 const backgrounds=new Map(doc.pages.filter(p=>p.paper?.backgroundId).map(p=>[p.id,p.paper.backgroundId]));doc.objects=images.concat(reduceObjects(sorted,doc.pages).filter(o=>!o.paperBackground||(!rule&&backgrounds.get(o.pageId)===o.id)));
 doc.study=reduceStudy(sorted);
 doc.study.references=doc.study.references.filter(ref=>!removed.has(ref.pageId));
 const locks=reduceNotebookLock(sorted);if(locks.length){doc.lockTokens=locks;doc.locked=true;}
 const trash=reduceTrash(sorted);
 if(Object.keys(trash).length){
  doc.trashTokens=trash;if(trash.document?.length&&!doc.deleted)doc.trashed=true;
  const pages=doc.pages.filter(pg=>trash[trashTarget('page',pg.id)]?.length);
  if(pages.length){doc.pageOrder=doc.pages.map(pg=>pg.id);doc.trashPages=pages;doc.pages=doc.pages.filter(pg=>!trash[trashTarget('page',pg.id)]?.length);}
  const references=doc.study.references.filter(ref=>trash[trashTarget('reference',ref.id)]?.length);
  if(references.length)doc.trashReferences=references;
  const hidden=new Set(pages.map(pg=>pg.id)),hiddenRefs=doc.study.references.filter(ref=>!trash[trashTarget('reference',ref.id)]?.length&&hidden.has(ref.pageId));
  if(hiddenRefs.length)doc.hiddenPageReferences=hiddenRefs;
  doc.study.references=doc.study.references.filter(ref=>!trash[trashTarget('reference',ref.id)]?.length&&!hidden.has(ref.pageId));
 }
 return reduceSections(doc,sorted);
}

// Chromium caps individual IndexedDB records at roughly 127 MiB. Store each
// PDF as bounded records in one transaction, so a failed write commits neither
// the library metadata nor incomplete original data.
const ORIGINAL_CHUNK=512*1024;
const partKey=(id,n)=>id+':part:'+n;
// Compute integrity before entering IndexedDB transactions (WebKit may
// auto-close a transaction around await crypto.subtle). Original SHA and chunk
// manifests are committed with the bytes atomically.
export async function preparePdfOriginal(input,expected=null,{signal,onProgress=()=>{}}={}){
 const bytes=validatePdf(input);abortIfNeeded(signal);const contentHash=await sha256(bytes);abortIfNeeded(signal);
 if(expected&&expected!==contentHash)throw Error('PDF version/hash mismatch');
 const count=Math.ceil(bytes.length/ORIGINAL_CHUNK),chunkHashes=[];
 for(let i=0;i<count;i++){
  abortIfNeeded(signal);const end=Math.min(bytes.length,(i+1)*ORIGINAL_CHUNK);
  chunkHashes.push(await sha256(bytes.subarray(i*ORIGINAL_CHUNK,end)));
  onProgress({phase:'verifying',loaded:end,total:bytes.length});
 }
 return {version:2,contentHash,size:bytes.length,count,chunkSize:ORIGINAL_CHUNK,chunkHashes};
}
async function writeOriginal(store,id,bytes,descriptor=null){
 const previous=await req(store.get(id)),count=Math.ceil(bytes.length/ORIGINAL_CHUNK);
 if(descriptor&&(descriptor.size!==bytes.length||descriptor.count!==count||descriptor.chunkSize!==ORIGINAL_CHUNK))throw Error('Invalid PDF cache manifest');
 if(previous?.count>count){for(let i=count;i<previous.count;i++)await req(store.delete(partKey(id,i)));}
 for(let i=0;i<count;i++)await req(store.put({id:partKey(id,i),bytes:bytes.slice(i*ORIGINAL_CHUNK,Math.min(bytes.length,(i+1)*ORIGINAL_CHUNK))}));
 await req(store.put({id,size:bytes.length,count,...(descriptor||{})}));
}
async function readOriginal(store,id){const meta=await req(store.get(id));if(!meta)return null;if(meta.bytes)return asBytes(meta.bytes);if(!Number.isInteger(meta.count)||meta.count<1||!Number.isInteger(meta.size)||meta.size>MAX_PDF_BYTES)throw new Error('Invalid cached PDF');const out=new Uint8Array(meta.size);let offset=0;for(let i=0;i<meta.count;i++){const row=await req(store.get(partKey(id,i)));if(!row?.bytes)throw new Error('Incomplete cached PDF');const part=asBytes(row.bytes);if(!part.length||offset+part.length>out.length)throw new Error('Corrupt cached PDF');out.set(part,offset);offset+=part.length;}if(offset!==out.length)throw new Error('Incomplete cached PDF');return out;}
export class Library {
 constructor({name=DB}={}) {this.name=name;this.db=null;}
 async open(){if(this.db)return this;this.opening??=new Promise((ok,fail)=>{const r=indexedDB.open(this.name,1);r.onupgradeneeded=()=>{const db=r.result;const ev=db.createObjectStore('events',{keyPath:'id'});ev.createIndex('doc','docId');db.createObjectStore('docs',{keyPath:'id'});db.createObjectStore('bytes',{keyPath:'id'});db.createObjectStore('state')};r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);});
  try{const db=await this.opening;this.db??=watchClosed(db,gone=>{if(this.db===gone)this.db=null;});}finally{this.opening=null;}return this;}
 async _run(stores,mode,f){await this.open();let t;try{t=this.db.transaction(stores,mode);}catch(e){if(!isClosed(e))throw e;this.db=null;await this.open();t=this.db.transaction(stores,mode);}const finished=done(t);try{const result=await f(t);await finished;return result;}catch(e){try{t.abort();}catch{}try{await finished;}catch{}throw e;}}
 async list({includeDeleted=false,includeTrashed=false}={}){return this._run(['docs'],'readonly',async t=>(await req(t.objectStore('docs').getAll())).filter(x=>includeDeleted||!x.deleted&&(includeTrashed||!x.trashed)).sort((a,b)=>b.updatedAt-a.updatedAt));}
 async get(id){return this._run(['docs'],'readonly',t=>req(t.objectStore('docs').get(id)));}
 async bytes(id){const data=await this._run(['bytes'],'readonly',t=>readOriginal(t.objectStore('bytes'),id));if(!data)return null;const doc=await this.get(id);if(!doc||doc.type!=='pdf'||data.length!==doc.size||await sha256(data)!==doc.contentHash)throw Error('PDF original failed integrity verification. Reimport the verified original.');return data;}
 async putBytes(id,bytes,options={}){const doc=await this.get(id);if(!doc||doc.type!=='pdf'||doc.deleted||doc.trashed)throw new Error('No PDF document');bytes=validatePdf(bytes);if(bytes.length!==doc.size)throw Error('PDF version/hash mismatch');const descriptor=await preparePdfOriginal(bytes,doc.contentHash,options);abortIfNeeded(options.signal);return this._run(['bytes'],'readwrite',t=>writeOriginal(t.objectStore('bytes'),id,bytes,descriptor));}
 async pdfByteSource(id,{signal,onProgress=()=>{},maxCachedChunks=3}={}){
  abortIfNeeded(signal);const doc=await this.get(id);if(!doc||doc.type!=='pdf'||doc.deleted||doc.trashed)throw Error('No PDF document');
  let meta=await this._run(['bytes'],'readonly',t=>req(t.objectStore('bytes').get(id)));if(!meta)return null;
  if(meta.version!==2){
   // Legacy cache migration does not trust unverified ranges. Verify the
   // entire old original once, then atomically upgrade its local chunk hashes.
   let bytes=await this.bytes(id);abortIfNeeded(signal);const descriptor=await preparePdfOriginal(bytes,doc.contentHash,{signal,onProgress});
   abortIfNeeded(signal);await this._run(['bytes'],'readwrite',t=>writeOriginal(t.objectStore('bytes'),id,bytes,descriptor));bytes=null;
   meta=await this._run(['bytes'],'readonly',t=>req(t.objectStore('bytes').get(id)));
  }
  validatePdfRangeMeta(meta,doc,ORIGINAL_CHUNK,MAX_PDF_BYTES);
  return new VerifiedPdfByteSource(meta,{signal,maxCachedChunks,onProgress,sha256,readChunk:async i=>(await this._run(['bytes'],'readonly',t=>req(t.objectStore('bytes').get(partKey(id,i)))))?.bytes});
 }
 async hasCachedOriginal(id){const meta=await this._run(['bytes'],'readonly',t=>req(t.objectStore('bytes').get(id)));return Boolean(meta);}
 async evictPdfBytes(id){const doc=await this.get(id);if(!doc||doc.type!=='pdf'||doc.deleted)throw Error('PDF unavailable');return this._run(['bytes'],'readwrite',async t=>{const store=t.objectStore('bytes'),meta=await req(store.get(id));if(meta?.count>0&&Number.isSafeInteger(meta.count)&&meta.count<=Math.ceil(MAX_PDF_BYTES/ORIGINAL_CHUNK))for(let i=0;i<meta.count;i++)await req(store.delete(partKey(id,i)));await req(store.delete(id));});}
 async events(id){return this._run(['events'],'readonly',t=>id?req(t.objectStore('events').index('doc').getAll(id)):req(t.objectStore('events').getAll()));}
 async _write(kind,docId,payload,bytes,asset,descriptor=null,lockTokens=null){const e={id:uuid(),docId,kind,payload,clock:Date.now()};return this._run(['events','docs','bytes','state'],'readwrite',async t=>{const state=t.objectStore('state');if(lockTokens){const live=await req(t.objectStore('docs').get(docId));if(!live||live.deleted||live.trashed||JSON.stringify(live.lockTokens||[])!==JSON.stringify(lockTokens))throw Error('Notebook lock changed. Unlock and reopen.');}const clock=await req(state.get('clock'))||0;e.clock=Math.max(e.clock,clock+1);await req(state.put(e.clock,'clock'));const ev=t.objectStore('events');await req(ev.add(e));const doc=reduceEvents(await req(ev.index('doc').getAll(docId)));if(!doc)throw new Error('Document not found');await req(t.objectStore('docs').put(doc));if(bytes)await writeOriginal(t.objectStore('bytes'),docId,bytes,descriptor);if(asset)await req(t.objectStore('bytes').put({id:'asset:'+docId+':'+asset.hash,bytes:asset.bytes}));return doc;});}
 async mergeEvents(events,{provider,now=Date.now()}={}){return this._run(['events','docs','state'],'readwrite',async t=>{const ev=t.objectStore('events'),docs=t.objectStore('docs'),state=t.objectStore('state'),affected=new Set();let clock=await req(state.get('clock'))||0;for(const raw of events){const e=safeEvent(raw);if(e.clock>now+FAR_AHEAD)throw new Error('Invalid future event clock');const old=await req(ev.get(e.id));if(old){if(JSON.stringify(old)!==JSON.stringify(e))throw new Error('Conflicting library event identity');continue;}await req(ev.add(e));affected.add(e.docId);clock=Math.max(clock,e.clock);}
 for(const id of affected){const doc=reduceEvents(await req(ev.index('doc').getAll(id)));if(doc){await req(docs.put(doc));}}
 await req(state.put(clock,'clock'));return [...affected];});}
 /** This device's date was far ahead for a while and is right again. What was written meanwhile, and never left this device,
  * gets today's date, in the same order; the words stay as they are. sent(event, folder): it may have left. */
 async settleDates(now,sent){
  const limit=now+FAR_AHEAD;if(!((await this.cacheState('clock'))>limit))return 0;
  return this._run(['events','docs','state'],'readwrite',async t=>{
   const events=t.objectStore('events'),docs=t.objectStore('docs'),state=t.objectStore('state'),all=await req(events.getAll()),keys=(await req(state.getAllKeys())).filter(k=>typeof k==='string'&&k.startsWith('folder-events-v1:')),shelves=new Map();
   for(const key of keys)shelves.set(key,await req(state.get(key))||[]);
   const rows=[...all.map(e=>({e})),...[...shelves].flatMap(([key,list])=>list.map(e=>({e,key})))],late=rows.filter(r=>r.e.clock>limit).sort((a,b)=>sortEvents(a.e,b.e));
   if(late.some(r=>sent(r.e,r.key?.slice('folder-events-v1:'.length))))return 0;
   let clock=rows.reduce((n,{e})=>e.clock>limit?n:Math.max(n,e.clock),now);const touched=new Set(),given=new Map();
   // A folder made before signing in stands in two lists, with one id: it gets one date.
   for(const {e,key} of late){if(!given.has(e.id))given.set(e.id,++clock);e.clock=given.get(e.id);if(!key){await req(events.put(e));touched.add(e.docId);}}
   for(const key of new Set(late.map(r=>r.key).filter(Boolean)))await req(state.put(mergeFolderEvents([],shelves.get(key)),key));
   for(const id of touched){const doc=reduceEvents(await req(events.index('doc').getAll(id)));if(doc)await req(docs.put(doc));}
   await req(state.put(clock,'clock'));return late.length;
  });
 }
 async createCourseNotebook(id,context,binding){
  const course=cleanCourseContext(context);if(!/^course-[a-f0-9]{32}$/.test(id)||binding?.provider!=='google'||!binding.accountId)throw Error('Invalid course notebook binding');
  return this._run(['events','docs','state'],'readwrite',async t=>{const docs=t.objectStore('docs'),state=t.objectStore('state'),old=await req(docs.get(id)),b=await req(state.get('binding:'+id));
    if(b&&(b.provider!==binding.provider||b.accountId!==binding.accountId))throw Error('Course notebook belongs to another account');
    if(old){if(old.deleted||old.trashed||old.course?.courseId!==course.courseId||(old.course.generation||0)!==(course.generation||0)||!b)throw Error('Course notebook unavailable; no duplicate created');return old;}
    const e={id:uuid(),docId:id,kind:'create',payload:{type:'notebook',title:course.courseTitle,provider:'google',course,pages:[]},clock:Math.max(Date.now(),(await req(state.get('clock'))||0)+1)};
    await req(state.put(e.clock,'clock'));await req(state.put(binding,'binding:'+id));await req(t.objectStore('events').add(e));const doc=reduceEvents([e]);await req(docs.put(doc));return doc;
  });
 }
 async ensureCoursePages(id,entries,binding,{lockTokens=null}={}){
  if(!Array.isArray(entries)||entries.length>3000)throw Error('Invalid course template');
  return this._run(['events','docs','state'],'readwrite',async t=>{
   const docs=t.objectStore('docs'),state=t.objectStore('state'),events=t.objectStore('events'),doc=await req(docs.get(id)),b=await req(state.get('binding:'+id));
   if(!doc?.course||doc.deleted||doc.trashed||b?.provider!==binding.provider||b.accountId!==binding.accountId)throw Error('Course notebook unavailable');
   if(lockTokens&&JSON.stringify(doc.lockTokens||[])!==JSON.stringify(lockTokens))throw Error('Notebook lock changed. Unlock and reopen.');
   const known=new Set([...doc.pages,...(doc.trashPages||[])].map(p=>p.id)),prior=await req(events.index('doc').getAll(id)),removed=new Set(prior.filter(e=>e.kind==='page-delete').map(e=>e.payload.id));
   let clock=Math.max(Date.now(),(await req(state.get('clock'))||0)),afterId=null,beforeId=null,changed=false;
   const virtual=[...doc.pages],desired=[...new Map(entries.map(item=>[item.pageId,item])).values()];
   let batch=[],batchBytes=0;
   const flush=async()=>{if(!batch.length)return;const ev={id:uuid(),docId:id,kind:'course-template',payload:{pages:batch,afterId,beforeId},clock:++clock};await req(events.add(ev));prior.push(ev);batch=[];batchBytes=0;changed=true;};
   const sectionMatches=(a,b)=>a?.dayId===b?.dayId&&a?.topicId===b?.topicId;
   // Only insert missing starter pages. Existing starter and learner-added
   // pages are never reordered or overwritten. Prefer a same-day anchor,
   // including all its learner pages, then adjacent canonical day anchors.
   for(let i=0;i<desired.length;i++){
    const item=desired[i];if(known.has(item.pageId)||removed.has(item.pageId))continue;
    const pg=page('ruled',item.pageId,item.context);if(pg.context.courseId!==doc.course.courseId)throw Error('Course page identity mismatch');
    const earlier=desired.slice(0,i).reverse().filter(s=>known.has(s.pageId)),later=desired.slice(i+1).filter(s=>known.has(s.pageId));
    const previousSame=earlier.find(s=>s.context.dayId===pg.context.dayId),nextSame=later.find(s=>s.context.dayId===pg.context.dayId);
    let pos=-1;
    const lastIndex=predicate=>{for(let j=virtual.length-1;j>=0;j--)if(predicate(virtual[j]))return j;return -1;};
    const afterSection=s=>lastIndex(p=>sectionMatches(p.context,s.context))+1;
    if(previousSame)pos=afterSection(previousSame);
    else if(nextSame)pos=virtual.findIndex(p=>p.id===nextSame.pageId);
    else {const lastSameDay=lastIndex(p=>p.context?.dayId===pg.context.dayId);if(lastSameDay>=0)pos=lastSameDay+1;}
    if(pos<0&&earlier.length)pos=afterSection(earlier[0]);
    if(pos<0&&later.length)pos=virtual.findIndex(p=>p.id===later[0].pageId);
    if(pos<0)pos=virtual.length;
    const size=new TextEncoder().encode(JSON.stringify(pg)).length,last=batch.at(-1);
    if(batch.length&&(batch.length>=100||batchBytes+size>512*1024||virtual[pos-1]?.id!==last.id))await flush();
    if(!batch.length){afterId=virtual[pos-1]?.id||null;beforeId=virtual[pos]?.id||null;}
    virtual.splice(pos,0,pg);batch.push(pg);batchBytes+=size;known.add(pg.id);
   }
   await flush();
   if(!changed)return doc;
   await req(state.put(clock,'clock'));const updated=reduceEvents(prior);await req(docs.put(updated));return updated;
  });
 }
 // One user-invoked request may be delivered more than once by a launcher.
 // The notebook and request receipt share a transaction. Retry opens the
 // existing note, never silently creates a second one or changes its owner.
 async createQuickNote(requestId,title,{binding=null,template='ruled',authorizeCreate=()=>true}={}){
  if(typeof requestId!=='string'||!/^[-\w]{1,90}$/.test(requestId))throw Error('Invalid quick note request');
  if(binding&&(!['google','microsoft'].includes(binding.provider)||typeof binding.accountId!=='string'||!binding.accountId))throw Error('Invalid quick note destination');
  return this._run(['events','docs','state'],'readwrite',async t=>{
   const state=t.objectStore('state'),docs=t.objectStore('docs'),events=t.objectStore('events'),key='quick-note:'+requestId,prior=await req(state.get(key));
   if(prior){const doc=await req(docs.get(prior.id)),stored=await req(state.get('binding:'+prior.id));if(!doc||doc.deleted||doc.trashed||(binding?stored?.provider!==binding.provider||stored?.accountId!==binding.accountId:!!stored))throw Error('Quick note request already used by another notebook or account');return doc;}
   if(!authorizeCreate())throw Error('Read-only workspace: new quick note was not created');
   const id=uuid(),clock=Math.max(Date.now(),(await req(state.get('clock'))||0)+1),e={id:uuid(),docId:id,kind:'create',clock,payload:{type:'notebook',title:safeTitle(title),provider:binding?.provider||null,pages:[page(template)]}};
   await req(state.put(clock,'clock'));if(binding)await req(state.put({provider:binding.provider,accountId:binding.accountId},'binding:'+id));
   await req(events.add(e));const doc=reduceEvents([e]);await req(docs.put(doc));await req(state.put({id},key));return doc;
  });
 }
 async createBoundNotebook(title,template,binding,{paper=null,pages=1,sectionPlaceholder=false,sectionTitle='Untitled section',initialSectionType='handwritten'}={}){
  if(binding?.provider!=='google'||!binding.accountId)throw Error('Connect Google Drive first');
  const id=uuid();
  return this._run(['events','docs','state'],'readwrite',async t=>{
   const state=t.objectStore('state'),clock=Math.max(Date.now(),(await req(state.get('clock'))||0)+1);
   const pg=page(template,uuid(),null,paper),sectionV1=sectionPlaceholder||initialSectionType!=='handwritten'?cleanSectionOperation({v:1,op:'create',id:DEFAULT_SECTION,title:sectionTitle,type:initialSectionType,pageId:pg.id,placeholder:sectionPlaceholder}):null;
   const event={id:uuid(),docId:id,kind:'create',clock,payload:{type:'notebook',title,provider:binding.provider,pages:[pg,...morePages(pages,template,paper)],...(sectionV1?{sectionV1}:{})}};
   await req(state.put(clock,'clock'));await req(state.put(binding,'binding:'+id));await req(t.objectStore('events').add(event));const doc=reduceEvents([event]);await req(t.objectStore('docs').put(doc));return doc;
  });
 }
 // Import a validated, independent archive snapshot atomically. Ink is staged
 // under its fresh ID before publishing this metadata; no half-document is
 // visible/syncable if an import is interrupted before this transaction.
 async importArchiveSnapshot(id,snapshot){
  if(!/^[-\w]{1,90}$/.test(id)||!snapshot||!['pdf','notebook'].includes(snapshot.type))throw Error('Invalid archive destination');
  const pages=snapshot.pages.map(storedPage),ids=new Set(pages.map(p=>p.id)),archivedSections=snapshot.type==='notebook'?cleanArchiveSections(snapshot.sections,pages.map(p=>p.id)):[];
  if(!pages.length||ids.size!==pages.length)throw Error('Invalid archive pages');
  const objects=snapshot.objects.map(cleanObject),refs=snapshot.references.map(cleanReference);
  if(objects.some(o=>!ids.has(o.pageId))||refs.some(r=>r.pageId!=null&&!ids.has(r.pageId)))throw Error('Archive page not found');
  const bytes=snapshot.bytes?validatePdf(snapshot.bytes):null,descriptor=bytes?await preparePdfOriginal(bytes):null,hash=descriptor?.contentHash||null;
  if(snapshot.type==='pdf'&&!bytes||snapshot.type==='notebook'&&bytes)throw Error('Archive original mismatch');
  let assetBytes=new Map();for(const o of objects.filter(o=>o.assetHash)){const data=validateAsset(snapshot.assets.get(o.assetHash),o);if(await sha256(data)!==o.assetHash)throw Error('Archive media integrity mismatch');assetBytes.set(o.assetHash,data);}
  return this._run(['events','docs','bytes','state'],'readwrite',async t=>{
   const state=t.objectStore('state'),docs=t.objectStore('docs'),events=t.objectStore('events'),store=t.objectStore('bytes');
   if(await req(docs.get(id)))throw Error('Archive destination exists');
   let clock=Math.max(Date.now(),(await req(state.get('clock'))||0)+1),all=[];
   const add=async(kind,payload)=>{const e={id:uuid(),docId:id,clock:clock++,kind,payload};await req(events.add(safeEvent(e)));all.push(e);};
   await add('create',{type:snapshot.type,title:snapshot.title,pages,provider:null,...(snapshot.archiveCourse?{archiveCourse:cleanCourseContext(snapshot.archiveCourse)}:{}),...(bytes?{contentHash:hash,size:bytes.length}:{})});
   // Archives contain materialized pages. Restore their shared default too,
   // without changing archives from versions that allowed mixed paper.
   const shared=snapshot.type==='notebook'&&snapshot.sharedPaper===true;
   if(shared){
    const {template,paper}=pages[0],image=paper?.backgroundId&&objects.find(o=>o.paperBackground&&o.pageId===pages[0].id&&o.id===paper.backgroundId);
    if(paper?.backgroundId&&!image)throw Error('Archive paper image missing');
    await add('patch',{notebookPaper:notebookPaper(template,paper,image)});
   }
   for(const object of objects)if(!shared||!object.paperBackground)await add('object-add',{object});
   await add('study-organize',cleanOrganization(snapshot.organization));
   for(const reference of refs)await add('study-add',{reference});
   let afterId=null;
   for(const sec of archivedSections){
    // A record-only section can have no remaining visible page. The original
    // section identity/history stays intact; recover a page explicitly later.
    const anchor=sec.pageIds[0]||'archive-recovery-anchor';
    await add('patch',{sectionV1:{v:1,op:'create',id:sec.id,title:sec.title,type:sec.type,pageId:anchor,afterId}});
    for(const pg of sec.pageIds.slice(1))await add('patch',{sectionV1:{v:1,op:'assign',id:sec.id,pageId:pg}});
    for(const [collection,records] of Object.entries(sec.records))for(const [recordId,value] of Object.entries(records))await add('patch',{sectionV1:{v:1,op:'record',id:sec.id,collection,recordId,value}});
    afterId=sec.id;
   }
   for(const trash of snapshot.trash)await add('patch',{trash:{...trash,action:'trash'}});
   if(bytes)await writeOriginal(store,id,bytes,descriptor);
   for(const [hash,bytes] of assetBytes)await req(store.put({id:'asset:'+id+':'+hash,bytes}));
   const doc=reduceEvents(all);await req(docs.put(doc));await req(state.put(clock,'clock'));return doc;
  });
 }
 async createNotebook(title,template='blank',{provider=null,paper=null,pages=1,sectionPlaceholder=false,sectionTitle='Untitled section',initialSectionType='handwritten'}={}){
  const pg=page(template,uuid(),null,paper),sectionV1=sectionPlaceholder||initialSectionType!=='handwritten'?cleanSectionOperation({v:1,op:'create',id:DEFAULT_SECTION,title:sectionTitle,type:initialSectionType,pageId:pg.id,placeholder:sectionPlaceholder}):null;
  return this._write('create',uuid(),{type:'notebook',title,provider,pages:[pg,...morePages(pages,template,paper)],...(sectionV1?{sectionV1}:{})});
 }
 /** A new notebook with its pages' contents, in one transaction. pages: [[object,…],…] */
 async createFilledNotebook(title,pages,{template='blank',paper=null,source=null,assets=new Map()}={}){
  const id=uuid(),made=(pages.length?pages:[[]]).map(()=>page(template,uuid(),null,paper)),objects=pages.flatMap((list,i)=>list.map(o=>cleanObject({...o,id:uuid(),pageId:made[i].id}))),media=[];
  for(const [hash,data] of assets){const o=objects.find(x=>x.assetHash===hash);if(!o)continue;const bytes=validateAsset(asBytes(data),o);if(await sha256(bytes)!==hash)throw Error('Media hash mismatch');media.push({id:'asset:'+id+':'+hash,bytes});}
  if(objects.some(o=>o.assetHash&&!assets.has(o.assetHash)))throw Error('Media bytes required');
  return this._run(['events','docs','bytes','state'],'readwrite',async t=>{
   const events=t.objectStore('events'),state=t.objectStore('state');let clock=Math.max(Date.now(),(await req(state.get('clock'))||0)+1);const all=[],add=async(kind,payload)=>{const e={id:uuid(),docId:id,kind,payload,clock:clock++};await req(events.add(safeEvent(e)));all.push(e);};
   await add('create',{type:'notebook',title:safeTitle(title),provider:null,pages:made,...(source?{source}:{})});for(const object of objects)await add('object-add',{object});
   for(const row of media)await req(t.objectStore('bytes').put(row));await req(state.put(clock,'clock'));const doc=reduceEvents(all);await req(t.objectStore('docs').put(doc));return doc;
  });
 }
 // Several notebooks and their folders at once, or nothing: a starter workspace, or a folder's structure again
 // (starter-notebooks.js). They begin on this device and join the person's storage like any other new notebook.
 // note, if given, is kept with them in the same step.
 async addPlan(make,{binding=null,note=null,onlyIfEmpty=false}={}){
  const scope='folder-events-v1:'+folderScope(binding);
  return this._run(['events','docs','state'],'readwrite',async t=>{
   const events=t.objectStore('events'),docs=t.objectStore('docs'),state=t.objectStore('state'),rows=await req(state.get(scope))||[];
   if(onlyIfEmpty&&(await req(docs.getAll())).some(d=>!d.deleted&&!d.trashed))return null;
   const clock=rows.reduce((n,e)=>Math.max(n,e.clock+1),Math.max(Date.now(),(await req(state.get('clock'))||0)+1)),plan=make({uuid,clock}),made=[];
   for(const d of plan.docs){for(const e of d.events)await req(events.add(safeEvent(e)));const doc=reduceEvents(d.events);if(!doc||doc.id!==d.id)throw Error('Invalid notebook plan');await req(docs.add(doc));made.push(doc);}
   const folders=plan.folders.map(cleanFolderEvent);if(folders.length)await req(state.put(mergeFolderEvents(rows,folders),scope));
   await req(state.put(plan.clock,'clock'));if(note)await req(state.put(note.value(made,folders),note.key));return {docs:made,folders:folders.map(e=>({id:e.folderId,name:e.name}))};
  });
 }
 // Atomic, account/lock-scoped metadata edits. Compare ordinary operation
 // revisions inside IndexedDB rather than trusting a stale editor projection.
 async _sectionMutation(id,authority,make){
  if(!authority||!Array.isArray(authority.lockTokens)||!('binding' in authority))throw Error('Missing section authority');
  return this._run(['events','docs','state'],'readwrite',async t=>{
   const state=t.objectStore('state'),docs=t.objectStore('docs'),events=t.objectStore('events'),doc=await req(docs.get(id)),binding=await req(state.get('binding:'+id))||null;
   if(!doc||doc.deleted||doc.trashed||doc.type!=='notebook'||folderScope(binding)!==folderScope(authority.binding)||(!binding&&doc.provider)||JSON.stringify(doc.lockTokens||[])!==JSON.stringify(authority.lockTokens))throw Error('Notebook or account changed. Reopen section.');
   const prior=await req(events.index('doc').getAll(id)),latest=reduceEvents(prior),operations=await make(latest,prior);
   if(!operations?.length)return latest;
   let clock=Math.max(Date.now(),(await req(state.get('clock'))||0)+1);
   for(const item of operations){const e={id:uuid(),docId:id,kind:item.kind,clock:clock++,payload:item.payload};await req(events.add(safeEvent(e)));prior.push(e);}
   const updated=reduceEvents(prior);await req(docs.put(updated));await req(state.put(clock-1,'clock'));return updated;
  });
 }
 async createSection(id,{title,type='handwritten',afterPageId,replacePlaceholder=false},authority){
  title=cleanSectionTitle(title);type=sectionType(type);if(!knownSectionType(type))throw Error('Template unavailable');
  return this._sectionMutation(id,authority,latest=>{
   const anchor=latest.pages.find(p=>p.id===afterPageId);if(!anchor)throw Error('Section page changed');
   const previous=sectionForPage(latest,anchor.id);
   if(replacePlaceholder&&previous?.placeholder&&!previous.course&&previous.pageIds.length===1&&previous.pageIds[0]===anchor.id)return [{kind:'patch',payload:{sectionV1:{v:1,op:'replace',id:previous.id,title,type}}}];
   const last=latest.pages.find(p=>p.id===previous?.pageIds.at(-1))||anchor;
   const sectionId=uuid(),pg=page(anchor.template,uuid(),latest.course?anchor.context:null,withoutBackground(anchor.paper));
   return [{kind:'page-add',payload:{page:pg,afterId:last.id,sectionV1:{v:1,op:'create',id:sectionId,title,type,pageId:pg.id,afterId:previous?.id||null}}}];
  });
 }
 async recoverSectionPage(id,sectionId,authority){
  return this._sectionMutation(id,authority,(doc,prior)=>{
   const section=sectionsFor(doc).find(s=>s.id===sectionId);if(!section||section.pageIds.length)throw Error('Section changed. Reopen it.');
   const source=prior.find(e=>e.payload?.sectionV1?.op==='create'&&e.payload.sectionV1.id===sectionId)?.payload?.page;
   if(doc.course&&!source?.context)throw Error('Restore the original course page in Trash to recover this section.');
   const anchor=doc.pages[0]||source,pg=page(anchor?.template||'ruled',uuid(),doc.course?source.context:null,withoutBackground(anchor?.paper));
   return [{kind:'page-add',payload:{page:pg,afterId:doc.pages.at(-1)?.id||null,sectionV1:{v:1,op:'assign',id:sectionId,pageId:pg.id}}}];
  });
 }
 async changeSection(id,operation,authority){
  const o=cleanSectionOperation({v:1,...operation});
  if(!['rename','convert','move'].includes(o.op))throw Error('Invalid section edit');
  return this._sectionMutation(id,authority,doc=>{
   const section=sectionsFor(doc).find(s=>s.id===o.id);if(!section||section.course)throw Error('Course template sections keep their course identity.');
   if(o.op==='convert'&&(!knownSectionType(o.type)||!canConvertSection(section,o.type)))throw Error('That conversion would hide existing structured content. Keep this section or choose a compatible template.');
   if(o.op==='move'&&(doc.course||!sectionsFor(doc).some(s=>s.id===o.targetId)))throw Error('Course section order is supplied by the course.');
   return [{kind:'patch',payload:{sectionV1:o}}];
  });
 }
 async putSectionRecord(id,sectionId,collection,recordId,value,authority,expected=undefined){
  const o=cleanSectionOperation({v:1,op:'record',id:sectionId,collection,recordId,value});
  return this._sectionMutation(id,authority,doc=>{
   if(!sectionsFor(doc).some(s=>s.id===sectionId&&s.pageIds.length))throw Error('Section no longer available');
   if(doc.sectionRecordTombstones?.includes(JSON.stringify([sectionId,collection,recordId])))throw Error('Record was deleted. Use a fresh identity.');
   const prior=recordCurrent(doc,sectionId,collection,recordId);if(!recordMatches(prior,expected))throw Error('Record changed elsewhere. Reopen or retry.');
   const was=recordHistory(collection,prior,o.value);return [{kind:'patch',payload:{sectionV1:was?{...o,was}:o}}];
  });
 }
 /** Several records of one section, all or none, for the price of one: rows of {collection, id, value, expected}. */
 async putSectionRecords(id,sectionId,rows,authority){
  const operations=rows.map(r=>cleanSectionOperation({v:1,op:'record',id:sectionId,collection:r.collection,recordId:r.id,value:r.value}));
  return this._sectionMutation(id,authority,doc=>{
   if(!sectionsFor(doc).some(s=>s.id===sectionId&&s.pageIds.length))throw Error('Section no longer available');
   for(const r of rows){
    if(doc.sectionRecordTombstones?.includes(JSON.stringify([sectionId,r.collection,r.id])))throw Error('Record was deleted. Use a fresh identity.');
    if(!recordMatches(recordCurrent(doc,sectionId,r.collection,r.id),r.expected))throw Error('Record changed elsewhere. Reopen or retry.');
   }
   return operations.map(o=>({kind:'patch',payload:{sectionV1:o}}));
  });
 }
 async deleteSectionRecord(id,sectionId,collection,recordId,authority,expected=undefined){
  const o=cleanSectionOperation({v:1,op:'delete-record',id:sectionId,collection,recordId});
  return this._sectionMutation(id,authority,doc=>{
   if(!sectionsFor(doc).some(s=>s.id===sectionId))throw Error('Section no longer available');
   if(!recordMatches(recordCurrent(doc,sectionId,collection,recordId),expected))throw Error('Record changed elsewhere. Reopen or retry.');
   return [{kind:'patch',payload:{sectionV1:o}}];
  });
 }
 // Folder catalogs are independent, immutable per-account events. The catalog
 // has no document content, and deleting a folder cannot delete documents.
 async folderEvents(binding=null){return this.cacheState('folder-events-v1:'+folderScope(binding)).then(rows=>mergeFolderEvents([],rows||[]));}
 async mergeFolderEvents(binding,incoming){
  const key='folder-events-v1:'+folderScope(binding);
  return this._run(['state'],'readwrite',async t=>{const st=t.objectStore('state'),rows=mergeFolderEvents(await req(st.get(key))||[],incoming);await req(st.put(rows,key));return rows;});
 }
 async changeFolder(binding,op,{id=uuid(),name,lock}={}){
  const key='folder-events-v1:'+folderScope(binding);
  return this._run(['state'],'readwrite',async t=>{
   const st=t.objectStore('state'),rows=await req(st.get(key))||[],current=reduceFolders(rows).find(f=>f.id===id);
   if(op==='create'&&current?.created&&!current.deleted)return current;
   if(current?.deleted||op!=='create'&&!current?.created)throw Error('Folder no longer available.');
   const clock=rows.reduce((n,e)=>Math.max(n,e.clock+1),Math.max(Date.now(),(await req(st.get('clock'))||0)+1));
   const ev=cleanFolderEvent({v:1,id:uuid(),folderId:id,clock,op,...(op==='delete'?{}:op==='lock'?{lock}:{name:cleanFolderName(name)})});
   await req(st.put(mergeFolderEvents(rows,[ev]),key));await req(st.put(clock,'clock'));return reduceFolders([...rows,ev]).find(f=>f.id===id);
  });
 }
 async setDocumentFolder(id,folderId,authority={}){return (await this.setDocumentsFolder([{id,...authority}],folderId))[0];}
 async setDocumentsFolder(items,folderId){
  if(!Array.isArray(items)||!items.length||items.length>500||folderId!==null&&(typeof folderId!=='string'||!/^[-\w]{1,80}$/.test(folderId)))throw Error('Invalid folder move');
  if(new Set(items.map(i=>i.id)).size!==items.length)throw Error('Duplicate folder move item');
  return this._run(['events','docs','state'],'readwrite',async t=>{
   const st=t.objectStore('state'),ed=t.objectStore('events'),ds=t.objectStore('docs');
   for(const item of items){
    const doc=await req(ds.get(item.id)),liveBinding=await req(st.get('binding:'+item.id))||null;
    if(!doc||doc.deleted||doc.trashed||folderScope(item.binding)!==folderScope(liveBinding)||(!liveBinding&&doc.provider)||JSON.stringify(doc.lockTokens||[])!==JSON.stringify(item.lockTokens||[]))throw Error('Notebook or account changed. Reopen folder action.');
    if(folderId!==null&&!reduceFolders(await req(st.get('folder-events-v1:'+folderScope(item.binding)))||[]).some(f=>f.id===folderId&&f.created&&!f.deleted))throw Error('Folder no longer available in this storage account.');
   }
   let clock=Math.max(Date.now(),(await req(st.get('clock'))||0)+1);const updated=[];
   for(const item of items){const ev={id:uuid(),docId:item.id,kind:'patch',clock:clock++,payload:{folderV1:{v:1,id:folderId}}};await req(ed.add(safeEvent(ev)));const doc=reduceEvents(await req(ed.index('doc').getAll(item.id)));await req(ds.put(doc));updated.push(doc);}
   await req(st.put(clock-1,'clock'));return updated;
  });
 }
 // A web Picker PDF is never temporarily visible as an unbound local
 // document. The original, initial page manifest and old account's binding
 // commit atomically; a lost browser authorization aborts the transaction.
 async importBoundWebPdf(name,bytes,{binding,source,pageCount,signal,onProgress,authorize}={}){
  const provider=binding?.provider,idPattern=provider==='google'?/^[-\w]{1,200}$/:/^[A-Za-z0-9_.!:-]{1,512}$/;
  if(!['google','microsoft'].includes(provider)||typeof binding.accountId!=='string'||!idPattern.test(binding.accountId)||
    source?.provider!==provider||typeof source.id!=='string'||!idPattern.test(source.id)||
    !Number.isSafeInteger(pageCount)||pageCount<1||pageCount>10000||typeof authorize!=='function')throw Error('Invalid private cloud PDF import.');
  const guard=()=>{abortIfNeeded(signal);if(authorize()!==true)throw Error('Private storage account changed during import.');};
  guard();bytes=validatePdf(bytes);const descriptor=await preparePdfOriginal(bytes,null,{signal,onProgress});guard();
  return this._storeBoundPdf(name,bytes,descriptor,binding,{provider,id:source.id},pageCount,guard);
 }
 // Neither a Picker import nor a link download may appear in the library
 // without its owner, even for a single background sync.
 async _storeBoundPdf(name,bytes,descriptor,binding,origin,pageCount,guard){
  const {provider,accountId}=binding,owner={provider,accountId};
  if(!['google','microsoft'].includes(provider)||typeof accountId!=='string'||!accountId||
     !Number.isSafeInteger(pageCount)||pageCount<1||pageCount>10000)throw Error('Invalid PDF destination or page count.');
  const id=uuid(),pages=Array.from({length:pageCount},(_,i)=>page('blank','pdf-'+(i+1)));
  return this._run(['events','docs','bytes','state'],'readwrite',async t=>{
   guard();const state=t.objectStore('state'),clock=Math.max(Date.now(),(await req(state.get('clock'))||0)+1);
   guard();const e={id:uuid(),docId:id,clock,kind:'create',payload:{type:'pdf',title:safeTitle(name).replace(/\.pdf$/i,''),provider,source:origin,contentHash:descriptor.contentHash,size:bytes.length,pages}};
   await req(state.put(clock,'clock'));await req(state.put(owner,'binding:'+id));
   await req(t.objectStore('events').add(e));const doc=reduceEvents([e]);await req(t.objectStore('docs').put(doc));
   await writeOriginal(t.objectStore('bytes'),id,bytes,descriptor);guard();return doc;
  });
 }
 async importPdf(name,bytes,{provider=null,source=null,webUrl=null,signal,onProgress,destination,pageCount}={}){
  bytes=validatePdf(bytes);if(webUrl)source={...(source||{}),webUrl:sourceUrl(webUrl)};
  const descriptor=await preparePdfOriginal(bytes,null,{signal,onProgress});
  await destination?.check();abortIfNeeded(signal);
  if(destination?.binding)return this._storeBoundPdf(name,bytes,descriptor,destination.binding,source,pageCount,()=>abortIfNeeded(signal));
  return this._write('create',uuid(),{type:'pdf',title:safeTitle(name).replace(/\.pdf$/i,''),provider,source,contentHash:descriptor.contentHash,size:bytes.length,pages:[]},bytes,null,descriptor);
 }
 async update(id,patch){const doc=await this.get(id);if(!doc||doc.deleted||doc.trashed)throw new Error('Document not found');const clean={};for(const key of ['title','provider','source'])if(key in patch)clean[key]=patch[key];if(doc.type==='pdf'&&'pages'in patch&&Array.isArray(patch.pages)&&doc.pages.length===0)clean.pages=patch.pages.map((p,i)=>({id:p.id||`pdf-${i+1}`,template:'blank'}));return this._write('patch',id,clean);}
 async addPage(id,template='blank',afterId=null,{context=null,pageId=uuid(),paper=null,lockTokens=null,sectionId=null}={}){
 const doc=await this.get(id);if(doc?.type!=='notebook'||doc.deleted||doc.trashed)throw new Error('Not a notebook');
 if(doc.course&&(!context||context.courseId!==doc.course.courseId))throw Error('Select a course day and topic first');
 if(!doc.course&&context)throw Error('Not a course notebook');
 if(doc.pages.some(p=>p.id===pageId))return doc;
 const target=sectionId||sectionForPage(doc,afterId)?.id;
 return this._write('page-add',id,{page:page(template,pageId,context,paper),afterId,...(target?{sectionV1:{v:1,op:'assign',id:target,pageId}}:{})},null,null,null,lockTokens);
 }
 async deletePage(id,pageId){const doc=await this.get(id);if(doc?.type!=='notebook'||doc.deleted||doc.trashed)throw new Error('Not a notebook');if(doc.course&&pageId.startsWith('section-'))throw Error('The first page of a course section cannot be deleted.');if(doc.pages.length<=1)throw new Error('A notebook needs at least one page');const section=sectionForPage(doc,pageId);if(section?.pageIds.length===1&&Object.values(section.records).some(x=>Object.keys(x).length))throw Error('Keep one page for this section’s structured records.');return this._write('page-delete',id,{id:pageId});}
 // Backgrounds reuse normal content-addressed image objects. The patch and
 // immutable asset write are atomic; concurrent choices retain non-selected
 // source objects in history but only the current background is presented.
 async setNotebookPaper(id,template,paper,asset=null){
  const doc=await this.get(id);
  if(doc?.type!=='notebook'||doc.deleted||doc.trashed)throw Error('Not a notebook');
  let media=null,background=null;
  if(asset){
   const bytes=validateAsset(asBytes(asset.bytes),asset.object);
   if(await sha256(bytes)!==asset.object.assetHash)throw Error('Paper image hash mismatch');
   background=asset.object;media={hash:background.assetHash,bytes};
  }else if(paper?.backgroundId){
   background=doc.objects.find(o=>o.paperBackground&&o.id===paper.backgroundId);
   if(!background)throw Error('Paper image changed. Reopen the notebook.');
  }
  return this._write('patch',id,{notebookPaper:notebookPaper(template,paper,background)},null,media,null,doc.lockTokens||[]);
 }
 async setPaperBackground(id,pageId,paper,asset=null,template=null){
  let base=withoutBackground(paper)||{...NOTE_SIZE,color:'#fffdf8',margin:NOTE_SIZE.width/16,spacing:DEFAULT_SPACING},value=null,bytes=null;
  if(asset){bytes=validateAsset(asBytes(asset.bytes),asset.object);if(await sha256(bytes)!==asset.object.assetHash)throw Error('Paper image hash mismatch');value=cleanObject({...asset.object,id:uuid(),pageId,kind:'image',x:0,y:0,w:1,h:1,paperBackground:true});base=cleanPaper({...base,backgroundId:value.id});}
  const meta=cleanPageMeta({id:pageId,paper:base,...(template?{template}:{})});
  return this._run(['events','docs','bytes','state'],'readwrite',async t=>{
   const docs=t.objectStore('docs'),events=t.objectStore('events'),state=t.objectStore('state'),doc=await req(docs.get(id));if(!doc||doc.deleted||doc.trashed||doc.type!=='notebook'||!doc.pages.some(p=>p.id===pageId))throw Error('Notebook page not found');
   const prior=await req(events.index('doc').getAll(id));let clock=Math.max(Date.now(),(await req(state.get('clock'))||0)+1);
   if(value){const add={id:uuid(),docId:id,kind:'object-add',payload:{object:value},clock:clock++};await req(events.add(add));prior.push(add);await req(t.objectStore('bytes').put({id:'asset:'+id+':'+value.assetHash,bytes}));}
   const patch={id:uuid(),docId:id,kind:'patch',payload:{pageMeta:meta},clock};await req(events.add(patch));prior.push(patch);await req(state.put(clock,'clock'));const updated=reduceEvents(prior);await req(docs.put(updated));return updated;
  });
 }
 /** Change the paper of several pages in one step. */
 async setPagesPaper(id,changes){
  const metas=changes.map(c=>cleanPageMeta({id:c.id,paper:c.paper}));
  return this._run(['events','docs','state'],'readwrite',async t=>{
   const docs=t.objectStore('docs'),events=t.objectStore('events'),state=t.objectStore('state'),doc=await req(docs.get(id));if(!doc||doc.deleted||doc.trashed||doc.type!=='notebook')throw Error('Notebook not found');
   const prior=await req(events.index('doc').getAll(id));let clock=Math.max(Date.now(),(await req(state.get('clock'))||0)+1);
   for(const pageMeta of metas){if(!doc.pages.some(p=>p.id===pageMeta.id))continue;const patch={id:uuid(),docId:id,kind:'patch',payload:{pageMeta},clock:clock++};await req(events.add(patch));prior.push(patch);}
   await req(state.put(clock,'clock'));const updated=reduceEvents(prior);await req(docs.put(updated));return updated;
  });
 }
 async setPageMeta(id,pageId,changes){const doc=await this.get(id),target=doc?.pages?.find(p=>p.id===pageId);if(!doc||doc.deleted||doc.trashed||!target)throw Error('Page not found');const meta=cleanPageMeta({...changes,id:pageId});if(doc.type!=='notebook'&&('paper'in meta||'template'in meta))throw Error('PDF paper cannot be changed');const next=applyPageMeta({...target},meta,{notebook:doc.type==='notebook'});if(JSON.stringify(next)===JSON.stringify(target))return doc;return this._write('patch',id,{pageMeta:meta});}
 async setPageTemplate(id,pageId,template){const doc=await this.get(id);if(doc?.type!=='notebook'||doc.deleted||doc.trashed||!doc.pages.some(p=>p.id===pageId)||!allowedTemplate.has(template))throw new Error('Invalid notebook page or template');return this._write('page-template',id,{id:pageId,template});}
 async movePage(id,pageId,targetIndex){const doc=await this.get(id);if(doc?.type!=='notebook'||doc.deleted||doc.trashed)throw new Error('Not a notebook');if(!Number.isInteger(targetIndex))throw new Error('Invalid page position');
 if(doc.course){const from=doc.pages.find(p=>p.id===pageId),to=doc.pages[targetIndex];if(!from||!to||from.id.startsWith('section-')||to.id.startsWith('section-')||from.context?.dayId!==to.context?.dayId||from.context?.topicId!==to.context?.topicId)throw Error('Reorder additional pages within the same course section only');}
 return this._write('page-move',id,{id:pageId,index:targetIndex,...(doc.pages[targetIndex]?{targetId:doc.pages[targetIndex].id,direction:targetIndex>doc.pages.findIndex(p=>p.id===pageId)?'after':'before'}:{})});}
 // Exact immutable source-set identity converges across devices. Prior
 // object-add/remove event formats remain compatible with older clients.
 async addCleanupObject(id,pageId,object){
  const value=cleanObject({...object,id:'cleanup-placeholder',pageId});if(!value.cleanup)throw Error('Missing cleaned handwriting');
  const source=value.cleanup.lines.flatMap(l=>l.ids).sort();
  const base='clean-'+(await sha256(new TextEncoder().encode(JSON.stringify([id,pageId,source])))).slice(0,32);
  return this._run(['events','docs','state'],'readwrite',async t=>{
   const docs=t.objectStore('docs'),events=t.objectStore('events'),state=t.objectStore('state'),doc=await req(docs.get(id));
   if(!doc||doc.deleted||doc.trashed||!['notebook','pdf'].includes(doc.type)||!doc.pages.some(p=>p.id===pageId))throw Error('Document page not found');
   const existing=doc.objects.find(o=>o.id===base||o.id.startsWith(base+'-'));if(existing)return {document:doc,object:existing,created:false};
   const prior=await req(events.index('doc').getAll(id)),used=new Set(prior.filter(e=>e.kind==='object-add'||e.kind==='object-remove').map(e=>e.kind==='object-add'?e.payload.object.id:e.payload.id));
   let i=0,objectId=base;while(used.has(objectId))objectId=base+'-'+(++i);
   const saved=cleanObject({...value,id:objectId}),clock=Math.max(Date.now(),(await req(state.get('clock'))||0)+1),event={id:uuid(),docId:id,kind:'object-add',clock,payload:{object:saved}};
   await req(state.put(clock,'clock'));await req(events.add(event));const updated=reduceEvents([...prior,event]);await req(docs.put(updated));return {document:updated,object:saved,created:true};
  });
 }
 async removeCleanupObjects(id,pageId,ids){
  if(!Array.isArray(ids)||!ids.length||ids.length>200)throw Error('Invalid cleanup restore');
  return this._run(['events','docs','state'],'readwrite',async t=>{
   const docs=t.objectStore('docs'),events=t.objectStore('events'),state=t.objectStore('state'),doc=await req(docs.get(id));
   if(!doc||doc.deleted||doc.trashed||!['notebook','pdf'].includes(doc.type)||!doc.pages.some(p=>p.id===pageId))throw Error('Document page not found');
   const targets=[...new Set(ids)].map(id=>doc.objects.find(o=>o.id===id));
   for(const o of targets){
    if(!o?.cleanup||o.pageId!==pageId||o.text!==o.cleanup.lines.map(l=>l.text).join('\n'))throw Error('Cleaned text changed elsewhere. Reopen the page first.');
    const lines=o.cleanup.lines,x=Math.min(...lines.map(l=>l.x)),y=Math.min(...lines.map(l=>l.y)),w=Math.max(...lines.map(l=>l.x+l.w))-x,h=Math.max(...lines.map(l=>l.y+l.h))-y;
    if(['x','y','w','h'].some(k=>Math.abs(o[k]-({x,y,w,h})[k])>1e-7))throw Error('Cleaned text moved elsewhere. Reopen the page first.');
   }
   const prior=await req(events.index('doc').getAll(id));let clock=Math.max(Date.now(),(await req(state.get('clock'))||0)+1);
   for(const o of targets){const event={id:uuid(),docId:id,kind:'object-remove',clock:clock++,payload:{id:o.id}};await req(events.add(event));prior.push(event);}
   await req(state.put(clock,'clock'));const updated=reduceEvents(prior);await req(docs.put(updated));return updated;
  });
 }
 async addObject(id,pageId,object,{bytes}={}){const doc=await this.get(id);if(!doc||doc.deleted||doc.trashed||!doc.pages.some(p=>p.id===pageId))throw Error('Page not found');const value=cleanObject({...object,id:uuid(),pageId});let asset;if(value.kind==='image'||value.kind==='audio'){if(!bytes)throw Error('Media bytes required');bytes=validateAsset(asBytes(bytes),value);if(await sha256(bytes)!==value.assetHash)throw Error('Media hash mismatch');asset={hash:value.assetHash,bytes};}return this._write('object-add',id,{object:value},null,asset);}
 // Move items down, or on to another page, with ordinary syncable events in one local transaction.
 // moves: [{item, y, pageId}], with x, w and h where they change too. An item that changes page gets a new ID, as after any other removal.
 async movePageItems(id,moves,lockTokens){
  return this._run(['events','docs','state'],'readwrite',async t=>{
   const docs=t.objectStore('docs'),events=t.objectStore('events'),state=t.objectStore('state'),doc=await req(docs.get(id));
   if(!doc||doc.deleted||doc.trashed||!['notebook','pdf'].includes(doc.type)||moves.some(m=>!doc.pages.some(p=>p.id===m.pageId)))throw Error('Page unavailable');
   if(JSON.stringify(doc.lockTokens||[])!==JSON.stringify(lockTokens))throw Error('Notebook lock changed. Unlock and reopen.');
   const prior=await req(events.index('doc').getAll(id));let clock=Math.max(Date.now(),(await req(state.get('clock'))||0)+1);
   const moved=[],event=(kind,payload)=>({id:uuid(),docId:id,kind,payload,clock:clock++});
   const changes=moves.flatMap(({item,pageId,...to})=>{
    const o=doc.objects.find(v=>v.id===item.id),put=Object.fromEntries(['x','y','w','h'].filter(k=>k in to).map(k=>[k,to[k]]));
    if(!o||o.paperBackground||o.cleanup||JSON.stringify(item)!==JSON.stringify(o))throw Error('This page changed. Try again.');
    if(o.pageId!==pageId){const object=cleanObject({...o,...put,id:uuid(),pageId});moved.push([o.id,object.id]);return [event('object-remove',{id:o.id}),event('object-add',{object})];}
    const patch=cleanObjectPatch({x:o.x,w:o.w,h:o.h,...put});cleanObject({...o,...patch});moved.push([o.id,o.id]);
    return [event('object-patch',{id:o.id,patch})];
   });
   for(const event of changes){await req(events.add(event));prior.push(event);}
   await req(state.put(clock,'clock'));const updated=reduceEvents(prior);await req(docs.put(updated));return {doc:updated,moved:new Map(moved)};
  });
 }
 async updateObject(id,objectId,patch){const doc=await this.get(id),object=doc?.objects?.find(o=>o.id===objectId);if(!object||doc.deleted||doc.trashed||object.paperBackground)throw Error('Object not found or locked as paper');const clean=cleanObjectPatch(patch);cleanObject({...object,...clean});return this._write('object-patch',id,objectChange(object,clean));}
 async removeObject(id,objectId){const doc=await this.get(id);if(!doc||doc.deleted||doc.trashed||!doc.objects?.some(o=>o.id===objectId&&!o.paperBackground))return doc;return this._write('object-remove',id,{id:objectId});}
 async asset(id,hash){const row=await this._run(['bytes'],'readonly',t=>req(t.objectStore('bytes').get('asset:'+id+':'+hash)));return row?.bytes?asBytes(row.bytes):null;}
 async putAsset(id,object,bytes){const doc=await this.get(id);if(!doc||doc.deleted||!doc.objects?.some(o=>o.id===object.id&&o.assetHash===object.assetHash))throw Error('Media does not belong to this document');bytes=validateAsset(asBytes(bytes),object);if(await sha256(bytes)!==object.assetHash)throw Error('Media hash mismatch');return this._run(['bytes'],'readwrite',t=>req(t.objectStore('bytes').put({id:'asset:'+id+':'+object.assetHash,bytes})));}
 async addStudyReference(id,ref){const doc=await this.get(id);if(!doc||(doc.deleted||doc.trashed))throw Error('Document not found');const reference=cleanReference({...ref,id:ref.id||uuid()});if(reference.pageId!=null&&!doc.pages.some(p=>p.id===reference.pageId))throw Error('Page not found');return this._write('study-add',id,{reference});}
 async ensureStudyReference(id,ref,binding,{explicit=false,lockTokens=null}={}){
  let reference=cleanReference(ref);
  return this._run(['events','docs','state'],'readwrite',async t=>{
   const docs=t.objectStore('docs'),events=t.objectStore('events'),state=t.objectStore('state'),doc=await req(docs.get(id)),b=await req(state.get('binding:'+id));
   if(!doc||doc.deleted||doc.trashed||doc.type!=='notebook'||b?.provider!==binding.provider||b.accountId!==binding.accountId||!doc.pages.some(p=>p.id===reference.pageId))throw Error('Notebook reference target unavailable');
   if(lockTokens&&JSON.stringify(doc.lockTokens||[])!==JSON.stringify(lockTokens))throw Error('Notebook lock changed. Unlock and reopen.');
   const prior=await req(events.index('doc').getAll(id)),base=reference.id,used=new Set(prior.filter(e=>e.kind==='study-add'||e.kind==='study-remove').map(e=>e.kind==='study-add'?e.payload.reference.id:e.payload.id));
   if(explicit){
    // Automatic lesson revisits honor removal; an explicit Save source can
    // re-add it. Deterministic generations dedupe concurrent explicit saves.
    const active=(doc.study?.references||[]).some(r=>r.id===base||r.id.startsWith(base+'-'));
    if(active)return doc;
    let generation=0,id=base;while(used.has(id))id=base+'-'+(++generation);
    reference=cleanReference({...reference,id});
   }else if(used.has(base))return doc;
   const clock=Math.max(Date.now(),(await req(state.get('clock'))||0)+1),ev={id:uuid(),docId:id,kind:'study-add',payload:{reference},clock};
   await req(state.put(clock,'clock'));await req(events.add(ev));const updated=reduceEvents([...prior,ev]);await req(docs.put(updated));return updated;
  });
 }
 async removeStudyReference(id,refId){const doc=await this.get(id);if(!doc||doc.deleted||!doc.study?.references?.some(r=>r.id===refId))return doc;return this._write('study-remove',id,{id:refId});}
 async organizeStudy(id,organization){const doc=await this.get(id);if(!doc||(doc.deleted||doc.trashed))throw Error('Document not found');return this._write('study-organize',id,cleanOrganization(organization));}
 async setNotebookLock(id,enabled,observed){
  return this._run(['events','docs','state'],'readwrite',async t=>{
   const docs=t.objectStore('docs'),events=t.objectStore('events'),state=t.objectStore('state'),doc=await req(docs.get(id));
   if(!doc||doc.deleted||doc.trashed||JSON.stringify(doc.lockTokens||[])!==JSON.stringify(observed))throw Error('Notebook lock changed elsewhere; authenticate again.');
   if(enabled===Boolean(doc.locked))return doc;
   const clock=Math.max(Date.now(),(await req(state.get('clock'))||0)+1),e={id:uuid(),docId:id,clock,kind:'patch',payload:{lock:enabled?{action:'lock'}:{action:'disable',tokens:observed}}};
   await req(events.add(lockEvent(e)));await req(state.put(clock,'clock'));const updated=reduceEvents(await req(events.index('doc').getAll(id)));await req(docs.put(updated));return updated;
  });
 }
 async trashChange(id,scope,itemId,action,{confirmation,withBlock=false,observed}={}){
  if(/^pdf-[a-f0-9]{40}$/.test(id)&&scope==='document')throw Error('Remove the private course in Learn instead; shared PDF annotations are preserved.');
  const key=trashTarget(scope,itemId);
  return this._run(['events','docs','state'],'readwrite',async t=>{
   const docs=t.objectStore('docs'),events=t.objectStore('events'),state=t.objectStore('state'),doc=await req(docs.get(id));
   if(!doc||doc.deleted)throw Error('Document permanently removed or missing.');
   const tokens=doc.trashTokens?.[key]||[],item=scope==='page'?(doc.pages.find(p=>p.id===itemId)||doc.trashPages?.find(p=>p.id===itemId)):scope==='reference'?(doc.study.references.find(r=>r.id===itemId)||doc.trashReferences?.find(r=>r.id===itemId)||doc.hiddenPageReferences?.find(r=>r.id===itemId)):doc;
   if(observed&&(JSON.stringify(tokens)!==JSON.stringify(observed)||scope!=='document'&&doc.trashed))throw Error('Trash has changed. Review the remaining items and try again.');
   if(!item)throw Error('Trash item not found.');
   if(scope==='page'&&(doc.type!=='notebook'||doc.course&&itemId.startsWith('section-')))throw Error('This page cannot be moved to Trash.');
   if(action==='trash'&&scope==='page'&&doc.pages.length<=1&&!tokens.length)throw Error('A notebook needs at least one visible page.');
   if(action==='trash'&&scope==='page'&&!tokens.length&&!withBlock){const section=sectionForPage(doc,itemId);if(section?.pageIds.length===1&&Object.values(section.records).some(x=>Object.keys(x).length))throw Error('Keep one page for this section’s structured records.');}
   if(action==='trash'&&tokens.length||action==='restore'&&!tokens.length)return doc;
   if(action==='purge'&&(confirmation!=='DELETE PERMANENTLY'||!tokens.length))throw Error('Move the item to Trash and confirm permanent removal first.');
   if(!['trash','restore','purge'].includes(action))throw Error('Invalid Trash action.');
   const clock=Math.max(Date.now(),(await req(state.get('clock'))||0)+1);
   const event=action==='purge'?{id:uuid(),docId:id,clock,kind:scope==='document'?'remove':scope==='page'?'page-delete':'study-remove',payload:scope==='document'?{confirmed:true}:{id:itemId}}:{id:uuid(),docId:id,clock,kind:'patch',payload:{trash:{scope,...(scope==='document'?{}:{id:itemId}),action,...(action==='restore'?{tokens:[...tokens]}:{})}}};
   await req(state.put(clock,'clock'));await req(events.add(event));
   const updated=reduceEvents(await req(events.index('doc').getAll(id)));await req(docs.put(updated));return updated;
  });
 }
 async trashDocument(id){return this.trashChange(id,'document',null,'trash');}
 // withBlock: the user confirmed removing a meeting together with its pages.
 async trashPage(id,pageId,{withBlock=false}={}){return this.trashChange(id,'page',pageId,'trash',{withBlock});}
 async trashReference(id,referenceId){return this.trashChange(id,'reference',referenceId,'trash');}
 async restoreTrash(id,scope='document',itemId=null){return this.trashChange(id,scope,itemId,'restore');}
 async purgeTrash(id,scope='document',itemId=null,confirmation,observed){return this.trashChange(id,scope,itemId,'purge',{confirmation,observed});}
 async remove(id){const doc=await this.get(id);if(/^pdf-[a-f0-9]{40}$/.test(id))throw Error('Remove the private course in Learn instead; shared PDF annotations are preserved.');if(doc&&!doc.deleted)await this._write('remove',id,{});}
 // One read transaction for immutable sync-cache keys and current document
 // bindings. The caller must recheck live binding before applying remote data.
 async syncSnapshot(prefix){
  return this._run(['state','docs'],'readonly',async t=>{
   const state=t.objectStore('state');
   const [keys,values,docs]=await Promise.all([req(state.getAllKeys()),req(state.getAll()),req(t.objectStore('docs').getAll())]);
   const states=new Map();for(let i=0;i<keys.length;i++)if(typeof keys[i]==='string'&&(keys[i].startsWith(prefix)||keys[i].startsWith('binding:')))states.set(keys[i],values[i]);
   return {states,docs:new Map(docs.map(d=>[d.id,d]))};
  });
 }
 /** How many changes each notebook has, without reading them. */
 async eventCounts(){return this._run(['events','docs'],'readonly',async t=>{const ids=await req(t.objectStore('docs').getAllKeys()),index=t.objectStore('events').index('doc'),counts=await Promise.all(ids.map(id=>req(index.count(id))));return new Map(ids.map((id,i)=>[id,counts[i]]));});}
 async statesUnder(prefix){return this._run(['state'],'readonly',async t=>{const s=t.objectStore('state'),r=IDBKeyRange.bound(prefix,prefix+'\uffff'),[k,v]=await Promise.all([req(s.getAllKeys(r)),req(s.getAll(r))]);return new Map(k.map((x,i)=>[x,v[i]]));});}
 async dropStatesUnder(prefix){return this._run(['state'],'readwrite',t=>req(t.objectStore('state').delete(IDBKeyRange.bound(prefix,prefix+'\uffff'))));}
 async importStages(){return this._run(['state'],'readonly',async t=>{const store=t.objectStore('state'),keys=await req(store.getAllKeys()),out=[];for(const key of keys.filter(k=>typeof k==='string'&&k.startsWith('archive-stage:'))){out.push([key,await req(store.get(key))]);}return out;});}
 async removeCacheState(key){return this._run(['state'],'readwrite',t=>req(t.objectStore('state').delete(key)));}
 async setCacheStates(entries){
  if(!entries.length)return;
  return this._run(['state'],'readwrite',async t=>{const store=t.objectStore('state');for(const [key,value] of entries)await req(store.put(value,key));});
 }
 async cacheState(key){return this._run(['state'],'readonly',t=>req(t.objectStore('state').get(key)));}
 async setCacheState(key,value){return this._run(['state'],'readwrite',t=>req(t.objectStore('state').put(value,key)));}
}

function checkPublicUrl(raw){let u;try{u=new URL(raw);}catch{throw new Error('Enter a valid PDF URL');}if(u.protocol!=='https:'||u.username||u.password||u.port)throw new Error('Only public HTTPS PDF links on the standard port are supported');const host=u.hostname.toLowerCase().replace(/^\[|\]$/g,'').replace(/\.$/,'');if(host.includes(':')||!host.includes('.')||/(?:^|\.)(localhost|local|internal|lan|test|home|onion)$/.test(host)||/^\d+(?:\.\d+){3}$/.test(host))throw new Error('Private or IP-address PDF links are not allowed');return u;}
export function base64Bytes(base64){if(typeof Uint8Array.fromBase64==='function')return Uint8Array.fromBase64(base64);const decoded=atob(base64),out=new Uint8Array(decoded.length);for(let i=0;i<decoded.length;i++)out[i]=decoded.charCodeAt(i);return out;}
export function bytesBase64(bytes){bytes=asBytes(bytes);if(typeof bytes.toBase64==='function')return bytes.toBase64();let tmp='';for(let i=0;i<bytes.length;i+=0x8000)tmp+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(tmp);}
export const TRANSFER_CHUNK=1024*1024;
/** Native bridge transfers use bounded chunks; the PDF viewer still needs an in-memory byte array. */
export async function readTransfer(bridge,response,maxBytes=MAX_PDF_BYTES,{signal,onProgress=()=>{}}={}){
 if(response?.base64){if(signal?.aborted)throw new DOMException('Aborted','AbortError');if(response.base64.length>Math.ceil(maxBytes/3)*4+4)throw new Error('File exceeds size limit');const bytes=base64Bytes(response.base64);if(bytes.length>maxBytes)throw new Error('File exceeds size limit');onProgress({phase:"downloading",loaded:bytes.length,total:bytes.length});return bytes;}
 const token=response?.token,size=response?.size;
 if(!token)throw new Error('Invalid native transfer');
 try{
  if(!Number.isSafeInteger(size)||size<0||size>maxBytes)throw new Error('File exceeds size limit or has invalid size');
  const bytes=new Uint8Array(size);
  for(let offset=0;offset<size;){if(signal?.aborted)throw new DOMException('Aborted','AbortError');const length=Math.min(TRANSFER_CHUNK,size-offset);const result=await bridge.readChunk({token,offset,length});if(typeof result?.base64!=='string'||result.base64.length>Math.ceil(length/3)*4+4)throw new Error('Invalid native transfer chunk');const chunk=base64Bytes(result.base64);if(!chunk.length||chunk.length>length||offset+chunk.length>size)throw new Error('Truncated native transfer');bytes.set(chunk,offset);offset+=chunk.length;onProgress({phase:"downloading",loaded:offset,total:size});if(result.end===true&&offset!==size)throw new Error('Native transfer ended early');}
  return bytes;
 }finally{await bridge.releaseTransfer?.({token}).catch(()=>{});}
}
export async function writeTransfer(bridge,name,input,{signal,onProgress=()=>{}}={}){
 abortIfNeeded(signal);const bytes=asBytes(input);if(bytes.length>MAX_PDF_BYTES)throw new Error('File exceeds size limit');
 const {token}=await bridge.createTransfer({name:safeTitle(name),size:bytes.length});if(!token)throw new Error('Native transfer could not be created');
 try{for(let offset=0;offset<bytes.length;offset+=TRANSFER_CHUNK){abortIfNeeded(signal);const part=bytes.subarray(offset,Math.min(bytes.length,offset+TRANSFER_CHUNK));await bridge.writeChunk({token,offset,base64:bytesBase64(part)});onProgress(Math.min(bytes.length,offset+part.length),bytes.length);}abortIfNeeded(signal);return token;}
 catch(e){await bridge.releaseTransfer?.({token}).catch(()=>{});throw e;}
}
function safeDecode(value){try{return decodeURIComponent(value);}catch{return value;}}
export function responseFileName(header){if(typeof header!=='string')return '';const extended=header.match(/filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/i);if(extended)return safeDecode(extended[1].trim().replace(/^"|"$/g,''));const simple=header.match(/filename\s*=\s*(?:"([^"]+)"|([^;]+))/i);return (simple?.[1]||simple?.[2]||'').trim();}
function humanName(value){let name=safeDecode(String(value||'')).split(/[\\/]/).pop().replace(/\.pdf$/i,'').replace(/[_-]+/g,' ').replace(/\s+/g,' ').trim();return name.slice(0,180);}
function genericName(value){return !value||/^(download(?:ed)?|document|file|pdf|view|content|attachment|index|export|resource)(?:\s+\d+)?$/i.test(value)||/^[0-9a-f]{8} [0-9a-f]{4} [0-9a-f]{4} [0-9a-f]{4} [0-9a-f]{12}$/i.test(value)||/^[a-f0-9]{16,}$/i.test(value)||/^\d{10,}$/.test(value);}
export function publicPdfTitle(responseName,rawUrl,metadataTitle=''){
 let url;try{url=new URL(rawUrl);}catch{}
 const candidates=[humanName(responseName),humanName(url?.pathname.split('/').pop()),humanName(metadataTitle)];
 // Prefer meaningful source file names; PDFs with generic attachment paths can
 // often be named from their embedded metadata. Never display opaque UUIDs.
 const chosen=candidates.find(x=>!genericName(x));return chosen||('PDF from '+(url?.hostname?.replace(/^www\./,'')||'web')).slice(0,180);
}
export async function fetchPdfUrl(raw,{maxBytes=MAX_PDF_BYTES,signal,onProgress=()=>{}}={}){
 const url=checkPublicUrl(raw);const bridge=globalThis.Capacitor?.Plugins?.WorkspaceNative;
 if(bridge?.downloadPdf){if(signal?.aborted)throw new DOMException('Aborted','AbortError');const r=await bridge.downloadPdf({url:url.href,maxBytes});return {name:safeTitle(responseFileName(r.contentDisposition)||r.name||url.pathname.split('/').pop()||'Downloaded.pdf'),bytes:validatePdf(await readTransfer(bridge,r,maxBytes,{signal,onProgress}),maxBytes)};}
 let response;try{response=await fetch(url.href,{signal,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});}catch(e){if(e.name==='AbortError')throw e;throw new Error('The PDF link cannot be downloaded here. Open it in a browser and import the saved PDF instead.');}
 if(!response.ok)throw new Error('PDF download failed ('+response.status+')');
 const size=Number(response.headers.get('content-length'));if(size>maxBytes)throw new Error('PDF exceeds the file limit');
 const reader=response.body?.getReader();if(!reader)throw new Error('Streaming download unavailable');
 const parts=[];let total=0;try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>maxBytes)throw new Error('PDF exceeds the file limit');parts.push(value);onProgress({phase:"downloading",loaded:total,total:Number.isFinite(size)&&size>0?size:0});}}finally{try{await reader.cancel();}catch{}}
 const bytes=new Uint8Array(total);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.length;}
 const path=responseFileName(response.headers.get('content-disposition'))||safeDecode(url.pathname.split('/').pop()||'Downloaded.pdf');
 return {name:safeTitle(path.endsWith('.pdf')?path:path+'.pdf'),bytes:validatePdf(bytes,maxBytes)};
}
