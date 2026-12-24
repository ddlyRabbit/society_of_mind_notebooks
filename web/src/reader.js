import * as pdfjs from '../vendor/pdfjs/pdf.min.mjs';
import {PDFDocument} from '../vendor/pdf-lib.mjs';
import {drawObjects} from './objects.js';
import {renderInk} from './ink.js';
import {projectPageCleanup} from './page-cleanup.js';
import {inkDocumentId} from './sync.js';
pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
import {NOTE_SIZE,pageGeometry,drawPaper} from './paper.js';
export {NOTE_SIZE,drawPaper};
export async function loadPdf(bytes){return pdfjs.getDocument({data:new Uint8Array(bytes),isEvalSupported:false,enableXfa:false,disableFontFace:false,useSystemFonts:true}).promise;}
const canvasOf=(w,h)=>{const c=document.createElement('canvas');c.width=Math.round(w);c.height=Math.round(h);return c;};
const png=async c=>new Uint8Array(await (await new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(Error('Could not create image.')),'image/png'))).arrayBuffer());
export async function exportAnnotated(doc,bytes,ink,progress=()=>{},readAsset){
  // Rasterizing the original PDF is avoided: overlay transparent ink on each existing PDF page.
  const pdf=doc.type==='pdf'?await PDFDocument.load(new Uint8Array(bytes)):await PDFDocument.create();
  const pages=doc.type==='pdf'?pdf.getPages():doc.pages.map(pg=>{const dim=pageGeometry(pg);return pdf.addPage([dim.width,dim.height]);});
  for(let i=0;i<pages.length;i++){const page=pages[i],{width,height,x,y}=page.getCropBox(),rotation=((page.getRotation().angle%360)+360)%360;
    if(rotation!==0&&rotation!==90&&rotation!==180&&rotation!==270)throw Error('Unsupported PDF rotation.');
    const viewW=rotation%180?height:width,viewH=rotation%180?width:height;
    let stroke=await ink.getPage(inkDocumentId(doc),doc.pages[i]?.id || 'pdf-'+(i+1));
    if(doc.type==='pdf'&&!stroke.length&&!(doc.objects||[]).some(o=>o.pageId===doc.pages[i]?.id)){progress(i+1,pages.length);continue;}
    const ratio=Math.min(2,2400/Math.max(viewW,viewH));const canvas=canvasOf(viewW*ratio,viewH*ratio);const ctx=canvas.getContext('2d');
    if(doc.type==='notebook')drawPaper(ctx,canvas.width,canvas.height,doc.pages[i]?.template,doc.pages[i]?.paper);
    // Unrotated raster is transformed back from the displayed PDF orientation.
    const pageId=doc.pages[i]?.id||'pdf-'+(i+1),projection=projectPageCleanup((doc.objects||[]).filter(o=>o.pageId===pageId),stroke);
    await drawObjects(ctx,doc,pageId,canvas.width,canvas.height,readAsset,{strict:true,projection});
    renderInk(ctx,projection.visible,canvas.width,canvas.height);
    const original=rotation===0?canvas:canvasOf(width*ratio,height*ratio);
    if(rotation){const c=original.getContext('2d');c.translate(original.width/2,original.height/2);c.rotate(-rotation*Math.PI/180);c.drawImage(canvas,-canvas.width/2,-canvas.height/2);}
    const image=await pdf.embedPng(await png(original));page.drawImage(image,{x,y,width,height});progress(i+1,pages.length);
  }
  return pdf.save();
}

