// Take a photo for the notebook. Phones hand over to their own camera app (see
// ObjectEditor.pickImage); computers show the camera in a small panel.
export function openCamera({onPhoto,report}){
 if(document.querySelector('.camera-panel'))return;
 const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;},panel=make('div','camera-panel'),video=make('video'),note=make('p','muted','Starting the camera…'),row=make('div','camera-actions'),take=make('button','primary','Take photo'),swap=make('button','','Switch camera'),cancel=make('button','','Close');
 panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Camera');video.muted=true;video.playsInline=true;for(const b of [take,swap,cancel])b.type='button';take.disabled=true;swap.hidden=true;row.append(take,swap,cancel);panel.append(video,note,row);document.body.append(panel);
 let stream=null,closed=false,cameras=[],at=0;
 const stop=()=>{stream?.getTracks().forEach(t=>t.stop());stream=null;},close=()=>{closed=true;stop();panel.remove();document.removeEventListener('keydown',key,true);window.removeEventListener('pagehide',close);},key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}};
 async function start(deviceId){
  stop();take.disabled=true;
  try{
   if(!navigator.mediaDevices?.getUserMedia)throw Object.assign(Error(),{name:'NotFoundError'});
   const next=await navigator.mediaDevices.getUserMedia({audio:false,video:{width:{ideal:1920},height:{ideal:1080},...(deviceId?{deviceId:{exact:deviceId}}:{facingMode:'environment'})}});
   if(closed){next.getTracks().forEach(t=>t.stop());return;}stream=next;video.srcObject=stream;await video.play();note.hidden=true;take.disabled=false;take.focus();
   cameras=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput');at=Math.max(0,cameras.findIndex(d=>d.deviceId===stream?.getVideoTracks()[0]?.getSettings().deviceId));swap.hidden=cameras.length<2;
  }catch(e){if(closed)return;note.hidden=false;note.textContent=e?.name==='NotAllowedError'?'Camera access was not allowed.':e?.name==='NotFoundError'||e?.name==='OverconstrainedError'?'No camera was found.':'The camera could not be started. Another app may be using it.';}
 }
 take.onclick=async()=>{
  if(!video.videoWidth)return;take.disabled=true;const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;canvas.getContext('2d').drawImage(video,0,0);
  try{const blob=await new Promise((ok,no)=>canvas.toBlob(b=>b?ok(b):no(Error('Could not take the photo')),'image/jpeg',.92));close();await onPhoto(new File([blob],'Photo.jpg',{type:'image/jpeg'}));}catch(e){close();report(e);}
 };
 swap.onclick=()=>void start(cameras[(at+1)%cameras.length]?.deviceId);cancel.onclick=close;document.addEventListener('keydown',key,true);window.addEventListener('pagehide',close);void start();
}
