/**
 * A time limit for work on this device. On an iPhone or iPad the time away from the screen does not count: iOS puts the
 * app to sleep there, and the work goes on when the person is back. Everywhere else it is an ordinary timer.
 */
export function patience(ms,over,{cap=globalThis.Capacitor,doc=globalThis.document,now=()=>Date.now(),step=1000}={}){
 if(cap?.getPlatform?.()!=='ios'){const timer=setTimeout(over,ms);return ()=>clearTimeout(timer);}
 let left=ms,last=now();
 // Asleep, no step comes at all, and the first one afterwards counts as one.
 const timer=setInterval(()=>{const at=now();if(!doc?.hidden)left-=Math.max(0,Math.min(at-last,2*step));last=at;if(left<=0){clearInterval(timer);over();}},step);
 return ()=>clearInterval(timer);
}
