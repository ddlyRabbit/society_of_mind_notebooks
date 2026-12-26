// Private on-device TrOCR recognizer for PDF handwriting cleanup. A clear first
// reading is used as is; otherwise the line is read twice more with a slightly
// thicker and thinner pen and the most confident reading wins.
import {modelReady,downloadReader,loadAssets,ASSETS,DOWNLOAD_SIZE} from "./trocr-assets.mjs";
export {modelReady,downloadReader,DOWNLOAD_SIZE};
export const ENGINE="trocr-local";
// Mean token probability: "sure" skips the extra readings, "floor" is the least
// accepted. Favors converting text over leaving ink (see HANDWRITING_OCR.md).
export const THRESHOLDS=Object.freeze({sure:.93,floor:.6});
export const VARIANTS=Object.freeze([1,1.12,.88]);
export function canLocalOCR(){return !!(globalThis.Worker&&globalThis.OffscreenCanvas&&globalThis.caches&&crypto.subtle);}
export function choose(readings,limits=THRESHOLDS){
 const best=readings.reduce((a,b)=>b.confidence>a.confidence?b:a,{text:"",confidence:0});
 return best.text&&best.confidence>=limits.floor?{text:best.text,confidence:best.confidence,engine:ENGINE,accepted:true}:{text:"",confidence:0};
}
export function renderVariant(prepared,variant){
 const canvas=new OffscreenCanvas(prepared.width,prepared.height),ctx=canvas.getContext("2d");
 ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle=ctx.strokeStyle="#111";ctx.lineCap=ctx.lineJoin="round";
 for(const s of prepared.strokes){
  ctx.lineWidth=Math.max(1,s.width*variant);const first=s.points[0];ctx.beginPath();
  if(s.points.length===1){ctx.arc(first.x,first.y,ctx.lineWidth/2,0,Math.PI*2);ctx.fill();continue;}
  ctx.moveTo(first.x,first.y);for(const p of s.points.slice(1))ctx.lineTo(p.x,p.y);ctx.stroke();
 }
 return {width:canvas.width,height:canvas.height,pixels:ctx.getImageData(0,0,canvas.width,canvas.height).data.buffer};
}
export async function startLocalOCR({allowDownload=false,signal,progress,assets=ASSETS,limits=THRESHOLDS}={}){
 if(!canLocalOCR())throw Error("Local handwriting recognition is unavailable in this browser.");
 const files=await loadAssets({assets,allowDownload,signal,progress});
 if(signal?.aborted)throw new DOMException("Cleanup cancelled","AbortError");
 const worker=new Worker(new URL("./trocr-worker.mjs",import.meta.url),{type:"module",name:"private-handwriting"});
 let id=0,closed=false,job;
 const stop=()=>{if(closed)return;closed=true;worker.terminate();if(job){clearTimeout(job.timer);job.reject(new DOMException("Cleanup cancelled","AbortError"));job=null;}signal?.removeEventListener("abort",stop);};
 signal?.addEventListener("abort",stop,{once:true});
 worker.onmessage=({data})=>{if(!job||job.id!==data.id)return;const {resolve,reject,timer}=job;job=null;clearTimeout(timer);data.error?reject(Error(data.error)):resolve(data.result??data.ready);};
 worker.onerror=()=>{if(job){const {reject,timer}=job;job=null;clearTimeout(timer);reject(Error("Local recognition worker failed"));}stop();};
 function call(type,payload,transfer=[],timeout=60000){
  if(closed||signal?.aborted)return Promise.reject(new DOMException("Cleanup cancelled","AbortError"));
  if(job)return Promise.reject(Error("Local recognition already running"));
  return new Promise((resolve,reject)=>{job={id:++id,resolve,reject,timer:setTimeout(stop,timeout)};worker.postMessage({id,type,...payload},transfer);});
 }
 try{await call("initialize",{assets:files},Object.values(files),180000);}
 catch(error){stop();throw error;}
 async function read(prepared,variant){const image=renderVariant(prepared,variant);return call("recognize",{image},[image.pixels]);}
 async function recognize(prepared){
  const readings=[];
  for(const v of VARIANTS){readings.push(await read(prepared,v));if(!readings[0].text||readings[0].confidence>=limits.sure)break;}
  return choose(readings,limits);
 }
 return {recognize,read,stop};
}
