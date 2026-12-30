// Additive section metadata: legacy readers understand the ordinary page events
// and ignore the versioned extension. Never replace, erase or rename page IDs.
import {mergePoints,mergeRows,mergeText} from './keep-both.js';
export const DEFAULT_SECTION='section-default';
export const SECTION_TEMPLATES=Object.freeze([
 ['handwritten','Handwritten'],['meeting','Meeting'],['voice','Personal Voice Note'],
 ['lecture','Lecture'],['interview','Interview'],['task-tracker','Task Tracker'],['time-tracker','Time Tracker']
]);
const known=new Set(SECTION_TEMPLATES.map(x=>x[0])),encoder=new TextEncoder();
const reserved=new Set(['__proto__','prototype','constructor']);
const validId=id=>typeof id==='string'&&/^[-\w]{1,80}$/.test(id)&&!reserved.has(id);
const assertId=id=>{if(!validId(id))throw Error('Invalid section identity');return id;};
export const cleanSectionTitle=t=>{if(typeof t!=='string'||!t.trim()||t.trim().length>180)throw Error('Enter a section name (up to 180 characters).');return t.trim();};
export const sectionType=t=>{if(typeof t!=='string'||!/^[-a-z0-9]{1,40}$/.test(t))throw Error('Invalid section template');return t;};
export const knownSectionType=t=>known.has(t);
const compare=(a,b)=>a.clock-b.clock||a.id.localeCompare(b.id);
export function cleanRecord(value){
 let nodes=0;
 function visit(v,depth){
  if(++nodes>16000||depth>14)throw Error('Section record exceeds complexity limit');
  if(v===null||typeof v==='boolean'||typeof v==='string')return v;
  if(typeof v==='number'&&Number.isFinite(v))return v;
  if(Array.isArray(v))return v.map(x=>visit(x,depth+1));
  if(v&&typeof v==='object'&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null)){
   const out={};
   for(const k of Object.keys(v).sort()){if(reserved.has(k)||k.length>180||/[\u0000-\u001f]/.test(k))throw Error('Invalid record field');out[k]=visit(v[k],depth+1);}
   return out;
  }
  throw Error('Section record must be plain JSON');
 }
 const result=visit(value,0);
 if(encoder.encode(JSON.stringify(result)).length>64*1024)throw Error('Section record exceeds 64 KiB; split into smaller records.');
 return result;
}
// What people type into a meeting. Two devices can change one of these while neither sees the other. A write therefore
// says what stood in the fields it changed (was), and every device puts the changes together in the same order.
// An older app ignores `was` and takes the last write, as before.
const TYPED=new Set(['meetingSummary','meetingText','meetingInfo']),WORDS=new Set(['text','title','participants']),LISTS=['keyPoints','actions','questions'];
const same=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null),plain=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
/** The fields of prior that next changes, as they were; null for one that was not there. Null when nothing changed. */
export function changedFrom(prior,next){
 const a=cleanRecord(prior),b=cleanRecord(next),was={};for(const k of new Set([...Object.keys(a),...Object.keys(b)]))if(!same(a[k],b[k]))was[k]=a[k]??null;return Object.keys(was).length?was:null;
}
const listOf=v=>Array.isArray(v)?v:[],withWords=v=>v.every(x=>plain(x)&&typeof x.text==='string');
function mergeField(k,was,now,mine,deep=false){
 if(same(now,was)||same(now,mine))return mine;if(same(mine,was))return now;
 if([was??'',now??'',mine??''].every(v=>typeof v==='string')&&WORDS.has(k)&&!deep)return mergeText(was??'',now??'',mine??'').text;
 if([now,mine].every(Array.isArray)){const all=[listOf(was),now,mine];if(all.every(withWords))return mergePoints(...all).rows;if(all.flat().every(x=>typeof x==='string'))return mergeRows(...all).rows;}
 if([now,mine].every(plain)){const out={};for(const n of new Set([...Object.keys(now),...Object.keys(mine)])){const v=mergeField(n,was?.[n],now[n],mine[n],true);if(v!==undefined)out[n]=v;}return out;}
 return mine;
}
/** One write onto the newest record. was: what the writer had in the fields that changed. */
export function putTogether(now,value,was){
 const out={...now},had=k=>Object.hasOwn(was,k)?was[k]:value[k];
 for(const k of Object.keys(was)){const v=mergeField(k,was[k],now[k],value[k]);if(v===undefined)delete out[k];else out[k]=v;}
 if(LISTS.some(k=>Array.isArray(value[k]))){
  const anew=Object.hasOwn(was,'generatedAt'),newer=!same(now.generatedAt,value.generatedAt),kept=now.editedParts||(anew&&(now.edited||now.pasted)?LISTS:[]);
  for(const k of LISTS){
   // Written anew here while someone edited the old one there: their list stays theirs, and a pasted one gets what they added.
   if(anew)out[k]=!kept.includes(k)||same(now[k],had(k))?value[k]:value.pasted?mergeField(k,had(k),now[k],value[k]):now[k];
   // Edited here while it was written anew there: the list that was edited stays as it was edited, unless theirs was edited or pasted too.
   else if(newer&&Object.hasOwn(was,k)&&!now.pasted&&!kept.includes(k))out[k]=value[k];
  }
  const parts=[...new Set([...kept.filter(k=>!anew||same(out[k],now[k])),...(value.editedParts||[])])];if(parts.length){out.editedParts=parts;out.edited=true;}
 }
 return out;
}
export const cleanRecordKey=key=>{if(typeof key!=='string'||!/^[-\w]{1,90}$/.test(key)||reserved.has(key))throw Error('Invalid section record key');return key;};
export function cleanSectionOperation(raw){
 if(!raw||raw.v!==1)throw Error('Unsupported section metadata version');
 const op=String(raw.op),id=assertId(raw.id),out={v:1,op,id};
 if(['create','replace','rename','convert'].includes(op)){
  if(op!=='convert')out.title=cleanSectionTitle(raw.title);
  if(op!=='rename')out.type=sectionType(raw.type);
 }
 if(op==='create'){out.pageId=assertId(raw.pageId);out.afterId=raw.afterId==null?null:assertId(raw.afterId);out.placeholder=raw.placeholder===true;}
 else if(op==='assign')out.pageId=assertId(raw.pageId);
 else if(op==='move'){out.targetId=assertId(raw.targetId);if(!['before','after'].includes(raw.direction)||out.targetId===id)throw Error('Invalid section order');out.direction=raw.direction;}
 else if(op==='record'||op==='delete-record'){out.collection=cleanRecordKey(raw.collection);out.recordId=cleanRecordKey(raw.recordId);if(op==='record'){if(raw.value===null||raw.value===undefined)throw Error('A section record cannot be null');out.value=cleanRecord(raw.value);if(raw.was!=null){if(!plain(raw.was))throw Error('Invalid section record history');out.was=cleanRecord(raw.was);}}}
 else if(!['replace','rename','convert'].includes(op))throw Error('Invalid section operation');
 return out;
}
export function validateSectionEvent(e){
 // Unknown future extension versions stay intact in the immutable journal and
 // are ignored by this reader; ordinary pages are still readable.
 const raw=e.payload.sectionV1;
 if(raw?.v===1)cleanSectionOperation(raw);
 const folder=e.payload.folderV1;
 if(folder?.v===1&&folder.id!==null)assertId(folder.id);
 return e;
}
const family=t=>['meeting','voice','lecture','interview'].includes(t)?'audio':t;
export const canConvertSection=(s,type)=>sectionType(type)===s.type||family(s.type)===family(type)||!Object.values(s.records||{}).some(c=>Object.keys(c).length);
export function reduceSections(doc,events){
 const pages=[...doc.pages,...(doc.trashPages||[])],byPage=new Map(pages.map(p=>[p.id,p])),assign=new Map(),sections=new Map(),order=[],removedRecords=new Map(),objects=new Map(),refs=new Map(),explicit=new Set();
 const make=(id,title,type='handwritten',placeholder=false,course=false)=>{if(!sections.has(id)){sections.set(id,{id,title,type,pageIds:[],records:{},placeholder,course});order.push(id);}return sections.get(id);};
 const defaultSection=()=>make(DEFAULT_SECTION,'Handwritten');
 const courseAnchors=new Map();
 const contextKey=p=>JSON.stringify([p?.context?.dayId||'',p?.context?.topicId||'']);
 for(const p of pages){if(doc.course&&p.context&&p.id.startsWith('section-'))courseAnchors.set(contextKey(p),p.id);}
 const inferred=p=>{
  if(doc.course&&p?.context){const id=courseAnchors.get(contextKey(p));if(id){const context=p.context;return make(id,[context.dayTitle,context.topicTitle].filter(Boolean).join(' · '),'handwritten',false,true).id;}}
  return defaultSection().id;
 };
 const touch=pageId=>{const id=assign.get(pageId);if(id&&sections.has(id))sections.get(id).placeholder=false;};
 for(const e of [...events].sort(compare)){
  const q=e.payload;
  if(q.folderV1?.v===1)doc.folderId=q.folderV1.id;
  if(doc.type!=='notebook')continue;
  if(e.kind==='create'||e.kind==='course-template'){
   for(const p of q.pages||[])if(byPage.has(p.id)&&!assign.has(p.id))assign.set(p.id,inferred(byPage.get(p.id)));
  }else if(e.kind==='page-add'&&q.page&&byPage.has(q.page.id)){
   const p=byPage.get(q.page.id),prior=assign.get(q.afterId);
   // Native Learn pages retain course/day/topic context; old client insertions
   // into ordinary notes inherit the stable section of their insertion anchor.
   assign.set(p.id,doc.course?inferred(p):prior||inferred(p));
   if(!q.sectionV1||q.sectionV1.op==='assign')touch(q.afterId);
  }else if(e.kind==='object-add'&&q.object){objects.set(q.object.id,q.object.pageId);touch(q.object.pageId);}
  else if(e.kind==='object-patch'||e.kind==='object-remove')touch(objects.get(q.id));
  else if(e.kind==='study-add'&&q.reference){refs.set(q.reference.id,q.reference.pageId);touch(q.reference.pageId);}
  else if(e.kind==='study-remove')touch(refs.get(q.id));
  else if(['page-template','page-move','page-delete'].includes(e.kind))touch(q.id);
  else if(e.kind==='patch'){if(q.pageMeta)touch(q.pageMeta.id);if(q.trash?.scope==='page')touch(q.trash.id);}
  if(q.sectionV1?.v!==1)continue;
  const o=cleanSectionOperation(q.sectionV1);
  if(o.op==='create'){
   const old=sections.get(o.id);
   if(!old){make(o.id,o.title,o.type,o.placeholder);if(o.afterId&&order.includes(o.afterId)){order.splice(order.indexOf(o.id),1);order.splice(order.indexOf(o.afterId)+1,0,o.id);}}
   else if(o.id===DEFAULT_SECTION&&!explicit.has(o.id)&&!old.course){old.title=o.title;old.type=o.type;old.placeholder=o.placeholder;order.splice(order.indexOf(o.id),1);order.splice(o.afterId&&order.includes(o.afterId)?order.indexOf(o.afterId)+1:0,0,o.id);}
   explicit.add(o.id);if(byPage.has(o.pageId))assign.set(o.pageId,o.id);continue;
  }
  const s=sections.get(o.id);if(!s)continue;
  if(o.op==='assign'){if(byPage.has(o.pageId)&&!byPage.get(o.pageId).id.startsWith('section-'))assign.set(o.pageId,s.id);s.placeholder=false;}
  else if(o.op==='replace'){
   if(!s.placeholder||s.course)continue;s.title=o.title;s.type=o.type;s.placeholder=false;
  }
  else if(o.op==='rename'){if(!s.course){s.title=o.title;s.placeholder=false;}}
  else if(o.op==='convert'){if(!s.course&&canConvertSection(s,o.type)){s.type=o.type;s.placeholder=false;}}
  else if(o.op==='move'){if(doc.course||!order.includes(o.targetId))continue;order.splice(order.indexOf(o.id),1);order.splice(order.indexOf(o.targetId)+(o.direction==='after'?1:0),0,o.id);s.placeholder=false;}
  else if(o.op==='record'||o.op==='delete-record'){
   s.placeholder=false;
   const key=JSON.stringify([o.id,o.collection,o.recordId]);
   const c=s.records[o.collection]||(s.records[o.collection]={});
   if(o.op==='delete-record'){removedRecords.set(key,true);delete c[o.recordId];}
   else if(!removedRecords.has(key)){const now=c[o.recordId];c[o.recordId]=o.was&&now&&TYPED.has(o.collection)&&!Object.keys({...now,...o.value,...o.was}).every(k=>same(now[k],Object.hasOwn(o.was,k)?o.was[k]:o.value[k]))?putTogether(now,o.value,o.was):o.value;}
  }
 }
 if(doc.type!=='notebook')return doc;
 for(const p of pages){if(!assign.has(p.id)||!sections.has(assign.get(p.id)))assign.set(p.id,inferred(p));sections.get(assign.get(p.id)).pageIds.push(p.id);}
 const visible=new Set(doc.pages.map(p=>p.id));
 const materialized=order.map(id=>sections.get(id)).filter(s=>s.pageIds.length||Object.values(s.records).some(c=>Object.keys(c).length)).map(s=>({...s,pageIds:s.pageIds.filter(id=>visible.has(id)),allPageIds:[...s.pageIds]}));
 // Reordering metadata groups ordinary sections, while canonical Learn
 // course order remains exactly as supplied by the course manifest.
 if(!doc.course){const rank=new Map(materialized.map((s,i)=>[s.id,i]));doc.pages.sort((a,b)=>(rank.get(assign.get(a.id))??0)-(rank.get(assign.get(b.id))??0));}
 doc.sections=doc.course?materialized.sort((a,b)=>doc.pages.findIndex(p=>a.pageIds.includes(p.id))-doc.pages.findIndex(p=>b.pageIds.includes(p.id))):materialized;
 doc.sectionRecordTombstones=[...removedRecords.keys()];
 return doc;
}
export function sectionsFor(doc){
 if(doc?.type!=='notebook')return [];
 // Cached pre-upgrade docs materialize a safe legacy projection, never an
 // untouched placeholder. Their journal is upgraded on the first write.
 if(Array.isArray(doc.sections))return doc.sections;
 const copy={...doc,pages:[...(doc.pages||[])],trashPages:doc.trashPages||[]};
 return reduceSections(copy,[]).sections;
}
/** A meeting's notes: its own pages and, once it has been dragged somewhere, what
 * sits below it down to the next meeting. Returns [{id,from,to}] with heights on each page. */
export function meetingNotes(doc,section,{maxPages=6}={}){
 const at=s=>{const p=s.records?.blockLayout?.position,i=doc.pages.findIndex(x=>x.id===(p?.pageId??s.pageIds[0]));return p?.pageId==='@end'?doc.pages.length:i<0?doc.pages.findIndex(x=>x.id===s.pageIds[0]):i+(p?.y>0&&p.y<1?p.y:0);};
 const moved=!!section.records?.blockLayout?.position,start=at(section),own=new Set(section.pageIds),later=sectionsFor(doc).filter(s=>s.type==='meeting'&&s.id!==section.id&&s.pageIds.length).map(at).filter(n=>n>start),stop=Math.min(doc.pages.length,...later),out=[];
 for(const [i,p] of doc.pages.entries()){
  const from=Math.max(0,start-i),to=Math.min(1,stop-i),below=moved&&from<1&&to>0&&i<Math.floor(start)+maxPages;
  if(below)out.push({id:p.id,from,to});else if(own.has(p.id)&&!later.some(n=>n<=i))out.push({id:p.id,from:0,to:1});
 }
 return out;
}
/** What a write of this record should say it changed; null where the last write simply stands. */
export const recordHistory=(collection,prior,value)=>TYPED.has(collection)&&plain(prior)&&plain(value)?changedFrom(prior,value):null;
export function sectionForPage(doc,pageId){return sectionsFor(doc).find(s=>s.pageIds.includes(pageId));}
export function recordCurrent(doc,sectionId,collection,recordId){return sectionsFor(doc).find(s=>s.id===sectionId)?.records?.[collection]?.[recordId]??null;}
export function recordMatches(actual,expected){return expected===undefined||JSON.stringify(cleanRecord(actual))===JSON.stringify(cleanRecord(expected));}
/** The part that every notebook begins with has a name of ours, which nobody wrote and nobody looks for. */
export const ownName=section=>section.id===DEFAULT_SECTION&&section.title==='Handwritten';
export function sectionSearchStrings(section){
 const out=ownName(section)?[]:[section.title];let n=section.title.length;
 const keys=new Set(['title','name','label','text','summary','notes','description','action','owner','deadline','decision','question','speakerLabel','speakerName','speaker','overview','task','assignee','project','details','bullet','takeaway','quote']);
 const scan=(v,key,depth=0)=>{
  if(n>=100000||depth>12||out.length>=1400)return;
  if(typeof v==='string'&&keys.has(key)){const s=v.slice(0,Math.min(12000,100000-n));if(s.trim()){out.push(s);n+=s.length;}}
  else if(Array.isArray(v))for(const x of v)scan(x,key,depth+1);
  else if(v&&typeof v==='object')for(const [k,x] of Object.entries(v))scan(x,k,depth+1);
 };
 for(const [name,collection] of Object.entries(section.records||{}))if(name!=='meetingTranscript'&&name!=='meetingTranscriptState')for(const record of Object.values(collection))scan(record,'');
 return out;
}

export function archiveSections(doc){
 const sections=sectionsFor(doc).map(s=>({id:s.id,title:s.title,type:s.type,pageIds:[...(s.allPageIds||s.pageIds)],records:s.records||{}}));
 return cleanArchiveSections(sections,[...doc.pages,...(doc.trashPages||[])].map(p=>p.id));
}
export function cleanArchiveSections(input,pageIds){
 if(input===undefined||input===null)return [];
 if(!Array.isArray(input)||input.length>3000)throw Error('Invalid archived sections');
 const valid=new Set(pageIds),seen=new Set(),assigned=new Set();let recordsTotal=0,bytes=0;
 const out=input.map(s=>{
  const id=assertId(s.id);if(seen.has(id))throw Error('Duplicate archived section');seen.add(id);
  if(!Array.isArray(s.pageIds)||s.pageIds.length>3000)throw Error('Invalid archived section pages');
  const pages=s.pageIds.map(pg=>{assertId(pg);if(!valid.has(pg)||assigned.has(pg))throw Error('Invalid archived section page identity');assigned.add(pg);return pg;});
  const records={};for(const [collection,values] of Object.entries(s.records||{})){
   cleanRecordKey(collection);if(!values||Array.isArray(values)||typeof values!=='object')throw Error('Invalid archived section records');const c={};
   for(const [key,value] of Object.entries(values)){cleanRecordKey(key);if(value===null||++recordsTotal>10000)throw Error('Too many archived section records');const clean=cleanRecord(value);bytes+=encoder.encode(JSON.stringify(clean)).length;if(bytes>6*1024*1024)throw Error('Archived section metadata exceeds safe limit');c[key]=clean;}
   records[collection]=c;
  }
  return {id,title:cleanSectionTitle(s.title),type:sectionType(s.type),pageIds:pages,records};
 });
 if(out.length&&assigned.size!==valid.size)throw Error('Incomplete archived page assignments');
 return out;
}
/** A meeting sits at any height: {pageId, y} is where on which page it was dropped. @end is below the last page. */
export const blockSpot=(doc,section)=>{const p=section.records?.blockLayout?.position;return p?.pageId==='@end'?{pageId:'@end',y:0}:doc.pages.some(x=>x.id===p?.pageId)?{pageId:p.pageId,y:p.y>0&&p.y<1?p.y:0}:{pageId:section.pageIds[0],y:0};};
