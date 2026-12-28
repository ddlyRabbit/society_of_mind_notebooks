// On-device scanner fallback. No network, metadata, original image writes or
// persistent storage before the caller explicitly accepts the generated PDF.
import {PDFDocument} from '../vendor/pdf-lib.mjs';
import {abortIfNeeded} from './pdf-byte-source.js';
import {imageInfo} from './object-model.js';
export const SCAN_LIMITS=Object.freeze({pages:40,fileBytes:64*1024*1024,sourcePixels:210e6,edge:2400,outputBytes:100*1024*1024});
export function validateCrop(crop){
 const values=['left','top','right','bottom'].map(k=>Number(crop?.[k]??0));
 if(values.some(v=>!Number.isFinite(v)||v<0||v>90)||values[0]+values[2]>90||values[1]+values[3]>90)throw Error('Crop must leave at least 10% of the page.');
 return Object.fromEntries(['left','top','right','bottom'].map((k,i)=>[k,values[i]]));
}
export async function scanImage(file,{signal}={}){
 abortIfNeeded(signal);
 if(!file||file.size<1||file.size>SCAN_LIMITS.fileBytes||!['image/jpeg','image/png',''].includes(file.type))throw Error('Choose a JPEG or PNG image no larger than 64 MB.');
 const info=imageInfo(new Uint8Array(await file.arrayBuffer()),SCAN_LIMITS.sourcePixels);abortIfNeeded(signal);if(info.width*info.height>SCAN_LIMITS.sourcePixels)throw Error('Image is too large. Use a lower resolution photo.');
 let bitmap;
 try{bitmap=await createImageBitmap(file,{imageOrientation:'from-image',...(info.width*info.height>24e6?{resizeWidth:SCAN_LIMITS.edge,resizeQuality:'high'}:{})});abortIfNeeded(signal);
  if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>SCAN_LIMITS.sourcePixels)throw Error('Image is too large. Use a lower resolution photo.');
  const scale=Math.min(1,SCAN_LIMITS.edge/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  try{const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Image conversion failed.')),'image/jpeg',.9));abortIfNeeded(signal);return {blob,width:canvas.width,height:canvas.height,rotation:0,crop:validateCrop(null),name:String(file.name||'Scan').slice(0,100)};}finally{canvas.width=canvas.height=0;}
 }finally{bitmap?.close();}
}
export async function renderScanPage(page,{signal,maxEdge=SCAN_LIMITS.edge}={}){
 abortIfNeeded(signal);const crop=validateCrop(page.crop),rotation=Number(page.rotation);
 if(![0,90,180,270].includes(rotation))throw Error('Invalid scan rotation');
 const bitmap=await createImageBitmap(page.blob);let canvas;
 try{abortIfNeeded(signal);const sx=Math.floor(bitmap.width*crop.left/100),sy=Math.floor(bitmap.height*crop.top/100),sw=Math.max(1,Math.round(bitmap.width*(100-crop.left-crop.right)/100)),sh=Math.max(1,Math.round(bitmap.height*(100-crop.top-crop.bottom)/100));
  const scale=Math.min(1,maxEdge/Math.max(sw,sh)),w=Math.max(1,Math.round(sw*scale)),h=Math.max(1,Math.round(sh*scale)),turned=rotation%180!==0;
  canvas=document.createElement('canvas');canvas.width=turned?h:w;canvas.height=turned?w:h;const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(rotation*Math.PI/180);ctx.drawImage(bitmap,sx,sy,Math.min(sw,bitmap.width-sx),Math.min(sh,bitmap.height-sy),-w/2,-h/2,w,h);return canvas;
 }catch(error){if(canvas)canvas.width=canvas.height=0;throw error;}finally{bitmap.close();}
}
export async function buildScannedPdf(pages,{signal,onProgress=()=>{}}={}){
 if(!Array.isArray(pages)||!pages.length||pages.length>SCAN_LIMITS.pages)throw Error('Select between 1 and 40 scan pages.');
 const pdf=await PDFDocument.create();let total=0;
 for(const [index,item] of pages.entries()){
  abortIfNeeded(signal);
  const canvas=await renderScanPage(item,{signal});
  try{
   const imageBytes=new Uint8Array(await (await new Promise((res,rej)=>canvas.toBlob(b=>b?res(b):rej(Error('Could not render scan.')),'image/jpeg',.88))).arrayBuffer());
   total+=imageBytes.length;if(total>SCAN_LIMITS.outputBytes)throw Error('Scan exceeds 100 MiB. Split it into smaller documents.');
   const image=await pdf.embedJpg(imageBytes),scale=842/Math.max(canvas.width,canvas.height),w=canvas.width*scale,h=canvas.height*scale,p=pdf.addPage([w,h]);p.drawImage(image,{x:0,y:0,width:w,height:h});
  }finally{canvas.width=canvas.height=0;}
  onProgress(index+1,pages.length);await new Promise(r=>setTimeout(r,0));
 }
 abortIfNeeded(signal);const bytes=await pdf.save({useObjectStreams:true});abortIfNeeded(signal);if(bytes.byteLength>SCAN_LIMITS.outputBytes)throw Error('Scan exceeds 100 MiB.');return bytes;
}
