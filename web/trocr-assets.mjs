// Immutable TrOCR-small handwritten (fp32) assets for PDF handwriting cleanup.
// Public model files only: downloaded after explicit consent, verified by exact
// size and SHA-256 before caching and again before use. No ink in this module.
const rev="02bea33ca09a70e2e2d91140a7e6e1a729606a5b";
export const MODEL="Xenova/trocr-small-handwritten",REVISION=rev,UPSTREAM="microsoft/trocr-small-handwritten";
const base=`https://huggingface.co/${MODEL}/resolve/${rev}/`;
const asset=(name,size,sha,url)=>({name,size,sha,url});
export const RUNTIME=asset("ort-wasm-simd-threaded.wasm",11210254,"71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4","https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort-wasm-simd-threaded.wasm");
export const TOKENIZER=asset("tokenizer.json",4494727,"68bcb5468c854362a615f3d2ff6a5e4091a85f4c8198993ed9a30afe0b143737",base+"tokenizer.json");
export const ASSETS=[
 asset("encoder.onnx",87496990,"f6a2c3ac23a426c85f8557f2763bf39cce7eeacf3004563762e023050ddc1fd9",base+"onnx/encoder_model.onnx"),
 asset("decoder.onnx",159046668,"49fc7f6f988514911b8a8ba11c6443bcf0e541f585c7c8c3093df5e737d3960e",base+"onnx/decoder_model_merged.onnx"),
 TOKENIZER,RUNTIME
];
export const downloadSize=(assets=ASSETS)=>assets.reduce((a,b)=>a+b.size,0);
export const DOWNLOAD_SIZE=downloadSize();
const cacheName="som-trocr-"+rev;
const key=a=>new URL("/__som-ocr-model/"+a.sha,location.origin).href;
const abort=signal=>{if(signal?.aborted)throw new DOMException("Cleanup cancelled","AbortError");};
export async function verifyAsset(buffer,a){
 if(buffer.byteLength!==a.size)throw Error("Incorrect handwriting model size");
 const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",buffer));
 const hex=Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
 if(hex!==a.sha)throw Error("Handwriting model integrity check failed");
 return buffer;
}
// Any cache with the same verified bytes may serve an asset (the shared ONNX
// Runtime WASM is identical to the Notebooks recognizer's copy).
const cached=a=>globalThis.caches.match(key(a));
// The only difference from Learn: the desktop app keeps these files beside its
// other models and hands them over, instead of the browser's cache.
const desktop=()=>globalThis.somDesktop?.native===true?globalThis.Capacitor?.Plugins?.MeetingInferenceNative:null;
async function desktopAssets(host,{assets,allowDownload,signal,progress}){
 const out={},total=downloadSize(assets);let done=0;
 for(const a of assets){
  abort(signal);const requestId=crypto.randomUUID(),listener=await host.addListener('modelProgress',e=>{if(e?.requestId===requestId)progress(done+Math.min(a.size,e.loaded),total);});
  try{const bytes=await host.readHandwritingFile({name:a.name,download:allowDownload,requestId});abort(signal);out[a.name]=await verifyAsset(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),a);}finally{await listener?.remove?.();}
  progress(done+=a.size,total);
 }
 return out;
}
export async function modelReady(assets=ASSETS){
 const host=desktop();if(host)return (await host.handwritingStatus()).ready===true;
 if(!globalThis.caches||!crypto.subtle)return false;
 return (await Promise.all(assets.map(cached))).every(Boolean);
}
/** Desktop only: fetch the files without holding them in the page. */
export async function downloadReader({signal,progress=()=>{}}={}){
 const host=desktop();if(!host?.installHandwriting)throw Error("The handwriting reader is not available here.");
 const requestId=crypto.randomUUID(),stop=()=>{host.cancel({requestId}).catch(()=>{});},listener=await host.addListener('modelProgress',e=>{if(e?.requestId===requestId)progress(e.loaded,e.total);});
 abort(signal);signal?.addEventListener('abort',stop,{once:true});
 try{const r=await host.installHandwriting({requestId,consent:true});abort(signal);if(r?.ready!==true)throw Error("The handwriting reader could not be downloaded.");}finally{signal?.removeEventListener('abort',stop);await listener?.remove?.();}
}
export async function loadAssets({assets=ASSETS,allowDownload=false,signal,progress=()=>{}}={}){
 const host=desktop();if(host)return desktopAssets(host,{assets,allowDownload,signal,progress});
 if(!globalThis.caches||!crypto.subtle)throw Error("This browser does not support private local recognition.");
 const cache=await caches.open(cacheName),out={},total=downloadSize(assets);let done=0;
 for(const a of assets){
  abort(signal);let data;const hit=await cached(a);
  if(hit)try{data=await verifyAsset(await hit.arrayBuffer(),a);}catch{await cache.delete(key(a));}
  if(!data){
   if(!allowDownload)throw Error("Download the optional handwriting model first.");
   // Capacitor Http proxies GET by default. Use its saved original browser fetch
   // only for these immutable public assets, preserving streaming and no credentials.
   const publicFetch=typeof globalThis.CapacitorWebFetch==="function"?globalThis.CapacitorWebFetch.bind(globalThis):globalThis.fetch.bind(globalThis);
   const response=await publicFetch(a.url,{credentials:"omit",referrerPolicy:"no-referrer",mode:"cors",signal});
   if(!response.ok||!response.body)throw Error("Could not download the handwriting model.");
   const r=response.body.getReader(),buffer=new Uint8Array(a.size);let used=0;
   try{while(true){abort(signal);const {done:end,value}=await r.read();if(end)break;if(used+value.length>a.size)throw Error("Handwriting model download exceeds expected size");buffer.set(value,used);used+=value.length;progress(done+used,total);}}
   finally{await r.cancel().catch(()=>{});}
   if(used!==a.size)throw Error("Handwriting model download incomplete");
   data=await verifyAsset(buffer.buffer,a);abort(signal);await cache.put(key(a),new Response(data));
  }
  done+=a.size;progress(done,total);out[a.name]=data;
 }
 return out;
}
