// Local TrOCR handwriting worker: DeiT encoder + autoregressive decoder with
// greedy decoding and a key/value cache. No network fetch, PDF or account data.
import * as ort from "./vendor/ocr/ort.wasm.bundle.min.mjs";
globalThis.fetch=()=>{throw Error("OCR worker network disabled");};
const SIZE=384,START=2,END=2,MAX_TOKENS=64;
let encoder,decoder,pieces,layers,heads,headSize;
async function initialize(assets){
 if(encoder)throw Error("OCR worker already initialized");
 ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;
 ort.env.wasm.wasmPaths={mjs:new URL("./vendor/ocr/ort-wasm-simd-threaded.mjs",import.meta.url).href};
 ort.env.wasm.wasmBinary=new Uint8Array(assets["ort-wasm-simd-threaded.wasm"]);
 const options={executionProviders:["wasm"],graphOptimizationLevel:"all"};
 encoder=await ort.InferenceSession.create(new Uint8Array(assets["encoder.onnx"]),options);
 decoder=await ort.InferenceSession.create(new Uint8Array(assets["decoder.onnx"]),options);
 const vocab=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(assets["tokenizer.json"]))?.model?.vocab;
 if(!Array.isArray(vocab)||vocab.length<1000)throw Error("Unexpected handwriting tokenizer");
 pieces=vocab.map(v=>String(v[0]));
 const keys=decoder.inputNames.filter(n=>/^past_key_values\.\d+\.decoder\.key$/.test(n));
 layers=keys.length;
 const meta=decoder.inputMetadata?.find?.(m=>m.name===keys[0]);
 heads=Number(meta?.shape?.[1])||8;headSize=Number(meta?.shape?.[3])||32;
 if(!layers||!decoder.inputNames.includes("use_cache_branch"))throw Error("Unexpected handwriting decoder");
}
function preprocess({width,height,pixels}){
 if(!Number.isInteger(width)||!Number.isInteger(height)||Math.max(width,height)>1600||Math.min(width,height)<1||pixels.byteLength!==width*height*4)throw Error("Invalid local image");
 const raw=new Uint8ClampedArray(pixels);
 let left=width,top=height,right=-1,bottom=-1;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4;if(raw[i+3]>128&&(raw[i]+raw[i+1]+raw[i+2])/3<160){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);}}
 if(right<left||bottom<top)return null;
 const input=new OffscreenCanvas(width,height);input.getContext("2d").putImageData(new ImageData(raw,width,height),0,0);
 const pad=Math.max(4,Math.round((bottom-top)*.12));left=Math.max(0,left-pad);right=Math.min(width-1,right+pad);top=Math.max(0,top-pad);bottom=Math.min(height-1,bottom+pad);
 // TrOCR's image processor stretches a whole line image to 384 x 384.
 const c=new OffscreenCanvas(SIZE,SIZE),ctx=c.getContext("2d",{willReadFrequently:true});
 ctx.fillStyle="#fff";ctx.fillRect(0,0,SIZE,SIZE);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality="high";
 ctx.drawImage(input,left,top,right-left+1,bottom-top+1,0,0,SIZE,SIZE);
 const rgba=ctx.getImageData(0,0,SIZE,SIZE).data,plane=SIZE*SIZE,values=new Float32Array(3*plane);
 for(let i=0;i<plane;i++)for(let k=0;k<3;k++)values[k*plane+i]=rgba[i*4+k]/127.5-1;
 return new ort.Tensor("float32",values,[1,3,SIZE,SIZE]);
}
const empty=()=>new ort.Tensor("float32",new Float32Array(0),[1,heads,0,headSize]);
function tidy(text){
 return text.replace(/\s+/g," ").replace(/ ([.,!?;:])/g,"$1").replace(/ (['’])(s|t|re|ll|ve|d|m)\b/g,"$1$2").trim();
}
async function recognize(image){
 if(!encoder)throw Error("Local handwriting model not ready");
 const pixels=preprocess(image);if(!pixels)return {text:"",confidence:0,min:0,margin:0};
 const owned=[pixels];
 try{
  const encoded=await encoder.run({[encoder.inputNames[0]]:pixels});
  const hidden=encoded[encoder.outputNames[0]];owned.push(hidden);
  const past={};
  for(let l=0;l<layers;l++)for(const part of ["decoder","encoder"])for(const kind of ["key","value"])past[`past_key_values.${l}.${part}.${kind}`]=empty();
  owned.push(...Object.values(past));
  const ids=[];let sum=0,min=1,margin=1,count=0,previous=START;
  for(let step=0;step<MAX_TOKENS;step++){
   const feed={input_ids:new ort.Tensor("int64",new BigInt64Array([BigInt(previous)]),[1,1]),encoder_hidden_states:hidden,
    use_cache_branch:new ort.Tensor("bool",new Uint8Array([step>0?1:0]),[1]),...past};
   owned.push(feed.input_ids,feed.use_cache_branch);
   const out=await decoder.run(feed);
   const logits=out.logits,data=logits.data,classes=logits.dims[2],limit=Math.min(classes,pieces.length),offset=(logits.dims[1]-1)*classes;
   let best=-Infinity,second=-Infinity,id=0;
   for(let j=0;j<limit;j++){const v=data[offset+j];if(!Number.isFinite(v))return {text:"",confidence:0,min:0,margin:0};if(v>best){second=best;best=v;id=j;}else if(v>second)second=v;}
   let z=0;for(let j=0;j<limit;j++)z+=Math.exp(data[offset+j]-best);
   const p=1/z,m=p-Math.exp(second-best)/z;
   sum+=p;min=Math.min(min,p);margin=Math.min(margin,m);count++;
   for(const name of decoder.outputNames){
    if(name==="logits")continue;
    const target=name.replace(/^present/,"past_key_values");
    // The cross-attention cache is produced once, on the first step.
    if(step===0||target.includes(".decoder.")){past[target]=out[name];}
    owned.push(out[name]);
   }
   owned.push(logits);
   if(id===END)break;
   ids.push(id);previous=id;
   if(step===MAX_TOKENS-1)return {text:"",confidence:0,min:0,margin:0};
  }
  const text=tidy(ids.map(i=>pieces[i]).join("").replace(/\u2581/g," "));
  if(/<unk>|<s>|<\/s>|<pad>/.test(text))return {text:"",confidence:0,min:0,margin:0};
  return {text,confidence:count?sum/count:0,min:count?min:0,margin:count?margin:0};
 }finally{for(const t of owned)try{t.dispose?.();}catch{/* already released */}}
}
self.onmessage=async({data})=>{const {id,type}=data;try{if(type==="initialize"){await initialize(data.assets);self.postMessage({id,ready:true});}else self.postMessage({id,result:await recognize(data.image)});}catch(error){self.postMessage({id,error:String(error?.message||error).slice(0,300)});}};
