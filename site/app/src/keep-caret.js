// While someone types, the line with the cursor stays a little above the on-screen keyboard.
// It moves the page only when the cursor moves or the keyboard does, never while reading.
const typed=n=>n?.nodeName==='TEXTAREA'||n?.nodeName==='INPUT'&&!/^(?:checkbox|radio|range|file|button|color)$/.test(n.type);
/** Where the cursor is on the screen. An empty line has no text to measure, so the line itself is. */
export function caretBox(root,doc=document){
 const at=doc.activeElement;if(!at||!root.contains(at))return null;if(typed(at))return at.getBoundingClientRect();
 const s=doc.getSelection?.();if(!at.isContentEditable||!s?.rangeCount||!s.isCollapsed||!at.contains(s.anchorNode))return null;
 const box=[...s.getRangeAt(0).getClientRects()].at(-1);if(box?.height)return box;
 let n=s.anchorNode;if(n.nodeType===1)n=n.childNodes[Math.min(s.anchorOffset,n.childNodes.length-1)]||n;
 while(n&&(n.nodeType!==1||n.nodeName==='BR'))n=n.parentElement;const r=n?.getBoundingClientRect();return r?.height?r:null;
}
/** How far to scroll so the box lies between top and bottom. */
export const caretScroll=(box,top,bottom)=>box.bottom>bottom?box.bottom-bottom:box.top<top?box.top-top:0;
export function keepCaretInView({area,above=48}){
 let full=0,wide=0,frame=0;
 const keep=()=>{
  frame=0;const v=window.visualViewport,height=v?.height||innerHeight;if(innerWidth!==wide){wide=innerWidth;full=0;}full=Math.max(full,height);
  const box=caretBox(area),keyboard=full-height>120;
  // Room to scroll, so the last line of a notebook can come up as well.
  area.classList.toggle('typing-room',keyboard&&area.contains(document.activeElement));if(!box)return;
  const r=area.getBoundingClientRect(),top=Math.max(r.top,v?.offsetTop||0)+12,bottom=Math.min(r.bottom,(v?.offsetTop||0)+height)-(keyboard?above:8);
  const by=caretScroll(box,top,Math.max(top+box.height,bottom));if(Math.abs(by)>1)area.scrollTop+=by;
 };
 const soon=()=>{if(!frame)frame=requestAnimationFrame(keep);};
 area.addEventListener('input',soon);area.addEventListener('focusin',soon);document.addEventListener('selectionchange',()=>{if(area.contains(document.activeElement))soon();});
 window.visualViewport?.addEventListener('resize',soon);window.addEventListener('resize',soon);new ResizeObserver(soon).observe(area);
 return keep;
}
