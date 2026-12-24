import {entry,normalizeEntries,pdfEntries} from './search-index.js';
import {sha256} from './library.js';
import {projectPageCleanup,buildPageCleanup} from './page-cleanup.js';
import {recognitionStatus,recognizeHandwriting,prepareRecognition,installRecognitionModel} from './handwriting.js';
import * as reader from './reader.js';
const {NOTE_SIZE,loadPdf}=reader;
const utf8=new TextEncoder();
export const revision=async value=>sha256(utf8.encode(JSON.stringify(value)));
export function titleEntries(doc){
 const path=doc?.source?.webUrl||doc?.source?.url;let pathname='';
 try{if(path){const u=new URL(path);pathname=decodeURIComponent(u.pathname);}}catch{}
 return normalizeEntries([entry(doc.title),entry(doc.study?.folder),entry(doc.source?.name),entry(doc.source?.path),entry(pathname),entry(doc.course?.courseTitle),...(Array.isArray(doc.searchAliases)?doc.searchAliases.slice(0,100).map(v=>entry(v)):[]),...(doc.study?.tags||[]).map(v=>entry(v))]);
}
export function pageText(doc,page,raw){
 const objects=(doc.objects||[]).filter(o=>o.pageId===page.id&&o.kind==='text'),projection=projectPageCleanup(objects,raw),typed=[],cleaned=[];
 for(const o of objects){
  if(!o.cleanup)typed.push(entry(o.text,o));
  else if(projection.fallback.has(o.id))cleaned.push(entry(o.text,o));
  else for(const line of projection.lines.get(o.id)||[])cleaned.push(entry(line.text,line));
 }
 const p=page.context;
 if(p?.dayTitle||p?.topicTitle)typed.push(entry([p.dayTitle,p.topicTitle].filter(Boolean).join(' · ')));
 if(page.outlineTitle)typed.push(entry(page.outlineTitle));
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
// Never downloads a recognizer unless the learner explicitly requests it.
export async function searchRecognizer(language,signal,{download=false,progress=()=>{}}={}){
 const native=await recognitionStatus(language).catch(()=>({available:false}));
 // Native Vision has real confidence. Android Digital Ink scores are often
 // absent; English uses the separately qualified local model when installed.
 if(native.ready&&native.engine==='ios-vision')return {recognize:(group,geometry)=>recognizeHandwriting(group,{...geometry,language}),stop(){},kind:'ios-vision'};
 if(!/^en(?:-|$)/i.test(language)){let state=native;if(download&&native.available&&!native.ready&&native.requiresDownload)state=await installRecognitionModel(language);if(state.ready&&state.engine==='android-digital-ink')return {recognize:(group,geometry)=>recognizeHandwriting(group,{...geometry,language}),stop(){},kind:'android-digital-ink'};return null;}
 let m;try{m=await import('../local-ocr.mjs');}catch{return null;}
 if(!m.canLocalOCR()||(!download&&!await m.modelReady().catch(()=>false)))return null;
 const model=await m.startLocalOCR({allowDownload:download,signal,progress});
 return {recognize:(group,geometry)=>model.recognize(prepareRecognition(group,geometry)),stop:()=>model.stop(),kind:'pleias-local'};
}
export async function recognisePage(visible,objects,geometry,language,recognizer,check){
 if(!recognizer||!visible.length)return [];
 const result=await buildPageCleanup(visible,{objects,pageWidth:geometry?.width||NOTE_SIZE.width,pageHeight:geometry?.height||NOTE_SIZE.height,language,check,recognize:recognizer.recognize});
 if(result.cancelled||!check())return [];
 return normalizeEntries((result.object?.cleanup?.lines||[]).map(l=>entry(l.text,l)));
}
