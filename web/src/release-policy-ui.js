// A visible requirement, not a modal that could cancel transactions or strokes.
export function mountReleasePolicyBanner({gate,update,onRequired=()=>{},container=document.body}){
 const holder=document.createElement('section');holder.className='release-policy-banner';holder.hidden=true;holder.setAttribute('aria-label','Required app update');holder.setAttribute('role','status');
 const title=document.createElement('strong');title.textContent='Update required';
 const text=document.createElement('p'),action=document.createElement('button');action.type='button';action.textContent='Update now';const error=document.createElement('p');error.setAttribute('role','status');
 holder.append(title,text,action,error);container.prepend(holder);
 action.onclick=async()=>{action.disabled=true;error.textContent='';try{const result=await update(gate.state);if(result?.message)error.textContent=result.message;}catch(e){error.textContent=e?.message||'Update unavailable. Your existing work remains saved.';}finally{action.disabled=false;}};
 const size=()=>container.style.setProperty("--release-banner-height",holder.hidden?"0px":holder.offsetHeight+"px");const observer=typeof ResizeObserver==="function"?new ResizeObserver(size):null;observer?.observe(holder);
 let required=false;const paint=s=>{holder.hidden=!s.required;container.dataset.releaseRequired=String(s.required);size();if(!s.required){required=false;return;}text.textContent=(s.offline?'Last verified compatibility requirement. Connect to check for the update. ':'This installed build is no longer supported. ')+'Finish any current recording or save, then update. Existing work can be read or exported in recovery mode.';if(!required){required=true;onRequired(s);}};const un=gate.subscribe(paint);paint(gate.state);
 return ()=>{un();observer?.disconnect();delete container.dataset.releaseRequired;container.style.removeProperty("--release-banner-height");holder.remove();};
}
