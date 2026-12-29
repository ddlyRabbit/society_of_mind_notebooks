// Whoever writes or scrolls comes first. Work that can wait a moment, such as the next piece of a transcript, asks here.
let last=-Infinity;const clock=()=>globalThis.performance?.now?.()??Date.now();
export const handsMoved=()=>{last=clock();};
/** Resolves once the page has been still for a moment, but never waits longer than most: notes are finished all the same. */
export async function afterHands({rest=700,most=12000,signal}={}){
 const begun=clock();while(!signal?.aborted&&clock()-last<rest&&clock()-begun<most)await new Promise(r=>setTimeout(r,120));
}
/** The pen, a finger on the page, and the page while it moves. */
export function watchHands(area){
 const on=e=>{if(e.type!=='pointermove'||e.buttons||e.pressure>0)handsMoved();};
 for(const type of ['pointerdown','pointermove'])area.addEventListener(type,on,{capture:true,passive:true});area.addEventListener('scroll',on,{passive:true});
}
