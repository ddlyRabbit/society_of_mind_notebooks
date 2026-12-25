// Standalone native Android optional system overlay only. Never ask automatically.
function nativeOverlay(){
 const cap=globalThis.Capacitor;
 if(cap?.isNativePlatform?.()!==true||cap.getPlatform?.()!=='android')return null;
 const bridge=cap.Plugins?.MeetingNative;
 return typeof bridge?.overlayStatus==='function'&&typeof bridge?.setOverlayEnabled==='function'&&typeof bridge?.openOverlaySettings==='function'?bridge:null;
}
export async function recordingOverlayStatus(){
 const b=nativeOverlay();if(!b)return null;
 try{const status=await b.overlayStatus();return status?.available===true?{available:true,permissionGranted:status.permissionGranted===true,enabled:status.enabled===true&&status.permissionGranted===true}:null;}catch{return null;}
}
export async function setRecordingOverlay(enabled,{confirmed=false}={}){
 const b=nativeOverlay();if(!b||typeof enabled!=='boolean'||(enabled&&!confirmed))throw Error('Optional floating recording control needs your choice');
 const status=await recordingOverlayStatus();if(!status)throw Error('Floating control unavailable');
 if(enabled&&!status.permissionGranted){await b.openOverlaySettings({confirmed:true});return false;}
 await b.setOverlayEnabled({enabled,confirmed:enabled});return true;
}
// Call only in an authorized standalone Recording section, not embedded Learn.
export function mountRecordingOverlay(root,{signal,canWrite=()=>true,report=()=>{}}={}){
 if(!nativeOverlay()||signal?.aborted)return ()=>{};
 let disposed=false,generation=0;
 const refresh=async()=>{const version=++generation,status=await recordingOverlayStatus();if(disposed||signal?.aborted||version!==generation)return;
  root.replaceChildren();if(!status||!canWrite())return;
  const details=document.createElement('details');const head=document.createElement('summary');head.textContent='Floating recording control (optional)';details.append(head);
  const p=document.createElement('p');p.className='muted';p.textContent='While recording, display a small movable timer and Pause/Resume/Stop buttons over other apps. Android requires special permission. No notebook title or transcript is shown. The recording notification works without this.';details.append(p);
  const button=document.createElement('button');button.type='button';button.textContent=status.enabled?'Disable floating control':status.permissionGranted?'Enable floating control':'Open Android permission settings';
  button.onclick=async()=>{if(disposed||!canWrite()||signal?.aborted)return;button.disabled=true;try{await setRecordingOverlay(!status.enabled,{confirmed:true});}catch(e){report(e);}finally{void refresh();}};details.append(button);
  if(status.permissionGranted&&!status.enabled){const note=document.createElement('p');note.className='muted';note.textContent='Permission granted. Enable explicitly to use it.';details.append(note);}
  details.open=root.dataset.overlayOpen==='true';details.ontoggle=()=>{root.dataset.overlayOpen=String(details.open);};root.append(details);
 };
 const focus=()=>{void refresh()};window.addEventListener('focus',focus);document.addEventListener('visibilitychange',focus);void refresh();
 return ()=>{disposed=true;++generation;window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',focus);root.replaceChildren();};
}
