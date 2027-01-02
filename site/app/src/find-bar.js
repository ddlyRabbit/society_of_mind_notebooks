// Find in the open notebook or PDF: one small box over the page. Typing marks
// every match; Enter, Shift+Enter or the arrows step through them.
import {extractPdfPage,searchRecognizer} from './search-content.js';
import {unaccent} from './search-index.js';
import {planTextRegions} from './page-cleanup.js';
import {pageGeometry} from './paper.js';
import {textLayout,captionLayout,rowWidth,onSheet} from './objects.js';
const MAX=2000,fold=t=>unaccent(String(t).normalize('NFKC').toLocaleLowerCase());
/** Every place a word or phrase starts in a text. Spaces match any spacing. */
export function occurrences(text,query){
 const q=fold(query).trim().replace(/\s+/g,' ');if(!q)return [];
 // Fold one character at a time so positions still refer to the original text.
 let plain='';const at=[];for(let i=0,space=false;i<text.length;){const ch=String.fromCodePoint(text.codePointAt(i));if(/\s/.test(ch)){if(!space){plain+=' ';at.push(i);}space=true;}else{space=false;for(const f of fold(ch)){plain+=f;for(let k=0;k<f.length;k++)at.push(i);}}i+=ch.length;}
 at.push(text.length);const out=[];for(let i=plain.indexOf(q);i>=0&&out.length<MAX;i=plain.indexOf(q,i+q.length))out.push([at[i],at[i+q.length]??text.length]);return out;
}
/** pieces: [{text,x,y,w,h}] in reading order. A match may run over several. */
// PDF text arrives in fragments; only a visible space between two is a space.
const pdfGap=(p,n)=>n&&Math.abs(n.y-p.y)<p.h*.5&&n.x-(p.x+p.w)<p.h*.18?'':' ';
export function matchPieces(pieces,query,gap=()=>' ',measure=(p,n)=>p.w*n/Math.max(1,p.text.length)){
 let text='';const starts=[];for(const [i,p] of pieces.entries()){starts.push(text.length);text+=p.text+gap(p,pieces[i+1]);}
 return occurrences(text,query).map(([a,z])=>pieces.flatMap((p,i)=>{const s=Math.max(0,a-starts[i]),e=Math.min(p.text.length,z-starts[i]);if(e<=s)return [];const left=measure(p,s);return [{x:p.x+left,y:p.y,w:Math.max(.002,measure(p,e)-left),h:p.h}];})).filter(boxes=>boxes.length);
}
export function mountFindBar({bar,area,continuous,getDoc,getPdf,readInk,inkIds,panels,report}){
 const input=bar.querySelector('input'),count=bar.querySelector('output'),layer=document.createElement('div'),measureCtx=document.createElement('canvas').getContext('2d');layer.className='find-layer';
 const pdfText=new WeakMap(),inkText=new Map();let open=false,matches=[],index=-1,run=0,timer=0,controller=null,docId=null;
 const pageMatches=[];// [{pageId,boxes}] for page content; DOM matches are rebuilt each time
 const objectPieces=(o,W,H)=>{
  measureCtx.save();try{const {rows}=textLayout(measureCtx,o,W,H);return rows.map(r=>({text:r.text,x:o.x+r.x/W,y:o.y+r.top/H,w:o.w,h:r.size*1.35/H,row:r}));}finally{measureCtx.restore();}};
 const rowMeasure=W=>(p,n)=>rowWidth(measureCtx,p.row,n)/W;
 function domMatches(query){
  const out=[];for(const root of panels()){
   const base=root.offsetTop,nodes=[...root.querySelectorAll('.meeting-title,.meeting-detail li,.meeting-detail p,.meeting-detail h4')].filter(n=>!n.classList.contains('muted'));
   for(const input of root.querySelectorAll('.meeting-pad input'))if(occurrences(input.value,query).length)out.push({top:base,left:0,node:input});
   for(const n of nodes){const t=n.firstChild;if(t?.nodeType!==3)continue;for(const [a,z] of occurrences(t.data,query)){const range=document.createRange();range.setStart(t,a);range.setEnd(t,Math.min(z,t.length));out.push({top:base+1,left:0,range,node:n});}}
  }return out;
 }
 // Order everything from the top of the notebook to the bottom.
 function collect(query){
  const list=pageMatches.map(m=>{const b=continuous.boxOf(m.pageId,m.boxes[0]);return b&&{...m,top:b.top,left:b.left};}).filter(Boolean);
  let n=0;for(const m of domMatches(query))list.push({...m,left:n++*1e-3});
  return list.sort((a,b)=>a.top-b.top||a.left-b.left).slice(0,MAX);
 }
 function draw(){
  if(!open)return;if(layer.parentNode!==continuous.root)continuous.root.append(layer);const marks=[];
  for(const [i,m] of matches.entries())if(m.boxes)for(const b of m.boxes){const r=continuous.boxOf(m.pageId,b);if(!r)continue;const d=document.createElement('i');Object.assign(d.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});if(i===index)d.className='current';marks.push(d);}
  layer.replaceChildren(...marks);
  if(globalThis.CSS?.highlights&&globalThis.Highlight){const ranges=matches.filter(m=>m.range);CSS.highlights.set('find',new Highlight(...ranges.map(m=>m.range)));const now=matches[index];if(now?.range)CSS.highlights.set('find-current',new Highlight(now.range));else CSS.highlights.delete('find-current');}
  count.textContent=!input.value.trim()?'':matches.length?(index+1)+' of '+matches.length+(matches.length===MAX?'+':''):controller?'…':'None';
 }
 function show(i){
  if(!matches.length)return;index=(i+matches.length)%matches.length;const m=matches[index],pad=area.clientHeight*.35;
  if(m.node){for(let d=m.node.closest('details');d;d=d.parentElement.closest('details'))d.open=true;
   requestAnimationFrame(()=>{const r=(m.range||m.node).getBoundingClientRect(),a=area.getBoundingClientRect();if(r.top<a.top+50||r.bottom>a.bottom-30)area.scrollTop+=r.top-a.top-pad;});}
  else{const b=continuous.boxOf(m.pageId,m.boxes[0]);if(b.top<area.scrollTop+50||b.top+b.height>area.scrollTop+area.clientHeight-30)area.scrollTop=Math.max(0,b.top-pad);if(b.left<area.scrollLeft||b.left+b.width>area.scrollLeft+area.clientWidth)area.scrollLeft=Math.max(0,b.left-60);}
  draw();
 }
 function refresh(query,keep=true){
  const old=keep?matches[index]:null;matches=collect(query);
  if(old)index=matches.findIndex(m=>m.boxes?m.boxes===old.boxes:m.node===old.node&&m.range?.startOffset===old.range?.startOffset);
  if(!old||index<0){const at=matches.findIndex(m=>m.top>=area.scrollTop);index=matches.length?Math.max(0,at):-1;if(!keep&&matches.length){show(index);return;}}
  draw();
 }
 async function search(){
  const doc=getDoc(),query=input.value,mine=++run;controller?.abort();const ctl=controller=new AbortController(),alive=()=>open&&mine===run&&getDoc()?.id===doc?.id;pageMatches.length=0;docId=doc?.id;
  if(!doc||query.trim().length<1){controller=null;matches=[];index=-1;draw();return;}
  const add=(pageId,groups)=>{for(const boxes of groups)if(pageMatches.length<MAX)pageMatches.push({pageId,boxes});};
  for(const p of doc.pages){const g=continuous.dimensions.get(p.id)||pageGeometry(p),W=1000,H=1000*g.height/g.width,view=onSheet(measureCtx,doc,p.id,W,H,id=>continuous.joined(id)).out;
   for(const o of doc.objects||[]){if(o.pageId!==p.id)continue;if(o.caption){measureCtx.save();const c=captionLayout(measureCtx,o,W,H),wide=r=>measureCtx.measureText(r).width;add(p.id,matchPieces(c.rows.map(r=>({text:r.text,x:(o.x*W+o.w*W/2-r.width/2)/W,y:(o.y*H+o.h*H+r.top)/H,w:r.width/W,h:c.size*1.35/H})),query,undefined,(piece,n)=>{measureCtx.font=c.font;return wide(piece.text.slice(0,n))/W;}));measureCtx.restore();}
    if(o.kind!=='text')continue;
    if(o.cleanup)add(p.id,matchPieces(o.cleanup.lines.map(l=>({text:l.text,x:l.x,y:l.y,w:l.w,h:l.h})),query));else add(p.id,matchPieces(objectPieces(view.get(o.id)||o,W,H),query,undefined,rowMeasure(W)));}}
  refresh(query,false);
  try{
   const pdf=doc.type==='pdf'?getPdf():null;
   if(pdf){let cache=pdfText.get(pdf);if(!cache)pdfText.set(pdf,cache=new Map());let shown=performance.now();
    for(const [i,p] of doc.pages.entries()){
     if(!cache.has(i)){const {entries}=await extractPdfPage(pdf,i+1);cache.set(i,entries.filter(e=>e.rect).map(e=>({text:e.text,...e.rect})));}
     if(!alive())return;const before=pageMatches.length;add(p.id,matchPieces(cache.get(i),query,pdfGap));
     if(pageMatches.length>before&&(before===0||performance.now()-shown>250)){shown=performance.now();refresh(query,matches.length>0);}
    }}
   await handwriting(doc,query,ctl.signal,alive,add);
  }catch(e){if(alive()&&e?.name!=='AbortError')report(e);}
  finally{if(alive()){controller=null;refresh(query,matches.length>0);}}
 }
 // Handwriting is read once per page and kept until its strokes change.
 async function handwriting(doc,query,signal,alive,add){
  let engine=null;try{
   const withInk=new Set(await inkIds(doc));
   for(const p of doc.pages){
    if(!withInk.has(p.id))continue;const strokes=await readInk(doc,p);if(!alive())return;const mark=strokes.map(s=>s.id).join();let known=inkText.get(p.id);
    if(known?.mark!==mark){
     const groups=planTextRegions(strokes);if(!groups.length)continue;engine??=await searchRecognizer('en-US',signal)||false;if(!engine)return;if(!alive())return;
     const g=continuous.dimensions.get(p.id)||pageGeometry(p),pieces=[];for(const group of groups){const r=await engine.recognize(group.strokes,{pageWidth:g.width,pageHeight:g.height}).catch(()=>null);if(!alive())return;if(r?.text)pieces.push({text:r.text,...group.geometry});}
     inkText.set(p.id,known={mark,pieces});
    }
    const before=pageMatches.length;add(p.id,known.pieces.flatMap(piece=>matchPieces([piece],query)));if(pageMatches.length>before)refresh(query,matches.length>0);
   }
  }finally{engine&&engine.stop();}
 }
 const step=by=>{if(open&&matches.length)show(index+by);};
 function start(){if(!getDoc())return;open=true;bar.hidden=false;input.focus();input.select();if(input.value.trim())void search();}
 function close(){if(!open)return;open=false;run++;clearTimeout(timer);controller?.abort();controller=null;bar.hidden=true;layer.remove();matches=[];index=-1;globalThis.CSS?.highlights?.delete('find');globalThis.CSS?.highlights?.delete('find-current');}
 input.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(()=>void search(),140);});
 bar.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();step(e.shiftKey?-1:1);}else if(e.key==='Escape'){e.preventDefault();close();area.focus({preventScroll:true});}e.stopPropagation();});
 bar.querySelector('[data-find=prev]').onclick=()=>step(-1);bar.querySelector('[data-find=next]').onclick=()=>step(1);bar.querySelector('[data-find=close]').onclick=close;
 // Ctrl or ⌘, not both: ⌃⌘F is full screen on a Mac.
 document.addEventListener('keydown',e=>{if(e.ctrlKey!==e.metaKey&&!e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='f'&&getDoc()&&!document.querySelector('dialog[open]')){e.preventDefault();start();}});
 return {start,close,layout:draw,get open(){return open;},changed(){if(open){if(getDoc()?.id!==docId)close();else{clearTimeout(timer);timer=setTimeout(()=>void search(),400);}}}};
}
