// On a computer, the part of Gemma that sees handwriting is a file beside the model.
import {GEMMA_PICTURES} from './text-models.js';
export const DOWNLOAD_SIZE=GEMMA_PICTURES;
const host=()=>globalThis.somDesktop?.native===true?globalThis.Capacitor?.Plugins?.MeetingInferenceNative:null;
export const modelReady=async()=>(await host()?.handwritingStatus?.())?.ready===true;
export async function downloadReader({signal,progress=()=>{}}={}){
 const api=host();if(!api?.installHandwriting)throw Error('Handwriting to text is not available here.');if(signal?.aborted)throw new DOMException('Stopped','AbortError');
 const requestId=crypto.randomUUID(),stop=()=>{api.cancel({requestId}).catch(()=>{});},listener=await api.addListener('modelProgress',e=>{if(e?.requestId===requestId)progress(e.loaded,e.total);});
 signal?.addEventListener('abort',stop,{once:true});
 try{const r=await api.installHandwriting({requestId,consent:true});if(signal?.aborted)throw new DOMException('Stopped','AbortError');if(r?.ready!==true)throw Error('The download could not be finished.');}finally{signal?.removeEventListener('abort',stop);await listener?.remove?.();}
}
