// How long the models take on this device, and on which chip. Kept here only, for
// the person to see under Local AI; nothing is sent anywhere.
const KEY='som.speed.v1',KINDS=['transcript','summary','handwriting'];
let textBackend='';const speech={chip:'',name:'',cpuMs:0,gpuMs:0,why:'',neural:'',neuralMs:0,otherMs:0,firstMs:0};
export const chipOf=backend=>/metal|gpu/.test(backend||'')?'gpu':/cpu/.test(backend||'')?'cpu':'';
/** The engines say here where an answer came from. */
export const noteTextBackend=backend=>{textBackend=backend||'';};
export const lastTextBackend=()=>textBackend;
/** What the check after the download found: {chip,chipName,cpuMs,gpuMs,chipWhy}, and on a Mac
 * or a PC what came of its Neural Engine or NPU: {neural,neuralMs,otherMs,neuralFirstMs}. */
export function noteSpeechChip(s){if(['gpu','cpu'].includes(s?.chip))Object.assign(speech,{chip:s.chip,name:String(s.chipName||'').slice(0,80),cpuMs:Number(s.cpuMs)||0,gpuMs:Number(s.gpuMs)||0,why:s.chipWhy||'',step:String(s.chipStep||'').slice(0,100),engine:s.chipEngine==='litert'?'LiteRT':'',neural:NEURAL[s.neural]?s.neural:'',neuralMs:Number(s.neuralMs)||0,otherMs:Number(s.otherMs)||0,firstMs:Number(s.neuralFirstMs)||0});}
const load=store=>{try{const v=JSON.parse(store?.getItem(KEY)||'{}');return v&&typeof v==='object'?v:{};}catch{return {};}};
/** kind; ms it took; amount is seconds of sound, or lines of handwriting. */
export function logWork(kind,{ms,backend,amount=0},store=globalThis.localStorage){
 if(!KINDS.includes(kind)||!(ms>0))return;const all=load(store);all[kind]={ms:Math.round(ms),chip:chipOf(backend),amount:Math.round(amount)||0};try{store?.setItem(KEY,JSON.stringify(all));}catch{/* only a convenience */}
}
export const timeText=ms=>{const s=Math.max(1,Math.round(ms/1000));return s<100?s+(s===1?' second':' seconds'):Math.round(s/60)+' minutes';};
const where={gpu:', on the graphics chip',cpu:', on the processor'};
const WHY={slower:'the graphics chip was not clearly faster','other words':'the graphics chip heard other words',ended:'the graphics chip’s driver stopped',failed:'the graphics chip could not run it',restarted:'this device restarted while the graphics chip worked'};
// What it was measured against is the faster of the other two.
const seconds=ms=>(ms/1000).toFixed(ms<9950?1:0)+' s';
// The same thing has another name on a PC.
const pc=()=>globalThis.Capacitor?.getPlatform?.()==='windows',npu=()=>pc()?'NPU':'Neural Engine';
const NEURAL={waiting:()=>'The '+npu()+' is tried when '+(pc()?'this PC':globalThis.Capacitor?.getPlatform?.()==='ios'?'this device':'the Mac')+' has nothing else to do.',trying:()=>'The '+npu()+' is being tried now. The first time takes a few minutes.',used:s=>'Transcription uses the '+npu()+' and the '+(s.chip==='gpu'?'graphics chip':'processor')+': '+seconds(s.neuralMs)+' where the '+(s.gpuMs&&(!s.cpuMs||s.gpuMs<s.cpuMs*.8)?'graphics chip':'processor')+' alone took '+seconds(s.otherMs)+'.'+(s.firstMs?' Getting it ready took '+timeText(s.firstMs)+', once.':''),slower:s=>'The '+npu()+' was tried and is not used: '+seconds(s.neuralMs)+' where '+seconds(s.otherMs)+' was possible without it.','other words':()=>'The '+npu()+' was tried and is not used: it heard other words.',quicker:s=>'Transcription uses a quicker program for this processor: '+seconds(s.neuralMs)+' where '+seconds(s.otherMs)+' was possible without it.',none:()=>'',failed:()=>'The '+npu()+' was tried and did not work here.'};
/** Lines for the person, or none before anything has run. */
export function speedLines(store=globalThis.localStorage){
 const all=load(store),t=all.transcript,s=all.summary,h=all.handwriting,lines=[];
 if(t)lines.push('Last transcript: '+(t.amount?timeText(t.amount*1000)+' of sound in ':'')+timeText(t.ms)+(where[t.chip]||'')+'.');
 if(s)lines.push('Last summary: '+timeText(s.ms)+(where[s.chip]||'')+'.');
 if(h)lines.push('Last handwriting: '+(h.amount?h.amount+(h.amount===1?' piece in ':' pieces in '):'')+timeText(h.ms)+(where[h.chip]||'')+'.');
 if(speech.chip==='cpu'&&WHY[speech.why])lines.push('Transcription uses the processor: '+WHY[speech.why]+' when it was tried here'+(speech.engine?' ('+speech.engine+(speech.step?', '+speech.step:'')+')':'')+'.');
 // A phone whose chip is quick at once is not made to try its processor as well.
 else if(speech.chip==='gpu'&&!speech.cpuMs&&speech.gpuMs&&!speech.neural)lines.push('Transcription uses the graphics chip: '+timeText(speech.gpuMs)+' for up to half a minute of sound.');
 else if(speech.chip&&speech.cpuMs&&speech.gpuMs&&speech.neural!=='used'){const n=speech.cpuMs/speech.gpuMs;lines.push(speech.chip==='gpu'?'Transcription uses the graphics chip'+(speech.name?' ('+speech.name+')':'')+': '+(n>=10?Math.round(n):n.toFixed(1))+' times as fast as the processor when it was tried here.':'Transcription uses the processor: the graphics chip was slower or less exact when it was tried here.');}
 if(speech.neural&&speech.cpuMs&&(speech.gpuMs||speech.neuralMs)){lines.push('The same 8 seconds of sound: processor '+seconds(speech.cpuMs)+(speech.gpuMs?', graphics chip '+seconds(speech.gpuMs):'')+(speech.neuralMs&&speech.neural!=='quicker'?', with the '+npu()+' '+seconds(speech.neuralMs):'')+'.');const n=NEURAL[speech.neural](speech);if(n)lines.push(n);}
 // An iPhone or iPad never tries its processor: only its two quick chips are compared.
 else if(speech.neural&&!speech.cpuMs){const n=NEURAL[speech.neural](speech);if(n)lines.push(n);}
 return lines;
}
