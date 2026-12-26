// The clipboard, on a click only. The apps read it through their own code; a
// browser may ask first, and where it cannot be read at all the person pastes.
const native=()=>globalThis.Capacitor?.Plugins?.WorkspaceNative;
export async function copyText(text){
 const field=document.createElement('textarea');field.value=text;field.readOnly=true;field.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;opacity:0';const back=document.activeElement;(document.querySelector('dialog[open]')||document.body).append(field);field.select();let done=false;
 try{done=document.execCommand('copy');}catch{}finally{field.remove();back?.focus?.({preventScroll:true});}
 if(!done)await navigator.clipboard.writeText(text);
}
/** The copied text, or null when this device does not let an app read it. */
export async function readClipboard(){
 const app=native();if(typeof app?.readClipboard==='function')try{const r=await app.readClipboard();if(typeof r?.text==='string')return r.text;}catch{}
 try{return await navigator.clipboard.readText();}catch{return null;}
}
