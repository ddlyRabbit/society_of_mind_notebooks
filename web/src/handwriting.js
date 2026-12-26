import {ensureFonts} from './fonts.js';
import {GEMMA_PICTURES} from './text-models.js';
import {onPhone,PhoneGemma,phoneReadingStatus,installPhoneGemma} from './phone-gemma.js';
// Optional on-device transcription; no note content leaves the device for OCR.
// Original strokes are never changed here. The caller reviews the text and inserts an editable copy.
export const HANDWRITING_FONT = 'Caveat';
export const HANDWRITING_FONT_FAMILY = 'Caveat, cursive';
export const ensureHandwritingFont=()=>ensureFonts(['handwriting']);
const lang=value=>{ const s=String(value||'en-US'); if(!/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8}){0,3}$/.test(s))throw Error('Invalid handwriting language');return s;};
const MAX_STROKES=1600, MAX_POINTS=100000;
const finite=(value)=>typeof value==='number'&&Number.isFinite(value);
const norm=(value)=>finite(value)&&value>=0&&value<=1;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
// Android and iPhone read handwriting with Gemma 4, the model that also writes the
// meeting notes. Everywhere else the reader in trocr.mjs is used by the callers.
/** True where Gemma reads handwriting: phones, and computers that run it well. */
export const readsWithGemma=()=>onPhone()||globalThis.somDesktop?.handwriting==='gemma';
const onComputer=async()=>(await import('./meeting-native-inference.js')).probeAppleQwenSummary();
/** One open model for many lines, so that it starts only once. The caller stops it. */
export async function openReader({signal}={}){
  if(onPhone())return new PhoneGemma({signal});
  const p=await onComputer();if(!p.available)throw Error('Gemma 4 is not available on this device');return p.create({signal});
}
export async function recognitionStatus(language='en-US'){
  lang(language);
  if(!onPhone()&&readsWithGemma()){
    const p=await onComputer();if(!p.available)return {available:false,ready:false,requiresDownload:false,engine:'gemma',reason:'Gemma 4 could not be started on this computer.'};
    const model=p.create({});try{const s=await model.status(),eyes=await (await import('../trocr-assets.mjs')).modelReady(),ready=s.installed&&eyes;return {available:true,ready,requiresDownload:!ready,engine:'gemma',bytes:(s.installed?0:p.bytes)+(eyes?0:GEMMA_PICTURES),...(s.installed?{part:true}:{})};}finally{model.stop();}
  }
  return onPhone()?phoneReadingStatus():{available:false,ready:false,requiresDownload:false,engine:'manual'};
}
export async function installRecognitionModel(language='en-US',{signal,progress}={}){
  lang(language);if(!readsWithGemma())throw Error('Automatic handwriting recognition is unavailable on this device.');
  // Must be called only after user explicitly accepts the model download.
  if(!onPhone()){
    const m=await import('../trocr-assets.mjs'),model=await openReader({signal});
    try{if(!(await model.status()).installed)await model.install(progress);}finally{model.stop();}
    if(!await m.modelReady())await m.downloadReader({signal,progress:(loaded,total)=>progress?.({loaded,total})});return recognitionStatus(language);
  }
  await installPhoneGemma({signal,progress});
  return phoneReadingStatus();
}
// Fit selected strokes into a bounded crop, preserving the page's aspect ratio and stroke order.
export function prepareRecognition(strokes,{pageWidth=595.28,pageHeight=841.89}={}){
  if(!Array.isArray(strokes)||!strokes.length)throw Error('Write or select some handwriting first.');
  if(strokes.length>MAX_STROKES)throw Error('Select a smaller area of handwriting.');
  if(!finite(pageWidth)||!finite(pageHeight)||pageWidth<1||pageHeight<1||Math.max(pageWidth,pageHeight)/Math.min(pageWidth,pageHeight)>25)throw Error('Invalid page size');
  let left=1, top=1, right=0, bottom=0, count=0, maxRadius=0;
  for(const s of strokes){
    if(!Array.isArray(s?.points)||!s.points.length||!finite(s.width)||s.width<=0||s.width>1)throw Error('Invalid handwriting stroke');
    maxRadius=Math.max(maxRadius,s.width*Math.min(pageWidth,pageHeight)/2);
    count+=s.points.length;if(count>MAX_POINTS)throw Error('Select a smaller area of handwriting.');
    for(const p of s.points){
      if(!norm(p?.x)||!norm(p?.y))throw Error('Invalid handwriting points');
      left=Math.min(left,p.x);right=Math.max(right,p.x);top=Math.min(top,p.y);bottom=Math.max(bottom,p.y);
    }
  }
  const margin=Math.max(Math.min(pageWidth,pageHeight)*.008,maxRadius*1.5);
  const x0=clamp(left*pageWidth-margin,0,pageWidth), y0=clamp(top*pageHeight-margin,0,pageHeight);
  const x1=clamp(right*pageWidth+margin,0,pageWidth), y1=clamp(bottom*pageHeight+margin,0,pageHeight);
  const width=Math.max(1,x1-x0),height=Math.max(1,y1-y0);
  // Choose at least a moderate sample resolution, but never exceed the pixel budget.
  const scale=1600/Math.max(width,height);
  const W=Math.min(1600,Math.ceil(width*scale)),H=Math.min(1600,Math.ceil(height*scale));
  const vectors=strokes.map(s=>({width:clamp(s.width*Math.min(pageWidth,pageHeight)*scale,1,Math.min(W,H)*.3),points:s.points.map(p=>({x:clamp((p.x*pageWidth-x0)*scale,0,W),y:clamp((p.y*pageHeight-y0)*scale,0,H)}))}));
  return {strokes:vectors,width:W,height:H,bounds:{x:x0/pageWidth,y:y0/pageHeight,width:width/pageWidth,height:height/pageHeight}};
}
function rasterize(prepared){
  if(!globalThis.document?.createElement)throw Error('Local handwriting image unavailable');
  const canvas=document.createElement('canvas');canvas.width=prepared.width;canvas.height=prepared.height;
  const ctx=canvas.getContext('2d');
  // OCR receives the selected ink alone, never the original PDF, background or page text.
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle=ctx.strokeStyle='#111';ctx.lineCap=ctx.lineJoin='round';
  for(const s of prepared.strokes){
    ctx.lineWidth=s.width;
    if(s.points.length===1){const p=s.points[0];ctx.beginPath();ctx.arc(p.x,p.y,Math.max(.5,s.width/2),0,Math.PI*2);ctx.fill();continue;}
    ctx.beginPath();ctx.moveTo(s.points[0].x,s.points[0].y);for(const p of s.points.slice(1))ctx.lineTo(p.x,p.y);ctx.stroke();
  }
  const png=canvas.toDataURL('image/png').split(',')[1];canvas.width=canvas.height=1;
  if(!png||png.length>4*1024*1024)throw Error('Select a smaller area for recognition');
  return png;
}
/** Reads one line, or a whole selection when lines is true. A caller that reads
 * many lines passes an open model, so that it starts only once. */
export async function recognizeHandwriting(strokes,{pageWidth,pageHeight,language='en-US',signal,model,lines=false}={}){
  const check=()=>{if(signal?.aborted)throw new DOMException('Recognition cancelled','AbortError');};check();
  if(!readsWithGemma())throw Error('Automatic handwriting recognition is unavailable here. Enter the transcription manually.');
  const prepared=prepareRecognition(strokes,{pageWidth,pageHeight}),tag=lang(language),own=model?null:await openReader({signal});
  try{
    const text=await (model||own).readHandwriting(rasterize(prepared),tag,{lines});check();
    if(!text)throw Error('No handwriting was recognized. Try a smaller selection or enter the text manually.');
    return {text,candidates:[text],confidence:1,accepted:true,bounds:prepared.bounds,engine:'gemma'};
  }finally{own?.stop();}
}
