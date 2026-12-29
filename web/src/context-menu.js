// A small menu where someone right-clicked or held: a few choices under the pointer, gone on the next press elsewhere.
// choices: [text, what to do, 'danger' to stand apart at the end].
export function openContextMenu({x,y},title,choices){
 document.querySelector('.context-menu')?.close();const back=document.activeElement,menu=document.createElement('div'),name=document.createElement('p');menu.className='context-menu';menu.setAttribute('role','menu');menu.setAttribute('aria-label',title);name.textContent=title;menu.append(name);
 const items=choices.map(([text,run,kind=''])=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.className=kind;b.setAttribute('role','menuitem');b.onclick=()=>{menu.close(false);void run();};menu.append(b);return b;});
 const outside=e=>{if(!menu.contains(e.target))menu.close(false);},gone=e=>{/* a long list scrolls inside the menu */if(!e.target?.closest?.('.context-menu'))menu.close(false);},key=e=>{
  const i=items.indexOf(document.activeElement),to={ArrowDown:i+1,ArrowUp:i<0?items.length-1:i-1,Home:0,End:items.length-1}[e.key];
  if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();e.stopPropagation();menu.close();}else if(to!=null){e.preventDefault();e.stopPropagation();items[(to+items.length)%items.length].focus();}};
 menu.close=(focus=true)=>{menu.remove();document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',key,true);document.removeEventListener('wheel',gone,true);window.removeEventListener('resize',gone);if(focus)back?.focus?.({preventScroll:true});};
 document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',key,true);document.addEventListener('wheel',gone,true);window.addEventListener('resize',gone);document.body.append(menu);
 // Under the pointer; where there is no room below or beside it, on the other side.
 const w=menu.offsetWidth,h=menu.offsetHeight;menu.style.left=Math.max(6,x+w+6>innerWidth?Math.min(innerWidth-w-6,x-w):x)+'px';menu.style.top=Math.max(6,y+h+6>innerHeight?y-h-4:y+4)+'px';items[0]?.focus({preventScroll:true});return menu;
}
