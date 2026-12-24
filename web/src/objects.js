import {projectPageCleanup} from './page-cleanup.js';
import {sha256} from './library.js';
import {ObjectHistory} from './object-history.js';
import {MAX_AUDIO_BYTES,MAX_AUDIO_MS,finalizeRecording,recorderOptions} from './audio.js';
import {ensureHandwritingFont} from './handwriting.js';
import {MAX_IMAGE_BYTES,MAX_IMAGE_INPUT_BYTES,imageInfo,validateAsset,objectGeometry} from './object-model.js';
const FAMILY={sans:'system-ui, sans-serif',serif:'Georgia, serif',mono:'ui-monospace, monospace',handwriting:'Caveat, cursive'};
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const cleanName=s=>String(s||'Screenshot').trim().slice(0,180)||'Image';
const html=(tag,attrs={},text)=>{const node=document.createElement(tag);for(const [k,v] of Object.entries(attrs)){if(k==='class')node.className=v;else node.setAttribute(k,v);}if(text!==undefined)node.textContent=text;return node;};
const readFile=async f=>new Uint8Array(await f.arrayBuffer());
function blobFromCanvas(canvas,mime,quality){return new Promise((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(Error('Could not prepare image')),mime,quality));}
async function decodeImage(bytes,mime){
 const blob=new Blob([bytes],{type:mime});
 if(typeof createImageBitmap==='function'){try{return await createImageBitmap(blob,{imageOrientation:'from-image'});}catch{}}
 const url=URL.createObjectURL(blob);
 try{return await new Promise((ok,fail)=>{const image=new Image();image.onload=()=>ok(image);image.onerror=()=>fail(Error('Invalid image data'));image.src=url;});}finally{URL.revokeObjectURL(url);}
}
export async function prepareImage(file){
 if(!file||file.size>MAX_IMAGE_INPUT_BYTES)throw Error('Image exceeds the 32 MiB import limit');
 const input=await readFile(file),info=imageInfo(input);
 let img=await decodeImage(input,info.mime);
 try{
  const originalW=img.width,originalH=img.height;
  if(!originalW||!originalH||originalW*originalH>24_000_000)throw Error('Image dimensions exceed the safe limit');
  // Decode then encode a bounded raster; strips EXIF (including location) and
  // prevents imported scripts, embedded HTML or network URLs.
  let scale=Math.min(1,2400/Math.max(originalW,originalH)),blob,canvas=document.createElement('canvas');
  for(let i=0;i<7;i++){
   canvas.width=Math.max(1,Math.round(originalW*scale));canvas.height=Math.max(1,Math.round(originalH*scale));
   const c=canvas.getContext('2d');if(info.mime==='image/jpeg'){c.fillStyle='white';c.fillRect(0,0,canvas.width,canvas.height);}
   c.drawImage(img,0,0,canvas.width,canvas.height);blob=await blobFromCanvas(canvas,info.mime,.89);
   if(blob.size<=MAX_IMAGE_BYTES)break;scale*=.78;
  }
  if(!blob||blob.size>MAX_IMAGE_BYTES)throw Error('Image could not be compressed within the safe size limit');
  const bytes=await readFile(blob),actual=imageInfo(bytes),assetHash=await sha256(bytes);
  return {bytes,assetHash,assetSize:bytes.length,mime:actual.mime,pixelWidth:actual.width,pixelHeight:actual.height,name:cleanName(file.name)};
 }finally{img.close?.();}
}
export function createTextObject(text='',opts={}){
 return {kind:'text',x:.09,y:.09,w:.78,h:.25,text:String(text),color:'#252342',fontSize:.028,fontFamily:'sans',bold:false,italic:false,align:'left',...opts};
}
export function createImageObject(image,pageAspect=595.28/841.89,opts={}){
 const aspect=image.pixelWidth/image.pixelHeight/pageAspect;
 let w=.75,h=w/aspect;if(h>.64){h=.64;w=h*aspect;}
 return {kind:'image',x:(1-w)/2,y:.1,w:Math.max(.01,w),h:Math.max(.01,h),assetHash:image.assetHash,assetSize:image.assetSize,mime:image.mime,pixelWidth:image.pixelWidth,pixelHeight:image.pixelHeight,name:image.name,...opts};
}
export function updateObjectGeometry(object,dx,dy,mode='move'){
 if(mode==='resize'){let w=clamp(object.w+dx,.01,1-object.x),h=clamp(object.h+dy,.01,1-object.y);
  if(object.kind==='image'){const ratio=object.w/object.h;if(Math.abs(dx)>=Math.abs(dy*ratio))h=w/ratio;else w=h*ratio;const scale=Math.min(1,(1-object.x)/w,(1-object.y)/h);w*=scale;h*=scale;if(w<.01||h<.01)return objectGeometry(object);}
  return objectGeometry({x:object.x,y:object.y,w,h});
 }
 return objectGeometry({x:clamp(object.x+dx,0,1-object.w),y:clamp(object.y+dy,0,1-object.h),w:object.w,h:object.h});
}
const durationText=ms=>{const seconds=Math.max(0,Math.floor(ms/1000));return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');};
export function createAudioObject(audio){return {kind:'audio',x:.09,y:.82,w:.62,h:.09,name:'Voice note',assetHash:audio.assetHash,assetSize:audio.bytes.length,mime:audio.mime,durationMs:audio.durationMs};}
/** First fit, top to bottom. Candidate rows are formed by existing object bottoms,
 * then horizontal intervals are swept in O(n²), with notebook margins and gap. */
export function findPlacement(objects,w,h,{margin=.055,gap=.027}={}){
 if(!Number.isFinite(w)||!Number.isFinite(h)||w<.01||h<.01||w>1-margin*2||h>1-margin*2)return null;
 const rows=[margin,...objects.map(o=>o.y+o.h+gap)].filter(y=>y>=margin&&y+h<=1-margin+1e-9).sort((a,b)=>a-b);
 for(const y of rows){
  const blockers=objects.filter(o=>y<o.y+o.h+gap-1e-8&&y+h>o.y-gap+1e-8).map(o=>[o.x-gap,o.x+o.w+gap]).sort((a,b)=>a[0]-b[0]);let x=margin;
  for(const [left,right] of blockers){if(x+w<=left+1e-9)break;if(x<right)x=right;}
  if(x+w<=1-margin+1e-9)return {x:Math.max(0,x),y,w,h};
 }
 return null;
}
function placeObject(doc,page,object){
 const objects=(doc.objects||[]).filter(o=>o.pageId===page.id);let geom=findPlacement(objects,object.w,object.h),shrank=false;
 if(!geom&&object.kind==='image'){let w=object.w,h=object.h;for(let i=0;i<5&&!geom;i++){w*=.84;h*=.84;if(w<.12||h<.065)break;geom=findPlacement(objects,w,h);if(geom)shrank=true;}}
 if(!geom)throw Error('No room on this page. Move an existing item or select a different page, then try again.');
 return {value:{...object,...geom},shrank};
}
export function objectAt(objects,x,y){return [...objects].reverse().find(o=>x>=o.x&&x<=o.x+o.w&&y>=o.y&&y<=o.y+o.h)||null;}
function font(ctx,o,size){ctx.font=(o.italic?'italic ':'')+(o.bold?'700 ':'400 ')+size+'px '+FAMILY[o.fontFamily];}
export function wrapText(ctx,text,width){
 const lines=[];
 for(const para of String(text).split('\n')){
  if(!para){lines.push('');continue;}let line='';
  for(const token of para.match(/\s+|\S+/gu)||[]){
   if(ctx.measureText(line+token).width<=width){line+=token;continue;}
   if(line.trim()){lines.push(line.trimEnd());line='';}else line='';
   if(/^\s+$/.test(token))continue;
   if(ctx.measureText(token).width<=width){line=token;continue;}
   for(const char of token){if(line&&ctx.measureText(line+char).width>width){lines.push(line);line='';}line+=char;}
  }
  lines.push(line.trimEnd());
 }
 return lines;
}
export function textLayout(ctx,object,width,height){
 const size=Math.max(1,object.fontSize*Math.min(width,height)),pad=Math.max(2,size*.22),lineHeight=size*1.35;
 font(ctx,object,size);
 const lines=wrapText(ctx,object.text,Math.max(size*.25,object.w*width-pad*2));
 return {size,pad,lineHeight,lines,requiredHeight:(lines.length*lineHeight+pad*2)/height};
}
function renderObject(ctx,o,w,h,image,placeholder=true,projection=null){
 const x=o.x*w,y=o.y*h,bw=o.w*w,bh=o.h*h;ctx.save();ctx.beginPath();ctx.rect(x,y,bw,bh);ctx.clip();
 if(o.cleanup&&projection&&!projection.fallback.has(o.id)){
  for(const line of projection.lines.get(o.id)||[]){let size=Math.max(1,line.h*h*.78);ctx.fillStyle=o.color;ctx.textBaseline='middle';ctx.textAlign='left';ctx.font='400 '+size+'px Caveat, cursive';const measured=ctx.measureText(line.text).width;if(measured>line.w*w&&measured>0){size*=line.w*w/measured;ctx.font='400 '+Math.max(1,size)+'px Caveat, cursive';}ctx.fillText(line.text,line.x*w,line.y*h+line.h*h*.5);}
 }
 else if(o.kind==='image'){if(image)ctx.drawImage(image,x,y,bw,bh);else if(placeholder){ctx.fillStyle='#efedf4';ctx.fillRect(x,y,bw,bh);ctx.fillStyle='#555467';ctx.font=Math.max(10,w*.025)+'px system-ui';ctx.fillText('Image unavailable offline',x+6,y+20,bw-12);}}
 else if(o.kind==='audio'){
  ctx.fillStyle='#eeebf8';ctx.fillRect(x,y,bw,bh);ctx.fillStyle='#54478b';ctx.font='600 '+Math.max(9,Math.min(w*.026,bh*.32))+'px system-ui';ctx.textBaseline='middle';
  ctx.fillText('▶ Voice note · '+durationText(o.durationMs),x+bw*.06,y+bh*.5,bw*.88);
 }
 else{
  const {size,pad,lineHeight,lines}=textLayout(ctx,o,w,h);ctx.fillStyle=o.color;ctx.textBaseline='top';ctx.textAlign=o.align;
  const tx=o.align==='center'?x+bw/2:o.align==='right'?x+bw-pad:x+pad;
  for(let i=0;i<lines.length;i++){const yy=y+pad+i*lineHeight;if(yy+size>y+bh+1)break;ctx.fillText(lines[i],tx,yy);}
 }
 ctx.restore();
}
async function imageFor(doc,o,readAsset){
 if(!readAsset)throw Error('Image source unavailable');
 const bytes=validateAsset(await readAsset(doc,o),o);
 if(await sha256(bytes)!==o.assetHash)throw Error('Image hash mismatch');
 return decodeImage(bytes,o.mime);
}
export async function drawObjects(ctx,doc,pageId,w,h,readAsset,{strict=false,projection=null}={}){
 if((doc.objects||[]).some(o=>o.pageId===pageId&&o.fontFamily==='handwriting'))await ensureHandwritingFont();
 for(const o of (doc.objects||[]).filter(o=>o.pageId===pageId)){
  let image;try{if(o.kind==='image')image=await imageFor(doc,o,readAsset);}
  catch(error){if(strict)throw error;}
  try{renderObject(ctx,o,w,h,image,!strict,projection);}finally{image?.close?.();}
 }
}
function addLabel(parent,title,control){const label=html('label',{class:'field'});label.append(html('span',{},title),control);parent.append(label);return control;}
function options(values,value){const select=html('select');for(const [v,label] of values){const option=html('option',{value:v},label);select.append(option);}select.value=String(value);return select;}
function formButton(title,fn,css=''){const b=html('button',{type:'button',class:css},title);b.addEventListener('click',fn);return b;}
export class ObjectEditor {
 constructor({library,canvas,getDoc,getPage,readAsset,onChange,report=console.error,toast=()=>{}}){
  Object.assign(this,{library,canvas,getDoc,getPage,readAsset,onChange,report,toast});this.history=new ObjectHistory(library);this.version=0;this.objects=[];this.images=new Map();this.selected=null;this.drag=null;this.docId=null;this.pageId=null;
  this.frame=canvas.parentElement;
  this.outline=html('div',{class:'object-selection',hidden:'', 'aria-hidden':'true'});this.outline.append(html('span',{class:'object-handle'}));this.frame.append(this.outline);
  this.bar=html('div',{class:'object-controls',hidden:''});
  this.editButton=formButton('Edit',()=>this.editSelected().catch(report));this.playButton=formButton('Play',()=>this.playSelectedAudio().catch(report));this.bar.append(this.editButton,this.playButton,formButton('Delete',()=>this.deleteSelected().catch(report),'danger'));this.frame.append(this.bar);
  this.file=html('input',{type:'file',accept:'image/png,image/jpeg,.png,.jpg,.jpeg',hidden:''});document.body.append(this.file);
  this.file.onchange=()=>{const f=this.file.files[0];this.file.value='';if(f)this.insertImage(f).catch(report);};
  this.dialog=html('dialog',{class:'object-dialog'});document.body.append(this.dialog);
  this.recording=null;this.audioUrl=null;this.player=html('div',{class:'voice-player',hidden:''});this.audio=html('audio',{controls:'',preload:'metadata'});this.player.append(html('span',{},'Voice note'),this.audio,formButton('Close',()=>this.closePlayer()));(this.frame.closest('#editor')||document.body).append(this.player);
  this.dialog.addEventListener('close',()=>this.cancelRecording());
  this.dialog.addEventListener('cancel',()=>this.cancelRecording());
  window.addEventListener('pagehide',()=>{this.cancelRecording();this.closePlayer();});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')this.cancelRecording();});
  document.addEventListener('paste',e=>{
   if(!this.getDoc()||this.dialog.open||document.querySelector('dialog[open]')||e.target.closest?.('input,textarea,[contenteditable]'))return;
   const item=[...e.clipboardData?.items||[]].find(x=>/^image\/(png|jpeg)$/.test(x.type));
   if(item){e.preventDefault();const file=item.getAsFile();if(file)this.insertImage(file).catch(report);}
  });
 }
 getSelection(){return this.objects.find(o=>o.id===this.selected);}
 async show(doc,page,rawStrokes=[]){
  const version=++this.version,changed=this.docId!==doc.id||this.pageId!==page.id;if(changed)this.clearSelection();if(this.docId!==doc.id)this.closePlayer();
  this.docId=doc.id;this.pageId=page.id;this.objects=(doc.objects||[]).filter(o=>o.pageId===page.id);this.cleanupProjection=projectPageCleanup(this.objects,rawStrokes);this.drag=null;if(!this.getSelection())this.clearSelection();
  const wanted=new Set(this.objects.filter(o=>o.kind==='image').map(o=>o.assetHash));for(const [key,image] of this.images)if(changed||!wanted.has(key)){image.close?.();this.images.delete(key);}
  if(this.objects.some(o=>o.fontFamily==='handwriting'))await ensureHandwritingFont();if(version!==this.version)return;this.paint();
  await Promise.all(this.objects.filter(o=>o.kind==='image'&&!this.images.has(o.assetHash)).map(async o=>{
   try{const image=await imageFor(doc,o,this.readAsset);if(version!==this.version){image.close?.();return;}const prior=this.images.get(o.assetHash);if(prior)image.close?.();else this.images.set(o.assetHash,image);}
   catch{/* Placeholder is drawn; the next sync or page open retries. */}
  }));if(version===this.version)this.paint();
 }
 paint(preview=null){
  const c=this.canvas.getContext('2d'),w=this.canvas.width,h=this.canvas.height;c.clearRect(0,0,w,h);
  for(const o of this.objects){const value=preview?.id===o.id?preview:o;renderObject(c,value,w,h,this.images.get(o.assetHash),true,this.cleanupProjection);}
  this.positionSelection(preview||this.getSelection());
 }
 refreshCleanup(rawStrokes){
  this.cleanupProjection=projectPageCleanup(this.objects,rawStrokes);const selected=this.getSelection();if(selected?.cleanup&&!this.cleanupProjection.fallback.has(selected.id)&&!(this.cleanupProjection.lines.get(selected.id)||[]).length)this.clearSelection();this.paint();return this.cleanupProjection.visible;
 }
 async addCleanup(doc,page,object){
  const result=await this.library.addCleanupObject(doc.id,page.id,object);if(result.created)this.history.record(doc.id,page.id,null,result.object);this.selected=result.object.id;await this.onChange(result.document);return result;
 }
 positionSelection(object){
  if(!object){this.outline.hidden=true;this.bar.hidden=true;return;}
  this.outline.hidden=false;Object.assign(this.outline.style,{left:object.x*100+'%',top:object.y*100+'%',width:object.w*100+'%',height:object.h*100+'%'});
  this.bar.hidden=!!this.drag;
  this.bar.style.left=clamp(object.x*100,1,57)+'%';this.bar.style.top=clamp((object.y+object.h)*100+1,1,91)+'%';
  this.editButton.hidden=object.kind!=='text';this.playButton.hidden=object.kind!=='audio';this.outline.querySelector('.object-handle').hidden=Boolean(object.cleanup&&!this.cleanupProjection?.fallback.has(object.id));
 }
 clearSelection(){if(this.drag){try{this.drag.target.releasePointerCapture(this.drag.pointerId);}catch{}}this.drag=null;this.selected=null;this.outline.hidden=true;this.bar.hidden=true;}
 point(e){const r=this.canvas.getBoundingClientRect();return {x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height};}
 pointerDown(e){
  if(this.drag||this.history.active||e.button!==0)return;e.preventDefault();
  const p=this.point(e),selected=this.getSelection(),r=this.canvas.getBoundingClientRect();
  const handle=selected&&Math.abs(p.x-selected.x-selected.w)*r.width<25&&Math.abs(p.y-selected.y-selected.h)*r.height<25;
  const selectable=this.objects.filter(o=>!o.cleanup||this.cleanupProjection?.fallback.has(o.id)||(this.cleanupProjection?.lines.get(o.id)||[]).length);
  const found=handle?selected:objectAt(selectable,p.x,p.y);
  if(!found){this.clearSelection();return;}this.selected=found.id;if(found.cleanup&&!this.cleanupProjection?.fallback.has(found.id)){this.positionSelection(found);return;}const target=e.currentTarget;target.setPointerCapture?.(e.pointerId);
  this.drag={pointerId:e.pointerId,target,object:found,start:p,mode:handle?'resize':'move',doc:this.docId,page:this.pageId,preview:found};this.positionSelection(found);
 }
 pointerMove(e){
  if(this.drag?.pointerId!==e.pointerId)return;e.preventDefault();const p=this.point(e),d=this.drag;let proposed={...d.object,...updateObjectGeometry(d.object,p.x-d.start.x,p.y-d.start.y,d.mode)};
  if(d.mode==='resize'&&proposed.kind==='text'){const c=this.canvas.getContext('2d');c.save();const required=textLayout(c,proposed,this.canvas.width,this.canvas.height).requiredHeight+.005;c.restore();if(required>1-proposed.y)proposed=d.object;else proposed.h=Math.max(proposed.h,required);}
  if(proposed.kind==='audio'&&d.mode==='resize'){proposed.w=Math.min(1-proposed.x,Math.max(.32,proposed.w));proposed.h=Math.min(1-proposed.y,Math.max(.065,proposed.h));}
  d.preview=proposed;this.paint(d.preview);
 }
 async pointerUp(e,cancelled=false){
  if(this.drag?.pointerId!==e.pointerId)return;const d=this.drag;this.drag=null;this.paint();if(cancelled||d.doc!==this.docId||d.page!==this.pageId)return;
  const geom=objectGeometry(d.preview),previous=objectGeometry(d.object);if(JSON.stringify(geom)===JSON.stringify(previous))return;
  try{const updated=await this.library.updateObject(d.doc,d.object.id,geom);this.history.record(d.doc,d.page,d.object,updated.objects.find(o=>o.id===d.object.id));await this.onChange(updated);}catch(error){this.report(error);}
 }
 pickImage(){if(!this.getDoc()||!this.getPage())return;this.file.click();}
 async insertImage(file){
  const doc=this.getDoc(),page=this.getPage();if(!doc||!page)return;
  this.toast('Preparing image…');const image=await prepareImage(file),object=createImageObject(image,this.canvas.width/this.canvas.height);
  // Keep edits tied to the page selected when the import began.
  const latest=await this.library.get(doc.id),{value,shrank}=placeObject(latest,page,object);
  const updated=await this.library.addObject(doc.id,page.id,value,{bytes:image.bytes});
  const added=updated.objects.at(-1);this.history.record(doc.id,page.id,null,added);this.selected=added?.id;await this.onChange(updated);this.toast(shrank?'Image fit into an available space. Select it to resize.':'Image inserted. Select it to move or resize.');
 }
 async undo(){return this.changeHistory(false);}
 async redo(){return this.changeHistory(true);}
 async changeHistory(redo){const doc=this.getDoc(),page=this.getPage();if(!doc||!page)return false;const updated=await (redo?this.history.redo(doc.id,page.id):this.history.undo(doc.id,page.id));if(!updated){this.toast(redo?'No object edit to redo.':'No object edit to undo.');return false;}this.clearSelection();await this.onChange(updated);return true;}
 closePlayer(){this.audio.pause();this.audio.removeAttribute('src');this.audio.load();if(this.audioUrl)URL.revokeObjectURL(this.audioUrl);this.audioUrl=null;this.player.hidden=true;}
 async playSelectedAudio(){const object=this.getSelection(),doc=this.getDoc();if(object?.kind!=='audio'||!doc)return;this.closePlayer();const bytes=validateAsset(await this.readAsset(doc,object),object);if(await sha256(bytes)!==object.assetHash)throw Error('Voice recording hash mismatch');if(this.getDoc()?.id!==doc.id)return;this.audioUrl=URL.createObjectURL(new Blob([bytes],{type:object.mime}));this.audio.src=this.audioUrl;this.player.hidden=false;try{await this.audio.play();}catch{/* Native/browser audio controls remain visible for explicit playback. */}}
 cancelRecording(){const state=this.recording;if(!state)return;state.cancelled=true;this.recording=null;clearInterval(state.timer);try{if(state.recorder?.state!=='inactive')state.recorder?.stop();}catch{}state.stream?.getTracks().forEach(track=>track.stop());if(state.startButton)state.startButton.disabled=false;if(state.stopButton)state.stopButton.disabled=true;if(state.status)state.status.textContent='Recording cancelled. No audio was saved.';}
 recordAudio(){
  const doc=this.getDoc(),page=this.getPage();if(!doc||!page)return;
  if(!findPlacement((doc.objects||[]).filter(o=>o.pageId===page.id),.62,.09)){this.toast('No room for a voice note on this page. Move an item or choose a different page.');return;}
  if(!navigator.mediaDevices?.getUserMedia||!globalThis.MediaRecorder){this.toast('Microphone recording is unavailable here.');return;}
  this.cancelRecording();const wrap=html('div',{class:'dialog-content'}),head=html('div',{class:'dialog-head'});head.append(html('h2',{},'Voice note'),formButton('Close',()=>this.dialog.close(),'icon'));wrap.append(head,html('p',{class:'muted'},'Record up to 10 minutes. Microphone access starts only when you tap Record. The clip stays in your private notebook storage. Closing this dialog discards an unfinished recording.'));
  const status=html('p',{class:'voice-status','role':'status'},'Ready to record');wrap.append(status);
  const controls=html('div',{class:'form-actions'}),start=formButton('Record',()=>begin(),'primary'),stop=formButton('Stop and save',()=>finish());stop.disabled=true;controls.append(formButton('Cancel',()=>this.dialog.close()),start,stop);wrap.append(controls);
  const finish=()=>{const state=this.recording;if(!state||state.cancelled||state.recorder?.state!=='recording')return;clearInterval(state.timer);state.durationMs=Math.max(1,Math.min(MAX_AUDIO_MS,Math.round(performance.now()-state.started)));stop.disabled=true;status.textContent='Saving voice note…';try{state.recorder.stop();}catch(e){this.cancelRecording();this.report(e);}state.stream?.getTracks().forEach(track=>track.stop());};
  const begin=async()=>{
   if(this.recording)return;const state={cancelled:false,stream:null,recorder:null,chunks:[],size:0,startButton:start,stopButton:stop,status,started:0};this.recording=state;start.disabled=true;status.textContent='Requesting microphone access…';
   try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true},video:false});state.stream=stream;
    if(state.cancelled||this.recording!==state||!this.dialog.open||document.visibilityState==='hidden'){stream.getTracks().forEach(t=>t.stop());return;}
    const rec=new MediaRecorder(stream,recorderOptions());state.recorder=rec;
    rec.addEventListener('dataavailable',e=>{if(state.cancelled||!e.data?.size)return;state.size+=e.data.size;if(state.size>MAX_AUDIO_BYTES){this.cancelRecording();status.textContent='Recording exceeded its size limit.';return;}state.chunks.push(e.data);});
    rec.addEventListener('error',()=>{this.cancelRecording();status.textContent='Microphone recording failed.';});
    rec.addEventListener('stop',async()=>{
     stream.getTracks().forEach(t=>t.stop());if(state.cancelled||this.recording!==state)return;
     try{const recording=await finalizeRecording(state.chunks,rec.mimeType||state.chunks[0]?.type,state.durationMs||Math.max(1,Math.round(performance.now()-state.started)));
      if(state.cancelled||this.recording!==state)return;recording.assetHash=await sha256(recording.bytes);if(state.cancelled||this.recording!==state)return;
      const latest=await this.library.get(doc.id),{value}=placeObject(latest,page,createAudioObject(recording));
      const updated=await this.library.addObject(doc.id,page.id,value,{bytes:recording.bytes});
      if(this.recording===state)this.recording=null;
      const added=updated.objects.at(-1);this.history.record(doc.id,page.id,null,added);this.selected=added?.id;this.dialog.close();await this.onChange(updated);this.toast('Voice note saved.');
     }catch(e){this.cancelRecording();status.textContent='Could not save this voice note.';this.report(e);}
    });
    state.started=performance.now();rec.start(500);stop.disabled=false;status.textContent='Recording · 0:00';
    state.timer=setInterval(()=>{const elapsed=performance.now()-state.started;if(elapsed>=MAX_AUDIO_MS){finish();return;}status.textContent='Recording · '+durationText(elapsed);},250);
   }catch(e){if(state.cancelled)return;this.cancelRecording();status.textContent=e?.name==='NotAllowedError'?'Microphone permission denied. You can allow access in device settings.':'Microphone unavailable. Please try again.';}
  };
  this.dialog.replaceChildren(wrap);this.dialog.showModal();
 }
 addImage(file){return this.insertImage(file);}
 addText(text='',opts={}){const doc=this.getDoc(),page=this.getPage();if(doc&&page)this.openTextDialog(doc,page,createTextObject(text,opts));}
 async editSelected(){const o=this.getSelection(),doc=this.getDoc(),page=this.getPage();if(o?.kind==='text'&&doc&&page){if(o.cleanup&&!this.cleanupProjection?.fallback.has(o.id))return this.editCleanup(doc,page,o);this.openTextDialog(doc,page,o);}}
 editCleanup(doc,page,object){
  const wrap=html('div',{class:'dialog-content'}),head=html('div',{class:'dialog-head'});head.append(html('h2',{},'Edit cleaned handwriting'),formButton('Close',()=>this.dialog.close(),'icon'));wrap.append(head,html('p',{class:'muted'},'Optional corrections. Original ink remains available if you undo or delete the cleaned text.'));
  const fields=object.cleanup.lines.map((line,i)=>{const input=html('input',{type:'text',maxlength:'500'});input.value=line.text;return addLabel(wrap,'Line '+(i+1),input);});
  const controls=html('div',{class:'form-actions'});controls.append(formButton('Cancel',()=>this.dialog.close()),formButton('Save',async()=>{try{const lines=object.cleanup.lines.map((line,i)=>({...line,text:fields[i].value.trim()}));if(lines.some(l=>!l.text))throw Error('Leave recognized lines nonempty or restore the original handwriting.');
   const updated=await this.library.updateObject(doc.id,object.id,{text:lines.map(l=>l.text).join('\n'),cleanup:{version:1,lines}});this.history.record(doc.id,page.id,object,updated.objects.find(o=>o.id===object.id));this.dialog.close();await this.onChange(updated);
  }catch(e){this.report(e);}},'primary'));wrap.append(controls);this.dialog.replaceChildren(wrap);this.dialog.showModal();
 }
 async deleteSelected(){const o=this.getSelection(),doc=this.getDoc();if(!o||!doc)return;const updated=await this.library.removeObject(doc.id,o.id);this.history.record(doc.id,o.pageId,o,null);this.clearSelection();await this.onChange(updated);}
 openTextDialog(doc,page,object){
  const wrap=html('div',{class:'dialog-content'}),head=html('div',{class:'dialog-head'}),title=html('h2',{},object.id?'Edit typed text':'Type a note');head.append(title,formButton('Close',()=>this.dialog.close(),'icon'));wrap.append(head);
  const textarea=html('textarea',{rows:'6',maxlength:'16000',placeholder:'Type here…','aria-label':'Note text'});textarea.value=object.text;addLabel(wrap,'Text',textarea);
  const color=html('input',{type:'color'});color.value=object.color;addLabel(wrap,'Color',color);
  const size=addLabel(wrap,'Size',html('input',{type:'range',min:'.012',max:'.09',step:'.002'}));size.value=object.fontSize;
  const family=addLabel(wrap,'Font',options([['sans','Sans serif'],['serif','Serif'],['mono','Monospace'],['handwriting','Handwriting']],object.fontFamily));
  const align=addLabel(wrap,'Alignment',options([['left','Left'],['center','Center'],['right','Right']],object.align));
  const style=html('div',{class:'object-text-style'}),bold=html('input',{type:'checkbox'}),italic=html('input',{type:'checkbox'});bold.checked=object.bold;italic.checked=object.italic;const lb=html('label'),li=html('label');lb.append(bold,document.createTextNode(' Bold'));li.append(italic,document.createTextNode(' Italic'));style.append(lb,li);wrap.append(style);
  const controls=html('div',{class:'form-actions'});let saving=false;
  const save=formButton(object.id?'Save':'Insert',async()=>{
   if(saving)return;if(!textarea.value.trim()){this.toast('Enter some text');return;}saving=true;save.disabled=true;
   try{const patch={text:textarea.value,color:color.value,fontSize:Number(size.value),fontFamily:family.value,align:align.value,bold:bold.checked,italic:italic.checked};
    const value={...object,...patch};if(value.fontFamily==='handwriting')await ensureHandwritingFont();const c=this.canvas.getContext('2d');c.save();const required=textLayout(c,value,this.canvas.width,this.canvas.height).requiredHeight;c.restore();
    const requiredHeight=Math.max(.045,required+.005);if(requiredHeight>.89){this.toast('This text exceeds one page. Split it into separate notes.');return;}
    let h=Math.max(.045,requiredHeight,object.id?object.h:.045),y=object.y;
    if(y+h>1){y=Math.max(0,1-h);}
    Object.assign(patch,{x:object.x,y,w:object.w,h});
    let updated;
    if(object.id)updated=await this.library.updateObject(doc.id,object.id,patch);
    else{const latest=await this.library.get(doc.id),{value:placed}=placeObject(latest,page,{...value,...patch});updated=await this.library.addObject(doc.id,page.id,placed);}
    const saved=object.id?updated.objects.find(o=>o.id===object.id):updated.objects.at(-1);this.history.record(doc.id,page.id,object.id?object:null,saved);this.selected=saved?.id;
    this.dialog.close();await this.onChange(updated);this.toast('Text saved.');
   }catch(error){this.report(error);}finally{saving=false;save.disabled=false;}
  },'primary');
  controls.append(formButton('Cancel',()=>this.dialog.close()),save);wrap.append(controls);this.dialog.replaceChildren(wrap);this.dialog.showModal();textarea.focus();
 }
}
