// Read-only, same-section evidence for the optional local meeting summary.
// No mutation, search aliases, other notebook pages, model download or cloud IO.
import {stripInline} from './text-blocks.js';
import {sectionsFor,meetingNotes} from './section-model.js';
import {pageGeometry} from './paper.js';
import {projectPageCleanup,planTextRegions,cleanReading} from './page-cleanup.js';
import {searchRecognizer} from './search-content.js';
import {sha256} from './library.js';
const MAX_PAGES=120,MAX_ITEMS=1000,MAX_TEXT=100000,MAX_REGIONS=24,MAX_OCR_MS=240000;
const textEncoder=new TextEncoder(),validId=s=>typeof s==='string'&&/^[-\w]{1,90}$/.test(s);
const fail=()=>new DOMException('Meeting note collection cancelled','AbortError');
const pageObjects=(doc,id)=>(doc.objects||[]).filter(o=>o.pageId===id);
// The part of a page that belongs to this meeting, by the middle of each item.
const within=(span,a,z)=>{const mid=(a+z)/2;return mid>=span.from&&mid<=span.to;};
const spanObjects=(doc,span)=>pageObjects(doc,span.id).filter(o=>within(span,o.y,o.y+o.h));
const spanInk=(strokes,span)=>span.from<=0&&span.to>=1?strokes:strokes.filter(s=>{let a=1,z=0;for(const p of s.points){a=Math.min(a,p.y);z=Math.max(z,p.y);}return within(span,a,z);});
const objectSignature=objects=>JSON.stringify(objects);
const strokeSignature=strokes=>JSON.stringify(strokes.map(s=>s.id).sort());
async function sourceId(parts){return 'note-'+await sha256(textEncoder.encode(JSON.stringify(parts)));}
function timeFor(markers,pageId,ids){const times=ids.map(id=>markers.get(JSON.stringify([pageId,id]))).filter(Number.isFinite);return times.length?Math.min(...times):null;}
function markerTimes(section,recordingId){const result=new Map();for(const packet of Object.values(section.records?.meetingInk||{}))if(packet.recordingId===recordingId)for(const marker of packet.markers||[]){if(marker.recordingId!==recordingId||!validId(marker.pageId)||!validId(marker.strokeId)||!Number.isSafeInteger(marker.atMs)||marker.atMs<0||marker.atMs>8*60*60*1000)continue;const key=JSON.stringify([marker.pageId,marker.strokeId]);result.set(key,Math.min(marker.atMs,result.get(key)??Infinity));}return result;}
async function bounded(task,signal,ms){if(signal.aborted)return null;let timer,abort;const done=new Promise(resolve=>{abort=()=>resolve(null);signal.addEventListener('abort',abort,{once:true});timer=setTimeout(abort,Math.max(1,ms));});try{return await Promise.race([Promise.resolve().then(task),done]);}finally{signal.removeEventListener('abort',abort);clearTimeout(timer);}}
export async function collectSectionNoteEvidence({docId,sectionId,recordingId,authorize,readInk,signal,language='en-US',recognizerFactory=searchRecognizer,allowLocalOCR=true,now=()=>performance.now()}={}){
 if(!validId(docId)||!validId(sectionId)||!validId(recordingId)||typeof authorize!=='function'||typeof readInk!=='function')throw Error('Missing meeting note authority');
 const controller=new AbortController(),abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
 let recognizer=null,recognizerAttempted=false,ocrDeadline=null,regions=0,chars=0,omittedUncertain=0,omittedUnprocessed=0;const items=[],snapshots=[];
 const live=async()=>{if(signal?.aborted)throw fail();const a=await authorize();if(signal?.aborted)throw fail();const doc=a?.doc,section=sectionsFor(doc).find(s=>s.id===sectionId);if(!doc||doc.id!==docId||doc.deleted||doc.trashed||doc.type!=='notebook'||!section||!section.records?.meetingSessions?.[recordingId])throw Error('Meeting section changed. Reopen it and try again.');return {doc,section};};
 const append=async(pageId,base,source)=>{const text=String(source.text||'').trim();if(!text)return;const parts=text.match(/[\s\S]{1,1400}/g)||[];for(const [index,part] of parts.entries()){if(items.length>=MAX_ITEMS||chars+part.length>MAX_TEXT){omittedUnprocessed+=parts.length-index;break;}const id=await sourceId([pageId,base,index]);await live();items.push({...source,id,pageId,text:part});chars+=part.length;}};
 const getRecognizer=async()=>{if(recognizerAttempted)return recognizer;recognizerAttempted=true;if(!allowLocalOCR||signal?.aborted)return null;ocrDeadline=now()+MAX_OCR_MS;
  const started=Promise.resolve().then(()=>recognizerFactory(language,controller.signal,{download:false}));started.then(value=>{if(controller.signal.aborted)value?.stop?.();},()=>{});
  try{recognizer=await bounded(()=>started,controller.signal,90000);}catch{recognizer=null;}if(!recognizer)controller.abort();await live();return recognizer;};
 try{
  const first=await live(),spans=meetingNotes(first.doc,first.section),ids=spans.map(p=>p.id),markers=markerTimes(first.section,recordingId);omittedUnprocessed+=Math.max(0,ids.length-MAX_PAGES);
  for(const span of spans.slice(0,MAX_PAGES)){const pageId=span.id;
   const before=await live();if(!before.doc.pages.some(p=>p.id===pageId))throw Error('Meeting pages changed during summary. Try again.');const page=before.doc.pages.find(p=>p.id===pageId);if(!page)throw Error('Meeting page changed');
   const objects=spanObjects(before.doc,span),raw=spanInk(await readInk(before.doc,pageId),span);await live();const projection=projectPageCleanup(objects,raw),fallbackIds=new Set();
   for(const o of objects)if(o.caption)await append(pageId,['caption',o.id],{type:'typed',text:o.caption,startMs:null});
   for(const o of objects){if(o.kind!=='text'||o.paperBackground||!o.text?.trim())continue;
    if(!o.cleanup){await append(pageId,['typed',o.id],{type:'typed',text:stripInline(o.text),startMs:null});continue;}
    if(projection.fallback.has(o.id)){const original=o.cleanup.lines.map(l=>l.text).join('\n'),strokeIds=o.cleanup.lines.flatMap(l=>l.ids);strokeIds.forEach(id=>fallbackIds.add(id));await append(pageId,['cleanup',o.id],{type:'handwritten',text:o.text,reviewed:o.text!==original,acceptedCleanup:true,startMs:timeFor(markers,pageId,strokeIds)});continue;}
    for(const [index,line] of (projection.lines.get(o.id)||[]).entries())await append(pageId,['cleanup',o.id,index,line.ids],{type:'handwritten',text:line.text,acceptedCleanup:true,startMs:timeFor(markers,pageId,line.ids)});
   }
   const visible=projection.visible.filter(s=>!fallbackIds.has(s.id)),groups=planTextRegions(visible,{objects:objects.filter(o=>!o.paperBackground)}),grouped=new Set(groups.flatMap(g=>g.ids));
   if(visible.some(s=>!grouped.has(s.id)))omittedUnprocessed++; // drawings/math/ungrouped strokes, counted as one page region
   if(groups.length){const supported=await getRecognizer();await live();for(const group of groups){
    if(!supported||supported.failed||controller.signal.aborted||regions>=MAX_REGIONS||now()>=ocrDeadline){omittedUnprocessed++;continue;}regions++;
    let result;try{result=await bounded(()=>supported.recognize(group.strokes,pageGeometry(page)),controller.signal,ocrDeadline-now());}catch{result=null;}
    await live();if(!result){omittedUnprocessed++;controller.abort();supported.stop?.();continue;}
    // A shaky or unusual reading still tells the summary what the user cared
    // about, but is marked as uncertain.
    const text=cleanReading(group,result),read=text||(result.accepted===true?String(result.text).trim():''),confidence=result.confidence;
    if(!read||!Number.isFinite(confidence)||confidence>1){omittedUncertain++;continue;}
    const sure=!!text&&confidence>=.92;await append(pageId,['ink',group.ids],{type:'handwritten',text:read,confidence:sure?confidence:Math.min(.7,confidence),...(sure?{}:{draft:true}),startMs:timeFor(markers,pageId,group.ids)});
   }}
   const after=await live(),freshRaw=spanInk(await readInk(after.doc,pageId),span),confirmed=await live();
   if(!confirmed.doc.pages.some(p=>p.id===pageId)||objectSignature(spanObjects(confirmed.doc,span))!==objectSignature(objects)||strokeSignature(freshRaw)!==strokeSignature(raw))throw Error('Meeting notes changed during summary. Try again.');snapshots.push({pageId,span,objects:objectSignature(objects),strokes:strokeSignature(raw)});
  }
  for(const snapshot of snapshots){const a=await live(),raw=spanInk(await readInk(a.doc,snapshot.pageId),snapshot.span),b=await live();if(!b.doc.pages.some(p=>p.id===snapshot.pageId)||objectSignature(spanObjects(b.doc,snapshot.span))!==snapshot.objects||strokeSignature(raw)!==snapshot.strokes)throw Error('Meeting notes changed during summary. Try again.');}
  const final=await live();if(JSON.stringify(meetingNotes(final.doc,final.section).map(p=>p.id))!==JSON.stringify(ids))throw Error('Meeting pages changed during summary. Try again.');return {items,omittedUncertain,omittedUnprocessed};
 }finally{controller.abort();signal?.removeEventListener('abort',abort);recognizer?.stop?.();}
}
