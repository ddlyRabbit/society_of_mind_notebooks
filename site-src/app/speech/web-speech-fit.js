// Can this browser turn speech into text fast enough? Answered before anything
// is downloaded. Without a graphics chip the model needs about five minutes per
// minute of speech, in every browser we timed, so the graphics chip is required.
const N=768,ROUNDS=6;
const SHADER=`@group(0) @binding(0) var<storage,read> a:array<vec4f>;@group(0) @binding(1) var<storage,read> b:array<vec4f>;@group(0) @binding(2) var<storage,read_write> o:array<vec4f>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) g:vec3u){let q=${N/4}u;var s=vec4f(0);for(var k=0u;k<q;k++){let v=a[g.y*q+k];s+=v.x*b[(k*4u)*q+g.x]+v.y*b[(k*4u+1u)*q+g.x]+v.z*b[(k*4u+2u)*q+g.x]+v.w*b[(k*4u+3u)*q+g.x];}o[g.y*q+g.x]=s;}`;
export async function graphicsSpeed(gpu=globalThis.navigator?.gpu){
 if(!gpu)return {ok:false,why:'no-gpu'};
 const adapter=await gpu.requestAdapter({powerPreference:'high-performance'})||await gpu.requestAdapter();
 if(!adapter||adapter.info?.isFallbackAdapter===true||adapter.isFallbackAdapter===true)return {ok:false,why:'no-gpu'};
 if(!adapter.features.has('shader-f16'))return {ok:false,why:'no-f16'};
 if(adapter.limits.maxBufferSize<600*1024*1024)return {ok:false,why:'small-buffers'};
 const d=await adapter.requestDevice();try{
  const bytes=N*N*4,mk=(usage,fill)=>{const x=d.createBuffer({size:bytes,usage,mappedAtCreation:!!fill});if(fill){new Float32Array(x.getMappedRange()).fill(.001);x.unmap();}return x;};
  const a=mk(GPUBufferUsage.STORAGE,1),b=mk(GPUBufferUsage.STORAGE,1),o=mk(GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC),r=d.createBuffer({size:16,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  const p=await d.createComputePipelineAsync({layout:'auto',compute:{module:d.createShaderModule({code:SHADER}),entryPoint:'main'}}),g=d.createBindGroup({layout:p.getBindGroupLayout(0),entries:[a,b,o].map((buffer,binding)=>({binding,resource:{buffer}}))});
  const run=async n=>{const t=performance.now(),e=d.createCommandEncoder();for(let i=0;i<n;i++){const c=e.beginComputePass();c.setPipeline(p);c.setBindGroup(0,g);c.dispatchWorkgroups(N/32,N/8);c.end();}e.copyBufferToBuffer(o,0,r,0,16);d.queue.submit([e.finish()]);await r.mapAsync(GPUMapMode.READ);const v=new Float32Array(r.getMappedRange())[0];r.unmap();if(!(v>0))throw Error('wrong result');return performance.now()-t;};
  await run(1);const ms=Math.min(await run(ROUNDS),await run(ROUNDS))/ROUNDS;return {ok:true,gflops:Math.round(2*N**3/ms/1e6),ms:+ms.toFixed(2),vendor:adapter.info?.vendor||'',arch:adapter.info?.architecture||''};
 }finally{d.destroy();}
}

const APP='Use the Notebooks app on this device for meetings.';
// Chrome and Edge on a computer. Firefox did not finish on its graphics path when
// we timed it, Safari's could not be timed, and a phone's browser tab has too
// little memory for the model (about 1.9 GB while it runs).
const LEAST=100;
let answer=null;
export function webSpeechFit(){return answer??=(async()=>{
 const ua=navigator.userAgentData,computer=ua&&!ua.mobile&&/^(Windows|macOS|Linux|Chrome OS|Chromium OS)$/.test(ua.platform)&&ua.brands.some(b=>b.brand==='Chromium');
 if(!computer)return {ok:false,reason:'Recording and transcribing in the browser works in Chrome or Edge on a computer. '+APP};
 if((navigator.deviceMemory||8)<8)return {ok:false,reason:'This computer has too little memory to transcribe in the browser. '+APP};
 const g=await graphicsSpeed().catch(()=>({ok:false}));
 if(!g.ok||g.gflops<LEAST)return {ok:false,reason:'This browser can’t use a fast enough graphics chip to transcribe. '+APP,...g};
 return {...g,ok:true};
})();}
