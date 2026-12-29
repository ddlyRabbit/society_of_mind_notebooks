// Optional native Apple Pencil bridge: no alternate ink storage or renderer.
// The trusted host owns region geometry/epochs and acknowledges native capture.
function trustedHost(){
 try{if(window.learnPencilHost)return window.learnPencilHost;if(window.parent!==window&&window.parent.location.origin===window.location.origin)return window.parent.learnPencilHost;}catch{}
 return null;
}
const finite=n=>typeof n==='number'&&Number.isFinite(n);
export function installPencilAdapter(canvas,{key,active,begin,move,finish,cancel,action,host=trustedHost(),report=()=>{}}={}){
 let gesture=null,disposed=false;
 const validSample=p=>p&&[p.x,p.y,p.pressure,p.time].every(finite)&&[p.x,p.y,p.pressure].every(v=>v>=0&&v<=1);
 function event(sample,g,type='pointermove',batch=[sample],ahead=[]){
  const rect=canvas.getBoundingClientRect();
  const toEvent=p=>({clientX:rect.left+p.x*rect.width,clientY:rect.top+p.y*rect.height,pressure:p.pressure,pointerType:'pen',pointerId:g.id,button:0,type,nativePencil:true,...(finite(p.altitude)?{altitudeAngle:p.altitude}:{}),...(finite(p.azimuth)?{azimuthAngle:p.azimuth}:{}),preventDefault(){}});
  return {...toEvent(sample),getCoalescedEvents:()=>batch.map(toEvent),getPredictedEvents:()=>ahead.map(toEvent)};
 }
 function abort(){if(gesture){const g=gesture;gesture=null;cancel?.(g.id);}}
 const captureEnabled=()=>{try{return !disposed&&active()&&host?.isCaptureEnabled?.(canvas)===true;}catch{return false;}};
 function receive(message){
  if(disposed||!message)return;
  let {phase,regionId,epoch,pointerId,samples}=message;
  if(phase==='cancel'){if(gesture&&gesture.regionId===regionId&&gesture.epoch===epoch&&gesture.pointerId===pointerId)abort();return;}
  if(phase==='move'&&Array.isArray(samples)&&samples.length===0)return;
  if(phase==='end'&&Array.isArray(samples)&&samples.length===0&&gesture?.regionId===regionId&&gesture.epoch===epoch&&gesture.pointerId===pointerId)samples=[gesture.lastSample];
  if(!captureEnabled()||!Number.isSafeInteger(pointerId)||Math.abs(pointerId)>=Number.MAX_SAFE_INTEGER||!Array.isArray(samples)||!samples.length||samples.length>512||!samples.every(validSample)||samples.some((p,i)=>i&&p.time<samples[i-1].time)){abort();return;}
  const current=key();
  if(phase==='begin'){
   abort();if(!current)return;
   const g={regionId,epoch,pointerId,id:pointerId<0?pointerId:-pointerId-1,key:current,lastTime:samples.at(-1).time,lastSample:samples.at(-1)};gesture=g;
   begin(event(samples[0],g,'pointerdown'));
   if(samples.length>1)move(event(samples.at(-1),g,'pointermove',samples.slice(1)));
   return;
  }
  const g=gesture;
  if(!g||g.regionId!==regionId||g.epoch!==epoch||g.pointerId!==pointerId)return;
  if(g.key!==current){abort();return;}
  if(samples[0].time<g.lastTime)return;g.lastTime=samples.at(-1).time;g.lastSample=samples.at(-1);
  // Where the pen is about to be. Drawn until the next sample arrives, never kept.
  if(phase==='move'){move(event(samples.at(-1),g,'pointermove',samples,(Array.isArray(message.predicted)?message.predicted:[]).filter(validSample).slice(0,16)));return;}
  if(phase==='end'){
   gesture=null;
   if(samples.length>1)move(event(samples.at(-2),g,'pointermove',samples.slice(0,-1)));
   Promise.resolve(finish(event(samples.at(-1),g,'pointerup'))).catch(report);return;
  }
  abort();
 }
 let dispose;
 try{dispose=host?.register?.(canvas,receive,{active,key,action:value=>{if(!gesture&&captureEnabled()&&['switchEraser','switchPrevious','showColorPalette','showInkAttributes','showContextualPalette'].includes(value))action?.(value);}});}catch{dispose=null;}
 return {
  suppressDOM(event){return event?.pointerType==='pen'&&!event.nativePencil&&captureEnabled();},
  cancel:abort,
  refresh(){if(gesture&&(!active()||gesture.key!==key()))abort();try{host?.refresh?.(canvas);}catch{}},
  dispose(){abort();disposed=true;try{dispose?.();}catch{}}
 };
}
