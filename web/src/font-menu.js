// The font list. Every name is written in its own typeface; one click sets it.
import {FONTS,ensureFonts} from './fonts.js';
export function openFontMenu(anchor,current,onFont){
 const open=document.querySelector('.font-menu');if(open){open.close();return;}
 void ensureFonts(Object.keys(FONTS));const menu=document.createElement('div');menu.className='font-menu';menu.setAttribute('role','listbox');menu.setAttribute('aria-label','Font');
 const items=Object.entries(FONTS).map(([id,f])=>{const b=document.createElement('button');b.type='button';b.textContent=f.label;b.style.fontFamily=f.css;b.setAttribute('role','option');b.setAttribute('aria-selected',String(id===current));b.addEventListener('pointerdown',e=>e.preventDefault());b.onclick=()=>{menu.close();onFont(id);};menu.append(b);return b;});
 const outside=e=>{if(!menu.contains(e.target)&&!anchor.contains(e.target))menu.close();},key=e=>{const i=items.indexOf(document.activeElement),to={ArrowDown:i+1,ArrowUp:i<0?items.length-1:i-1,Home:0,End:items.length-1}[e.key];if(e.key==='Escape'){e.preventDefault();e.stopPropagation();menu.close();}else if(to!=null){e.preventDefault();e.stopPropagation();items[(to+items.length)%items.length].focus();}};
 menu.close=()=>{menu.remove();anchor.setAttribute('aria-expanded','false');document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',key,true);};
 document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',key,true);document.body.append(menu);anchor.setAttribute('aria-expanded','true');
 const r=anchor.getBoundingClientRect();menu.style.left=Math.max(6,Math.min(innerWidth-menu.offsetWidth-6,r.left))+'px';menu.style.top=r.bottom+5+'px';menu.style.maxHeight=Math.max(160,innerHeight-r.bottom-16)+'px';items.find(b=>b.getAttribute('aria-selected')==='true')?.scrollIntoView({block:'nearest'});
}
