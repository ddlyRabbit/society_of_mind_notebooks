// How long the models take on this device, and on which chip. Kept here only, for
// the person to see under Local AI; nothing is sent anywhere.
const KEY='som.speed.v1',KINDS=['transcript','summary','handwriting'];
let textBackend='';const speech={chip:'',name:'',cpuMs:0,gpuMs:0,why:''};
export const chipOf=backend=>/metal|gpu/.test(backend||'')?'gpu':/cpu/.test(backend||'')?'cpu':'';
/** The engines say here where an answer came from. */
export const noteTextBackend=backend=>{textBackend=backend||'';};
export const lastTextBackend=()=>textBackend;
/** What the check after the download found: {chip,chipName,cpuMs,gpuMs,chipWhy}. */
export function noteSpeechChip(s){if(['gpu','cpu'].includes(s?.chip))Object.assign(speech,{chip:s.chip,name:String(s.chipName||'').slice(0,80),cpuMs:Number(s.cpuMs)||0,gpuMs:Number(s.gpuMs)||0,why:s.chipWhy||''});}
const load=store=>{try{const v=JSON.parse(store?.getItem(KEY)||'{}');return v&&typeof v==='object'?v:{};}catch{return {};}};
/** kind; ms it took; amount is seconds of sound, or lines of handwriting. */
export function logWork(kind,{ms,backend,amount=0},store=globalThis.localStorage){
 if(!KINDS.includes(kind)||!(ms>0))return;const all=load(store);all[kind]={ms:Math.round(ms),chip:chipOf(backend),amount:Math.round(amount)||0};try{store?.setItem(KEY,JSON.stringify(all));}catch{/* only a convenience */}
}
export const timeText=ms=>{const s=Math.max(1,Math.round(ms/1000));return s<100?s+(s===1?' second':' seconds'):Math.round(s/60)+' minutes';};
const where={gpu:', on the graphics chip',cpu:', on the processor'};
const WHY={slower:'the graphics chip was not clearly faster','other words':'the graphics chip heard other words',ended:'the graphics chip’s driver stopped',failed:'the graphics chip could not run it'};
/** Lines for the person, or none before anything has run. */
export function speedLines(store=globalThis.localStorage){
 const all=load(store),t=all.transcript,s=all.summary,h=all.handwriting,lines=[];
 if(t)lines.push('Last transcript: '+(t.amount?timeText(t.amount*1000)+' of sound in ':'')+timeText(t.ms)+(where[t.chip]||'')+'.');
 if(s)lines.push('Last summary: '+timeText(s.ms)+(where[s.chip]||'')+'.');
 if(h)lines.push('Last handwriting: '+(h.amount?h.amount+(h.amount===1?' piece in ':' pieces in '):'')+timeText(h.ms)+(where[h.chip]||'')+'.');
 if(speech.chip==='cpu'&&WHY[speech.why])lines.push('Transcription uses the processor: '+WHY[speech.why]+' when it was tried here.');
 else if(speech.chip&&speech.cpuMs&&speech.gpuMs){const n=speech.cpuMs/speech.gpuMs;lines.push(speech.chip==='gpu'?'Transcription uses the graphics chip'+(speech.name?' ('+speech.name+')':'')+': '+(n>=10?Math.round(n):n.toFixed(1))+' times as fast as the processor when it was tried here.':'Transcription uses the processor: the graphics chip was slower or less exact when it was tried here.');}
 return lines;
}
