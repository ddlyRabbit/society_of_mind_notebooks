// Overlay outside the paper stack, so the controls never change the scroll
// range, intercept strokes when hidden, or appear in an exported page.
export function scrollJumps(area,{canShow=()=>true,otherPages=()=>false,beforeJump=async()=>true,report=console.error}={}){
 const group=document.createElement('div');
 group.className='scroll-jumps';
 let timer=0,last=area.scrollTop,pressed=false;
 function hide(){
  clearTimeout(timer);
  group.classList.remove('shown');
  last=area.scrollTop;
 }
 function delay(){
  clearTimeout(timer);
  timer=setTimeout(()=>{if(!pressed&&!group.querySelector(':focus-visible'))hide();},1700);
 }
 function arrow(end){
  const button=document.createElement('button');
  button.type='button';button.title=end?'Jump to end':'Jump to start';
  button.setAttribute('aria-label',button.title);
  button.innerHTML='<svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 20V4m-7 7 7-7 7 7"/></svg>';
  button.onclick=async()=>{
   try{
    if(button.disabled||!canShow()||!await beforeJump(end))return;
    const top=end?area.scrollHeight-area.clientHeight:0;
    // Avoid loading every intermediate preview in a long document.
    area.scrollTo({top,behavior:Math.abs(area.scrollTop-top)>3*area.clientHeight?'instant':'smooth'});
    show();
   }catch(error){report(error);}
  };
  group.append(button);return button;
 }
 const up=arrow(false),down=arrow(true);
 function show(){
  last=area.scrollTop;
  if(!canShow())return hide();
  up.disabled=last<=1&&!otherPages(false);
  down.disabled=last>=area.scrollHeight-area.clientHeight-1&&!otherPages(true);
  if(up.disabled&&down.disabled)return hide();
  group.classList.add('shown');delay();
 }
 area.addEventListener('scroll',()=>{if(last!==area.scrollTop)show();},{passive:true});
 // A fling can suppress the browser's compatibility click. Handle a
 // stationary touch explicitly and leave mouse and keyboard clicks native.
 let tap=null;
 group.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0){tap=null;return;}
  pressed=true;
  const button=e.target.closest('button');
  button.setPointerCapture(e.pointerId);
  tap=e.pointerType==='touch'?{button,x:e.clientX,y:e.clientY}:null;
 });
 group.addEventListener('touchend',e=>{
  const t=e.changedTouches[0];
  if(tap&&!e.touches.length&&Math.hypot(t.clientX-tap.x,t.clientY-tap.y)<10){
   e.preventDefault();tap.button.click();
  }
  tap=null;
 },{passive:false});
 group.addEventListener('pointercancel',()=>{tap=null;});
 group.addEventListener('lostpointercapture',()=>{pressed=false;delay();});
 group.addEventListener('focusout',delay);
 return {group,hide};
}
