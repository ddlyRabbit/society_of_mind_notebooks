import {pageGeometry,drawPaper,NOTE_SIZE} from './paper.js';
import {projectPageCleanup} from './page-cleanup.js';
import {drawObjects} from './objects.js';
import {renderInk} from './ink.js';

// Geometry lives in CSS pixels, ink/object coordinates remain normalized to
// the original page. Offscreen pages have no DOM canvas and consume no raster.
export function fitContinuous(width,height,available,zoom=1){
 const w=Math.max(100,Math.min(900,available))*zoom;
 return {w,h:w*height/width};
}
export function continuousLayout(pages,dimensions,{width,zoom=1,gap=18}){
 let top=0,maxWidth=0;const rows=pages.map((p,i)=>{
  const dim=dimensions.get(p.id)||pageGeometry(p),g=fitContinuous(dim.width,dim.height,width,zoom),row={id:p.id,index:i,top,...g};top+=g.h+gap;maxWidth=Math.max(maxWidth,g.w);return row;
 });
 return {rows,height:Math.max(0,top-gap),width:maxWidth,gap};
}
function firstAfter(rows,y){
 let lo=0,hi=rows.length;while(lo<hi){const mid=(lo+hi)>>1;if(rows[mid].top+rows[mid].h<y)lo=mid+1;else hi=mid;}return Math.min(lo,Math.max(0,rows.length-1));
}
export function viewportRows(rows,scrollTop,height,limit=8){
 if(!rows.length)return [];
 const first=firstAfter(rows,scrollTop),last=firstAfter(rows,scrollTop+height),center=firstAfter(rows,scrollTop+height/2);
 const a=Math.max(0,first-1),b=Math.min(rows.length-1,last+1);let start=a,end=b;
 if(end-start+1>limit){start=Math.max(a,Math.min(center-Math.floor(limit/2),b-limit+1));end=Math.min(b,start+limit-1);}
 return rows.slice(start,end+1);
}
export function scrollAnchor(rows,scrollTop){
 if(!rows.length)return null;const row=rows[firstAfter(rows,scrollTop)];
 return {id:row.id,relative:Math.max(-1,Math.min(1,(scrollTop-row.top)/row.h))};
}
export function anchorPosition(rows,anchor){const row=rows.find(r=>r.id===anchor?.id);return row?Math.max(0,row.top+row.h*anchor.relative):null;}
const node=(tag,klass)=>{const x=document.createElement(tag);if(klass)x.className=klass;return x;};
const idle=()=>new Promise(resolve=>requestAnimationFrame(resolve));
export async function renderPagePreview({doc,index,pdf,readInk,readAsset,canvas,alive=()=>true,maxPixels=750_000,maxSide=1400,onDimensions=()=>{},onTask=()=>{},releasePage=()=>false}){
 const page=doc.pages[index];if(!page||!alive())return false;
 let dim=pageGeometry(page),pdfPage=null;
 try{if(doc.type==='pdf'){if(!pdf)return false;pdfPage=await pdf.getPage(index+1);if(!alive())return false;dim=pdfPage.getViewport({scale:1});}
 onDimensions(page.id,{width:dim.width,height:dim.height});if(!alive())return false;
 const targetW=Math.max(1,canvas.clientWidth||canvas.width||120),targetH=targetW*dim.height/dim.width;
 const ratio=Math.min(window.devicePixelRatio||1,2,maxSide/Math.max(targetW,targetH),Math.sqrt(maxPixels/(targetW*targetH)));
 canvas.width=Math.max(1,Math.round(targetW*ratio));canvas.height=Math.max(1,Math.round(targetH*ratio));const ctx=canvas.getContext('2d');
 if(pdfPage){const task=pdfPage.render({canvasContext:ctx,viewport:pdfPage.getViewport({scale:canvas.width/dim.width})});onTask(task);try{await task.promise;}catch(e){if(e?.name==='RenderingCancelledException'||!alive())return false;throw e;}finally{onTask(null);}}
 else drawPaper(ctx,canvas.width,canvas.height,page.template,page.paper);
 if(!alive())return false;
 const raw=await readInk(doc,page);if(!alive())return false;
 const projection=projectPageCleanup((doc.objects||[]).filter(o=>o.pageId===page.id),raw);
 await drawObjects(ctx,doc,page.id,canvas.width,canvas.height,readAsset,{projection});if(!alive())return false;
 renderInk(ctx,projection.visible,canvas.width,canvas.height);return true;}finally{if(pdfPage&&releasePage(page.id))try{pdfPage.cleanup();}catch{}}
}

// An existing authoritative page editor (the one real inkCanvas) is moved
// into a continuous scroll stack. Neighbors are read-only previews until
// activated. Scrolling makes the focused page writable, never rebinds an
// accepted pointer mid-stroke. A tap on another page explicitly activates it.
export class ContinuousPages{
 constructor({area,frame,onSelect,canSelect,hasActiveInput=()=>false,readInk,readAsset,report}){
  Object.assign(this,{area,frame,onSelect,canSelect,hasActiveInput,readInk,readAsset,report});
  this.enabled=false;this.root=node('div','continuous-pages');this.rows=[];this.dimensions=new Map();this.views=new Map();this.doc=null;this.activeId=null;this.zoom=1;this.version=0;this.layoutWidth=0;this.maxViews=8;this.queue=[];this.workers=0;this.raf=0;this.timer=0;this.pending=null;this.fromScroll=null;this.geometryPending=new Map();
  area.addEventListener('scroll',()=>{if(!this.enabled)return;this.schedule();clearTimeout(this.timer);this.timer=setTimeout(()=>this.maybeSelect(),100);},{passive:true});
 }
 setEnabled(value){
  if(Boolean(value)===this.enabled)return;
  this.enabled=Boolean(value);this.area.classList.toggle('continuous-mode',this.enabled);
  if(this.enabled){this.area.append(this.root);this.root.append(this.frame);this.activeId=null;}
  else{this.clear();this.root.remove();this.area.append(this.frame);this.frame.style.removeProperty('position');this.frame.style.removeProperty('top');this.frame.style.removeProperty('left');this.frame.style.removeProperty('transform');this.area.scrollTop=0;this.area.scrollLeft=0;}
 }
 clear(){
  ++this.version;clearTimeout(this.timer);cancelAnimationFrame(this.raf);this.raf=0;
  for(const id of [...this.views.keys()])this.drop(id);
  this.queue=[];this.doc=null;this.pdf=null;this.rows=[];this.activeId=null;this.pending=null;this.fromScroll=null;this.dimensions.clear();this.geometryPending.clear();this.root.style.height='0px';this.root.style.width='0px';this.frame.style.top='0px';
 }
 fit(w,h,zoom=this.zoom){return fitContinuous(w,h,this.area.clientWidth-30,zoom);}
 prepare(doc,index,pdf,zoom){
  if(!this.enabled)return;
  const old=this.doc,oldActive=this.activeId,id=doc.pages[index]?.id||null,changed=old?.id!==doc.id||this.pdf!==pdf;
  const anchor=changed?null:scrollAnchor(this.rows,this.area.scrollTop);
  if(changed){this.clear();this.area.scrollTop=0;this.area.scrollLeft=0;}
  this.doc=doc;this.pdf=pdf;this.zoom=zoom;this.activeId=id;if(id)this.drop(id);
  if(old&&!changed){
   const oldPages=new Map(old.pages.map(p=>[p.id,p]));for(const p of doc.pages){const prior=oldPages.get(p.id);if(JSON.stringify(prior?.paper)!==JSON.stringify(p.paper)||prior?.template!==p.template){this.dimensions.delete(p.id);this.drop(p.id);}}
   // Page metadata/objects can change without a new active raster.
   if(old.objects!==doc.objects){const byPage=objects=>{const m=new Map();for(const o of objects||[]){if(!m.has(o.pageId))m.set(o.pageId,[]);m.get(o.pageId).push(o);}return m;};const a=byPage(old.objects),b=byPage(doc.objects);for(const pid of this.views.keys())if(JSON.stringify(a.get(pid))!==JSON.stringify(b.get(pid)))this.drop(pid);}
  }
  this.relayout(anchor);
  const fromScroll=this.fromScroll===id;this.fromScroll=null;
  if(id&&(changed||oldActive!==id)&&!fromScroll)this.scrollTo(id);
  this.schedule();
 }
 relayout(anchor=scrollAnchor(this.rows,this.area.scrollTop)){
  if(!this.doc)return;const width=Math.max(100,this.area.clientWidth-30);
  const layout=continuousLayout(this.doc.pages,this.dimensions,{width,zoom:this.zoom});
  this.rows=layout.rows;this.layoutWidth=Math.max(width,layout.width);this.root.style.width=this.layoutWidth+'px';this.root.style.height=layout.height+'px';
  this.position(this.frame,this.rows.find(r=>r.id===this.activeId));
  if(anchor){const top=anchorPosition(this.rows,anchor);if(top!==null&&Math.abs(top-this.area.scrollTop)>1)this.area.scrollTop=top;}
  for(const [id,v] of this.views){const row=this.rows.find(r=>r.id===id);if(!row)this.drop(id);else{this.position(v.element,row);v.element.setAttribute('aria-label','Open page '+(row.index+1)+' for writing');v.element.querySelector('span').textContent='Page '+(row.index+1)+' · Tap to write';}}
 }
 setDimensions(id,dim,{fromPreview=false}={}){
  if(!this.enabled||!this.doc?.pages.some(p=>p.id===id)||!(dim.width>0&&dim.height>0))return;
  if(fromPreview&&this.hasActiveInput()){this.geometryPending.set(id,dim);return;}
  const old=this.dimensions.get(id)||pageGeometry(this.doc.pages.find(p=>p.id===id));
  this.dimensions.set(id,dim);if(Math.abs(old.width/old.height-dim.width/dim.height)>.001)this.relayout();
 }
 position(element,row){if(!row)return;Object.assign(element.style,{position:'absolute',top:row.top+'px',left:((this.layoutWidth-row.w)/2)+'px',width:row.w+'px',height:row.h+'px',margin:'0'});}
 scrollTo(id){const row=this.rows.find(r=>r.id===id);if(row)this.area.scrollTop=row.top;this.schedule();}
 schedule(){if(!this.raf)this.raf=requestAnimationFrame(()=>{this.raf=0;this.refresh();});}
 refresh(){
  if(!this.enabled||!this.doc)return;const visible=viewportRows(this.rows,this.area.scrollTop,this.area.clientHeight,this.maxViews),want=new Set(visible.filter(r=>r.id!==this.activeId).map(r=>r.id));
  for(const id of [...this.views.keys()])if(!want.has(id))this.drop(id);
  // Work is limited to two concurrent previews. Prioritize closest pages in view.
  const middle=this.area.scrollTop+this.area.clientHeight/2;
  for(const row of [...visible].sort((a,b)=>Math.abs(a.top+a.h/2-middle)-Math.abs(b.top+b.h/2-middle))){
   if(row.id===this.activeId||this.views.has(row.id))continue;
   const element=node('button','continuous-preview');element.type='button';element.setAttribute('aria-label','Open page '+(row.index+1)+' for writing');element.dataset.pageId=row.id;
   const canvas=node('canvas');canvas.setAttribute('aria-hidden','true');const label=node('span','continuous-page-label');label.textContent='Page '+(row.index+1)+' · Tap to write';element.append(canvas,label);this.position(element,row);this.root.append(element);
   const view={element,canvas,task:null,doc:this.doc,version:this.version};this.views.set(row.id,view);
   element.addEventListener('click',()=>this.request(row.id,false));
   this.queue.push({id:row.id,view});
  }
  this.pump();
 }
 drop(id){const view=this.views.get(id);if(!view)return;this.views.delete(id);view.task?.cancel();view.element.remove();view.canvas.width=1;view.canvas.height=1;}
 invalidate(ids){if(!this.enabled)return;for(const id of ids||[])this.drop(id);this.schedule();}
 async pump(){
  while(this.workers<2&&this.queue.length){
   const {id,view}=this.queue.shift();if(this.views.get(id)!==view)continue;
   this.workers++;void this.render(view,id).finally(()=>{this.workers--;this.pump();});
  }
 }
 async render(view,id){
  const alive=()=>this.enabled&&this.version===view.version&&this.views.get(id)===view&&this.doc?.id===view.doc.id;
  const index=view.doc.pages.findIndex(p=>p.id===id);if(index<0)return;
  try{await idle();if(!alive())return;const drawn=await renderPagePreview({doc:view.doc,index,pdf:this.pdf,canvas:view.canvas,alive,readInk:this.readInk,readAsset:this.readAsset,onDimensions:(id,d)=>this.setDimensions(id,d,{fromPreview:true}),onTask:t=>view.task=t,releasePage:id=>id!==this.activeId});if(drawn&&alive())view.element.classList.add('rendered');}
  catch(e){if(alive()){view.element.classList.add('failed');view.element.querySelector('span').textContent='Page '+(index+1)+' · Tap to load';}}
 }
 maybeSelect(){
  if(!this.enabled||!this.doc||!this.rows.length)return;
  const y=this.area.scrollTop,h=this.area.clientHeight,active=this.rows.find(r=>r.id===this.activeId),visible=active?Math.max(0,Math.min(active.top+active.h,y+h)-Math.max(active.top,y)):0;
  if(active&&visible>=Math.min(h,active.h)*.18)return;
  const row=this.rows[firstAfter(this.rows,y+h/2)];if(row&&row.id!==this.activeId)this.request(row.id,true);
 }
 request(id,fromScroll){
  if(!this.enabled||this.activeId===id||!this.doc?.pages.some(p=>p.id===id))return;
  if(!this.canSelect()){this.pending={id,fromScroll};return;}
  this.pending=null;this.fromScroll=fromScroll?id:null;Promise.resolve(this.onSelect(id)).catch(this.report);
 }
 replay(){
  if(!this.enabled||!this.canSelect())return;
  if(this.geometryPending.size){for(const [id,dim] of this.geometryPending)this.setDimensions(id,dim);this.geometryPending.clear();}
  if(this.pending){const p=this.pending;this.pending=null;if(p.fromScroll)this.maybeSelect();else this.request(p.id,false);}
 }
}
