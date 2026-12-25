import {modelReady,loadOCRAssets,DOWNLOAD_SIZE} from "./local-ocr-assets.mjs";
export {modelReady,DOWNLOAD_SIZE};
export function canLocalOCR(){return !!(globalThis.Worker&&globalThis.OffscreenCanvas&&globalThis.caches&&crypto.subtle);}
export async function startLocalOCR({allowDownload=false,signal,progress}={}){
 if(!canLocalOCR())throw Error("Local handwriting recognition is unavailable in this browser.");
 const assets=await loadOCRAssets({allowDownload,signal,progress});
 if(signal?.aborted)throw new DOMException("Cleanup cancelled","AbortError");
 const worker=new Worker(new URL("./local-ocr-worker.mjs",import.meta.url),{type:"module",name:"private-handwriting"});
 let id=0,closed=false,job;
 const stop=()=>{if(closed)return;closed=true;worker.terminate();if(job){clearTimeout(job.timer);job.reject(new DOMException("Cleanup cancelled","AbortError"));job=null;}signal?.removeEventListener("abort",stop);};
 signal?.addEventListener("abort",stop,{once:true});
 worker.onmessage=({data})=>{if(!job||job.id!==data.id)return;const {resolve,reject,timer}=job;job=null;clearTimeout(timer);data.error?reject(Error(data.error)):resolve(data.result??data.ready);};
 worker.onerror=()=>{if(job){const {reject,timer}=job;job=null;clearTimeout(timer);reject(Error("Local recognition worker failed"));}stop();};
 function call(type,payload,transfer=[]){
  if(closed||signal?.aborted)return Promise.reject(new DOMException("Cleanup cancelled","AbortError"));
  if(job)return Promise.reject(Error("Local recognition already running"));
  return new Promise((resolve,reject)=>{job={id:++id,resolve,reject,timer:setTimeout(stop,60000)};worker.postMessage({id,type,...payload},transfer);});
 }
 try{await call("initialize",{assets},Object.values(assets));}
 catch(error){stop();throw error;}
 function image(prepared,variant){
  const canvas=new OffscreenCanvas(prepared.width,prepared.height),ctx=canvas.getContext("2d");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle=ctx.strokeStyle="#111";ctx.lineCap=ctx.lineJoin="round";
  for(const s of prepared.strokes){
   ctx.lineWidth=Math.max(1,s.width*variant);const first=s.points[0];ctx.beginPath();
   if(s.points.length===1){ctx.arc(first.x,first.y,ctx.lineWidth/2,0,Math.PI*2);ctx.fill();continue;}
   ctx.moveTo(first.x,first.y);for(const p of s.points.slice(1))ctx.lineTo(p.x,p.y);ctx.stroke();
  }
  return {width:canvas.width,height:canvas.height,pixels:ctx.getImageData(0,0,canvas.width,canvas.height).data.buffer};
 }
 async function recognize(prepared){
  async function run(v){const i=image(prepared,v);return call("recognize",{image:i},[i.pixels]);}
  const a=await run(1),b=await run(1.12),c=await run(.88);
  if(!a.text||a.text!==b.text||a.text!==c.text||Math.min(a.confidence,b.confidence,c.confidence)<.97||Math.min(a.min,b.min,c.min)<.90||Math.min(a.margin,b.margin,c.margin)<.55)return {text:"",confidence:0};
  return {text:a.text,confidence:Math.min(a.confidence,b.confidence,c.confidence),engine:"pleias-local",agreed:true};
 }
 return {recognize,stop};
}
