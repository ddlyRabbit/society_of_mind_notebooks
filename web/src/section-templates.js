// Each approved section template keeps ordinary notebook pages and mounts a
// separate, bounded supplemental editor. No arbitrary JS/plugin URLs.
export {SECTION_TEMPLATES} from './section-model.js';
export async function mountSectionTemplate(root,ctx){
 if(ctx.signal.aborted)return;
 const type=ctx.section.type;
 if(type==='handwritten')return;
 let module;
 try{
  if(['meeting','voice','lecture','interview'].includes(type)){const href=new URL('./meeting-section.css',import.meta.url).href;if(!document.querySelector('link[data-meeting-style]')){const css=document.createElement('link');css.rel='stylesheet';css.href=href;css.dataset.meetingStyle='';document.head.append(css);}module=await import('./meeting-section.js');}
  else if(['task-tracker','time-tracker'].includes(type))module=await import('./tracker-section.js');
  else throw Error('Template unavailable');
 }catch(error){
  if(!ctx.signal.aborted){const p=document.createElement('p');p.className='muted';p.textContent='This template’s extra tools are not available in this version. Your ordinary pages and existing information are preserved.';root.replaceChildren(p);}
  return;
 }
 if(ctx.signal.aborted)return;
 if(typeof module.mount!=='function')throw Error('Invalid template editor');
 const cleanup=await module.mount(root,ctx);
 if(ctx.signal.aborted){if(typeof cleanup==='function')cleanup();return;}
 return typeof cleanup==='function'?cleanup:undefined;
}
