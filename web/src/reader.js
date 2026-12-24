import * as pdfjs from '../vendor/pdfjs/pdf.min.mjs';
import {PDFDocument} from '../vendor/pdf-lib.mjs';
import {drawObjects} from './objects.js';
import {renderInk} from './ink.js';
import {projectPageCleanup} from './page-cleanup.js';
import {inkDocumentId} from './sync.js';
pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
export const NOTE_SIZE={width:595.28,height:841.89};
export async function loadPdf(bytes){return pdfjs.getDocument({data:new Uint8Array(bytes),isEvalSupported:false,enableXfa:false,disableFontFace:false,useSystemFonts:true}).promise;}
export function drawPaper(ctx,w,h,template){
  ctx.save();
  ctx.fillStyle=template==='blackboard'?'#27322f':'#fffdf8';ctx.fillRect(0,0,w,h);
  ctx.strokeStyle='#d9dce6';ctx.fillStyle='#b9bac8';ctx.lineWidth=Math.max(.5,w/800);const step=w/24,margin=w/16;
  const line=(x,y,X,Y)=>{ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(X,Y);ctx.stroke();};
  if(['ruled','grid','cornell'].includes(template))for(let y=margin;y<h-margin;y+=step)line(margin,y,w-margin,y);
  if(template==='grid')for(let x=margin;x<w-margin;x+=step)line(x,margin,x,h-margin);
  if(template==='dot')for(let y=margin;y<h-margin;y+=step)for(let x=margin;x<w-margin;x+=step){ctx.beginPath();ctx.arc(x,y,Math.max(.8,w/750),0,2*Math.PI);ctx.fill();}
  if(template==='cornell'){ctx.strokeStyle='#9fa8bf';ctx.lineWidth=Math.max(1,w/450);line(w*.29,margin,w*.29,h*.8);line(margin,h*.8,w-margin,h*.8);line(margin,margin*1.8,w-margin,margin*1.8);}
  if(template==='isometric'){
    ctx.beginPath();ctx.rect(margin,margin,w-2*margin,h-2*margin);ctx.clip();const rise=step*Math.sqrt(3)/2;
    for(let y=margin;y<h+margin;y+=rise)line(margin,y,w-margin,y);
    for(let x=-h;x<w+h;x+=step){line(x,margin,x+(h-2*margin)/Math.sqrt(3),h-margin);line(x,margin,x-(h-2*margin)/Math.sqrt(3),h-margin);}
  }
  if(template==='music')for(let y=margin+step;y<h-margin-2*step;y+=step*3.5)for(let i=0;i<5;i++)line(margin,y+i*step*.32,w-margin,y+i*step*.32);
  ctx.restore();
}
const canvasOf=(w,h)=>{const c=document.createElement('canvas');c.width=Math.round(w);c.height=Math.round(h);return c;};
const png=async c=>new Uint8Array(await (await new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(Error('Could not create image.')),'image/png'))).arrayBuffer());
export async function exportAnnotated(doc,bytes,ink,progress=()=>{},readAsset){
  // Rasterizing the original PDF is avoided: overlay transparent ink on each existing PDF page.
  const pdf=doc.type==='pdf'?await PDFDocument.load(new Uint8Array(bytes)):await PDFDocument.create();
  const pages=doc.type==='pdf'?pdf.getPages():doc.pages.map(()=>pdf.addPage([NOTE_SIZE.width,NOTE_SIZE.height]));
  for(let i=0;i<pages.length;i++){const page=pages[i],{width,height,x,y}=page.getCropBox(),rotation=((page.getRotation().angle%360)+360)%360;
    if(rotation!==0&&rotation!==90&&rotation!==180&&rotation!==270)throw Error('Unsupported PDF rotation.');
    const viewW=rotation%180?height:width,viewH=rotation%180?width:height;
    let stroke=await ink.getPage(inkDocumentId(doc),doc.pages[i]?.id || 'pdf-'+(i+1));
    if(doc.type==='pdf'&&!stroke.length&&!(doc.objects||[]).some(o=>o.pageId===doc.pages[i]?.id)){progress(i+1,pages.length);continue;}
    const ratio=Math.min(2,2400/Math.max(viewW,viewH));const canvas=canvasOf(viewW*ratio,viewH*ratio);const ctx=canvas.getContext('2d');
    if(doc.type==='notebook')drawPaper(ctx,canvas.width,canvas.height,doc.pages[i]?.template);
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
