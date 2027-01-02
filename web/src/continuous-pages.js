import {pageGeometry,drawPaper,NOTE_SIZE} from './paper.js';
import {projectPageCleanup} from './page-cleanup.js';
import {drawObjects} from './objects.js';
import {renderInk} from './ink.js';

// Geometry lives in CSS pixels, ink/object coordinates remain normalized to
// the original page. Offscreen pages have no DOM canvas and consume no raster.
// Given the screen's dots per CSS pixel, sizes and places land on whole dots:
// a page half a dot off is blurred by the browser.
const onDot=(v,dpr)=>dpr?Math.round(v*dpr)/dpr:v;
export function fitContinuous(width,height,available,zoom=1,dpr=0){
 const w=onDot(Math.max(100,Math.min(1500,available))*zoom,dpr);
 return {w,h:onDot(w*height/width,dpr)};
}
// Computers draw every dot of the screen. Phones and tablets have less memory.
const roomy=()=>!['android','ios'].includes(globalThis.Capacitor?.getPlatform?.())&&(globalThis.navigator?.deviceMemory||8)>=8;
/** Screen dots per CSS pixel for a page of this size. */
export function pageRatio(w,h,preview=false){
 const big=roomy(),side=big?8000:preview?2600:3200,area=big?20e6:preview?3e6:12e6;
 return Math.min(window.devicePixelRatio||1,3,side/Math.max(w,h),Math.sqrt(area/(w*h)));
}
// A row is a page, or a slice of one: a block placed part-way down a page splits
// it on screen only. blocks(id) lists {y,height} from the top of that page. A block with a cut hides that much of the
// page right above it, while empty space is being closed; at y 1 that is the foot of the page.
export function continuousLayout(pages,dimensions,{width,zoom=1,gap=18,blocks=()=>[],dpr=0}){
 let top=0,maxWidth=0;const rows=[];
 for(const [index,p] of pages.entries()){
  const dim=dimensions.get(p.id)||pageGeometry(p),g=fitContinuous(dim.width,dim.height,width,zoom,dpr),list=[...blocks(p.id)].sort((a,b)=>a.y-b.y),starts=[0,...new Set(list.map(b=>b.y).filter(y=>y>0&&y<1))];
  for(const [n,start] of starts.entries()){
   const till=starts[n+1]??1,end=Math.max(start,till-list.reduce((m,b)=>b.cut&&(b.y>=1?till===1:b.y===till)?Math.max(m,b.cut):m,0)),above=list.filter(b=>n?b.y===start:b.y<=0),inset=above.reduce((sum,b)=>sum+b.height,0);
   const h=onDot(g.h*end,dpr)-onDot(g.h*start,dpr);rows.push({id:p.id,key:start?p.id+'@'+start:p.id,index,start,end,top:onDot(top+inset,dpr),inset,above,w:g.w,h,fullH:g.h});top=onDot(top+inset,dpr)+h;
  }
  top+=gap;maxWidth=Math.max(maxWidth,g.w);
 }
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
// At the very top there is nothing to hold still: the notebook's name and
// whatever else stands above the first page grows into view, not out of it.
export function scrollAnchor(rows,scrollTop){
 if(!rows.length||scrollTop<1)return null;const row=rows[firstAfter(rows,scrollTop)];
 return {id:row.key??row.id,relative:Math.max(-1,Math.min(1,(scrollTop-row.top)/row.h))};
}
export function anchorPosition(rows,anchor){const row=rows.find(r=>(r.key??r.id)===anchor?.id);return row?Math.max(0,row.top+row.h*anchor.relative):null;}
const node=(tag,klass)=>{const x=document.createElement(tag);if(klass)x.className=klass;return x;};
const idle=()=>new Promise(resolve=>requestAnimationFrame(resolve));
export async function renderPagePreview({doc,index,pdf,readInk,readAsset,canvas,alive=()=>true,maxPixels=750_000,maxSide=1400,size=null,sheet=null,onDimensions=()=>{},onTask=()=>{},releasePage=()=>false}){
 const page=doc.pages[index];if(!page||!alive())return false;
 let dim=pageGeometry(page),pdfPage=null;
 try{if(doc.type==='pdf'){if(!pdf)return false;pdfPage=await pdf.getPage(index+1);if(!alive())return false;dim=pdfPage.getViewport({scale:1});}
 onDimensions(page.id,{width:dim.width,height:dim.height});if(!alive())return false;
 const targetW=size?.w||Math.max(1,canvas.clientWidth||canvas.width||120),targetH=size?.h||targetW*dim.height/dim.width;
 const ratio=size?pageRatio(targetW,targetH,true):Math.min(window.devicePixelRatio||1,2,maxSide/Math.max(targetW,targetH),Math.sqrt(maxPixels/(targetW*targetH)));
 canvas.width=Math.max(1,Math.round(targetW*ratio));canvas.height=Math.max(1,Math.round(targetH*ratio));const ctx=canvas.getContext('2d');
 if(pdfPage){const task=pdfPage.render({canvasContext:ctx,viewport:pdfPage.getViewport({scale:canvas.width/dim.width})});onTask(task);try{await task.promise;}catch(e){if(e?.name==='RenderingCancelledException'||!alive())return false;throw e;}finally{onTask(null);}}
 else drawPaper(ctx,canvas.width,canvas.height,page.template,page.paper);
 if(!alive())return false;
 const raw=await readInk(doc,page);if(!alive())return false;
 const projection=projectPageCleanup((doc.objects||[]).filter(o=>o.pageId===page.id),raw);
 const phoneWidth=size&&!raw.length&&canvas.closest?.('.phone-paper.no-pen .continuous-preview')?size.w:0;
 await drawObjects(ctx,doc,page.id,canvas.width,canvas.height,readAsset,{projection,phoneWidth,sheet});if(!alive())return false;
 renderInk(ctx,projection.visible,canvas.width,canvas.height);return true;}finally{if(pdfPage&&releasePage(page.id))try{pdfPage.cleanup();}catch{}}
}

// An existing authoritative page editor (the one real inkCanvas) is moved
// into a continuous scroll stack. Neighbors are read-only previews until
// activated. Scrolling makes the focused page writable, never rebinds an
// accepted pointer mid-stroke. A tap on another page explicitly activates it.
export class ContinuousPages{
 constructor({area,frame,onSelect,canSelect,hasActiveInput=()=>false,readInk,readAsset,report,onPointer=()=>false,onLayout=()=>{},frameReady=()=>false}){
  Object.assign(this,{area,frame,onSelect,canSelect,hasActiveInput,readInk,readAsset,report,onPointer,onLayout,frameReady});this.activeKey=null;this.insets=new Map();
  this.insetSize=new ResizeObserver(entries=>{for(const e of entries)this.measureInset(e.target);});
  this.hidden=new Set();this.enabled=false;this.root=node('div','continuous-pages');this.rows=[];this.dimensions=new Map();this.views=new Map();this.doc=null;this.activeId=null;this.zoom=1;this.version=0;this.layoutWidth=0;this.maxViews=8;this.queue=[];this.workers=0;this.raf=0;this.timer=0;this.pending=null;this.fromScroll=null;this.geometryPending=new Map();
  area.addEventListener('scroll',()=>{if(!this.enabled)return;this.schedule();clearTimeout(this.timer);this.timer=setTimeout(()=>this.maybeSelect(),100);},{passive:true});
 }
 setEnabled(value){
  if(Boolean(value)===this.enabled)return;
  this.enabled=Boolean(value);this.area.classList.toggle('continuous-mode',this.enabled);this.area.style.overflowX='';
  if(this.enabled){this.area.append(this.root);this.root.append(this.frame);this.activeId=null;}
  else{this.clear();this.root.remove();this.area.append(this.frame);this.frame.style.removeProperty('position');this.frame.style.removeProperty('top');this.frame.style.removeProperty('left');this.frame.style.removeProperty('transform');this.area.scrollTop=0;this.area.scrollLeft=0;}
 }
 clear(){
  this.clearInsets();  ++this.version;clearTimeout(this.timer);cancelAnimationFrame(this.raf);this.raf=0;
  for(const key of [...this.views.keys()])this.dropView(key);
  this.activeKey=null;this.queue=[];this.doc=null;this.pdf=null;this.rows=[];this.activeId=null;this.pending=null;this.fromScroll=null;this.dimensions.clear();this.geometryPending.clear();this.root.style.height='0px';this.root.style.width='0px';this.frame.style.top='0px';
 }
 // Blocks that belong to the notebook flow (contents, meetings) sit at a height
 // on a page and push everything below them down as they grow.
 setInset(key,pageId,element,y=0){
  const old=this.insets.get(key);if(old?.element===element&&old.pageId===pageId&&old.y===y)return;if(old&&old.element!==element){this.insetSize.unobserve(old.element);old.element.remove();}
  if(!element){this.insets.delete(key);this.relayout();return;}
  element.classList.add('page-inset');this.insets.set(key,{pageId,y,element,height:old?.element===element?old.height:0});if(old?.element!==element){this.root.append(element);this.insetSize.observe(element);}this.relayout();
 }
 /** A block of our own making says how tall it is. */
 sizeInset(key,height,cut=0){const v=this.insets.get(key);if(!v||v.height===height&&(v.cut||0)===cut)return;v.height=height;v.cut=cut;v.element.style.height=height+'px';this.relayout(null);}
 clearInsets(){for(const v of this.insets.values()){this.insetSize.unobserve(v.element);v.element.remove();}this.insets.clear();}
 measureInset(element){for(const v of this.insets.values())if(v.element===element){const height=element.offsetHeight;if(height===v.height)return;const row=this.rows.find(r=>r.above.includes(v));v.height=height;this.relayout(row&&row.top>this.area.scrollTop?null:undefined);return;}}
 tail(){return [...this.insets.values()].filter(v=>v.pageId==='@end');}
 /** Page, slice and normalized page position under a screen point. */
 locate(clientX,clientY){
  const r=this.root.getBoundingClientRect(),x=clientX-r.left,y=clientY-r.top,row=this.rows.find(v=>y>=v.top&&y<=v.top+v.h);if(!row)return null;
  const left=(this.layoutWidth-row.w)/2,px=(x-left)/row.w;if(px<0||px>1)return null;return {id:row.id,key:row.key,x:px,y:Math.max(row.start,Math.min(row.end,row.start+(y-row.top)/row.fullH))};
 }
 rowAt(id,y=0){return this.rows.find(r=>r.id===id&&y>=r.start&&y<r.end)||this.rows.findLast(r=>r.id===id);}
 /** Pixels from the top of the notebook to a height on a page. */
 topOf(id,y=0){const row=this.rowAt(id,y);return row?row.top+(y-row.start)*row.fullH:null;}
 /** A normalized page box in notebook pixels. */
 boxOf(id,b){const row=this.rowAt(id,b.y);return row?{left:(this.layoutWidth-row.w)/2+b.x*row.w,top:row.top+(b.y-row.start)*row.fullH,width:b.w*row.w,height:b.h*row.fullH}:null;}
 /** Where a block would go if dropped at this distance from the top. */
 // Drag hit testing uses a stable copy of the layout with the grabbed
 // block removed. Its moving gap must never become its own drop target.
 withoutInset(key){
  const byPage=new Map();
  for(const [id,v] of this.insets)if(id!==key){
   if(!byPage.has(v.pageId))byPage.set(v.pageId,[]);
   byPage.get(v.pageId).push(v);
  }
  return continuousLayout(this.doc.pages,this.dimensions,{width:Math.max(100,this.area.clientWidth),zoom:this.zoom,gap:0,blocks:id=>byPage.get(id)||[],dpr:window.devicePixelRatio||1}).rows;
 }
 spotAt(y,rows=this.rows){
  const last=rows.at(-1);if(!last)return null;if(y>=last.top+last.h)return {pageId:'@end',y:0,top:last.top+last.h};
  const row=rows.find(r=>y<r.top+r.h)||last,at=Math.max(row.top,y),n=row.start+(at-row.top)/row.fullH;
  // Within a hair of a page edge means the edge, never a sliver of page.
  if((n-0)*row.fullH<6)return {pageId:row.id,y:0,top:row.start?at:row.top-row.inset};if((1-n)*row.fullH<6){const next=rows.find(r=>r.index===row.index+1);return next?{pageId:next.id,y:0,top:next.top-next.inset}:{pageId:'@end',y:0,top:last.top+last.h};}
  return {pageId:row.id,y:Math.round(n*1e4)/1e4,top:at};
 }
 /** The same for a meeting that is being dragged: over the upper half of another one it goes above that one. */
 besideAt(y,rows=this.rows){
  const row=rows.find(r=>y<r.top+r.h);if(row&&row.start>0&&y>=row.top-row.inset&&y<row.top-row.inset/2)return {pageId:row.id,y:Math.round((row.start-.0002)*1e4)/1e4,top:row.top-row.inset};
  return this.spotAt(y,rows);
 }
 fit(w,h,zoom=this.zoom){return fitContinuous(w,h,this.area.clientWidth,zoom,window.devicePixelRatio||1);}
 prepare(doc,index,pdf,zoom){
  if(!this.enabled)return;
  const old=this.doc,oldActive=this.activeId,id=doc.pages[index]?.id||null,changed=old?.id!==doc.id||this.pdf!==pdf;
  const anchor=changed?null:scrollAnchor(this.rows,this.area.scrollTop);
  if(changed){if(old)this.clear();this.area.scrollTop=0;this.area.scrollLeft=0;}
  this.doc=doc;this.pdf=pdf;this.zoom=zoom;this.activeId=id;if(id)this.drop(id);
  if(old&&!changed){
   const oldPages=new Map(old.pages.map(p=>[p.id,p]));for(const p of doc.pages){const prior=oldPages.get(p.id);if(JSON.stringify(prior?.paper)!==JSON.stringify(p.paper)||prior?.template!==p.template){this.dimensions.delete(p.id);this.drop(p.id);}}
   // Page metadata/objects can change without a new active raster.
   if(old.objects!==doc.objects){const byPage=objects=>{const m=new Map();for(const o of objects||[]){if(!m.has(o.pageId))m.set(o.pageId,[]);m.get(o.pageId).push(o);}return m;};const a=byPage(old.objects),b=byPage(doc.objects);const differs=id=>id&&JSON.stringify(a.get(id))!==JSON.stringify(b.get(id));
    // The rows of a note stand over the edge, so a page also shows a little of what is beside it.
    for(const pid of new Set([...this.views.values()].map(v=>v.id))){const i=doc.pages.findIndex(p=>p.id===pid);if([i,i+1,i-1].some(n=>differs(doc.pages[n]?.id)))this.drop(pid);}}
  }
  this.relayout(anchor);
  const fromScroll=this.fromScroll===id;this.fromScroll=null;
  if(id&&(changed||oldActive!==id)&&!fromScroll)this.scrollTo(id);
  this.schedule();
 }
 relayout(anchor=scrollAnchor(this.rows,this.area.scrollTop)){
  if(!this.doc)return;const width=Math.max(100,this.area.clientWidth);
  const byPage=new Map();for(const v of this.insets.values()){if(!byPage.has(v.pageId))byPage.set(v.pageId,[]);byPage.get(v.pageId).push(v);}
  const part=this.rows.filter(r=>r.id===this.activeId).findIndex(r=>r.key===this.activeKey);
  const layout=continuousLayout(this.doc.pages,this.dimensions,{width,zoom:this.zoom,gap:this.doc.type==='notebook'?0:14,blocks:id=>byPage.get(id)||[],dpr:window.devicePixelRatio||1});
  this.rows=layout.rows;this.layoutWidth=Math.max(width,layout.width);this.root.style.width=this.layoutWidth+'px';
  // At 125 or 150% the browser rounds the area's width up, and a page as wide as that would bring a sideways
  // scrollbar for half a pixel.
  this.area.style.overflowX=this.layoutWidth>width+1?'':'hidden';
  const put=(v,top,w)=>Object.assign(v.element.style,{top:top+'px',left:this.leftOf(w)+'px',width:w+'px'});
  for(const row of layout.rows){let top=row.top-row.inset;for(const v of row.above){put(v,top,row.w);top+=v.height;}}
  for(const v of this.insets.values())if(v.y>=1&&v.pageId!=='@end'){const row=layout.rows.findLast(r=>r.id===v.pageId);if(row)put(v,row.top+row.h,row.w);}
  let end=layout.height;for(const v of this.tail()){put(v,end,layout.rows[0]?.w||width);end+=v.height;}this.root.style.height=end+'px';
  if(!this.rows.some(r=>r.key===this.activeKey&&r.id===this.activeId)){const own=this.rows.filter(r=>r.id===this.activeId);this.activeKey=part>0&&own.length?own[Math.min(part,own.length-1)].key:this.sliceInView(this.activeId);}
  this.placeFrame();
  // At the top, fresh measurements of the title and meeting blocks must leave the title in view.
  if(anchor&&this.area.scrollTop>0){const top=anchorPosition(this.rows,anchor);if(top!==null&&Math.abs(top-this.area.scrollTop)>1)this.area.scrollTop=top;}
  // A slice whose place moved, while something is dragged, keeps its picture: every slice holds the whole page.
  const keys=new Map(this.rows.map(r=>[r.key,r]));
  for(const [key,v] of [...this.views]){
   if(keys.has(key)&&key!==this.activeKey)continue;const row=this.rows.find(r=>r.id===v.id&&r.key!==this.activeKey&&!this.views.has(r.key));
   if(row){this.views.delete(key);v.key=row.key;this.views.set(row.key,v);}else this.dropView(key);
  }
  for(const [key,v] of this.views)this.placeView(v,keys.get(key));
  clearTimeout(this.sharpenTimer);this.sharpenTimer=setTimeout(()=>this.sharpen(),160);
  this.schedule();this.onLayout();
 }
 sliceInView(id){const y=this.area.scrollTop,h=this.area.clientHeight;let best=null,most=-1;for(const r of this.rows)if(r.id===id){const seen=Math.max(0,Math.min(r.top+r.h,y+h)-Math.max(r.top,y));if(seen>most){most=seen;best=r.key;}}return best;}
 leftOf(w){return onDot((this.layoutWidth-w)/2,window.devicePixelRatio||1);}
 // The writing surface is always the whole page; only the active slice of it is
 // visible and touchable. The other slices are previews of the same page.
 placeFrame(){
  const row=this.rows.find(r=>r.key===this.activeKey);if(!row)return;
  this.position(this.frame,{...row,top:row.top-onDot(row.start*row.fullH,window.devicePixelRatio||1),h:row.fullH});
  this.frame.style.setProperty('--slice',row.start>0||row.end<1?'inset('+row.start*100+'% 0 '+(1-row.end)*100+'% 0)':'none');
 }
 placeView(v,row){this.position(v.element,row);Object.assign(v.canvas.style,{position:'absolute',left:'0',top:-onDot(row.start*row.fullH,window.devicePixelRatio||1)+'px',width:'100%',height:row.fullH+'px'});v.element.setAttribute('aria-label','Open page '+(row.index+1)+' for writing');}
 showSlice(key){const row=this.rows.find(r=>r.key===key);if(!row||row.id!==this.activeId||key===this.activeKey)return;this.activeKey=key;this.dropView(key);this.placeFrame();this.schedule();}
 setDimensions(id,dim,{fromPreview=false}={}){
  if(!this.enabled||!this.doc?.pages.some(p=>p.id===id)||!(dim.width>0&&dim.height>0))return;
  if(fromPreview&&this.hasActiveInput()){this.geometryPending.set(id,dim);return;}
  const old=this.dimensions.get(id)||pageGeometry(this.doc.pages.find(p=>p.id===id));
  this.dimensions.set(id,dim);if(Math.abs(old.width/old.height-dim.width/dim.height)>.001)this.relayout();
 }
 position(element,row){if(!row)return;Object.assign(element.style,{position:'absolute',top:row.top+'px',left:this.leftOf(row.w)+'px',width:row.w+'px',height:row.h+'px',margin:'0'});}
 scrollTo(id){const row=this.rows.find(r=>r.id===id);if(row)this.area.scrollTop=row.index===0?0:row.top-row.inset;this.schedule();}
 schedule(){if(!this.raf)this.raf=requestAnimationFrame(()=>{this.raf=0;this.refresh();});}
 refresh(){
  if(!this.enabled||!this.doc)return;const visible=viewportRows(this.rows,this.area.scrollTop,this.area.clientHeight,this.maxViews),want=new Set(visible.filter(r=>r.key!==this.activeKey).map(r=>r.key));
  for(const key of [...this.views.keys()])if(!want.has(key))this.dropView(key);
  // Work is limited to two concurrent previews. Prioritize closest pages in view.
  const middle=this.area.scrollTop+this.area.clientHeight/2;
  for(const row of [...visible].sort((a,b)=>Math.abs(a.top+a.h/2-middle)-Math.abs(b.top+b.h/2-middle))){
   if(row.key===this.activeKey||this.views.has(row.key))continue;
   const element=node('button','continuous-preview');element.type='button';element.dataset.pageId=row.id;
   const canvas=node('canvas');canvas.setAttribute('aria-hidden','true');element.append(canvas);
   const view={id:row.id,key:row.key,element,canvas,task:null,doc:this.doc,version:this.version};this.placeView(view,row);this.root.append(element);this.views.set(row.key,view);if(this.copyPage(row.id,view))view.redraw=true;
   element.addEventListener('pointerdown',e=>{if(this.onPointer(row.id,e,view.key))e.preventDefault();});
   element.addEventListener('click',e=>{if(e.detail===0)this.request(row.id,true,view.key);
    // The browser suppresses click after a scroll. Only a completed tap may focus text.
    else if(e.pointerType==='touch')this.onPointer(row.id,{pointerType:'tap',button:0,clientX:e.clientX,clientY:e.clientY},view.key);});
   this.queue.push(view);
  }
  this.pump();
 }
 /** Leave these items out of the pages around the open one, while a text box shows them. */
 hide(ids,pages){
  this.hidden=new Set(ids);for(const view of this.views.values())if(pages.includes(view.id)&&!view.redraw){view.redraw=true;this.queue.push(view);}this.pump();
 }
 /** Nothing stands between the top of this page and the page before it. */
 joined(id){const row=this.rows.find(r=>r.id===id&&!r.start);return Boolean(row&&row.index>0&&!row.inset&&![...this.insets.values()].some(v=>v.y>=1&&v.height&&v.pageId===this.doc?.pages[row.index-1]?.id));}
 /** Is a height on a page in sight? */
 inSight(id,y){const top=this.topOf(id,y),from=this.area.scrollTop;return top!==null&&top>=from-4&&top<=from+this.area.clientHeight-24;}
 /** Drop every preview of a page. */
 drop(id){for(const [key,v] of [...this.views])if(v.id===id)this.dropView(key);}
 dropView(key){const view=this.views.get(key);if(!view)return;this.views.delete(key);view.task?.cancel();view.element.remove();view.canvas.width=1;view.canvas.height=1;}
 invalidate(ids){if(!this.enabled)return;for(const id of ids||[])this.drop(id);this.schedule();}
 async pump(){
  while(this.workers<2&&this.queue.length){
   const view=this.queue.shift();if(this.views.get(view.key)!==view)continue;
   this.workers++;void this.render(view).finally(()=>{this.workers--;this.pump();});
  }
 }
 /** Draw pages again whose size on screen, or the screen itself, has changed. */
 sharpen(){
  for(const [key,view] of this.views){
   const row=this.rows.find(r=>r.key===key);if(!row||view.redraw||!view.element.classList.contains('rendered'))continue;
   if(view.canvas.width!==Math.round(row.w*pageRatio(row.w,row.fullH,true))){view.redraw=true;this.queue.push(view);}
  }
  this.pump();
 }
 /** A page already on screen in another slice, or being written on, is there at once in a new one. */
 copyPage(id,view){
  const other=[...this.views.values()].find(v=>v!==view&&v.id===id&&v.element.classList.contains('rendered'));
  const from=other?[other.canvas]:id===this.activeId&&this.frameReady()?[...this.frame.children].filter(n=>n.nodeName==='CANVAS'):[];
  if(!(from[0]?.width>1))return false;const c=view.canvas,x=c.getContext('2d');c.width=from[0].width;c.height=from[0].height;for(const f of from)if(f.width>1)x.drawImage(f,0,0,c.width,c.height);
  view.element.classList.add('rendered');return true;
 }
 async render(view){
  const id=view.id,alive=()=>this.enabled&&this.version===view.version&&this.views.get(view.key)===view&&this.doc?.id===view.doc.id;
  const index=view.doc.pages.findIndex(p=>p.id===id),row=this.rows.find(r=>r.key===view.key);if(index<0||!row)return;
  // A page already on screen stays until its sharper copy is ready.
  const canvas=view.redraw?document.createElement('canvas'):view.canvas;view.redraw=false;
  try{await idle();if(!alive())return;const hidden=this.hidden,doc=hidden.size?{...view.doc,objects:(view.doc.objects||[]).filter(o=>!hidden.has(o.id))}:view.doc,drawn=await renderPagePreview({doc,index,pdf:this.pdf,canvas,size:{w:row.w,h:row.fullH},sheet:{joined:id=>this.joined(id),hidden},alive,readInk:this.readInk,readAsset:this.readAsset,onDimensions:(id,d)=>this.setDimensions(id,d,{fromPreview:true}),onTask:t=>view.task=t,releasePage:id=>id!==this.activeId});if(drawn&&alive()){if(canvas!==view.canvas){canvas.className=view.canvas.className;canvas.style.cssText=view.canvas.style.cssText;view.canvas.replaceWith(canvas);view.canvas.width=1;view.canvas=canvas;}view.element.classList.add('rendered');}}
  catch(e){if(alive()){view.element.classList.add('failed');}}
 }
 maybeSelect(){
  if(!this.enabled||!this.doc||!this.rows.length)return;
  const y=this.area.scrollTop,h=this.area.clientHeight,active=this.rows.find(r=>r.key===this.activeKey),visible=active?Math.max(0,Math.min(active.top+active.h,y+h)-Math.max(active.top,y)):0;
  if(active&&visible>=Math.min(h,active.h)*.18)return;
  const row=this.rows[firstAfter(this.rows,y+h/2)];if(row&&row.key!==this.activeKey)this.request(row.id,true,row.key);
 }
 request(id,fromScroll,key=null){
  if(this.enabled&&this.activeId===id&&key&&key!==this.activeKey){if(!this.hasActiveInput())this.showSlice(key);return Promise.resolve();}
  if(!this.enabled||this.activeId===id||!this.doc?.pages.some(p=>p.id===id))return;
  if(!this.canSelect()){this.pending={id,fromScroll,key};return;}
  this.pending=null;if(key)this.activeKey=key;this.fromScroll=fromScroll?id:null;return Promise.resolve(this.onSelect(id)).catch(this.report);
 }
 replay(){
  if(!this.enabled||!this.canSelect())return;
  if(this.geometryPending.size){for(const [id,dim] of this.geometryPending)this.setDimensions(id,dim);this.geometryPending.clear();}
  if(this.pending){const p=this.pending;this.pending=null;if(p.fromScroll)this.maybeSelect();else this.request(p.id,false,p.key);}
 }
}
