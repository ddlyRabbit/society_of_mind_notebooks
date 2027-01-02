// Save only opaque IDs. Preserve the slots of items outside the current folder.
export function ordered(items,ids){
 const rank=new Map(ids.map((id,i)=>[id,i]));
 return [...items].sort((a,b)=>(rank.get(a.id)??ids.length)-(rank.get(b.id)??ids.length));
}
export function moveVisible(saved,visible,from,to){
 const next=[...visible],i=next.indexOf(from),j=next.indexOf(to);
 if(i<0||j<0||i===j)return saved;
 next.splice(j,0,...next.splice(i,1));
 const shown=new Set(next);let index=0;
 return [...new Set([...saved,...next])].map(id=>shown.has(id)?next[index++]:id);
}
const key='som-manual-';
export function readOrder(group){
 try{const ids=JSON.parse(localStorage.getItem(key+group));if(Array.isArray(ids))return ids.filter(id=>typeof id==='string');}catch{}
 return [];
}
export function enableOrdering(node,group,id,label,after,transfer){
 const selector='[data-order="'+group+'"]',grip=document.createElement('span');
 node.dataset.order=group;node.dataset.orderId=id;
 grip.className='order-grip';grip.title='Drag to reorder, or press Alt + ↑ or ↓';grip.setAttribute('aria-hidden','true');
 node.append(grip);
 const rows=()=>[...document.querySelectorAll(selector)];
 function move(target){
  if(!target||target===node)return;
  const ids=moveVisible(readOrder(group),rows().map(n=>n.dataset.orderId),id,target.dataset.orderId);
  localStorage.setItem(key+group,JSON.stringify(ids));after();
  rows().find(n=>n.dataset.orderId===id)?.focus({preventScroll:true});
 }
 node.addEventListener('keydown',e=>{
  if(!e.altKey||!['ArrowUp','ArrowDown'].includes(e.key))return;
  e.preventDefault();const list=rows();move(list[list.indexOf(node)+(e.key==='ArrowUp'?-1:1)]);
 });
 node.addEventListener('pointerdown',e=>{
  if(e.button!==0||!e.isPrimary)return;
  let ghost,over;
  const drag=m=>{
   if(m.pointerId!==e.pointerId)return;
   if(!ghost){
    if(Math.abs(m.clientX-e.clientX)<8&&(Math.abs(m.clientY-e.clientY)<8||m.pointerType==='touch'&&e.target!==grip))return;
    ghost=document.createElement('div');ghost.className='drag-ghost';ghost.textContent=label;
    document.body.append(ghost);node.setPointerCapture?.(e.pointerId);
   }
   m.preventDefault();ghost.style.transform='translate('+(m.clientX+12)+'px,'+(m.clientY+8)+'px)';
   const hit=document.elementFromPoint(m.clientX,m.clientY);
   over?.classList.remove('drop');over=hit?.closest(selector)||(transfer&&hit?.closest('[data-folder]'));
   if(over!==node)over?.classList.add('drop');
   const list=hit?.closest('#documents,#folderColumn');
   if(list){const r=list.getBoundingClientRect();list.scrollTop+=m.clientY>r.bottom-24?14:m.clientY<r.top+24?-14:0;}
  };
  const end=m=>{
   if(m.pointerId!==e.pointerId)return;
   window.removeEventListener('pointermove',drag);window.removeEventListener('pointerup',end);window.removeEventListener('pointercancel',end);
   if(!ghost)return;
   ghost.remove();over?.classList.remove('drop');node.dataset.dragged='1';setTimeout(()=>delete node.dataset.dragged,100);
   if(m.type!=='pointerup'||!over)return;
   if(transfer&&over.hasAttribute('data-folder'))transfer(over.dataset.folder);else move(over);
  };
  window.addEventListener('pointermove',drag,{passive:false});window.addEventListener('pointerup',end);window.addEventListener('pointercancel',end);
 });
}
