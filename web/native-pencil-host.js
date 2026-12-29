// Main-frame-only adapter for actual UIKit coalesced Pencil input. It never
// generates sample data: input originates in the native capture recognizer.
// Shared web/Android code sees no host object and retains its PointerEvents.
(() => {
  if (window.top !== window || !window.webkit?.messageHandlers?.learnPencil?.postMessage) return;
  const canonical=location.protocol==="capacitor:"&&location.hostname==="localhost"&&!location.port&&(location.pathname===""||location.pathname==="/"||location.pathname==="/index.html");
  if(!canonical)return;
  const session=globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+"-"+Math.random().toString(36).slice(2);
  const entries=new Map(), byId=new Map(), observed=new Map();
  let generation=0, serial=0, pending=false, previous="";
  const safeKey=x=>String(x??"").slice(0,240);
  const finite=x=>Number.isFinite(x);
  const intersect=(a,b)=>({left:Math.max(a.left,b.left),top:Math.max(a.top,b.top),right:Math.min(a.right,b.right),bottom:Math.min(a.bottom,b.bottom)});
  const rect=r=>({left:r.left,top:r.top,right:r.right,bottom:r.bottom});
  const clipFor=(canvas,scope)=>{
    let r=rect(canvas.getBoundingClientRect());
    for(let el=canvas.parentElement;el&&el!==scope.document.body&&el!==scope.document.documentElement;el=el.parentElement){
      const style=scope.getComputedStyle(el);
      if(/hidden|auto|scroll|clip/.test(style.overflowX+" "+style.overflowY))
        r=intersect(r,rect(el.getBoundingClientRect()));
    }
    return intersect(r,{left:0,top:0,right:scope.innerWidth,bottom:scope.innerHeight});
  };
  const ownerFor=canvas=>{
    const w=canvas?.ownerDocument?.defaultView;
    try{
      if(w===window)return w;
      
    }catch{}
    return null;
  };
  function geometry(entry){
    const {canvas,scope}=entry;
    if(!canvas.isConnected||ownerFor(canvas)!==scope||!entry.active()||canvas.hidden)return null;
    const key=safeKey(entry.key());if(!key)return null;
    let r=rect(canvas.getBoundingClientRect()),clip=clipFor(canvas,scope);
    if(scope!==window){
      const frame=scope.frameElement;
      if(!frame?.isConnected||!scope.innerWidth||!scope.innerHeight)return null;
      const fr=frame.getBoundingClientRect(),sx=fr.width/scope.innerWidth,sy=fr.height/scope.innerHeight;
      const translate=a=>({left:fr.left+a.left*sx,top:fr.top+a.top*sy,right:fr.left+a.right*sx,bottom:fr.top+a.bottom*sy});
      r=translate(r);clip=intersect(translate(clip),clipFor(frame,window));
    }
    const numbers=[r.left,r.top,r.right,r.bottom,clip.left,clip.top,clip.right,clip.bottom];
    if(!numbers.every(finite)||r.right-r.left<2||r.bottom-r.top<2||clip.right<=clip.left||clip.bottom<=clip.top)return null;
    return {key,left:r.left,top:r.top,width:r.right-r.left,height:r.bottom-r.top,
      clipLeft:clip.left,clipTop:clip.top,clipWidth:clip.right-clip.left,clipHeight:clip.bottom-clip.top};
  }
  function stop(entry){
    const active=entry.pointer;
    if(!active)return;
    entry.pointer=null;
    try{entry.callback({...active,phase:"cancel",samples:[]});}catch{}
  }
  function schedule(){if(!pending){pending=true;requestAnimationFrame(update);}}
  function update(){
    pending=false;
    const regions=[],sent=[];
    for(const e of entries.values()){
      const g=geometry(e);
      const signature=JSON.stringify(g);
      if(signature!==e.signature){stop(e);e.signature=signature;e.epoch++;e.ack=0;}
      if(!g)continue;
      const {key,...bounds}=g;
      regions.push({id:e.id,epoch:e.epoch,...bounds});sent.push([e,e.epoch]);
    }
    const shape=JSON.stringify([innerWidth,innerHeight,regions]);
    if(shape===previous)return;
    previous=shape;
    const sequence=++generation;
    window.webkit.messageHandlers.learnPencil.postMessage({kind:"regions",session,generation:sequence,width:innerWidth,height:innerHeight,regions})
      .then(reply=>{
        if(reply?.ok!==true||reply.generation!==sequence||generation!==sequence)return;
        for(const [e,epoch] of sent)if(e.epoch===epoch)e.ack=epoch;
      }).catch(()=>{if(generation===sequence){for(const e of entries.values())e.ack=0;previous="";}});
  }
  function observe(scope){
    if(observed.has(scope))return;
    const listener=()=>schedule();
    scope.addEventListener("resize",listener,{passive:true});
    scope.addEventListener("scroll",listener,{capture:true,passive:true});
    scope.visualViewport?.addEventListener("resize",listener,{passive:true});
    scope.visualViewport?.addEventListener("scroll",listener,{passive:true});
    observed.set(scope,listener);
  }
  function register(canvas,callback,{active=()=>true,key=()=>"",action=null}={}){
    const scope=ownerFor(canvas);
    if(!scope||canvas?.tagName!=="CANVAS"||typeof callback!=="function")return ()=>{};
    entries.get(canvas)?.dispose();
    const id="pencil-"+session+"-"+(++serial),e={canvas,callback,active,key,action,scope,id,epoch:1,ack:0,signature:"",pointer:null};
    const observer=new scope.ResizeObserver(schedule);
    observer.observe(canvas);
    const frameObserver=scope!==window&&scope.frameElement?new ResizeObserver(schedule):null;
    if(frameObserver)frameObserver.observe(scope.frameElement);
    e.dispose=()=>{stop(e);observer.disconnect();frameObserver?.disconnect();entries.delete(canvas);byId.delete(id);if(scope!==window&&![...entries.values()].some(x=>x.scope===scope)){const listener=observed.get(scope);scope.removeEventListener('resize',listener);scope.removeEventListener('scroll',listener,true);scope.visualViewport?.removeEventListener('resize',listener);scope.visualViewport?.removeEventListener('scroll',listener);observed.delete(scope);}schedule();};
    entries.set(canvas,e);byId.set(id,e);observe(scope);observe(window);schedule();
    return e.dispose;
  }
  function receive(batch){
    if(batch?.session!==session)return false;
    const e=byId.get(batch?.regionId);
    if(batch?.phase==="action"){
      if(!e||e.pointer||typeof e.action!=="function"||batch.epoch!==e.epoch||e.ack!==e.epoch||JSON.stringify(geometry(e))!==e.signature||!["switchEraser","switchPrevious","showColorPalette","showInkAttributes","showContextualPalette"].includes(batch.action))return false;
      try{return e.action(batch.action)!==false;}catch{return false;}
    }
    if(!e||!Number.isSafeInteger(batch.epoch)||!Number.isSafeInteger(batch.pointerId)||batch.pointerId>=0||
       !["begin","move","end","cancel"].includes(batch.phase)||!Array.isArray(batch.samples)||batch.samples.length>256)return false;
    if(batch.phase==="begin"){
      if(e.epoch!==batch.epoch||e.ack!==batch.epoch||JSON.stringify(geometry(e))!==e.signature||e.pointer)return false;
      e.pointer={regionId:e.id,epoch:e.epoch,pointerId:batch.pointerId};
    }else if(!e.pointer||e.pointer.epoch!==batch.epoch||e.pointer.pointerId!==batch.pointerId)return false;
    const samples=batch.samples.filter(s=>s&&[s.x,s.y,s.pressure,s.time,s.altitude,s.azimuth].every(finite)&&s.x>=0&&s.x<=1&&s.y>=0&&s.y<=1&&s.pressure>=0&&s.pressure<=1&&s.time>=0);
    if(samples.length!==batch.samples.length){stop(e);return false;}
    const predicted=(Array.isArray(batch.predicted)?batch.predicted.slice(0,16):[]).filter(s=>s&&[s.x,s.y,s.pressure,s.time].every(finite)&&s.x>=0&&s.x<=1&&s.y>=0&&s.y<=1&&s.pressure>=0&&s.pressure<=1);
    try{e.callback({...batch,samples,predicted});}catch{stop(e);return false;}
    if(batch.phase==="end"||batch.phase==="cancel")e.pointer=null;
    return true;
  }
  const host={
    register,receive,refresh:()=>schedule(),
    isCaptureEnabled:canvas=>{
      const e=entries.get(canvas);
      return !!e&&e.ack===e.epoch&&JSON.stringify(geometry(e))===e.signature;
    }
  };
  Object.defineProperty(window,"learnPencilHost",{value:Object.freeze(host),writable:false,configurable:false});
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")for(const e of entries.values())stop(e);previous="";schedule();});
  window.addEventListener("pagehide",()=>{for(const e of entries.values())e.dispose();},{once:true});
})();
