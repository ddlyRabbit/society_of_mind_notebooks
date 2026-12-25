/* Standalone presentation preference only: no document, account or Drive data. */
const KEY='som-library-drawer-layout-v1';
const DEFAULT=300,MIN=240,MAX=540,EDITOR_MIN=360;
export function installLibraryDrawer({embedded,library,toggle,close,back}){
  // The Learn host owns its optional split pane; retain the embedded editor's
  // original library behavior and do not create another resizable divider.
  if(embedded){toggle.onclick=()=>library.classList.toggle('open');close.onclick=()=>library.classList.remove('open');back.onclick=()=>library.classList.add('open');return;}
  const shell=library.parentElement,body=document.body,wide=matchMedia('(min-width:721px)');
  let preference={width:DEFAULT,hidden:false};
  try{const saved=JSON.parse(localStorage.getItem(KEY)||'null');if(saved&&Number.isFinite(saved.width))preference.width=Math.max(MIN,Math.min(MAX,Math.round(saved.width)));if(typeof saved?.hidden==='boolean')preference.hidden=saved.hidden;}catch{}
  let overlayClosed=false,active=null;
  const persist=()=>{try{localStorage.setItem(KEY,JSON.stringify(preference));}catch{}};
  const maximum=()=>Math.max(MIN,Math.min(MAX,Math.floor(shell.clientWidth-EDITOR_MIN)));
  const clamp=value=>Math.max(MIN,Math.min(maximum(),Math.round(value)));
  const grip=document.createElement('div');grip.id='libraryResize';grip.className='library-resize';grip.tabIndex=0;grip.setAttribute('role','separator');grip.setAttribute('aria-label','Resize library');grip.setAttribute('aria-orientation','vertical');grip.setAttribute('aria-controls',library.id);grip.title='Drag to resize library; use arrow keys or Home/End';
  shell.insertBefore(grip,library.nextSibling);
  body.classList.add('standalone-library-drawer');toggle.setAttribute('aria-controls',library.id);
  const visible=()=>wide.matches?!preference.hidden:library.classList.contains('open')||(!overlayClosed&&body.classList.contains('library-empty'));
  function reconcile(){
    const width=clamp(active?.width??preference.width),shown=visible();
    shell.style.setProperty('--library-drawer-width',`${width}px`);
    shell.style.setProperty('--library-overlay-top',`${Math.max(0,Math.round(shell.getBoundingClientRect().top))}px`);
    body.classList.toggle('library-drawer-hidden',wide.matches&&preference.hidden);
    body.classList.toggle('library-overlay-closed',!wide.matches&&overlayClosed);
    toggle.setAttribute('aria-expanded',String(shown));toggle.setAttribute('aria-label',shown?'Hide library':'Open library');toggle.title=shown?'Hide library':'Open library';
    grip.hidden=!wide.matches||!shown;grip.setAttribute('aria-valuemin',String(MIN));grip.setAttribute('aria-valuemax',String(maximum()));grip.setAttribute('aria-valuenow',String(width));grip.setAttribute('aria-valuetext',`${width} pixels`);
  }
  function setVisible(show){
    if(wide.matches){preference.hidden=!show;persist();}
    else{overlayClosed=!show;library.classList.toggle('open',show);}
    reconcile();
  }
  toggle.onclick=()=>setVisible(!visible());
  close.onclick=()=>{setVisible(false);toggle.focus();};
  back.onclick=()=>setVisible(true);
  function endDrag(commit){if(!active)return;const previous=active;active=null;body.classList.remove('library-resizing');if(commit){preference.width=previous.width;persist();}reconcile();}
  grip.addEventListener('pointerdown',event=>{if(!wide.matches||!visible()||active||event.button!==0)return;event.preventDefault();active={pointer:event.pointerId,x:event.clientX,width:clamp(preference.width),start:clamp(preference.width)};grip.setPointerCapture(event.pointerId);body.classList.add('library-resizing');});
  grip.addEventListener('pointermove',event=>{if(active?.pointer!==event.pointerId)return;active.width=clamp(active.start+event.clientX-active.x);reconcile();});
  grip.addEventListener('pointerup',event=>{if(active?.pointer===event.pointerId)endDrag(true);});
  grip.addEventListener('pointercancel',event=>{if(active?.pointer===event.pointerId)endDrag(false);});
  grip.addEventListener('lostpointercapture',event=>{if(active?.pointer===event.pointerId)endDrag(false);});
  grip.addEventListener('keydown',event=>{if(!wide.matches||!visible()||active)return;let width=clamp(preference.width),step=event.shiftKey?50:16;switch(event.key){case'ArrowLeft':width-=step;break;case'ArrowRight':width+=step;break;case'Home':width=MIN;break;case'End':width=maximum();break;default:return;}event.preventDefault();preference.width=clamp(width);persist();reconcile();});
  wide.addEventListener('change',()=>{endDrag(false);reconcile();});
  window.addEventListener('resize',reconcile,{passive:true});
  const layoutObserver=new ResizeObserver(reconcile);for(const node of [shell,document.querySelector('.top'),document.querySelector('#notebooksHomeNav')])if(node)layoutObserver.observe(node);
  // Existing app opens the library for reliability actions, removes overlay
  // on successful document selection, and marks the empty library on startup.
  new MutationObserver(reconcile).observe(library,{attributes:true,attributeFilter:['class']});
  new MutationObserver((records)=>{if(records.some(r=>(r.oldValue||'').split(/\s+/).includes('library-empty')!==body.classList.contains('library-empty')))reconcile();}).observe(body,{attributes:true,attributeOldValue:true,attributeFilter:['class']});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!wide.matches&&visible()&&library.contains(document.activeElement)&&!document.querySelector('dialog[open]')){event.preventDefault();setVisible(false);toggle.focus();}});
  reconcile();
}
