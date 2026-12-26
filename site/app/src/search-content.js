import {hasLocalAI,localAIOn} from './local-ai.js';
import {stripInline} from './text-blocks.js';
import {entry,normalizeEntries,pdfEntries} from './search-index.js';
import {sha256} from './library.js';
import {projectPageCleanup,buildPageCleanup} from './page-cleanup.js';
import {recognitionStatus,recognizeHandwriting,prepareRecognition,installRecognitionModel} from './handwriting.js';
import {onPhone,PhoneGemma} from './phone-gemma.js';
import * as reader from './reader.js';
import {sectionForPage,sectionSearchStrings} from './section-model.js';
const {NOTE_SIZE,loadPdf}=reader;
const utf8=new TextEncoder();
export const revision=async value=>sha256(utf8.encode(JSON.stringify(value)));
export function titleEntries(doc){
 const path=doc?.source?.webUrl||doc?.source?.url;let pathname='';
 try{if(path){const u=new URL(path);pathname=decodeURIComponent(u.pathname);}}catch{}
 return normalizeEntries([entry(doc.title),entry('folderId' in doc?'':doc.study?.folder),entry(doc.source?.name),entry(doc.source?.path),entry(pathname),entry(doc.course?.courseTitle),...(Array.isArray(doc.searchAliases)?doc.searchAliases.slice(0,100).map(v=>entry(v)):[]),...(doc.study?.tags||[]).map(v=>entry(v))]);
}
export function pageText(doc,page,raw){
 const objects=(doc.objects||[]).filter(o=>o.pageId===page.id&&o.kind==='text'),projection=projectPageCleanup(objects,raw),typed=[],cleaned=[];
 for(const o of doc.objects||[])if(o.pageId===page.id&&o.caption)typed.push(entry(o.caption,o));
 for(const o of objects){
  if(!o.cleanup)typed.push(entry(stripInline(o.text),o));
  else if(projection.fallback.has(o.id))cleaned.push(entry(o.text,o));
  else for(const line of projection.lines.get(o.id)||[])cleaned.push(entry(line.text,line));
 }
 const p=page.context;
 if(p?.dayTitle||p?.topicTitle)typed.push(entry([p.dayTitle,p.topicTitle].filter(Boolean).join(' · ')));
 if(page.outlineTitle)typed.push(entry(page.outlineTitle));
 const section=sectionForPage(doc,page.id);if(section?.pageIds[0]===page.id)typed.push(...sectionSearchStrings(section).map(s=>entry(s)));
 return {typed:normalizeEntries(typed),cleaned:normalizeEntries(cleaned),visible:projection.visible};
}
export async function getCachedPdf(library,doc,active,signal){
 if(active&&active.id===doc.id&&active.pdf)return {pdf:active.pdf,owned:false};
 // No implicit network fetch, no heavy background whole-file allocation. A
 // large uncached PDF can be opened by the reader before searching its text.
 if(reader.loadPdfFromLibrary){const pdf=await reader.loadPdfFromLibrary(library,doc,{signal,localOnly:true});return pdf?{pdf,owned:true}:null;}
 if(doc.size>32*1024*1024)return null;
 const bytes=await library.bytes(doc.id);if(!bytes)return null;
 const pdf=await loadPdf(bytes);return {pdf,owned:true};
}
export async function extractPdfPage(pdf,pageNumber){
 const page=await pdf.getPage(pageNumber),viewport=page.getViewport({scale:1}),content=await page.getTextContent();
 return {entries:pdfEntries(content,viewport),geometry:{width:viewport.width,height:viewport.height}};
}
// Optional search recognition is never allowed to hold the mandatory index.
// One stalled native inference trips a circuit breaker; late values are discarded.
async function bounded(task,signal,ms){
 if(signal?.aborted)return null;let timer,abort;
 const cancelled=new Promise(resolve=>{abort=()=>resolve(null);signal?.addEventListener('abort',abort,{once:true});timer=setTimeout(abort,ms);});
 try{return await Promise.race([Promise.resolve().then(task),cancelled]);}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
function boundedRecognizer(raw,limit=30000){
 let controller=null,stopped=false;
 const stop=()=>{if(stopped)return;stopped=true;controller?.abort();raw.stop();};
 return {kind:raw.kind,get failed(){return stopped;},stop,async recognize(group,geometry){
  if(stopped||controller)throw Error('Optional search recognition unavailable');
  controller=new AbortController();const active=controller;
  try{const result=await bounded(()=>raw.recognize(group,geometry,active.signal),active.signal,limit);
   if(result===null||active.signal.aborted){stop();throw Error('Optional search recognition timed out');}return result;
  }finally{if(controller===active)controller=null;}
 }};
}
// Never downloads a recognizer unless the learner explicitly requests it.
export async function searchRecognizer(language,signal,{download=false,progress=()=>{}}={}){
 if(signal?.aborted||hasLocalAI()&&!localAIOn())return null;
 if(onPhone()){
  // The model file may need a full check the first time, so allow it more time.
  let state=await bounded(()=>recognitionStatus(language).catch(()=>({available:false})),signal,60000)||{available:false};
  if(download&&state.available&&!state.ready)state=await installRecognitionModel(language,{signal,progress:p=>progress(p.loaded,p.total)});
  if(signal?.aborted||!state.ready)return null;const model=new PhoneGemma({signal});
  // The first line also waits for the model to open.
  return boundedRecognizer({recognize:(group,geometry)=>recognizeHandwriting(group,{...geometry,language,model}),stop:()=>model.stop(),kind:'gemma'},120000);
 }
 // The computer reader knows English only.
 if(!/^en(?:-|$)/i.test(language))return null;
 let m;try{m=await import('../trocr.mjs');}catch{return null;}
 if(signal?.aborted||!m.canLocalOCR()||(!download&&!await m.modelReady().catch(()=>false))||signal?.aborted)return null;
 const model=await m.startLocalOCR({allowDownload:download,signal,progress});
 if(signal?.aborted){model.stop();return null;}
 const recognize=(group,geometry)=>model.recognize(prepareRecognition(group,geometry));
 return boundedRecognizer({recognize,stop:()=>model.stop(),kind:m.ENGINE});
}
export async function recognisePage(visible,objects,geometry,language,recognizer,check){
 if(!recognizer||!visible.length)return [];
 const result=await buildPageCleanup(visible,{objects,pageWidth:geometry?.width||NOTE_SIZE.width,pageHeight:geometry?.height||NOTE_SIZE.height,language,check,recognize:recognizer.recognize});
 if(result.cancelled||!check())return [];
 return normalizeEntries((result.object?.cleanup?.lines||[]).map(l=>entry(l.text,l)));
}
