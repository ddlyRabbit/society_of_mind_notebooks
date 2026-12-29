// Android: which chip transcribes is found out once for each engine, by trying both on the same sound. That takes the
// better part of a minute, so it waits until nobody writes, records or makes notes, and gives way at once.
import {trySpeechChip} from './meeting-native-android-speech.js';
const REST=8000,AGAIN=5000;
/** busy(): recording, making notes, or anything else that needs the engine. */
export function installSpeechChipTrial({busy,cap=globalThis.Capacitor,now=()=>Date.now(),wait=(fn,ms)=>setTimeout(fn,ms),target=globalThis,attempt=trySpeechChip}={}){
 if(cap?.getPlatform?.()!=='android'||cap?.isNativePlatform?.()!==true)return ()=>{};
 let touched=now(),stopped=false,tries=0;const touch=()=>{touched=now();},names=['pointerdown','pointermove','keydown'];for(const n of names)target.addEventListener(n,touch,{capture:true,passive:true});
 const quiet=()=>!stopped&&now()-touched>=REST&&target.document?.visibilityState!=='hidden'&&!busy(),end=()=>{stopped=true;for(const n of names)target.removeEventListener(n,touch,{capture:true});};
 const look=async()=>{if(stopped)return;if(quiet()){let done=false;/* once it runs, a touch does not end it: it works behind everything else */try{done=await attempt({cap,quiet,needed:()=>stopped||busy()});}catch{/* asked again */}if(done||++tries>40){end();return;}}wait(()=>void look(),AGAIN);};
 wait(()=>void look(),AGAIN);return end;
}
