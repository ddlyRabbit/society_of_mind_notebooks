// Shared course notebook identity and durable local-first engine. The cloud
// adapter stores identical immutable events in each learner's own private Drive.
import {cleanCourseContext,sha256} from './library.js';
import {SyncEngine} from './sync.js';
const bytes=s=>new TextEncoder().encode(s);
const hash=(parts)=>sha256(bytes(parts.join('\0')));
export const courseNotebookId=async(accountId,courseId,generation=0)=>'course-'+(await hash(generation?['som-course-v2-generation',accountId,courseId,String(generation)]:['som-course-v1',accountId,courseId])).slice(0,32);
export const courseSectionPageId=async(context)=>'section-'+(await hash(['som-course-section-v1',context.courseId,context.dayId,context.topicId||''])).slice(0,32);
export const pagesFor=(doc,dayId,topicId)=>doc.pages.filter(p=>p.context?.dayId===dayId&&(topicId===undefined||p.context.topicId===topicId));
export class CourseNotebooks{
 constructor({library,ink,cloudAdapter,sync}){
  this.library=library;this.cloud=cloudAdapter;this.sync=sync||new SyncEngine(library,ink,{cloudAdapter});this.opens=new Map();
 }
 async connection(){const c=(await this.cloud.listConnections()).find(c=>c.provider==='google');if(!c?.accountId)throw Error('Connect your private Google Drive to open course notes.');return {provider:'google',accountId:c.accountId};}
 async assertAccess(doc,binding){if(!doc?.course||doc.deleted||doc.trashed)throw Error('Course notebook is unavailable');const b=binding||await this.connection(),stored=await this.sync.bindingFor(doc.id);if(stored?.provider!==b.provider||stored.accountId!==b.accountId||doc.id!==await courseNotebookId(b.accountId,doc.course.courseId,doc.course.generation||0))throw Error('Connect the Drive account that owns these course notes.');return b;}
 async list(){let b;try{b=await this.connection();}catch{return [];}const docs=await this.library.list();const out=[];for(const doc of docs)if(doc.course)try{await this.assertAccess(doc,b);out.push(doc);}catch{}try{return (await this.connection()).accountId===b.accountId?out:[];}catch{return [];}}
 async assertDriveNotebook(doc,binding){if(!doc||doc.deleted||doc.trashed||doc.type!=='notebook')throw Error('Notebook unavailable');const b=binding||await this.connection(),stored=await this.sync.bindingFor(doc.id);if(stored?.provider!==b.provider||stored.accountId!==b.accountId)throw Error('This notebook belongs to another storage account or is local-only.');if(doc.course)await this.assertAccess(doc,b);return b;}
 async listDrive(){let b;try{b=await this.connection();}catch{return [];}const out=[];for(const doc of await this.library.list())try{await this.assertDriveNotebook(doc,b);out.push(doc);}catch{}try{return (await this.connection()).accountId===b.accountId?out:[];}catch{return [];}}
 async createDriveNotebook(title,template='ruled',expectedAccountId=null,{paper=null,pages=1}={}){const binding=await this.connection();if(expectedAccountId&&binding.accountId!==expectedAccountId)throw Error('Drive account changed. Open New notebook again.');const doc=await this.library.createBoundNotebook(title,template,binding,{paper,pages});await this.assertDriveNotebook(doc);return doc;}
 async open(raw,{online=globalThis.navigator?.onLine!==false,readOnly=false}={}){
  const context=cleanCourseContext(raw,{page:true}),template=raw.sections||[];if(!Array.isArray(template)||template.length>2999)throw Error('Invalid course template');const sections=template.map(section=>cleanCourseContext({...section,courseId:context.courseId,courseTitle:context.courseTitle},{page:true}));const binding=await this.connection(),id=await courseNotebookId(binding.accountId,context.courseId);
  const key=id+':'+context.dayId+':'+(context.topicId||'')+':'+readOnly;
  if(this.opens.has(key))return this.opens.get(key);
  const task=this._open(id,binding,context,online,sections,readOnly).finally(()=>this.opens.delete(key));this.opens.set(key,task);return task;
 }
 async _open(id,b,context,online,sections,readOnly=false){
  let doc=await this.library.get(id),pending=false;
  // Existing verified local journals are immediately usable, including when
  // Drive is slow or temporarily offline. The UI schedules a fresh sync after
  // opening. Discover first only for an uncached identity (including remote
  // deletion tombstones), before deterministic creation.
  if(online&&!doc){try{await this.sync.sync('google');}catch{pending=true;}}
  else if(doc)pending=true;
  const active=await this.connection();if(active.accountId!==b.accountId)throw Error('Drive account changed; reopen course notes.');
  doc=await this.library.get(id);
  // A soft-trashed course notebook is intentionally not recreated. An
  // irreversible tombstone can start a deterministic *new* generation only
  // after discovery, so every device selects the same new journal.
  if(doc?.trashed)throw Error('Course notebook is in Trash. Restore it from the library.');
  let generation=0;
  if(doc?.deleted){
   if(!doc.purged)throw Error("Course notebook unavailable; no duplicate created.");
   if(online){await this.sync.sync('google');if((await this.connection()).accountId!==b.accountId)throw Error('Drive account changed.');}
   do {generation++;if(generation>1000)throw Error('Notebook generation limit reached.');id=await courseNotebookId(b.accountId,context.courseId,generation);doc=await this.library.get(id);if(doc?.deleted&&!doc.purged)throw Error("Course notebook unavailable; no duplicate created.");}while(doc?.deleted);
   if(doc?.trashed)throw Error('Course notebook is in Trash. Restore it from the library.');
   if(!doc&&!online)throw Error('Connect to storage before recreating a permanently removed notebook.');
  }
  if(!doc){if(readOnly)throw Error('No existing notebook for this course. Membership is required to create one.');doc=await this.library.createCourseNotebook(id,{...context,generation},b);}
  await this.assertAccess(doc,b);
  const pageId=await courseSectionPageId(context);
  if(doc.locked&&(!this.canReadLocked||!await this.canReadLocked(doc.id)))return {document:doc,pageId,pending,locked:true};
  if(readOnly){if(!doc.pages.some(p=>p.id===pageId))throw Error('No existing notes for this section. Open another existing notebook page from the library.');return {document:doc,pageId,pending:!online};}
  const entries=await Promise.all([...sections,context].map(async section=>({context:section,pageId:await courseSectionPageId(section)})));
  const previousCount=doc.pages.length;
  if(doc.locked&&(!this.canReadLocked||!await this.canReadLocked(doc.id)))return {document:doc,pageId,pending,locked:true};
  doc=await this.library.ensureCoursePages(id,entries,b,{lockTokens:doc.lockTokens||[]});
  if(!doc.pages.some(p=>p.id===pageId))throw Error('The original section was deleted. It will not be recreated.');
  pending||=doc.pages.length!==previousCount;
  if(context.sourceUrl){const before=doc.study?.references?.length||0;doc=await this.addReference(doc.id,pageId,context);pending||=(doc.study?.references?.length||0)!==before;}
  return {document:doc,pageId,pending:pending||!online};
 }
 async addReference(id,pageId,raw,{explicit=false}={}){
  const doc=await this.library.get(id),binding=await this.assertDriveNotebook(doc),context=cleanCourseContext(raw,{page:true});
  if(doc.locked&&(!this.canReadLocked||!await this.canReadLocked(doc.id)))throw Error('Unlock this notebook first.');
  if(!context.sourceUrl){if(explicit)throw Error('Select a valid course source first.');return doc;}
  const target=doc.pages.find(p=>p.id===pageId);if(!target)throw Error('Page not found');
  if(doc.course&&(doc.course.courseId!==context.courseId||target.context?.dayId!==context.dayId||target.context?.topicId!==context.topicId))throw Error('Course reference does not match this notebook section');
  const url=new URL(context.sourceUrl);if(url.origin!=='https://learn.societyofmind.co')throw Error('Course references must use the canonical Learn link');
  // Stable dedupe identity includes the exact location, independent of display label changes.
  const referenceId='ref-'+(await hash(['som-course-reference-v1',pageId,context.sourceUrl,String(context.sourcePage??''),String(context.sourceTime??'')])).slice(0,32);
  const title=context.sourceLabel||context.topicTitle||context.dayTitle;
  // Canonical Learn source may not be a direct PDF/video URL. Keep its location
  // in the label/excerpt as well as structured optional metadata without fetching it.
  const kind=context.sourcePage!=null?'pdf':context.sourceTime!=null||context.sourceVideo?'video':'web';
  const reference={id:referenceId,pageId,kind,title,url:context.sourceUrl,pdfPage:context.sourcePage,timestamp:context.sourceTime,excerpt:context.sourceTime!=null?'Video timestamp: '+context.sourceTime+' seconds':context.sourcePage!=null?'PDF page '+context.sourcePage:''};
  if(doc.locked&&(!this.canReadLocked||!await this.canReadLocked(doc.id)))throw Error('Unlock this notebook first.');
  return this.library.ensureStudyReference(id,reference,binding,{explicit,lockTokens:doc.lockTokens||[]});
 }
 async addPage(id,context,afterId=null,template='ruled',{paper=null}={}){
  const doc=await this.library.get(id);await this.assertAccess(doc);if(doc.locked&&(!this.canReadLocked||!await this.canReadLocked(doc.id)))throw Error('Unlock this notebook first.');
  const clean=cleanCourseContext(context,{page:true});if(clean.courseId!==doc.course.courseId)throw Error('Course does not match');
  const existing=pagesFor(doc,clean.dayId,clean.topicId).filter(p=>p.context.topicId===clean.topicId);if(afterId&&!existing.some(p=>p.id===afterId))throw Error('Page belongs to a different section');
  return this.library.addPage(id,template,afterId||existing.at(-1)?.id||null,{context:clean,paper,lockTokens:doc.lockTokens||[]});
 }
}
