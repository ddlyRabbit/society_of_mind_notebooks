// Immutable MIT handwriting model + MIT WASM assets. No ink in this module.
const rev="62cdc1b3e666d80e03c27183315808670ab22a9c";
export const MODEL="PleIAs/Pleias-OCR",REVISION=rev;
const base=`https://huggingface.co/${MODEL}/resolve/${rev}/`;
export const ASSETS=[
 ["inference.onnx",35397135,"aac8821e08f16c465e492ca8c74e2a19ef1a99d6713c1f4f8fe90b3303aeb87f",base+"onnx/rec_hw_latin.onnx"],
 ["ort-wasm-simd-threaded.wasm",11210254,"71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4","https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort-wasm-simd-threaded.wasm"]
].map(([name,size,sha,url])=>({name,size,sha,url}));
export const DOWNLOAD_SIZE=ASSETS.reduce((a,b)=>a+b.size,0);
const cacheName="som-local-ocr-"+rev;
const key=a=>new URL("/__som-ocr-model/"+a.sha,location.origin).href;
const abort=signal=>{if(signal?.aborted)throw new DOMException("Cleanup cancelled","AbortError");};
export async function verifyOCRAsset(buffer,a){if(buffer.byteLength!==a.size)throw Error("Incorrect OCR model size");const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",buffer));const hex=Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");if(hex!==a.sha)throw Error("OCR model integrity check failed");return buffer;}
export async function modelReady(){
 if(!globalThis.caches||!crypto.subtle)return false;
 const c=await caches.open(cacheName);
 return (await Promise.all(ASSETS.map(a=>c.match(key(a))))).every(Boolean);
}
export async function loadOCRAssets({allowDownload=false,signal,progress=()=>{}}={}){
 if(!globalThis.caches||!crypto.subtle)throw Error("This browser does not support private local recognition.");
 const cache=await caches.open(cacheName),out={};let total=0;
 for(const a of ASSETS){
  abort(signal);let data;const cached=await cache.match(key(a));
  if(cached)try{data=await verifyOCRAsset(await cached.arrayBuffer(),a);}catch{await cache.delete(key(a));}
  if(!data){
   if(!allowDownload)throw Error("Download the optional handwriting model first.");
   // Capacitor Http proxies GET by default. Use its saved original browser fetch
   // only for these immutable public assets, preserving streaming and no credentials.
   const publicFetch=typeof globalThis.CapacitorWebFetch==="function"?globalThis.CapacitorWebFetch.bind(globalThis):globalThis.fetch.bind(globalThis);
   const response=await publicFetch(a.url,{credentials:"omit",referrerPolicy:"no-referrer",mode:"cors",signal});
   if(!response.ok||!response.body)throw Error("Could not download the handwriting model.");
   const r=response.body.getReader(),buffer=new Uint8Array(a.size);let used=0;
   try{while(true){abort(signal);const {done,value}=await r.read();if(done)break;if(used+value.length>a.size)throw Error("OCR download exceeds expected size");buffer.set(value,used);used+=value.length;progress(total+used,DOWNLOAD_SIZE);}}finally{await r.cancel().catch(()=>{});}
   if(used!==a.size)throw Error("Handwriting model download incomplete");
   data=await verifyOCRAsset(buffer.buffer,a);abort(signal);await cache.put(key(a),new Response(data));
  }
  total+=a.size;progress(total,DOWNLOAD_SIZE);out[a.name]=data;
 }
 return out;
}
