// Account-scoped private AI course PDF registry. The Learn importer and every
// reader use the same immutable document ID, original and annotation paths.
import {sha256,MAX_PDF_BYTES,validatePdf} from './library.js';
const encoder=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true});
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=v=>typeof v==='string'&&/^[-\w.:]{1,180}$/.test(v);
const title=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=180&&!/[\u0000-\u001f\u007f]/.test(v);
const maxManifest=8*1024*1024;
export function canonicalCourseJSON(value){
 if(value===null||typeof value==='boolean'||typeof value==='string'||typeof value==='number'&&Number.isFinite(value))return JSON.stringify(value);
 if(Array.isArray(value))return '['+value.map(canonicalCourseJSON).join(',')+']';
 if(value&&Object.getPrototypeOf(value)===Object.prototype)return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonicalCourseJSON(value[k])).join(',')+'}';
 throw Error('Invalid canonical course JSON');
}
export const isCoursePdfId=value=>typeof value==='string'&&/^pdf-[a-f0-9]{40}$/.test(value);
export const isCoursePdf=doc=>isCoursePdfId(doc?.id);
export const invalidPrivateWorkspace=error=>error?.status===401||error?.status===403||/private workspace.*(?:no longer visible|folder changed|shared|not owned)|multiple private workspace|private workspace file.*shared|account mismatch|account changed/i.test(error?.message||'');
export async function coursePdfDocumentId(accountId,hash){
 if(typeof accountId!=='string'||!accountId||accountId.length>512||!hex(hash))throw Error('Invalid private course PDF identity');
 return 'pdf-'+(await sha256(encoder.encode(JSON.stringify(['som-private-course-pdf-v1',accountId,hash])))).slice(0,40);
}
export async function coursePdfRecord(accountId,asset){
 const {sha256:hash,size}=asset||{};
 if(!hex(hash)||!Number.isSafeInteger(size)||size<1||size>MAX_PDF_BYTES)throw Error('Invalid private course PDF asset');
 const docId=await coursePdfDocumentId(accountId,hash);
 const event={id:'create-'+docId,docId,kind:'create',clock:0,payload:{type:'pdf',title:'Course PDF · '+hash.slice(0,12),provider:'google',source:{kind:'course-pdf-v1'},contentHash:hash,size,pages:[]}};
 const eventBytes=encoder.encode(JSON.stringify(event));
 return {docId,event,eventBytes,eventHash:await sha256(eventBytes),originalPath:'p/'+docId+'/'+hash+'.pdf',eventPath:'m/'+docId+'/'+event.id+'.json'};
}
export async function validateCoursePdfManifest(raw,courseHash){
 if(!hex(courseHash)||raw?.schemaVersion!==1||raw.courseHash!==courseHash||raw.courseId!=='drive-'+courseHash.slice(0,32)||!title(raw.courseTitle)||raw.courseTitle.length>100||raw.authored?.title!==raw.courseTitle||!Array.isArray(raw.assets)||raw.assets.length>500)throw Error('Invalid private course manifest');
 const assets=[],seen=new Set();
 for(const a of raw.assets){
  if(a?.kind!=='pdf'||!id(a.id)||!title(a.title)||!hex(a.sha256)||!Number.isSafeInteger(a.size)||a.size<1||a.size>MAX_PDF_BYTES||!Number.isSafeInteger(a.pageCount)||a.pageCount<1||a.pageCount>10000||seen.has(a.id))throw Error('Invalid or duplicate course asset');
  seen.add(a.id);assets.push({id:a.id,title:a.title,sha256:a.sha256,size:a.size,kind:'pdf',pageCount:a.pageCount});
 }
 const actual=await sha256(encoder.encode(canonicalCourseJSON({authored:raw.authored,assets:[...raw.assets].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)})));
 if(actual!==courseHash)throw Error('Private course manifest identity mismatch');
 return {courseHash,courseId:raw.courseId,courseTitle:raw.courseTitle,assets};
}
const sameBinding=(a,b)=>a?.provider==='google'&&b?.provider==='google'&&a.accountId===b.accountId;
const cacheKey=accountId=>'course-pdfs-v1:'+accountId;
const manifestRE=/^courses\/v1\/([a-f0-9]{64})\/manifest\.json$/;
const removedRE=/^courses\/v1\/([a-f0-9]{64})\/removed\.json$/;
const validEntry=e=>typeof e?.path==='string'&&hex(e.hash)&&Number.isSafeInteger(e.size)&&e.size>0;
export class CoursePdfs {
 constructor({library,cloudAdapter,sync}){this.library=library;this.cloud=cloudAdapter;this.sync=sync;this.sync.coursePdfs=this;}
 async connection(){const connection=(await this.cloud.listConnections()).find(c=>c.provider==='google');if(!connection?.accountId)throw Error('Connect your private Google Drive to open course PDFs.');return {provider:'google',accountId:connection.accountId};}
 async check(binding){if(!sameBinding(binding,await this.connection()))throw Error('Drive account changed. Reopen your course PDF.');}
 async invalidate(binding){await this.library.setCacheState(cacheKey(binding.accountId),{courses:[],issues:[{message:'Original private workspace requires reconnection'}],verifiedAt:Date.now()});}
 async catalog(binding){const cache=await this.library.cacheState(cacheKey(binding.accountId));await this.check(binding);return cache?.courses||[];}
 async refresh(){const b=await this.connection();await this.sync.sync('google');return this.catalog(b);}
 /** resting(path): a record of a PDF that nothing happened to since the last sync. The list leaves those out, and they are there all the same. */
 async refreshInventory(binding,entries,resting=null){
  await this.check(binding);
  const index=new Map(),removed=new Set(),conflicts=new Set();
  for(const entry of entries){const tombstone=removedRE.exec(entry?.path||'');if(tombstone)removed.add(tombstone[1]);if(!validEntry(entry))continue;
   const old=index.get(entry.path);if(old&&(old.hash!==entry.hash||old.size!==entry.size))conflicts.add(entry.path);else index.set(entry.path,entry);}
  const old=await this.library.cacheState(cacheKey(binding.accountId)),previous=new Map((old?.courses||[]).map(c=>[c.courseHash,c])),courses=[],issues=[];
  for(const [path,entry] of index){const match=manifestRE.exec(path);if(!match||removed.has(match[1]))continue;
   const hash=match[1];try{
    if(conflicts.has(path)||entry.size>maxManifest)throw Error('Conflicting or oversized course manifest');
    let manifest=previous.get(hash);if(manifest?.manifestHash!==entry.hash){
     const bytes=await this.cloud.readPrivate('google',path,{accountId:binding.accountId,entry});await this.check(binding);
     if(!bytes||bytes.length!==entry.size||bytes.length>maxManifest||await sha256(bytes)!==entry.hash)throw Error('Private course manifest integrity mismatch');
     manifest=await validateCoursePdfManifest(JSON.parse(decoder.decode(bytes)),hash);
    }
    const assets=[];
    // Re-check existence of the immutable original and create record on every
    // authoritative listing, even if the manifest bytes are cached.
    for(const a of manifest.assets){
     const record=await coursePdfRecord(binding.accountId,a),original=index.get(record.originalPath),event=index.get(record.eventPath)||await resting?.(record.eventPath);
     const available=Boolean(original&&event&&!conflicts.has(record.originalPath)&&!conflicts.has(record.eventPath)&&original.hash===a.sha256&&original.size===a.size&&event.hash===record.eventHash&&event.size===record.eventBytes.length);
     assets.push({id:a.id,title:a.title,sha256:a.sha256,size:a.size,kind:'pdf',pageCount:a.pageCount,docId:record.docId,available});
     if(!available)issues.push({courseHash:hash,assetId:a.id,message:'Course PDF original or metadata missing or changed'});
    }
    courses.push({...manifest,manifestHash:entry.hash,assets});
   }catch(error){await this.check(binding);if(invalidPrivateWorkspace(error)){await this.invalidate(binding);throw error;}if(error?.status===408||error?.status===429||error?.status>=500||/network|offline|connection|timed out/i.test(error?.message||''))throw error;issues.push({courseHash:hash,message:'Invalid or unavailable course manifest'});}
  }
  courses.sort((a,b)=>a.courseTitle.localeCompare(b.courseTitle)||a.courseHash.localeCompare(b.courseHash));await this.check(binding);
  await this.library.setCacheState(cacheKey(binding.accountId),{courses,issues,verifiedAt:Date.now()});await this.check(binding);
  return {courses,issues,changed:JSON.stringify(old?.courses||[])!==JSON.stringify(courses),allowed:new Set(courses.flatMap(c=>c.assets.filter(a=>a.available).map(a=>a.docId)))};
 }
 async list(){let b;try{b=await this.connection();const courses=await this.catalog(b);return courses.map(c=>({...c,assets:c.assets.filter(a=>a.available)}));}catch{return [];}}
 async visibleCatalog(){let b;try{
  b=await this.connection();const snapshot=await this.library.syncSnapshot('course-pdfs-v1:'),courses=await this.catalog(b),valid=new Map();
  for(const course of courses)for(const asset of course.assets){if(!asset.available||valid.has(asset.docId))continue;const doc=snapshot.docs.get(asset.docId),binding=snapshot.states.get('binding:'+asset.docId);if(doc&&!doc.deleted&&doc.type==='pdf'&&doc.provider==='google'&&doc.source?.kind==='course-pdf-v1'&&sameBinding(b,binding)&&doc.contentHash===asset.sha256&&doc.size===asset.size&&doc.id===await coursePdfDocumentId(b.accountId,doc.contentHash))valid.set(asset.docId,doc);}
  await this.check(b);
  return courses.map(c=>({...c,assets:c.assets.filter(a=>a.available&&valid.has(a.docId))})).filter(c=>c.assets.length);
 }catch{return [];}}
 async assertAccess(doc,binding=null,context=null){
  if(!doc||doc.deleted||doc.type!=='pdf'||!isCoursePdf(doc)||doc.source?.kind!=='course-pdf-v1'||doc.provider!=='google')throw Error('Private course PDF unavailable');
  const b=binding||await this.connection(),stored=await this.sync.bindingFor(doc.id);
  if(!sameBinding(b,stored)||doc.id!==await coursePdfDocumentId(b.accountId,doc.contentHash))throw Error('Connect the original private Drive account to open this PDF.');
  const courses=await this.catalog(b);
  if(!courses.some(c=>(!context||c.courseHash===context.courseHash)&&c.assets.some(a=>(!context||a.id===context.assetId)&&a.available&&a.docId===doc.id&&a.sha256===doc.contentHash&&a.size===doc.size)))throw Error('Course PDF removed or unavailable. Private annotations have not been deleted.');
  return b;
 }
 async open(raw,{online=globalThis.navigator?.onLine!==false,materialize=true}={}){
  if(!hex(raw?.courseHash)||!id(raw.assetId)||raw.page!=null&&(!Number.isSafeInteger(raw.page)||raw.page<1||raw.page>100000))throw Error('Invalid course PDF link');
  const b=await this.connection();
  const locate=async()=>{const course=(await this.catalog(b)).find(c=>c.courseHash===raw.courseHash),asset=course?.assets.find(a=>a.id===raw.assetId&&a.available);return {course,asset};};
  let {course,asset}=await locate(),doc=asset&&await this.library.get(asset.docId);
  // Cached authorized PDFs open without a network request. First open must
  // discover exact metadata before downloading; offline never invents a PDF.
  if(online&&(!asset||!doc)){let failure;try{await this.sync.sync('google');}catch(error){failure=error;}({course,asset}=await locate());doc=asset&&await this.library.get(asset.docId);if((!asset||!doc)&&failure)throw failure;}
  if(raw.page!=null&&asset&&raw.page>asset.pageCount)throw Error('PDF page is outside the course document.');
  if(!asset||!doc)throw Error('Course PDF unavailable. Connect to Drive and sync this course first.');
  await this.assertAccess(doc,b,raw);if(!materialize){if(!online&&!await this.library.hasCachedOriginal(doc.id))throw Error('This PDF has not been downloaded yet. Open it online first.');await this.assertAccess(doc,b,raw);return {document:doc,course,asset,page:raw.page??null};}let bytes=await this.library.bytes(doc.id);if(!bytes){if(!online)throw Error('This PDF has not been downloaded yet. Open it online first.');bytes=await this.sync.ensurePdf(doc.id);}
  await this.assertAccess(doc,b,raw);validatePdf(bytes);
  if(bytes.length!==asset.size||await sha256(bytes)!==asset.sha256)throw Error('Private PDF bytes failed integrity check');
  return {document:doc,course,asset,page:raw.page??null,bytes};
 }
}
