// A phone that turns its screen off pauses the app, and with it a page being read
// or a meeting being written up. Keep the screen on for as long as such work runs.
let running=0,lock=null;
// In a browser the page asks for the same itself, where the browser knows how.
const screen=async on=>{const held=lock;lock=null;if(on){const next=await navigator.wakeLock.request('screen');if(running)lock=next;else await next.release();}else await held?.release();};
const tell=(on,cap)=>{try{if(!cap?.isNativePlatform?.()&&globalThis.navigator?.wakeLock)void screen(on).catch(()=>{});if(['android','ios'].includes(cap?.getPlatform?.()))void Promise.resolve(cap.Plugins?.GemmaNative?.keepAwake?.({on})).catch(()=>{});}catch{/* the work matters more */}};
export async function stayAwake(work,cap=globalThis.Capacitor){
 if(running++===0)tell(true,cap);
 try{return await work();}finally{if(--running===0)tell(false,cap);}
}
