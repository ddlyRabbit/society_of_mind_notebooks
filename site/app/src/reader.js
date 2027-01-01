import * as pdfjs from '../vendor/pdfjs/pdf.min.mjs';
import {drawObjects,objectWords} from './objects.js';
import {projectPageCleanup} from './page-cleanup.js';
import {inkDocumentId} from './sync.js';
pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
import {NOTE_SIZE,pageGeometry,drawPaper} from './paper.js';
import {PDF_RANGE_THRESHOLD,PDF_RANGE_CHUNK,memoryPdfByteSource,abortIfNeeded} from './pdf-byte-source.js';
import {createPdfExport,isEditableText,pageSelection} from './pdf-export-core.js';
import {composeNotebook,cutPages} from './section-export.js';
export {pageSelection};
export {NOTE_SIZE,drawPaper};
const PDF_OPTIONS={isEvalSupported:false,enableXfa:false,disableFontFace:false,useSystemFonts:true,
 // Limit decoder canvas memory to display resolution; the underlying PDF and
 // all vector originals remain unchanged and exports retain their source pages.
 canvasMaxAreaInBytes:32*1024*1024};
const sourceInfo=new WeakMap();
export function pdfReadStats(pdf){return sourceInfo.get(pdf)?.snapshot?.()||null;}
async function rangePdf(source,{signal,onProgress=()=>{},onError=()=>{}}={}){
 abortIfNeeded(signal);
 const initial=await source.read(0,Math.min(source.length,PDF_RANGE_CHUNK));abortIfNeeded(signal);
 let task,closed=false,rangeFailure=null;
 class LocalTransport extends pdfjs.PDFDataRangeTransport{
  constructor(){super(source.length,initial,false);}
  requestDataRange(begin,end){
   source.read(begin,end).then(bytes=>{if(!closed){this.onDataRange(begin,bytes);}}).catch(error=>{
    if(closed)return;rangeFailure=error;try{onError(error);}finally{this.abort();void task?.destroy().catch(()=>{});}
   });
  }
  abort(){if(closed)return;closed=true;source.close();}
 }
 const transport=new LocalTransport();
 task=pdfjs.getDocument({...PDF_OPTIONS,range:transport,length:source.length,rangeChunkSize:PDF_RANGE_CHUNK,disableAutoFetch:true,disableStream:true,disableRange:false});
 const cancel=()=>{transport.abort();void task.destroy().catch(()=>{});};
 signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
 try{const loaded=await task.promise;abortIfNeeded(signal);sourceInfo.set(loaded,source);onProgress({phase:'ready',loaded:1,total:1});return loaded;}
 catch(e){transport.abort();await task.destroy().catch(()=>{});throw rangeFailure||pdfProblem(e);}
}
/** What a person can do about a PDF that doesn't open. */
export function pdfProblem(e){
 if(e?.name==='PasswordException')return Error('This PDF is protected with a password. Save a copy without the password and open that one.');
 if(e?.name==='InvalidPDFException')return Error('This PDF is damaged and can’t be opened.');return e;
}
export async function loadPdf(bytes,options={}){
 abortIfNeeded(options.signal);
 // Large import metadata probes borrow the caller's bytes but provide only
 // requested slices to the worker. PDF.js cannot detach the original buffer.
 if(bytes.byteLength>PDF_RANGE_THRESHOLD)return rangePdf(memoryPdfByteSource(bytes,options),options);
 const task=pdfjs.getDocument({...PDF_OPTIONS,data:new Uint8Array(bytes)}),cancel=()=>void task.destroy().catch(()=>{});
 options.signal?.addEventListener('abort',cancel,{once:true});if(options.signal?.aborted)cancel();
 try{const loaded=await task.promise;abortIfNeeded(options.signal);options.onProgress?.({phase:'ready',loaded:1,total:1});return loaded;}
 catch(e){await task.destroy().catch(()=>{});throw pdfProblem(e);}
}
export async function loadPdfFromLibrary(library,doc,options={}){
 if(!doc||doc.type!=='pdf'||doc.deleted||doc.trashed)throw Error('PDF not available');
 abortIfNeeded(options.signal);
 if(doc.size<=PDF_RANGE_THRESHOLD){const bytes=await library.bytes(doc.id);abortIfNeeded(options.signal);return bytes?loadPdf(bytes,options):null;}
 const source=await library.pdfByteSource(doc.id,options);abortIfNeeded(options.signal);return source?rangePdf(source,options):null;
}
const canvasOf=(w,h)=>{const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w));c.height=Math.max(1,Math.round(h));return c;};
const png=async c=>new Uint8Array(await (await new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(Error('Could not create image.')),'image/png'))).arrayBuffer());
const releaseCanvas=c=>{c.width=0;c.height=0;};
async function rasterFor(g,draw){
 const ratio=Math.min(2,2400/Math.max(g.viewW,g.viewH)),canvas=canvasOf(g.viewW*ratio,g.viewH*ratio);
 let original=canvas;
 try{
  await draw(canvas.getContext('2d'),canvas.width,canvas.height);
  if(g.rotation){
   original=canvasOf(g.width*ratio,g.height*ratio);const c=original.getContext('2d');c.translate(original.width/2,original.height/2);c.rotate(-g.rotation*Math.PI/180);c.drawImage(canvas,-canvas.width/2,-canvas.height/2);
  }
  return await png(original);
 }finally{if(original!==canvas)releaseCanvas(original);releaseCanvas(canvas);}
}
async function exportSession(config,{signal,worker=true}={}){
 abortIfNeeded(signal);
 if(worker&&typeof Worker==='function'){
  let workerHandle,initialized=false,dispose=()=>{},startupFailure=false,serial=0;const pending=new Map();
  try{
   workerHandle=new Worker(new URL('./pdf-export-worker.js',import.meta.url),{type:'module'});
   const finishAll=error=>{for(const {reject} of pending.values())reject(error);pending.clear();};
   dispose=()=>{workerHandle.terminate();signal?.removeEventListener('abort',cancel);};
   const cancel=()=>{finishAll(new DOMException('PDF export cancelled','AbortError'));dispose();};
   signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
   workerHandle.onerror=e=>{startupFailure=!initialized;finishAll(new Error(e.message||'PDF export worker unavailable'));dispose();};workerHandle.onmessageerror=()=>{startupFailure=!initialized;finishAll(new Error('Invalid PDF export worker response'));dispose();};
   workerHandle.onmessage=e=>{const reply=e.data||{},slot=pending.get(reply.id);if(!slot)return;pending.delete(reply.id);if(reply.ok)slot.resolve(reply.result);else slot.reject(new Error(reply.error||'PDF export failed'));};
   const request=(method,value,transfer=[])=>{abortIfNeeded(signal);return new Promise((resolve,reject)=>{const id=++serial;pending.set(id,{resolve,reject});try{workerHandle.postMessage({id,method,value},transfer);}catch(e){pending.delete(id);reject(e);}});};
   // Transfer exactly one private copy if calling code may retain original;
   // native/Drive originals are never detached or altered by export.
   const bytes=config.bytes?new Uint8Array(config.bytes):null;
   // Worker startup failures can fall back locally before work starts; never
   // silently retry an already started malformed/failed PDF export.
   const initPromise=request('init',{...config,bytes},bytes?[bytes.buffer]:[]);
   let timer;
   const init=await Promise.race([initPromise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('PDF export worker did not start')),30000);})]).finally(()=>clearTimeout(timer));
   initialized=true;
   return {...init,addPage(value){const transfers=[];if(value.raster?.buffer)transfers.push(value.raster.buffer);if(value.paper?.png?.buffer)transfers.push(value.paper.png.buffer);return request('page',value,transfers);},finish:()=>request('finish',null),close:dispose};
  }catch(error){
   dispose();workerHandle?.terminate();abortIfNeeded(signal);
   if(initialized||!startupFailure&&!/(worker unavailable|worker did not start|worker response|Worker|load script|network|CSP|SecurityError)/i.test(String(error?.message||error)))throw error;
  }
 }
 const local=await createPdfExport({...config,bytes:config.bytes?new Uint8Array(config.bytes):null});
 return {...local,async addPage(value){abortIfNeeded(signal);await local.addPage(value);await new Promise(r=>setTimeout(r,0));},async finish(){abortIfNeeded(signal);return local.finish();},close(){}};
}
export async function exportAnnotated(doc,bytes,ink,progress=()=>{},readAsset,options={}){
 if(doc.deleted||doc.trashed)throw Error('Document is no longer available.');
 const {signal,mode='flattened',selection=null,worker=true,whole,contents}=options;
 abortIfNeeded(signal);
 const count=doc.pages.length,selected=pageSelection(count,selection),specs=doc.pages.map(pg=>pageGeometry(pg));
 const session=await exportSession({type:doc.type,bytes,pageSpecs:specs,selection:selected,mode},{signal,worker});
 const paperKeys=new Set(),lowest=[],hidden=[],cut=cutPages(doc,selected,whole);let result;
 try{
  for(let index=0;index<selected.length;index++){
   abortIfNeeded(signal);const n=selected[index]-1,pg=doc.pages[n],pageId=pg?.id||'pdf-'+(n+1),g=session.geometry[index];
   let marks=await ink.getPage(inkDocumentId(doc),pageId);abortIfNeeded(signal);
   const objects=(doc.objects||[]).filter(o=>o.pageId===pageId),projection=projectPageCleanup(objects,marks);marks=null;
   const strokes=projection.visible,texts=mode==='editable'?objects.filter(isEditableText):[],flattened=objects.filter(o=>!texts.includes(o));
   lowest[index]=Math.max(0,...objects.filter(o=>!o.paperBackground).map(o=>o.y+o.h),...strokes.map(s=>s.points.reduce((m,p)=>Math.max(m,p.y),0)));
   let paper=null,raster=null,words=[];
   if(doc.type==='notebook'){
    const key=JSON.stringify([pg.template,pg.paper||null,g.width,g.height,g.rotation]),first=!paperKeys.has(key);
    paper={key,...(first?{png:await rasterFor(g,(ctx,w,h)=>drawPaper(ctx,w,h,pg.template,pg.paper))}:{})};if(first)paperKeys.add(key);
   }
   if(flattened.length){
    // Objects with unsupported fonts/scripts/cleanup/voice/images retain
    // their faithful existing raster appearance. Never omit unavailable
    // original assets: strict drawObjects rejects rather than misrepresent.
    raster=await rasterFor(g,async(ctx,w,h)=>{await drawObjects(ctx,{...doc,objects:flattened},pageId,w,h,readAsset,{strict:true,projection});words=flattened.filter(o=>!o.paperBackground).flatMap(o=>objectWords(ctx,o,w,h));});
   }
   abortIfNeeded(signal);if(cut[index])hidden[index]=words;await session.addPage({index,paper,raster,strokes,texts,words:cut[index]?[]:words});abortIfNeeded(signal);progress(index+1,selected.length,{phase:'rendering',page:n+1});
  }
  progress(selected.length,selected.length,{phase:'saving'});
  result=await session.finish();abortIfNeeded(signal);result=await composeNotebook(result,doc,selected,{signal,authorize:options.authorize,whole,contents,lowest,hidden});abortIfNeeded(signal);progress(selected.length,selected.length,{phase:'ready'});return result;
 }finally{session.close();}
}
