// Optional on-device transcription; no note content leaves the device for OCR.
// Original strokes are never changed here. The caller reviews the text and inserts an editable copy.
export const HANDWRITING_FONT = 'Caveat';
export const HANDWRITING_FONT_FAMILY = 'Caveat, cursive';
let fontPromise;
export function ensureHandwritingFont() {
  if (!globalThis.document?.fonts || !globalThis.FontFace) return Promise.resolve(false);
  if (!fontPromise) {
    fontPromise = Promise.all([
      new FontFace(HANDWRITING_FONT, 'url("' + new URL('../fonts/Caveat-Regular.ttf',import.meta.url).href + '")', {weight:'400'}).load(),
      new FontFace(HANDWRITING_FONT, 'url("' + new URL('../fonts/Caveat-Bold.ttf',import.meta.url).href + '")', {weight:'700'}).load()
    ]).then(faces => { for (const face of faces) document.fonts.add(face); return true; })
      .catch(() => { fontPromise = null; return false; });
  }
  return fontPromise;
}
const bridgeDefault=()=>globalThis.Capacitor?.Plugins?.HandwritingNative;
const lang=value=>{ const s=String(value||'en-US'); if(!/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8}){0,3}$/.test(s))throw Error('Invalid handwriting language');return s;};
const MAX_STROKES=1600, MAX_POINTS=100000;
const finite=(value)=>typeof value==='number'&&Number.isFinite(value);
const norm=(value)=>finite(value)&&value>=0&&value<=1;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
export async function recognitionStatus(language='en-US',bridge=bridgeDefault()){
  if(!bridge?.status)return {available:false,ready:false,requiresDownload:false,engine:'manual'};
  const r=await bridge.status({language:lang(language)});
  return {available:r?.available===true,ready:r?.ready===true,requiresDownload:r?.requiresDownload===true,engine:r?.engine||'local'};
}
export async function installRecognitionModel(language='en-US',bridge=bridgeDefault()){
  if(!bridge?.installModel)throw Error('Automatic handwriting recognition is unavailable on this device.');
  // Must be called only after user explicitly accepts the optional model download.
  await bridge.installModel({language:lang(language)});
  return recognitionStatus(language,bridge);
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
export async function recognizeHandwriting(strokes,{pageWidth,pageHeight,language='en-US',bridge=bridgeDefault(),signal}={}){
  const check=()=>{if(signal?.aborted)throw new DOMException('Recognition cancelled','AbortError');};check();
  const status=await recognitionStatus(language,bridge);check();
  if(!status.available)throw Error('Automatic handwriting recognition is unavailable here. Enter the transcription manually.');
  if(!status.ready)throw Error('Install the optional handwriting language model first.');
  const prepared=prepareRecognition(strokes,{pageWidth,pageHeight});
  const args={language:lang(language)};
  let result;
  if(status.engine==='android-digital-ink'){
    if(!bridge?.recognizeInk)throw Error('Handwriting recognition is not installed.');
    result=await bridge.recognizeInk({...args,strokes:prepared.strokes.map(s=>s.points)});
  }else if(status.engine==='ios-vision'){
    if(!bridge?.recognizeImage)throw Error('Handwriting recognition is not installed.');
    result=await bridge.recognizeImage({...args,png:rasterize(prepared)});
  }else throw Error('Unsupported local handwriting recognition engine.');
  check();const entries=[];
  for(let i=0;i<Math.min(5,result?.candidates?.length||0);i++){
    const text=typeof result.candidates[i]==="string"?result.candidates[i].trim().slice(0,12000):"";
    if(text&&!entries.some(e=>e.text===text))entries.push({text,score:result.scores?.[i]});
  }
  const candidates=entries.map(e=>e.text);
  if(!candidates.length)throw Error('No handwriting was recognized. Try a smaller selection or enter the text manually.');
  return {text:candidates[0],candidates,scores:entries.map(e=>Number.isFinite(e.score)?e.score:null),confidence:Number.isFinite(result?.confidence)&&result.confidence>=0&&result.confidence<=1?result.confidence:undefined,bounds:prepared.bounds,engine:status.engine};
}
