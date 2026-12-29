// A model/provider flag is not hardware proof. Probe only from an authorized
// isolated local inference context; never modify browser flags or page headers.
export const WEBGPU_BACKEND='webgpu';
export const CPU_BACKEND='wasm-simd-single';
// Conservative warm synthetic speech requirement; initialization is reported
// separately and bounded by the worker timeout. No real-time hardware claim
// follows until a measured same-model speech self-test passes.
export const WEBGPU_MAX_WARM_RTF=1;
export async function physicalWebGPU({gpu=globalThis.navigator?.gpu,wasm=globalThis.WebAssembly,signal}={}){
 if(signal?.aborted||!gpu?.requestAdapter||typeof wasm?.promising!=='function'||typeof wasm?.Suspending!=='function')return false;
 try{const adapter=await gpu.requestAdapter({powerPreference:'high-performance',forceFallbackAdapter:false});
  return !signal?.aborted&&adapter?.info?.isFallbackAdapter===false&&adapter?.features?.has?.('shader-f16')===true;
 }catch{return false;}
}
export function assertWebGPUExecution({graphBefore,graphAfter,backend,silence=false}){
 if(backend!=='webgpu-requested-unverified'||!Number.isSafeInteger(graphBefore)||!Number.isSafeInteger(graphAfter)||graphBefore<0||graphAfter<graphBefore||(!silence&&graphAfter===graphBefore))throw Error('Actual WebGPU model execution not established');
}
export function assertWebGPUTime({elapsedMs,samples}){
 if(!Number.isFinite(elapsedMs)||elapsedMs<=0||!Number.isSafeInteger(samples)||samples<=0||elapsedMs>samples/16*WEBGPU_MAX_WARM_RTF)throw Error('Browser WebGPU local speech is too slow; recording retained');
 return elapsedMs/(samples/16);
}
