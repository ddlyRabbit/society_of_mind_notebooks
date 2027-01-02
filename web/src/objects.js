import {projectPageCleanup} from './page-cleanup.js';
import {sha256} from './library.js';
import {listMark,parseLine,formatLine,numberLines,toggleTodo,readCells,writeCells,changeColumns,hasInline,parseInline,sameStyle,writeInline,plainInlineText,stripInline,copyCells,pasteCells,LIST_INDENT,MAX_DEPTH,MAX_COLUMNS} from './text-blocks.js';
import {sharedText,openReference} from './study.js';
import {openCamera} from './camera.js';
import {mergeText,mergeCells,BOTH_KEPT} from './keep-both.js';
import {ObjectHistory} from './object-history.js';
import {MAX_AUDIO_BYTES,SHORT_AUDIO_MS,finalizeRecording,recorderOptions} from './audio.js';
import {stayAwake} from './stay-awake.js';
import {FONTS,DEFAULT_FONT,ensureFonts} from './fonts.js';
import {pageGeometry} from './paper.js';
import {MAX_IMAGE_BYTES,MAX_IMAGE_INPUT_BYTES,MAX_IMAGE_PIXELS,MAX_PHOTO_PIXELS,MAX_CAPTION,imageInfo,validateAsset,objectGeometry} from './object-model.js';
// What someone sets on a text box by hand; its height follows from the words.
const SPOT=['x','y','w'],OWN=['color','fontSize','fontFamily','align','bold','italic',...SPOT];
const familyCss=id=>(Object.hasOwn(FONTS,id)?FONTS[id]:FONTS.sans).css;
const inlineStyle=node=>{
 const style={};
 for(let el=node?.nodeType===3?node.parentElement:node;el&&!el.hasAttribute('contenteditable');el=el.parentElement){
  if(el.dataset.color)style.color??=el.dataset.color;
  if(el.dataset.face)style.fontFamily??=el.dataset.face;
  if(el.dataset.size)style.fontSize??=Number(el.dataset.size);
 }
 return style;
};
function styledSpan(style,child){
 const span=html('span');
 if(style.color){span.dataset.color=style.color;span.style.color=style.color;}
 if(style.fontFamily){span.dataset.face=style.fontFamily;span.style.fontFamily=familyCss(style.fontFamily);}
 if(style.fontSize){span.dataset.size=style.fontSize;span.style.fontSize='calc(var(--unit) * '+style.fontSize+')';}
 span.append(child);return span;
}
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const cleanName=s=>String(s||'Screenshot').trim().slice(0,180)||'Image';
const html=(tag,attrs={},text)=>{const node=document.createElement(tag);for(const [k,v] of Object.entries(attrs)){if(k==='class')node.className=v;else node.setAttribute(k,v);}if(text!==undefined)node.textContent=text;return node;};
const readFile=async f=>new Uint8Array(await f.arrayBuffer());
function blobFromCanvas(canvas,mime,quality){return new Promise((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(Error('Could not prepare image')),mime,quality));}
async function decodeImage(bytes,mime,smaller=null){
 const blob=new Blob([bytes],{type:mime});
 if(typeof createImageBitmap==='function'){try{return await createImageBitmap(blob,{imageOrientation:'from-image',...(smaller?{resizeWidth:smaller,resizeQuality:'high'}:{})});}catch{}}
 const url=URL.createObjectURL(blob);
 try{return await new Promise((ok,fail)=>{const image=new Image();image.onload=()=>ok(image);image.onerror=()=>fail(Error('Invalid image data'));image.src=url;});}finally{URL.revokeObjectURL(url);}
}
// Web pages often give WebP or GIF. They are kept as PNG, the first picture of a moving one; the size is checked once it is open.
const otherPicture=b=>{const at=(i,s)=>[...s].every((c,k)=>b[i+k]===c.charCodeAt(0));return b.length>16&&(at(0,'RIFF')&&at(8,'WEBP')||at(0,'GIF8'))?{mime:'image/png',width:0,height:0,from:b[0]===71?'image/gif':'image/webp'}:null;};
export async function prepareImage(file){
 if(!file||file.size>MAX_IMAGE_INPUT_BYTES)throw Error('Image exceeds the 64 MB import limit');
 const input=await readFile(file),info=otherPicture(input)||imageInfo(input,MAX_PHOTO_PIXELS);
 let img=await decodeImage(input,info.from||info.mime,info.width*info.height>MAX_IMAGE_PIXELS?2400:null);
 try{
  const originalW=img.width,originalH=img.height;
  if(!originalW||!originalH||originalW*originalH>MAX_PHOTO_PIXELS)throw Error('Image dimensions exceed the safe limit');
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
 return {kind:'text',x:.09,y:.09,w:.78,h:.25,text:String(text),color:'#252342',fontSize:.0165,fontFamily:DEFAULT_FONT,bold:false,italic:false,align:'left',...opts};
}
export function createImageObject(image,pageAspect=595.28/841.89,opts={}){
 const aspect=image.pixelWidth/image.pixelHeight/pageAspect;
 let w=.75,h=w/aspect;if(h>.64){h=.64;w=h*aspect;}
 return {kind:'image',x:(1-w)/2,y:.1,w:Math.max(.01,w),h:Math.max(.01,h),assetHash:image.assetHash,assetSize:image.assetSize,mime:image.mime,pixelWidth:image.pixelWidth,pixelHeight:image.pixelHeight,name:image.name,...opts};
}
/** Larger or smaller around its own middle, never off the page. */
export function scaleObject(o,by){
 const s=clamp(by,Math.max(.06/o.w,.02/o.h),Math.min(1/o.w,1/o.h)),w=Math.min(1,o.w*s),h=Math.min(1,o.h*s);
 return objectGeometry({x:clamp(o.x+(o.w-w)/2,0,1-w),y:clamp(o.y+(o.h-h)/2,0,1-h),w,h});
}
/** Where an item held at this box, in notebook pixels, lands: whole on one page, the one that takes it with the smallest step.
 * rows are the pages as they are laid out, a page with a meeting in it being two of them. */
export function landingSpot(rows,layoutWidth,{left,top,width,height:own,foot=0,least=null}){
 // A note needs room only for its first row: it goes on over the edge of a page.
 if(!rows.length)return null;const height=least??own+foot,free=clamp(top,rows[0].top,Math.max(rows[0].top,rows.at(-1).top+rows.at(-1).h-height));let best=null;
 for(const whole of [false,true]){
  for(const row of rows){
   // Where no stretch of page is tall enough for it, it may lie across a meeting; that then moves down.
   const from=whole?row.top-row.start*row.fullH:row.top,room=whole?row.fullH:row.h;if(!whole&&room<height-.5)continue;
   const at=clamp(free,from,Math.max(from,from+room-height)),off=Math.abs(at-free);if(!best||off<best.off)best={row,at,off};
  }if(best)break;
 }
 const {row,at}=best,w=Math.min(1,width/row.w),h=Math.min(1,own/row.fullH),edge=(layoutWidth-row.w)/2,x=clamp((left-edge)/row.w,0,1-w),y=clamp(row.start+(at-row.top)/row.fullH,0,Math.max(0,1-(least===null?h+foot/row.fullH:least/row.fullH)));
 return {pageId:row.id,x,y,w,h,left:edge+x*row.w,top:at,free};
}
export function updateObjectGeometry(object,dx,dy,mode='move'){
 if(mode==='resize'){let w=clamp(object.w+dx,.01,1-object.x),h=clamp(object.h+dy,.01,1-object.y);
  if(object.kind==='image'){const ratio=object.w/object.h;if(Math.abs(dx)>=Math.abs(dy*ratio))h=w/ratio;else w=h*ratio;const scale=Math.min(1,(1-object.x)/w,(1-object.y)/h);w*=scale;h*=scale;if(w<.01||h<.01)return objectGeometry(object);}
  return objectGeometry({x:object.x,y:object.y,w,h});
 }
 return objectGeometry({x:clamp(object.x+dx,0,1-object.w),y:clamp(object.y+dy,0,1-object.h),w:object.w,h:object.h});
}
export const durationText=ms=>{const seconds=Math.max(0,Math.floor(ms/1000)),hours=Math.floor(seconds/3600),two=n=>String(n).padStart(2,'0');return (hours?hours+':'+two(Math.floor(seconds/60)%60):Math.floor(seconds/60))+':'+two(seconds%60);};
export function createAudioObject(audio){return {kind:'audio',x:.09,y:.82,w:.62,h:.09,name:'Voice note',assetHash:audio.assetHash,assetSize:audio.bytes.length,mime:audio.mime,durationMs:Math.min(SHORT_AUDIO_MS,audio.durationMs),...(audio.durationMs>SHORT_AUDIO_MS?{longMs:Math.round(audio.durationMs)}:{})};}
/** First fit, top to bottom. Candidate rows are formed by existing object bottoms,
 * then horizontal intervals are swept in O(n²), with notebook margins and gap. */
export function findPlacement(objects,w,h,{margin=.055,gap=.027,near=null}={}){
 if(!Number.isFinite(w)||!Number.isFinite(h)||w<.01||h<.01||w>1-margin*2||h>1-margin*2)return null;
 const rows=[...(near==null?[]:[near,...objects.map(o=>o.y-gap-h)]),margin,...objects.map(o=>o.y+o.h+gap)].filter(y=>y>=margin&&y+h<=1-margin+1e-9).sort((a,b)=>near==null?a-b:Math.abs(a-near)-Math.abs(b-near));
 for(const y of rows){
  const blockers=objects.filter(o=>y<o.y+o.h+gap-1e-8&&y+h>o.y-gap+1e-8).map(o=>[o.x-gap,o.x+o.w+gap]).sort((a,b)=>a[0]-b[0]);let x=margin;
  for(const [left,right] of blockers){if(x+w<=left+1e-9)break;if(x<right)x=right;}
  if(x+w<=1-margin+1e-9)return {x:Math.max(0,x),y,w,h};
 }
 return null;
}
function placeObject(doc,page,object,near=null,taken=(doc.objects||[]).filter(o=>o.pageId===page.id&&!o.paperBackground)){
 let geom=findPlacement(taken,object.w,object.h,{near}),shrank=false;
 if(!geom&&object.kind==='image'){let w=object.w,h=object.h;for(let i=0;i<4&&!geom;i++){w*=.84;h*=.84;if(w<.2||h<.065)break;geom=findPlacement(taken,w,h,{near});if(geom)shrank=true;}}
 // A full page still takes it, on top, where the person is looking. fits: false says so.
 const fits=!!geom;geom??={x:clamp(object.x,0,1-object.w),y:clamp(near??.1,0,1-object.h),w:object.w,h:object.h};return {value:{...object,...geom},shrank,fits};
}
export function objectAt(objects,x,y){return [...objects].reverse().find(o=>x>=o.x&&x<=o.x+o.w&&y>=o.y&&y<=o.y+o.h)||null;}
function font(ctx,o,size){ctx.font=(o.italic?'italic ':'')+(o.bold?'700 ':'400 ')+size+'px '+familyCss(o.fontFamily);}
const fontsOf=objects=>objects.flatMap(o=>[...(o.kind==='text'?[o.fontFamily,...[...(o.text||"").matchAll(/<fmt:[^,>]*,([a-z0-9-]+),/g)].map(m=>m[1]).filter(k=>Object.hasOwn(FONTS,k))]:[]),...(o.caption?[DEFAULT_FONT]:[])]);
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
// Headings are blue, dark to light. Words in a light colour stand on dark paper: there the blues are light enough to read.
const HEADING_BLUE=[null,'#123a7a','#2260b8','#3d84d9'],ON_DARK=[null,'#6ea6f2','#93bdf7','#b8d4fb'];
const light=c=>{const [r,g,b]=[1,3,5].map(i=>parseInt(c.slice(i,i+2),16));return r*.3+g*.59+b*.11>165;};
export const headingColor=(level,color)=>(light(color)?ON_DARK:HEADING_BLUE)[level]||color;
const HEAD=[null,1.7,1.35,1.12],TABLE_FILL='#fffdf8';
export {parseLine};
export function headingsOf(doc){
 const order=new Map((doc?.pages||[]).map((p,i)=>[p.id,i])),out=[];
 for(const o of doc?.objects||[]){if(o.kind!=='text'||o.cleanup||o.table||!order.has(o.pageId))continue;const lines=o.text.split('\n');lines.forEach((line,i)=>{const {level,text}=parseLine(line);if(level&&text.trim())out.push({level,text:stripInline(text.trim()),pageId:o.pageId,x:o.x,y:o.y+o.h*i/lines.length});});}
 return out.sort((a,b)=>order.get(a.pageId)-order.get(b.pageId)||a.y-b.y||a.x-b.x);
}
/** Wrap one stored line, or a table cell, keeping its bold and underlined words. */
const runSize=(o,r,size)=>r.fontSize?size*r.fontSize/o.fontSize:size;
function runFont(ctx,o,r,size){font(ctx,{...o,fontFamily:r.fontFamily||o.fontFamily,bold:o.bold||r.bold},runSize(o,r,size));}
function wrapStyled(ctx,styled,size,source,width){
 if(!hasInline(source))return wrapText(ctx,source,width).map(text=>({text}));
 const out=[],wide=(text,r)=>{runFont(ctx,styled,r,size);return ctx.measureText(text).width;};
 for(const para of source.split('\n')){
  // Words may change style part-way, so a word is a list of pieces.
  const words=[];let kind=null;for(const r of parseInline(para))for(const text of r.text.match(/\s+|\S+/gu)||[]){const k=/^\s/u.test(text);if(k!==kind)words.push([]);kind=k;words.at(-1).push({...r,text,width:wide(text,r)});}
  let line=[],used=0;const end=()=>{while(line.length&&!line.at(-1).text.trim())line.pop();if(line.length)line.at(-1).text=line.at(-1).text.trimEnd();const runs=[];for(const p of line){const last=runs.at(-1);if(last&&sameStyle(last,p))last.text+=p.text;else{const {width,...run}=p;runs.push(run);}}out.push({text:runs.map(r=>r.text).join(''),runs,height:runs.reduce((h,r)=>Math.max(h,runSize(styled,r,size)),size)});line=[];used=0;};
  for(const word of words){
   const w=word.reduce((n,p)=>n+p.width,0),space=!word[0].text.trim();if(used+w<=width){line.push(...word.map(p=>({...p})));used+=w;continue;}
   if(line.some(p=>p.text.trim()))end();else{line=[];used=0;}if(space)continue;if(w<=width){line=word.map(p=>({...p}));used=w;continue;}
   for(const p of word)for(const c of p.text){const cw=wide(c,p);if(used&&used+cw>width)end();line.push({...p,text:c});used+=cw;}
  }
  end();
 }return out;
}
/** Width of the first n characters of a laid-out row. */
export function rowWidth(ctx,r,n=Infinity){let at=0,x=0;for(const p of r.runs||[{text:r.text,bold:false}]){const text=p.text.slice(0,Math.max(0,n-at));at+=p.text.length;if(!text)continue;runFont(ctx,r.styled,p,r.baseSize||r.size);x+=ctx.measureText(text).width;}return x;}
/** Every row of text with its place inside the box, in pixels from the box corner. */
export function textLayout(ctx,object,width,height){
 const size=Math.max(1,object.fontSize*Math.min(width,height)),rows=[];if(object.table)return tableLayout(ctx,object,width,height,size);
 const pad=Math.max(2,size*.22),inner=Math.max(size*.25,object.w*width-pad*2);let top=pad;
 numberLines(object.text.split('\n').map(parseLine)).forEach((line,para)=>{
  const {level,text,list}=line,scale=HEAD[level]||1,styled=level?{...object,bold:true}:object,indent=list?Math.min(inner*.6,size*scale*LIST_INDENT*(line.depth+1)):0;font(ctx,styled,size*scale);
  for(const [i,part] of wrapStyled(ctx,styled,size*scale,(level?plainInlineText(stripInline(text)):text).trimEnd(),inner-indent).entries()){
   const baseSize=size*scale,h=part.height||baseSize;
   rows.push({...part,level,para,size:h,baseSize,styled,top,x:pad+indent,list,done:line.done,mark:list&&!i?line:null});top+=h*1.35;}
 });
 return {size,pad,rows,lines:rows.map(r=>r.text),lineHeight:size*1.35,requiredHeight:(top+pad)/height};
}
function tableLayout(ctx,object,width,height,size){
 const w=object.w*width,px=size*.35,py=size*.22,lefts=[0],tops=[0],rows=[];for(const c of object.table.widths)lefts.push(lefts.at(-1)+c*w);font(ctx,object,size);
 for(const [para,cells] of readCells(object.text,object.table.widths.length).entries()){
  let most=size;for(const [c,text] of cells.entries()){const lines=wrapStyled(ctx,object,size,text,Math.max(size*.25,lefts[c+1]-lefts[c]-px*2));font(ctx,object,size);let offset=0;for(const part of lines){const h=part.height||size;rows.push({...part,level:0,para,size:h,baseSize:size,styled:object,top:tops.at(-1)+py+offset*1.35,x:lefts[c]+px});offset+=h;}most=Math.max(most,offset);}
  tops.push(tops.at(-1)+most*1.35+py*2);
 }
 return {size,pad:0,rows,lines:rows.map(r=>r.text),lineHeight:size*1.35,grid:{lefts,tops},requiredHeight:tops.at(-1)/height};
}
/** Split text at the last row that fits, so a long note continues on the next page. */
export function splitOverflow(ctx,object,width,height){
 const {rows,pad,grid}=textLayout(ctx,object,width,height),limit=(1-object.y)*height-pad,paras=object.text.split('\n');
 if(grid){const cut=grid.tops.findIndex(t=>t>limit+1)-1;return cut<0?null:{first:paras.slice(0,cut).join('\n'),rest:paras.slice(cut).join('\n')};}
 const cut=rows.findIndex(r=>r.top+r.size*1.35>limit);if(cut<0)return null;if(cut===0)return {first:'',rest:object.text};
 const {para,level,list}=rows[cut],same=rows.slice(0,cut).filter(r=>r.para===para);
 // A list item moves whole; only one too long for a page is divided.
 if(list&&para>0)return {first:paras.slice(0,para).join('\n'),rest:paras.slice(para).join('\n')};
 const line=parseLine(paras[para]),part=text=>formatLine({...line,text});
 // Cut where the row ends, between two words or inside one that is longer than a row. Nothing is added or lost.
 let at=0;const runs=parseInline(line.text),plain=runs.map(r=>r.text).join('');for(const r of same)at=plain.indexOf(r.text,at)+r.text.length;const word=same.length>0&&/\s/.test(plain[at]||'');
 const slice=(from,to)=>{let n=0;const out=[];for(const r of runs){const text=r.text.slice(Math.max(0,from-n),Math.max(0,to-n));n+=r.text.length;if(text)out.push({...r,text});}return writeInline(out);};
 const first=[...paras.slice(0,para),...(same.length?[part(slice(0,at))]:[])].join('\n');
 const rest=[part(same.length?slice(word?at+1:at,Infinity):line.text),...paras.slice(para+1)].join('\n');
 return {first,rest,...(word?{word}:{})};
}
/** The first row of b would not have fitted on the last row of a: one line of words was cut there, and this is what stood between. */
function cutBetween(ctx,a,b,width,height,marked=false){
 const last=a.text.split('\n').at(-1),first=b.text.split('\n')[0],end=parseLine(last),start=parseLine(first);
 if(!end.text.trim()||!start.text.trim()||start.list||start.level!==end.level||end.list)return null;
 const size=Math.max(1,a.fontSize*Math.min(width,height))*(HEAD[end.level]||1),inner=a.w*width-Math.max(2,size*.22)*2,row=wrapStyled(ctx,end.level?{...a,bold:true}:a,size,end.text,inner).at(-1).text,words=stripInline(start.text);
 font(ctx,{...a,bold:a.bold||end.level>0},size);const wide=t=>ctx.measureText(t).width;
 if(marked)return wide(row+' '+words.split(/\s/)[0])>inner*.9?'':null;
 if(!/\s/.test(row.trim())&&wide(row+words[0])>inner)return '';
 return wide(row+' '+words.split(/\s/)[0])>inner&&!/[.!?:;]["')\]]*$/.test(row)&&/^[\p{Ll}\d(]/u.test(words)?' ':null;
}
/** A note that reached the foot of a page goes on in a box of its own at the head of the next one. Together they are one note. */
export function goesOn(a,b){
 return a.kind==='text'&&b.kind==='text'&&!a.cleanup&&!b.cleanup&&Math.abs(a.x-b.x)<.002&&Math.abs(a.w-b.w)<.002&&a.fontSize===b.fontSize&&a.fontFamily===b.fontFamily&&a.color===b.color&&a.align===b.align&&a.table?.widths.length===b.table?.widths.length&&(Math.abs(b.y-.004)<.0005||Math.abs(b.y-.035)<.0005&&Math.abs(b.x-.06)<.0005)&&(a.y+a.h>.9||/[ \n]$/.test(a.text));
}
/** A note with every box it has on the pages before and after this one, in order. */
export function noteChain(doc,o){
  if(!o.id||o.kind!=='text'||o.cleanup||doc?.type!=='notebook')return [o];const pages=doc.pages,at=pages.findIndex(p=>p.id===o.pageId),on=i=>pages[i]?(doc.objects||[]).filter(x=>x.pageId===pages[i].id&&x.kind==='text'):[],all=[o];
  for(let i=at-1;i>=0;i--){const a=on(i).filter(x=>goesOn(x,all[0])).sort((x,y)=>y.y-x.y)[0];if(!a)break;all.unshift(a);}
  for(let i=at+1;i<pages.length;i++){const b=on(i).filter(x=>goesOn(all.at(-1),x)).sort((x,y)=>x.y-y.y)[0];if(!b)break;all.push(b);}
  return all;
}
const tallness=new WeakMap();
/** What to draw of the notes of a page on the screen, where a notebook has no page edges: the rows of a note stand evenly over
 * the edge. Stored places, and a PDF, keep to the pages. joined(id): nothing stands between that page and the one before it. */
export function onSheet(ctx,doc,pageId,w,h,joined=()=>true){
 const at=doc?.pages.findIndex(p=>p.id===pageId)??-1,out=new Map(),peeks=[];if(at<0||doc.type!=='notebook')return {out,peeks};
 const ratio=id=>{const g=pageGeometry(doc.pages.find(p=>p.id===id));return g.height/g.width;},rows=o=>{const kept=tallness.get(o);if(kept?.ratio===h/w)return kept.v;const H=1000*h/w,l=textLayout(ctx,o,1000,H),v={end:l.requiredHeight-l.pad/H,pad:l.pad/H};tallness.set(o,{ratio:h/w,v});return v;};
 for(const o of doc.objects||[]){
  if(o.kind!=='text'||o.cleanup||o.pageId!==pageId&&o.pageId!==doc.pages[at+1]?.id)continue;const chain=noteChain(doc,o),n=chain.indexOf(o);if(n<1)continue;let y=chain[0].y;
  for(let i=1;i<=n;i++){const a=chain[i-1],b=chain[i],same=joined(b.pageId)&&Math.abs(ratio(a.pageId)-ratio(b.pageId))<.001;y=same?Math.min(b.y,y+rows(a).end-1-rows(b).pad):b.y;}
  if(o.pageId===pageId)out.set(o.id,{...o,y});else if(y<0)peeks.push({...o,y:y+1});
 }
 return {out,peeks};
}
/** The words of two such boxes as they stood before the page cut them. A space or an empty line at the end of the first says how. */
export function joinText(ctx,a,b,width,height){
 if(a.table)return a.text+'\n'+b.text;if(/\n$/.test(a.text))return a.text+b.text;
 const between=cutBetween(ctx,a,b,width,height,/ $/.test(a.text));if(between===null)return a.text+'\n'+b.text;
 // Each part of a line that was cut carries the mark of its heading or list.
 const end=parseLine(a.text.split('\n').at(-1)),[first,...more]=b.text.split('\n'),start=parseLine(first),same=end.level===start.level&&end.list===start.list;
 return a.text+between+[same?start.text:first,...more].join('\n');
}
// One note stores this many characters at most.
const MAX_WORDS=16000;
/** The beginning of a text that one note can hold, up to the end of a line or a word, and what comes after it. */
function headOf(text,table){
 if(text.length<=MAX_WORDS)return [text,''];const line=text.lastIndexOf('\n',MAX_WORDS),space=text.lastIndexOf(' ',MAX_WORDS),at=line>0?line:!table&&space>0?space:MAX_WORDS;return [text.slice(0,at),text.slice(at)];
}
const wholeLine=(text,first)=>text.startsWith(first+'\n');
/** As much of a text as a note shows before its page ends, and the rest. A first part that is empty: nothing fits here. */
export function fillPage(ctx,object,text,width,height){
 const [head,more]=headOf(text,object.table),split=splitOverflow(ctx,{...object,text:head},width,height);if(split){
  // How the two parts belong together stays readable from the first one: see joinText.
  const {first,rest,word}=split,own=wholeLine(text,first),mark=!first||object.table?'':word?' ':own&&(/(^|\n| )$/.test(first)||cutBetween(ctx,{...object,text:first},{text:rest},width,height)!==null)?'\n':'';
  return {first:first+mark,rest:rest+more};
 }
 return {first:head,rest:object.table?more.replace(/^\n/,''):more.replace(/^[\n ]/,'')};
}
/** The caption under a table or picture, centred and wrapped to its width. */
export function captionLayout(ctx,o,width,height){
 const size=Math.max(1,.0145*Math.min(width,height)),font='400 '+size+'px '+familyCss(DEFAULT_FONT);ctx.font=font;let top=size*.45;const rows=wrapText(ctx,o.caption||'',Math.max(size*4,o.w*width)).map(text=>{const r={text,top,width:ctx.measureText(text).width};top+=size*1.35;return r;});return {size,font,rows,height:o.caption?(top+size*.2)/height:0};
}
const todoBox=r=>({x:r.x-r.size*1.28,y:r.top+r.size*.2,s:r.size*.92});
function drawMark(ctx,r,x,y,color){
 const m=r.mark,s=r.size;ctx.save();ctx.fillStyle=ctx.strokeStyle=color;
 if(m.list==='number'){font(ctx,r.styled,s);ctx.textAlign='right';ctx.fillText(listMark(m.n,m.depth),x+r.x-s*.4,y+r.top+s*.17);}
 else if(m.list==='bullet'){ctx.beginPath();ctx.arc(x+r.x-s*.8,y+r.top+s*.68,s*.14,0,7);ctx.lineWidth=s*.07;if(m.depth%2)ctx.stroke();else ctx.fill();}
 else{const b=todoBox(r);ctx.lineWidth=Math.max(1,s*.08);ctx.lineJoin=ctx.lineCap='round';ctx.beginPath();ctx.roundRect(x+b.x,y+b.y,b.s,b.s,s*.16);if(m.done){ctx.fillStyle=ctx.strokeStyle='#4d418d';ctx.fill();ctx.stroke();ctx.strokeStyle='#fff';ctx.lineWidth=s*.12;ctx.beginPath();ctx.moveTo(x+b.x+b.s*.22,y+b.y+b.s*.52);ctx.lineTo(x+b.x+b.s*.43,y+b.y+b.s*.73);ctx.lineTo(x+b.x+b.s*.79,y+b.y+b.s*.29);}ctx.stroke();}
 ctx.restore();
}
// Screen-only presentation. Keep authored coordinates and export metrics unchanged.
// Never reflow a table, ink recognition result or interactive checkbox target.
export function phoneTextLayout(ctx,o,w,h,cssWidth){
 const unit=Math.min(w,h)*cssWidth/w;
 if(unit>0&&unit*o.fontSize<14&&!o.table&&!o.cleanup&&!/^(?:  ){0,3}- \[([ xX])\] /m.test(o.text)){
  const larger=textLayout(ctx,{...o,fontSize:16/unit},w,h);
  if(larger.requiredHeight<=o.h)return larger;
 }
 return textLayout(ctx,o,w,h);
}
function renderObject(ctx,o,w,h,image,placeholder=true,projection=null,phoneWidth=0){
 const x=o.x*w,y=o.y*h,bw=o.w*w,bh=o.h*h;ctx.save();ctx.beginPath();ctx.rect(x,y,bw,bh);ctx.clip();
 if(o.cleanup&&projection&&!projection.fallback.has(o.id)){
  for(const line of projection.lines.get(o.id)||[]){let size=Math.max(1,line.h*h*.78);ctx.fillStyle=o.color;ctx.textBaseline='middle';ctx.textAlign='left';ctx.font='400 '+size+'px Caveat, cursive';const measured=ctx.measureText(line.text).width;if(measured>line.w*w&&measured>0){size*=line.w*w/measured;ctx.font='400 '+Math.max(1,size)+'px Caveat, cursive';}ctx.fillText(line.text,line.x*w,line.y*h+line.h*h*.5);}
 }
 else if(o.kind==='image'){if(image)ctx.drawImage(image,x,y,bw,bh);else if(placeholder){ctx.fillStyle='#efedf4';ctx.fillRect(x,y,bw,bh);ctx.fillStyle='#555467';ctx.font=Math.max(10,w*.025)+'px system-ui';ctx.fillText('Image unavailable offline',x+6,y+20,bw-12);}}
 else if(o.kind==='audio'){
  ctx.fillStyle='#eeebf8';ctx.fillRect(x,y,bw,bh);ctx.fillStyle='#54478b';ctx.font='600 '+Math.max(9,Math.min(w*.026,bh*.32))+'px system-ui';ctx.textBaseline='middle';
  ctx.fillText('▶ Voice note · '+durationText(o.longMs||o.durationMs),x+bw*.06,y+bh*.5,bw*.88);
 }
 else{
  const {pad,rows,grid}=phoneWidth?phoneTextLayout(ctx,o,w,h,phoneWidth):textLayout(ctx,o,w,h);ctx.fillStyle=o.color;ctx.textBaseline='top';
  if(grid){ctx.save();ctx.fillStyle=TABLE_FILL;ctx.fillRect(x,y,bw,Math.min(bh,grid.tops.at(-1)));ctx.strokeStyle='#8a8794';ctx.lineWidth=Math.max(1,w/900);const l=ctx.lineWidth/2,end=grid.tops.at(-1);ctx.beginPath();for(const t of grid.tops){const v=clamp(t,l,Math.max(l,bh-l));ctx.moveTo(x,y+v);ctx.lineTo(x+bw,y+v);}for(const t of grid.lefts){const v=clamp(t,l,bw-l);ctx.moveTo(x+v,y);ctx.lineTo(x+v,y+Math.min(bh,end));}ctx.stroke();ctx.restore();}
  for(const r of rows){
   if(r.top+r.size>bh+1)break;ctx.fillStyle=headingColor(r.level,o.color);const left=r.list||grid||o.align==='left';ctx.textAlign=left?'left':o.align;const tx=x+(left?r.x:o.align==='center'?bw/2:bw-pad);
   if(r.mark)drawMark(ctx,r,x,y,headingColor(r.level,o.color));if(r.done)ctx.globalAlpha=.55;const wide=rowWidth(ctx,r);
   if(!r.runs){font(ctx,r.styled,r.size);ctx.fillText(r.text,tx,y+r.top+r.size*.17);}
   else{let at=left?tx:tx-wide*(o.align==='center'?.5:1);ctx.textAlign='left';for(const p of r.runs){runFont(ctx,r.styled,p,r.baseSize||r.size);const w=ctx.measureText(p.text).width,em=runSize(r.styled,p,r.baseSize||r.size);ctx.fillStyle=p.color||headingColor(r.level,o.color);ctx.fillText(p.text,at,y+r.top+r.size*.17+(r.size-em)*.8);if(p.underline)ctx.fillRect(at,y+r.top+r.size*1.1,w,Math.max(1,r.size*.055));at+=w;}}
   if(r.done){ctx.fillRect(left?tx:tx-wide*(o.align==='center'?.5:1),y+r.top+r.size*.72,wide,Math.max(1,r.size*.06));ctx.globalAlpha=1;}
  }
 }
 ctx.restore();
 if(o.caption){ctx.save();const c=captionLayout(ctx,o,w,h);ctx.font=c.font;ctx.fillStyle='#4f4d5a';ctx.textAlign='center';ctx.textBaseline='top';for(const r of c.rows)ctx.fillText(r.text,x+bw/2,y+bh+r.top+c.size*.17);ctx.restore();}
}
/** The words of a typed note or a caption where renderObject draws them, as parts of the page. y: the line they stand on. */
export function objectWords(ctx,o,w,h){
 const out=[],x=o.x*w,y=o.y*h,bw=o.w*w,bh=o.h*h,add=(text,left,base,wide,size)=>{if(text.trim())out.push({text,x:left/w,y:base/h,width:wide/w,size:size/h});};
 if(o.kind==='text'&&!o.cleanup){
  const {pad,rows,grid}=textLayout(ctx,o,w,h);
  for(const r of rows){
   if(r.top+r.size>bh+1)break;const wide=rowWidth(ctx,r),tx=x+(r.list||grid||o.align==='left'?r.x:o.align==='center'?(bw-wide)/2:bw-pad-wide);let at=0;
   for(const word of r.text.match(/\S+\s*/gu)||[]){at=r.text.indexOf(word,at);const from=rowWidth(ctx,r,at);add(word,tx+from,y+r.top+r.size*.97,rowWidth(ctx,r,at+word.length)-from,r.size);at+=word.length;}
  }
 }
 if(o.caption){const c=captionLayout(ctx,o,w,h);for(const r of c.rows)add(r.text,x+(bw-r.width)/2,y+bh+r.top+c.size*.97,r.width,c.size);}
 return out;
}
async function imageFor(doc,o,readAsset){
 if(!readAsset)throw Error('Image source unavailable');
 const bytes=validateAsset(await readAsset(doc,o),o);
 if(await sha256(bytes)!==o.assetHash)throw Error('Image hash mismatch');
 return decodeImage(bytes,o.mime);
}
function pageObjects(doc,pageId){const objects=(doc.objects||[]).filter(o=>o.pageId===pageId),background=doc.pages?.find(p=>p.id===pageId)?.paper?.backgroundId;return objects.filter(o=>!o.paperBackground||o.id===background).sort((a,b)=>Number(b.paperBackground===true)-Number(a.paperBackground===true));}
export async function drawObjects(ctx,doc,pageId,w,h,readAsset,{strict=false,projection=null,phoneWidth=0,sheet=null}={}){
 await ensureFonts(fontsOf((doc.objects||[]).filter(o=>o.pageId===pageId)));
 const view=sheet?onSheet(ctx,doc,pageId,w,h,sheet.joined):null;if(view)for(const o of view.peeks)if(!sheet.hidden?.has(o.id))renderObject(ctx,o,w,h,null,true,projection,phoneWidth);
 for(const stored of pageObjects(doc,pageId)){
  const o=view?.out.get(stored.id)||stored;let image;try{if(o.kind==='image')image=await imageFor(doc,o,readAsset);}
  catch(error){if(strict)throw error;}
  try{renderObject(ctx,o,w,h,image,!strict,projection,phoneWidth);}finally{image?.close?.();}
 }
}
function addLabel(parent,title,control){const label=html('label',{class:'field'});label.append(html('span',{},title),control);parent.append(label);return control;}
function options(values,value){const select=html('select');for(const [v,label] of values){const option=html('option',{value:v},label);select.append(option);}select.value=String(value);return select;}
function formButton(title,fn,css=''){const b=html('button',{type:'button',class:css},title);b.addEventListener('click',fn);return b;}
const PICTURES='image/png,image/jpeg,.png,.jpg,.jpeg';
export class ObjectEditor {
 constructor({library,canvas,getDoc,getPage,readAsset,onChange,onSaved=()=>{},onClosed=()=>{},onGrow=()=>{},nextPage=async()=>null,turnTo=async()=>false,takenOn=async(doc,id)=>(doc.objects||[]).filter(o=>o.pageId===id&&!o.paperBackground),roomAt=async()=>null,wayFor=async()=>null,pages=()=>null,together=run=>run(),onPinch=()=>{},onRest=()=>{},canEdit=()=>true,report=console.error,toast=()=>{},onStyle=()=>{}}){
  Object.assign(this,{library,canvas,getDoc,getPage,readAsset,onChange,onSaved,onClosed,onGrow,nextPage,turnTo,takenOn,roomAt,wayFor,pages,together,onPinch,onRest,canEdit,report,toast,onStyle});this.textStyle={fontFamily:DEFAULT_FONT,fontSize:.0165};this.marks={bold:false,underline:false};this.history=new ObjectHistory(library);this.editing=null;this.pending=null;this.version=0;this.objects=[];this.images=new Map();this.selected=null;this.drag=null;this.lifted=null;this.leaving=new Set();this.docId=null;this.pageId=null;
  this.frame=canvas.parentElement;
  const hover=this.hoverBox=html('div',{class:'text-hover',hidden:'','aria-hidden':'true'});
  this.frame.append(hover);
  const hide=()=>{hover.hidden=true;};
  this.frame.addEventListener('pointerleave',hide);
  this.frame.addEventListener('pointerdown',hide);
  this.frame.addEventListener('pointermove',e=>{
   if(e.pointerType!=='mouse'||e.buttons||this.drag||this.editing||!this.hoverTargets)return hide();
   const p=this.point(e),o=objectAt(this.hoverTargets,p.x,p.y);
   if(!o||o.kind!=='text'||o.cleanup)return hide();
   Object.assign(hover.style,{left:o.x*100+'%',top:o.y*100+'%',width:o.w*100+'%',height:o.h*100+'%'});
   hover.hidden=false;
  });
  this.outline=html('div',{class:'object-selection',hidden:'', 'aria-hidden':'true'});this.outline.append(html('span',{class:'object-handle'}));this.frame.append(this.outline);
  this.holdCorner(this.outline.firstChild);this.watchPinch();
  this.bar=html('div',{class:'object-controls',hidden:''});
  this.editButton=formButton('Edit',()=>this.editSelected().catch(report));this.playButton=formButton('Play',()=>this.playSelectedAudio().catch(report));this.deleteButton=formButton('Delete',()=>this.deleteSelected().catch(report),'danger');this.bar.append(this.editButton,this.playButton,this.deleteButton);this.frame.append(this.bar);
  this.captionField=html('input',{class:'caption-field',hidden:'',placeholder:'Add a caption','aria-label':'Caption',maxlength:String(MAX_CAPTION)});this.captionField.addEventListener('pointerdown',e=>e.stopPropagation());this.captionField.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter'||e.key==='Escape'){e.preventDefault();this.captionField.blur();}});this.captionField.addEventListener('blur',()=>void this.saveCaption().catch(report));this.frame.append(this.captionField);
  this.file=html('input',{type:'file',accept:PICTURES,hidden:''});document.body.append(this.file);
  this.file.onchange=()=>{const f=this.file.files[0];this.file.value='';const dest=this.imageTarget;this.imageTarget=null;
   if(dest&&(dest.doc!==this.docId||dest.page!==this.pageId)){this.toast('Return to the original page to insert this image.');return;}
   if(f)this.insertImage(f,dest?.y).catch(report);};
  this.dialog=html('dialog',{class:'object-dialog'});document.body.append(this.dialog);
  this.recording=null;this.audioUrl=null;this.player=html('div',{class:'voice-player',hidden:''});this.audio=html('audio',{controls:'',preload:'metadata'});this.player.append(html('span',{},'Voice note'),this.audio,formButton('Close',()=>this.closePlayer()));(this.frame.closest('#editor')||document.body).append(this.player);
  this.dialog.addEventListener('close',()=>this.cancelRecording());
  // Only Cancel throws a voice note away. Back, Escape and the cross keep what was said.
  this.dialog.addEventListener('cancel',e=>{if(this.finishRecording())e.preventDefault();else this.cancelRecording();});
  window.addEventListener('pagehide',()=>{this.cancelRecording();this.closePlayer();});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'){
   // A phone stops the microphone of an app that is put away. A computer goes on recording behind other windows.
   if(document.body.classList.contains('android-notes')&&!this.finishRecording())this.cancelRecording();void this.commitText();}});
  document.addEventListener('paste',e=>{
   if(!this.canEdit()||!this.getDoc()||this.dialog.open||document.querySelector('dialog[open]')||e.target.closest?.('input,textarea,[contenteditable]'))return;
   const item=[...e.clipboardData?.items||[]].find(x=>/^image\/(png|jpeg|webp|gif)$/.test(x.type));
   if(item){e.preventDefault();const file=item.getAsFile();if(file)this.insertImage(file).catch(report);}
  });
 }
 getSelection(){return this.objects.find(o=>o.id===this.selected&&!o.paperBackground);}
 async show(doc,page,rawStrokes=[]){
  if(this.editing&&(this.editing.doc!==doc.id||this.editing.page!==page.id))await this.commitText();
  this.rawInk=rawStrokes;const version=++this.version,changed=this.docId!==doc.id||this.pageId!==page.id;if(changed)this.clearSelection();if(this.docId!==doc.id)this.closePlayer();
  this.docId=doc.id;this.pageId=page.id;this.objects=pageObjects(doc,page.id);this.cleanupProjection=projectPageCleanup(this.objects,rawStrokes);this.setDown();this.drag=null;if(!this.getSelection())this.clearSelection();
  const wanted=new Set(this.objects.filter(o=>o.kind==='image').map(o=>o.assetHash));for(const [key,image] of this.images)if(changed||!wanted.has(key)){image.close?.();this.images.delete(key);}
  await ensureFonts([DEFAULT_FONT,...fontsOf(this.objects)]);if(version!==this.version)return;this.paint();
  await Promise.all(this.objects.filter(o=>o.kind==='image'&&!this.images.has(o.assetHash)).map(async o=>{
   try{const image=await imageFor(doc,o,this.readAsset);if(version!==this.version){image.close?.();return;}const prior=this.images.get(o.assetHash);if(prior)image.close?.();else this.images.set(o.assetHash,image);}
   catch{/* Placeholder is drawn; the next sync or page open retries. */}
  }));if(version===this.version)this.paint();
 }
 paint(preview=null){
  const c=this.canvas.getContext('2d'),w=this.canvas.width,h=this.canvas.height;c.clearRect(0,0,w,h);
  const phoneWidth=this.phoneWidth(),view=this.sheetView(),gone=new Set((this.veiled||[]).map(o=>o.id));for(const o of view.peeks)if(!gone.has(o.id))renderObject(c,o,w,h,null,true,this.cleanupProjection,phoneWidth);
  for(const o of this.objects){if(o.id===this.editing?.object.id||o.id===this.lifted||gone.has(o.id))continue;const value=preview?.id===o.id?preview:view.out.get(o.id)||o;renderObject(c,value,w,h,this.images.get(o.assetHash),true,this.cleanupProjection,phoneWidth);}
  this.hoverBox.hidden=true;
  this.hoverTargets=[...view.peeks,...this.objects.map(o=>view.out.get(o.id)||o)];
  this.positionSelection(preview||this.getSelection());
 }
 sheetView(){const pages=this.pages?.();return pages?.enabled&&this.canvas.width?this.measure(c=>onSheet(c,this.getDoc(),this.pageId,this.canvas.width,this.canvas.height,id=>pages.joined(id))):{out:new Map(),peeks:[]};}
 phoneWidth(){return !this.rawInk?.length&&document.body.matches('.phone-paper.no-pen')?this.canvas.clientWidth:0;}
 refreshCleanup(rawStrokes){
  this.rawInk=rawStrokes;  this.cleanupProjection=projectPageCleanup(this.objects,rawStrokes);const selected=this.getSelection();if(selected?.cleanup&&!this.cleanupProjection.fallback.has(selected.id)&&!(this.cleanupProjection.lines.get(selected.id)||[]).length)this.clearSelection();this.paint();return this.cleanupProjection.visible;
 }
 /** Handwriting that was read becomes ordinary text boxes where it was written. */
 async addReadLines(doc,page,lines){
  const W=this.canvas.width,H=this.canvas.height,unit=Math.min(W,H);let updated=null;
  for(const l of lines){
   const o=this.measure(c=>{let size=l.h*H*.8;const probe={fontFamily:'handwriting',bold:false,italic:false};font(c,probe,size);const wide=c.measureText(l.text).width;if(wide>l.w*W)size*=l.w*W/wide;const fontSize=clamp(size/unit,.012,.2);font(c,probe,fontSize*unit);const need=c.measureText(l.text).width+fontSize*unit*.8,w=Math.min(1,Math.max(.02,need/W)),x=clamp(l.x-fontSize*unit*.22/W,0,1-w),o=createTextObject(l.text,{color:l.color,fontFamily:'handwriting',fontSize,x,w,y:0}),h=Math.min(1,textLayout(c,o,W,H).requiredHeight+.003);return {...o,h,y:clamp(l.y+(l.h-h)/2,0,1-h)};});
   updated=await this.library.addObject(doc.id,page.id,o);this.history.record(doc.id,page.id,null,updated.objects.at(-1));
  }return updated;
 }
 async addCleanup(doc,page,object){
  if(!this.canEdit())throw Error('Workspace is read-only.');
  const result=await this.library.addCleanupObject(doc.id,page.id,object);if(result.created)this.history.record(doc.id,page.id,null,result.object);this.selected=result.object.id;await this.onChange(result.document);return result;
 }
 positionSelection(object){
  if(!object||this.editing||object.id===this.lifted||object.kind==='text'&&!object.cleanup&&!this.drag){this.outline.hidden=true;this.bar.hidden=true;this.captionField.hidden=true;return;}
  this.outline.hidden=false;Object.assign(this.outline.style,{left:object.x*100+'%',top:object.y*100+'%',width:object.w*100+'%',height:object.h*100+'%'});
  const field=this.captionField,captioned=object.kind==='image'&&!this.drag&&this.canEdit(),room=captioned?34/Math.max(1,this.frame.clientHeight)*100:0;field.hidden=!captioned;if(captioned){if(field.dataset.id!==object.id||document.activeElement!==field)field.value=this.captionWas=object.caption||'';field.dataset.id=object.id;Object.assign(field.style,{left:object.x*100+'%',width:object.w*100+'%',top:'calc('+Math.min(96,(object.y+object.h)*100)+'% + 3px)'});}
  this.bar.hidden=!!this.drag||!this.canEdit()&&object.kind!=='audio';
  const under=(object.y+object.h)*100+1+room,above=object.y*this.frame.clientHeight>54;
  // At the foot of a page there is no room below the caption, so the buttons stand above the item.
  this.bar.style.left=clamp(object.x*100,1,57)+'%';this.bar.style.top=under>91&&above?'calc('+object.y*100+'% - 50px)':clamp(under,1,91)+'%';
  this.deleteButton.hidden=!this.canEdit();this.editButton.hidden=!this.canEdit()||object.kind!=='text'||Boolean(object.cleanup&&!this.cleanupProjection?.fallback.has(object.id));this.playButton.hidden=object.kind!=='audio';this.outline.querySelector('.object-handle').hidden=!this.canEdit()||Boolean(object.cleanup&&!this.cleanupProjection?.fallback.has(object.id));
 }
 clearSelection(){this.setDown();if(this.drag){try{this.drag.target.releasePointerCapture(this.drag.pointerId);}catch{}}this.drag=null;if(document.activeElement===this.captionField)this.captionField.blur();this.selected=null;this.outline.hidden=true;this.bar.hidden=true;this.captionField.hidden=true;}
 point(e){const r=this.canvas.getBoundingClientRect();return {x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height};}
 beginTouchDrag(object,start,pointerId,target){
  this.selected=object.id;
  this.drag={pointerId,target,object,start,mode:'move',doc:this.docId,page:this.pageId,preview:object};
  this.positionSelection(object);
 }
 /** The corner of the selected item resizes it, for a finger as well as the mouse. */
 holdCorner(corner){
  corner.addEventListener('click',()=>{});
  corner.addEventListener('pointerdown',e=>{
   const o=this.getSelection();if(!o||this.drag||this.editing||e.button!==0||!this.canEdit()||o.cleanup&&!this.cleanupProjection?.fallback.has(o.id))return;e.preventDefault();e.stopPropagation();corner.setPointerCapture(e.pointerId);
   this.drag={pointerId:e.pointerId,target:corner,object:o,start:this.point(e),mode:'resize',doc:this.docId,page:this.pageId,preview:o};this.positionSelection(o);
  });
  corner.addEventListener('pointermove',e=>this.pointerMove(e));
  for(const [type,cancelled] of [['pointerup',false],['pointercancel',true],['lostpointercapture',true]])corner.addEventListener(type,e=>void this.pointerUp(e,cancelled).catch(this.report).finally(this.onRest));
 }
 /** Two fingers, wherever on the notebook they land, are for the selected picture when it lies under or between them. */
 watchPinch(){
  const fingers=new Map();let held=false;const own=e=>{e.preventDefault();e.stopPropagation();};
  window.addEventListener('pointerdown',e=>{
   if(e.pointerType!=='touch')return;const area=this.pages()?.area;if(e.isPrimary){fingers.clear();held=false;}if(!area?.contains(e.target))return;fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});
   if(held){own(e);return;}if(fingers.size!==2||!this.pinchStart(...fingers.values()))return;own(e);held=true;const d=this.drag;this.drag=null;this.onPinch();this.drag=d;for(const id of fingers.keys())try{area.setPointerCapture(id);}catch{/* just lifted */}
  },true);
  window.addEventListener('pointermove',e=>{if(!fingers.has(e.pointerId))return;fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(held){own(e);if(fingers.size===2)this.pinchMove(...fingers.values());}},true);
  for(const type of ['pointerup','pointercancel'])window.addEventListener(type,e=>{if(!fingers.delete(e.pointerId)||!held)return;own(e);if(!fingers.size)held=false;void this.pinchEnd(type==='pointercancel').catch(this.report).finally(this.onRest);},true);
 }
 /** Two fingers on or around the selected picture make it larger or smaller. a and b are screen points. */
 pinchStart(a,b){
  const o=this.getSelection();if(o?.kind!=='image'||this.drag||this.editing||!this.canEdit()||this.outline.hidden)return false;
  const r=this.canvas.getBoundingClientRect(),near=36,on=p=>p.x>r.left+o.x*r.width-near&&p.x<r.left+(o.x+o.w)*r.width+near&&p.y>r.top+o.y*r.height-near&&p.y<r.top+(o.y+o.h)*r.height+near;
  if(![a,b,{x:(a.x+b.x)/2,y:(a.y+b.y)/2}].some(on))return false;
  this.drag={pointerId:null,object:o,mode:'pinch',apart:Math.max(10,Math.hypot(a.x-b.x,a.y-b.y)),doc:this.docId,page:this.pageId,preview:o};this.positionSelection(o);return true;
 }
 pinchMove(a,b){const d=this.drag;if(d?.mode!=='pinch')return;d.preview={...d.object,...scaleObject(d.object,Math.hypot(a.x-b.x,a.y-b.y)/d.apart)};this.paint(d.preview);}
 async pinchEnd(cancelled=false){const d=this.drag;if(d?.mode!=='pinch')return;return this.pointerUp({pointerId:null},cancelled);}
 /** Lift the item off its page: from here it follows the pointer over page edges, and the notebook scrolls with it.
  * dx and dy say where on the item it is held, in screen pixels from its corner. */
 lift(d,dx,dy,x,y){
  const pages=this.pages();if(d.object.cleanup||!pages?.enabled)return false;const box=pages.boxOf(d.page,d.object);if(!box)return false;
  const o=d.object,W=this.canvas.width,H=this.canvas.height,ghost=html('canvas',{class:'object-ghost','aria-hidden':'true'}),mark=html('div',{class:'object-landing',hidden:'','aria-hidden':'true'}),c=ghost.getContext('2d'),foot=o.caption?this.measure(m=>captionLayout(m,o,W,H).height):0;
  ghost.width=Math.max(1,Math.round(o.w*W));ghost.height=Math.max(1,Math.round((o.h+foot)*H));c.translate(-o.x*W,-o.y*H);renderObject(c,o,W,H,this.images.get(o.assetHash),true,this.cleanupProjection,this.phoneWidth());
  Object.assign(ghost.style,{width:box.width+'px',height:box.height*(o.h+foot)/o.h+'px'});pages.root.append(mark,ghost);
  const carry=d.carry={ghost,mark,dx,dy,x,y,width:box.width,height:box.height,foot:box.height*foot/o.h,least:this.flows(o)?Math.min(box.height,o.fontSize*Math.min(box.width/o.w,box.height/o.h)*3.2):null,frame:0,spot:null},area=pages.area;this.lifted=o.id;this.paint();d.chain=this.chainOf(o);this.veil(d.chain);let last=performance.now();
  const step=now=>{
   const r=area.getBoundingClientRect(),edge=Math.min(70,r.height/5),dt=Math.min(32,now-last);last=now;const out=Math.min(0,carry.y-r.top-edge)+Math.max(0,carry.y-r.bottom+edge);
   if(out)area.scrollTop+=Math.sign(out)*Math.min(1,Math.abs(out)/edge)*dt;this.carryTo(d);carry.frame=requestAnimationFrame(step);
  };this.carryTo(d);carry.frame=requestAnimationFrame(step);return true;
 }
 carryTo(d){
  const c=d.carry,pages=this.pages(),r=pages.root.getBoundingClientRect(),spot=c.spot=landingSpot(pages.rows,pages.layoutWidth,{left:c.x-r.left-c.dx,top:c.y-r.top-c.dy,width:c.width,height:c.height,foot:c.foot,least:c.least});if(!spot)return;
  Object.assign(c.ghost.style,{left:spot.left+'px',top:spot.free+'px'});c.mark.hidden=Math.abs(spot.top-spot.free)<3;Object.assign(c.mark.style,{left:spot.left+'px',top:spot.top+'px',width:c.width+'px',height:c.height+'px'});
 }
 setDown(d=this.drag){if(!d?.carry)return;cancelAnimationFrame(d.carry.frame);d.carry.ghost.remove();d.carry.mark.remove();d.carry=null;this.lifted=null;this.veil(null);}
 /** Let go: it stays where it was put, on this page or another one. */
 async land(d){
  const {carry,object}=d,{spot}=carry,pages=this.pages();cancelAnimationFrame(carry.frame);carry.mark.remove();
  const same=(a,b)=>Math.abs(a-b)<1e-6?b:a,tall=spot&&carry.least!==null&&spot.y+spot.h>1,geom=spot&&objectGeometry({x:Math.min(spot.x,1-same(spot.w,object.w)),y:tall?spot.y:Math.min(spot.y,1-same(spot.h,object.h)),w:same(spot.w,object.w),h:tall?1-spot.y:same(spot.h,object.h)});let fresh=object,to=d.page;
  try{
   if(!geom||spot.pageId===d.page&&['x','y'].every(k=>Math.abs(geom[k]-object[k])<1e-4))return;
   Object.assign(carry.ghost.style,{left:spot.left+'px',top:spot.top+'px'});this.onGrow(spot.pageId,geom.y,geom.y+geom.h);let updated;
   if(tall||d.chain?.length>1){const note=await this.settle(d.doc,d.chain,spot.pageId,geom);updated=note.updated;fresh=note.head;to=spot.pageId;}
   else if(spot.pageId===d.page){updated=await this.library.updateObject(d.doc,object.id,geom);fresh=updated.objects.find(o=>o.id===object.id);this.history.record(d.doc,d.page,object,fresh);}
   else{
    const done=await this.library.movePageItems(d.doc,[{item:object,pageId:spot.pageId,...geom}],this.getDoc()?.lockTokens||[]);updated=done.doc;to=spot.pageId;fresh=updated.objects.find(o=>o.id===done.moved.get(object.id));
    await this.together(async()=>{this.history.record(d.doc,d.page,object,null);this.history.record(d.doc,to,null,fresh);});
   }
   await this.onChange(updated);
  }finally{
   const put=()=>{carry.ghost.remove();this.veil(null);if(this.lifted===object.id)this.lifted=null;if(this.docId===d.doc)this.paint();};
   if(to===d.page){put();if(d.reopen&&this.docId===d.doc&&this.pageId===to&&fresh)void this.openNote(this.objects.find(o=>o.id===fresh.id)||fresh).catch(this.report);}
   else void this.follow(d,to,fresh,spot).catch(this.report).finally(put);
  }
 }
 /** The page it went to becomes the one that is worked on, with the item still selected. */
 async follow(d,to,fresh,spot){
  const pages=this.pages();for(let i=0;i<40&&!pages.canSelect();i++)await new Promise(r=>setTimeout(r,30));
  if(this.docId!==d.doc||this.drag||this.editing)return;await pages.request(to,true,pages.rowAt(to,spot.y)?.key);
  if(this.docId!==d.doc||this.pageId!==to||this.drag||this.editing)return;const o=this.objects.find(v=>v.id===fresh.id);if(!o)return;
  if(d.reopen)await this.openNote(o);else if(o.kind!=='text'){this.selected=o.id;this.positionSelection(o);}
 }
 /** The bar above an open text box or table carries the box, over the edge of a page too. */
 dragText(e,edit){
  const pages=this.pages();e.preventDefault();const area=pages?.area||this.frame,id=e.pointerId,box=edit.box.getBoundingClientRect(),from={...edit.object},r=this.frame.getBoundingClientRect(),stop=new AbortController(),options={signal:stop.signal,capture:true};
  // Held by the scroll area: the text box itself goes away as soon as it is on the move.
  let x=e.clientX,y=e.clientY,moving=null;const dx=x-box.left,dy=y-box.top,sx=x,sy=y,stay=!pages?.enabled||!edit.object.table&&!this.readText().trim();try{area.setPointerCapture(id);}catch{}
  const start=async()=>{
   await this.commitText();const object=this.objects.find(o=>o.id===edit.object.id);if(!object||this.docId!==edit.doc||this.pageId!==edit.page||this.editing||this.drag)return null;
   const d=this.drag={pointerId:id,target:area,object,mode:'move',doc:edit.doc,page:edit.page,preview:object,reopen:true};if(!this.lift(d,dx,dy,x,y)){this.drag=null;return null;}return d;
  };
  window.addEventListener('pointermove',m=>{
   if(m.pointerId!==id)return;x=m.clientX;y=m.clientY;if(!moving&&Math.hypot(x-sx,y-sy)<4)return;m.preventDefault();
   if(stay){moving=true;edit.object.x=clamp(from.x+(x-sx)/r.width,0,1-from.w);edit.object.y=clamp(from.y+(y-sy)/r.height,0,.97);this.placeText();return;}
   moving??=start().catch(error=>{this.report(error);return null;});const c=this.drag?.pointerId===id&&this.drag.carry;if(c){c.x=x;c.y=y;}
  },options);
  const end=m=>{
   if(m.pointerId!==id)return;stop.abort();try{area.releasePointerCapture(id);}catch{}if(m.type==='pointerup'){x=m.clientX;y=m.clientY;}
   if(!moving&&m.type==='pointerup'&&this.editing===edit){
    edit.all=true;edit.box.classList.add('box-selected');this.showStyle();return;
   }
   if(stay){if(moving)this.saveSoon();}else void moving?.then(d=>d&&this.drag===d?this.pointerUp({pointerId:id,clientX:x,clientY:y},m.type!=='pointerup'):null).catch(this.report);
  };window.addEventListener('pointerup',end,options);window.addEventListener('pointercancel',end,options);
 }
 pointerDown(e){
  if(this.drag||this.history.active||e.button!==0)return;e.preventDefault();
  const p=this.point(e);if(this.toggleTodoAt(p))return;if(this.editing){void this.commitText().then(()=>this.clickAt(p)).catch(this.report);return;}
  const selected=this.getSelection(),r=this.canvas.getBoundingClientRect();
  const handle=selected&&Math.abs(p.x-selected.x-selected.w)*r.width<25&&Math.abs(p.y-selected.y-selected.h)*r.height<25;
  const selectable=this.objects.filter(o=>!o.paperBackground&&(!o.cleanup||this.cleanupProjection?.fallback.has(o.id)||(this.cleanupProjection?.lines.get(o.id)||[]).length));
  const found=handle?selected:objectAt(selectable,p.x,p.y);
  if(!found){this.clearSelection();this.clickAt(p);return;}this.selected=found.id;if(!this.canEdit()){this.positionSelection(found);return;}if(found.cleanup&&!this.cleanupProjection?.fallback.has(found.id)){this.positionSelection(found);return;}const target=e.currentTarget;target.setPointerCapture?.(e.pointerId);
  this.drag={pointerId:e.pointerId,target,object:found,start:p,mode:handle?'resize':'move',doc:this.docId,page:this.pageId,preview:found};this.positionSelection(found);
 }
 pointerMove(e){
  if(this.drag?.pointerId!==e.pointerId||this.drag.mode==='pinch')return;e.preventDefault();const p=this.point(e),d=this.drag;
  if(d.carry){d.carry.x=e.clientX;d.carry.y=e.clientY;return;}
  if(d.mode==='move'){
   if(!d.object.cleanup&&this.pages()?.enabled){if(Math.hypot((p.x-d.start.x)*this.canvas.clientWidth,(p.y-d.start.y)*this.canvas.clientHeight)<4)return;
   const box=this.pages().boxOf(d.page,d.object);if(box&&this.lift(d,(d.start.x-d.object.x)/d.object.w*box.width,(d.start.y-d.object.y)/d.object.h*box.height,e.clientX,e.clientY))return;}
  }
  let proposed={...d.object,...updateObjectGeometry(d.object,p.x-d.start.x,p.y-d.start.y,d.mode)};
  if(d.mode==='resize'&&proposed.kind==='text'){const c=this.canvas.getContext('2d');c.save();const required=textLayout(c,proposed,this.canvas.width,this.canvas.height).requiredHeight+.005;c.restore();if(required>1-proposed.y)proposed=d.object;else proposed.h=Math.max(proposed.h,required);}
  if(proposed.kind==='audio'&&d.mode==='resize'){proposed.w=Math.min(1-proposed.x,Math.max(.32,proposed.w));proposed.h=Math.min(1-proposed.y,Math.max(.065,proposed.h));}
  d.preview=proposed;this.paint(d.preview);
 }
 async pointerUp(e,cancelled=false){
  if(!this.drag||this.drag.pointerId!==e.pointerId)return;const d=this.drag;
  if(d.carry){if(!cancelled){d.carry.x=e.clientX;d.carry.y=e.clientY;this.carryTo(d);}if(cancelled||!this.canEdit()||d.doc!==this.docId||d.page!==this.pageId){this.setDown(d);this.drag=null;this.paint();return;}this.drag=null;try{await this.land(d);}catch(error){this.report(error);}return;}
  this.drag=null;this.paint();if(cancelled||!this.canEdit()||d.doc!==this.docId||d.page!==this.pageId)return;
  const geom=objectGeometry(d.preview),previous=objectGeometry(d.object);if(JSON.stringify(geom)===JSON.stringify(previous)){if(d.object.kind==='text'&&!d.object.cleanup&&d.start)await this.openNote(d.object,d.start);return;}
  try{this.onGrow(d.page,geom.y,geom.y+geom.h);const updated=await this.library.updateObject(d.doc,d.object.id,geom);this.history.record(d.doc,d.page,d.object,updated.objects.find(o=>o.id===d.object.id));await this.onChange(updated);}catch(error){this.report(error);}
 }
 /** Room for a caption: near the foot of a page the item moves up a little. */
 withCaption(o,caption){const text=caption.replace(/\s+/g,' ').trim().slice(0,MAX_CAPTION),need=text?this.measure(c=>captionLayout(c,{...o,caption:text},this.canvas.width,this.canvas.height).height):0;return {caption:text,...(o.y+o.h+need>1?{x:o.x,y:Math.max(0,1-o.h-need),w:o.w,h:o.h}:{})};}
 async saveCaption(){
  const field=this.captionField,o=this.objects.find(x=>x.id===field.dataset.id),doc=this.getDoc();if(!o||!doc||!this.canEdit())return;
  // Only what was typed is saved, onto the newest caption. One that was only looked at stays as it is.
  const was=this.captionWas||'',typed=field.value.replace(/\s+/g,' ').trim();if(typed===was){field.value=this.captionWas=o.caption||'';return;}
  const now=(await this.library.get(doc.id))?.objects?.find(x=>x.id===o.id)||o,{text,both}=mergeText(was,now.caption||'',typed),patch=this.withCaption(now,text);if(patch.caption===(now.caption||''))return;
  const page=o.pageId,updated=await this.library.updateObject(doc.id,o.id,patch);this.history.record(doc.id,page,o,updated.objects.find(x=>x.id===o.id));this.captionWas=typed;if(both)this.toast(BOTH_KEPT);await this.onChange(updated);
 }
 pickImage(y){this.imageTarget={doc:this.docId,page:this.pageId,y};if(!this.canEdit()||!this.getDoc()||!this.getPage())return;this.file.removeAttribute('capture');this.file.accept=PICTURES;this.file.click();}
 takePhoto(y){
  this.imageTarget={doc:this.docId,page:this.pageId,y};
  if(!this.canEdit()||!this.getDoc()||!this.getPage())return;
  if(globalThis.Capacitor?.isNativePlatform?.()&&['android','ios'].includes(globalThis.Capacitor.getPlatform?.())){
   // Android opens the camera only when any kind of image is asked for, and the gallery otherwise.
   this.file.accept='image/*';this.file.setAttribute('capture','environment');this.file.click();return;}
  openCamera({onPhoto:file=>this.insertImage(file,y),report:this.report});
 }
 /** Where to put something h tall so it lands in the middle of the screen. */
 viewSpot(h){const a=this.frame.closest('#pageArea')?.getBoundingClientRect(),r=this.canvas.getBoundingClientRect();return a&&r.height?clamp((a.top+a.height/2-r.top)/r.height-h/2,0,Math.max(0,1-h)):.05;}
 /** Everything on the page a new item should not cover, handwriting included. */
 taken(objects=this.objects){
  const bands=[];for(const s of [...(this.rawInk||[])].map(s=>{let x=1,y=1,X=0,Y=0;for(const p of s.points){x=Math.min(x,p.x);y=Math.min(y,p.y);X=Math.max(X,p.x);Y=Math.max(Y,p.y);}return {x,y,X,Y};}).sort((a,b)=>a.y-b.y)){const last=bands.at(-1);if(last&&s.y<last.Y+.012){last.x=Math.min(last.x,s.x);last.X=Math.max(last.X,s.X);last.Y=Math.max(last.Y,s.Y);}else bands.push({...s});}
  return [...objects.filter(o=>!o.paperBackground),...bands.map(b=>({x:b.x,y:b.y,w:b.X-b.x,h:b.Y-b.y}))];
 }
 async insertTable(rows=3,columns=3,y){
  if(!this.canEdit()||!this.getDoc()||!this.getPage())return;await this.commitText();
  const object=createTextObject(writeCells(Array.from({length:rows},()=>Array(columns).fill(''))),{...this.newStyle(),w:.8,table:{widths:Array(columns).fill(1/columns)}}),h=this.measure(c=>textLayout(c,object,this.canvas.width,this.canvas.height).requiredHeight)+.004,taken=this.taken(),near=y??this.viewSpot(h);
  this.openText({...object,...(findPlacement(taken,.8,h,{near})||{x:.06,y:clamp(near,.02,Math.max(.02,.97-h))}),w:.8,h});
 }
 /** Tick or untick a to-do box at this point of the page. */
 toggleTodoAt(p){
  if(!this.canEdit())return false;const W=this.canvas.width,H=this.canvas.height,view=this.objects.some(o=>o.text?.includes('- ['))?this.sheetView():null;
  for(const stored of this.objects){
   const o=view?.out.get(stored.id)||stored;if(o.kind!=='text'||o.cleanup||o.table||o.id===this.editing?.object.id||!o.text.includes('- ['))continue;
   const row=this.measure(c=>textLayout(c,o,W,H).rows.find(r=>{if(r.mark?.list!=='todo')return false;const b=todoBox(r),x=p.x*W-o.x*W-b.x,y=p.y*H-o.y*H-b.y,m=b.s*.2;return x>=-m&&x<=b.s+m&&y>=-m&&y<=b.s+m;}));
   if(!row)continue;
   void (async()=>{const page=this.pageId,updated=await this.library.updateObject(this.docId,o.id,{text:toggleTodo(o.text,row.para)});this.history.record(updated.id,page,stored,updated.objects.find(x=>x.id===o.id));await this.onChange(updated);})().catch(this.report);return true;
  }return false;
 }
 async insertImage(file,y){
  if(!this.canEdit())throw Error('Workspace is read-only.');
  const doc=this.getDoc(),page=this.getPage();if(!doc||!page)return;
  this.toast('Preparing image…');const image=await prepareImage(file),object=createImageObject(image,this.canvas.width/this.canvas.height);
  // Keep edits tied to the page selected when the import began.
  let latest=await this.library.get(doc.id),to=page.id,{value,shrank,fits}=placeObject(latest,page,object,y??this.viewSpot(object.h),this.taken((latest.objects||[]).filter(o=>o.pageId===page.id)));
  // A full page: on to the first one after it with room, as a voice note does. Where no page can follow, as in a PDF, it lies on top.
  for(let i=0,at=page.id;!fits&&i<30;i++){at=await this.nextPage(at,false,doc.id);if(!at)break;latest=await this.library.get(doc.id);const spot=placeObject(latest,{id:at},object,null,await this.takenOn(latest,at));if(spot.fits){({value,shrank,fits}=spot);to=at;}}
  const updated=await this.library.addObject(doc.id,to,value,{bytes:image.bytes});
  const added=updated.objects.at(-1);this.history.record(doc.id,to,null,added);this.selected=added?.id;await this.onChange(updated);if(to!==page.id){
   // Its page is opened, as after a voice note: it is in sight, and Undo takes it back.
   if(this.getDoc()?.id===doc.id&&this.getPage()?.id===page.id&&await this.turnTo(to)&&this.getPage()?.id===to&&this.objects.some(o=>o.id===added?.id)){this.selected=added.id;this.positionSelection(added);}
   this.toast('This page is full. The image is on page '+(updated.pages.findIndex(p=>p.id===to)+1)+'.');return;}this.toast(shrank?'Image fit into an available space. Select it to resize.':'Image inserted. Select it to move or resize.');
 }
 async undo(){return this.changeHistory(false);}
 async redo(){return this.changeHistory(true);}
 async changeHistory(redo){if(!this.canEdit())return false;const doc=this.getDoc(),page=this.getPage();if(!doc||!page)return false;const updated=await (redo?this.history.redo(doc.id,page.id):this.history.undo(doc.id,page.id));if(!updated){this.toast(redo?'No object edit to redo.':'No object edit to undo.');return false;}this.clearSelection();await this.onChange(updated);return true;}
 closePlayer(){this.audio.pause();this.audio.removeAttribute('src');this.audio.load();if(this.audioUrl)URL.revokeObjectURL(this.audioUrl);this.audioUrl=null;this.player.hidden=true;}
 async playSelectedAudio(){const object=this.getSelection(),doc=this.getDoc();if(object?.kind!=='audio'||!doc)return;this.closePlayer();const bytes=validateAsset(await this.readAsset(doc,object),object);if(await sha256(bytes)!==object.assetHash)throw Error('Voice recording hash mismatch');if(this.getDoc()?.id!==doc.id)return;this.audioUrl=URL.createObjectURL(new Blob([bytes],{type:object.mime}));this.audio.src=this.audioUrl;this.player.hidden=false;
  // Some browsers leave the length out of what they record. Going to the end once finds it.
  this.audio.onloadedmetadata=()=>{this.audio.onloadedmetadata=null;if(this.audio.duration!==Infinity)return;this.audio.ontimeupdate=()=>{this.audio.ontimeupdate=null;this.audio.currentTime=0;};this.audio.currentTime=1e7;};
  try{await this.audio.play();}catch{/* Native/browser audio controls remain visible for explicit playback. */}}
 /** Stop and keep it. False when nothing is being recorded. */
 finishRecording(){const state=this.recording;if(!state?.finish||state.recorder?.state!=='recording')return Boolean(state?.saving);state.finish();return true;}
 cancelRecording(){const state=this.recording;if(!state)return;state.cancelled=true;state.asleep?.();this.recording=null;clearInterval(state.timer);try{if(state.recorder?.state!=='inactive')state.recorder?.stop();}catch{}state.stream?.getTracks().forEach(track=>track.stop());if(state.startButton)state.startButton.disabled=false;if(state.stopButton)state.stopButton.disabled=true;if(state.status)state.status.textContent='Recording cancelled. No audio was saved.';}
 recordAudio(near=null){
  if(!this.canEdit())return;
  const doc=this.getDoc(),page=this.getPage();if(!doc||!page)return;
  if(!navigator.mediaDevices?.getUserMedia||!globalThis.MediaRecorder){this.toast('Microphone recording is unavailable here.');return;}
  this.cancelRecording();const wrap=html('div',{class:'dialog-content'}),head=html('div',{class:'dialog-head'});head.append(html('h2',{},'Voice note'),formButton('Close',()=>{if(!this.finishRecording())this.dialog.close();},'icon'));wrap.append(head);
  const status=html('p',{class:'voice-status','role':'status'},'Ready to record');wrap.append(status);
  const controls=html('div',{class:'form-actions'}),start=formButton('Record',()=>begin(),'primary'),stop=formButton('Stop and save',()=>finish());stop.disabled=true;controls.append(formButton('Cancel',()=>{this.cancelRecording();this.dialog.close();}),start,stop);wrap.append(controls);
  const finish=()=>{const state=this.recording;if(!state||state.cancelled||state.recorder?.state!=='recording')return;clearInterval(state.timer);state.saving=true;state.asleep?.();state.durationMs=Math.max(1,Math.round(performance.now()-state.started));stop.disabled=true;status.textContent='Saving voice note…';try{state.recorder.stop();}catch(e){this.cancelRecording();this.report(e);}state.stream?.getTracks().forEach(track=>track.stop());};
  const begin=async()=>{
   if(this.recording)return;const state={cancelled:false,stream:null,recorder:null,chunks:[],size:0,startButton:start,stopButton:stop,status,started:0};this.recording=state;start.disabled=true;status.textContent='Requesting microphone access…';
   try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true},video:false});state.stream=stream;
    if(state.cancelled||this.recording!==state||!this.dialog.open||document.visibilityState==='hidden'){stream.getTracks().forEach(t=>t.stop());return;}
    const rec=new MediaRecorder(stream,recorderOptions());state.recorder=rec;
    rec.addEventListener('dataavailable',e=>{if(state.cancelled||!e.data?.size)return;state.size+=e.data.size;state.chunks.push(e.data);if(state.size>MAX_AUDIO_BYTES-1024*1024)finish();});
    rec.addEventListener('error',()=>{this.cancelRecording();status.textContent='Microphone recording failed.';});
    rec.addEventListener('stop',async()=>{
     stream.getTracks().forEach(t=>t.stop());if(state.cancelled||this.recording!==state)return;
     try{const recording=await finalizeRecording(state.chunks,rec.mimeType||state.chunks[0]?.type,state.durationMs||Math.max(1,Math.round(performance.now()-state.started)));
      if(state.cancelled||this.recording!==state)return;recording.assetHash=await sha256(recording.bytes);if(state.cancelled||this.recording!==state)return;
      // On a full page it goes on to the next one.
      const audio=createAudioObject(recording),fits=findPlacement(((await this.library.get(doc.id))?.objects||[]).filter(o=>o.pageId===page.id&&!o.paperBackground),audio.w,audio.h,{near}),to=fits?page.id:await this.nextPage(page.id)||page.id;
      const latest=await this.library.get(doc.id),{value}=placeObject(latest,{id:to},audio,fits?near:to===page.id?near:null);
      const updated=await this.library.addObject(doc.id,to,value,{bytes:recording.bytes});
      if(this.recording===state)this.recording=null;
      const added=updated.objects.at(-1);this.history.record(doc.id,to,null,added);this.selected=added?.id;this.dialog.close();await this.onChange(updated);this.toast('Voice note saved.');
     }catch(e){this.cancelRecording();status.textContent='Could not save this voice note.';this.report(e);}
    });
    state.finish=finish;void stayAwake(()=>new Promise(done=>{state.asleep=done;}));state.started=performance.now();rec.start(1000);stop.disabled=false;status.textContent='Recording · 0:00';
    state.timer=setInterval(()=>{status.textContent='Recording · '+durationText(performance.now()-state.started);},250);
   }catch(e){if(state.cancelled)return;this.cancelRecording();status.textContent=e?.name==='NotAllowedError'?'Microphone permission denied. You can allow access in device settings.':'Microphone unavailable. Please try again.';}
  };
  this.dialog.replaceChildren(wrap);this.dialog.showModal();
 }
 addImage(file){return this.insertImage(file);}
 /** Click in text mode: edit the box under the pointer, or start a new one there. */
 clickAt(p){
  if(!this.canEdit())return;const found=objectAt(this.objects.filter(o=>o.kind==='text'&&!o.cleanup),p.x,p.y);if(found){if(!this.toggleTodoAt(p))void this.openNote(found,p).catch(this.report);return;}
  const other=objectAt(this.objects.filter(o=>!o.paperBackground&&o.kind!=='text'),p.x,p.y);if(other){this.selected=other.id;this.positionSelection(other);return;}
  const x=clamp(p.x-.01,0,.9);this.openText({...createTextObject('',this.newStyle()),x,y:clamp(p.y-.012,.013,.96),w:Math.min(.55,1-x),h:.035});
 }
 async phoneText(p,text=''){
  if(!this.canEdit()||this.editing)return;
  // A full line by default. Leave existing material in place and use the closest empty line.
  const w=.88,h=.055,near=clamp(p.y-.014,.055,.89),taken=this.taken();
  let pos=findPlacement(taken,w,h,{near,gap:.012})||findPlacement(taken,.52,h,{near,gap:.012});
  // On a full page the rest moves down for it.
  if(!pos){const y=await this.roomAt(this.pageId,p.y,h+.024);if(y==null||this.editing)return;pos={x:.06,y:Math.min(.98-h,y+.012),w,h};}
  this.openText({...createTextObject(text,this.newStyle()),...pos});
 }
 /** A link or passage shared from another app, on the open page and saved at once. */
 async placeShared({title='',excerpt='',url=''}){
  // On a cold start the page may still be loading. The free spot is looked for among what is on it.
  for(let n=0;n<200&&(this.docId!==this.getDoc()?.id||this.pageId!==this.getPage()?.id);n++)await new Promise(done=>setTimeout(done,50));
  await this.commitText();await this.phoneText({x:.06,y:.06},[title.replace(/\s+/g,' ').trim(),excerpt,url].filter(Boolean).map(plainInlineText).join('\n'));await this.commitText();
 }
 addText(text='',opts={}){
  if(!this.canEdit()||!this.getDoc()||!this.getPage())return;
  const place=findPlacement(this.objects.filter(o=>!o.paperBackground),.55,.06)||{x:.06,y:.06};return this.openText({...createTextObject(text,{...this.newStyle(),...opts}),...place,w:.55,h:.06});
 }
 async editSelected(){const o=this.getSelection();if(this.canEdit()&&o?.kind==='text'&&!o.cleanup)await this.openNote(o);}
 /** Typed words in a notebook go on from page to page; on a PDF page they stay. */
 flows(o){return o.kind==='text'&&!o.cleanup&&this.getDoc()?.type==='notebook';}
 /** A note with every box it has on the pages before and after this one, in order. */
 chainOf(o,doc=this.getDoc()){return noteChain(doc,o);}
 wholeText(chain){return this.measure(c=>chain.slice(1).reduce((a,b)=>({...b,text:joinText(c,a,b,this.canvas.width,this.canvas.height)}),chain[0]).text);}
 /** While a note is open or on the move, its boxes on other pages are not drawn. */
 veil(chain){const pages=this.pages?.();if(!pages?.hide)return;const was=this.veiled||[];if(!chain&&!was.length)return;this.veiled=(chain||[]).slice(1);pages.hide(this.veiled.map(o=>o.id),[...was,...this.veiled].map(o=>o.pageId));}
 /** Open a note whole, from wherever on it someone clicked. */
 async openNote(object,at=null){
  const chain=this.chainOf(object);if(chain.length<2||this.editing)return this.openText(object,at);
  const r=this.canvas.getBoundingClientRect(),click=at?{x:r.left+at.x*r.width,y:r.top+at.y*r.height}:null,[head]=chain,doc=this.docId,pages=this.pages();
  if(head.pageId!==this.pageId){if(!pages?.enabled)return this.openText(object,at);await pages.request(head.pageId,true,pages.rowAt(head.pageId,head.y)?.key);if(this.docId!==doc||this.pageId!==head.pageId||this.editing||this.drag)return;}
  const now=this.objects.find(o=>o.id===head.id);if(!now)return;const whole=this.chainOf(now);this.openText(now,null,whole);const edit=this.editing;if(!edit||!whole[1])return;
  if(click){const range=document.caretRangeFromPoint?.(click.x,click.y)||(p=>{if(!p)return null;const x=document.createRange();x.setStart(p.offsetNode,p.offset);return x;})(document.caretPositionFromPoint?.(click.x,click.y));if(range&&edit.lines.contains(range.startContainer)){const sel=getSelection();sel.removeAllRanges();sel.addRange(range);}}
 }
 openText(object,at=null,chain=[object]){
  const doc=this.getDoc(),page=this.getPage();if(!doc||!page||this.editing)return;this.clearSelection();
  const box=html('div',{class:'text-box'}),grip=html('div',{class:'grip',title:'Click to format the whole box or drag to move'}),side=html('div',{class:'side',title:'Drag to set the width'}),lines=html('div',{class:'text-lines',contenteditable:'true',role:'textbox','aria-multiline':'true','aria-label':'Text box'});
  if(chain.length>1){object={...object,text:this.wholeText(chain)};this.veil(chain);}
  const edit=this.editing={object:{...object},original:chain[0].id?chain[0]:null,chain,tail:chain.slice(1).map(o=>o.id),doc:doc.id,page:page.id,box,lines,timer:0,saving:null};
  if(!object.table){for(const line of numberLines(object.text.split('\n').map(parseLine)))lines.append(this.lineNode(line.text,line));if(this.pending&&!object.text)this.styleLine(lines.firstChild,this.pending);this.renumber();}this.pending=null;
  const remove=formButton('×',()=>{edit.removed=true;void this.commitText();},'remove');remove.setAttribute('aria-label',object.table?'Delete table':'Delete text box');remove.addEventListener('pointerdown',e=>e.stopPropagation());
  box.append(grip,remove,lines,side);
  // iPhone and iPad: a link shared onto a page opens from its box.
  const link=globalThis.Capacitor?.getPlatform?.()==='ios'&&!object.table?sharedText(stripInline(object.text)).url:'';
  if(link){const open=formButton('Open link',()=>void openReference({kind:'web',url:link}).catch(this.report),'open-link');open.addEventListener('pointerdown',e=>e.stopPropagation());box.append(open);}this.frame.append(box);this.frame.classList.add('typing');if(object.table)this.openTable(edit,at);this.placeText();this.paint();this.showStyle();
  // A box that grows makes way for itself among the meetings below it.
  new ResizeObserver((_,ro)=>{if(this.editing!==edit)ro.disconnect();else this.onGrow(edit.page,edit.object.y,edit.object.y+box.offsetHeight/Math.max(1,this.frame.clientHeight));}).observe(box);
  const drag=(node,move)=>node.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();const r=this.frame.getBoundingClientRect(),from={...edit.object},sx=e.clientX,sy=e.clientY;node.setPointerCapture(e.pointerId);const on=m=>{move(edit.object,from,(m.clientX-sx)/r.width,(m.clientY-sy)/r.height);this.placeText();},off=()=>{node.removeEventListener('pointermove',on);node.removeEventListener('pointerup',off);node.removeEventListener('pointercancel',off);this.saveSoon();};node.addEventListener('pointermove',on);node.addEventListener('pointerup',off);node.addEventListener('pointercancel',off);});
  // Android gives a finger to the nearest thing that can be clicked, so the bar says that it can.
  const deselect=()=>{edit.all=false;box.classList.remove('box-selected');};
  lines.addEventListener('pointerdown',deselect);lines.addEventListener('keydown',deselect);
  grip.addEventListener('click',()=>{});grip.addEventListener('pointerdown',e=>{if(e.button===0)this.dragText(e,edit);});drag(side,(o,f,dx)=>{o.w=clamp(f.w+dx,.08,1-o.x);});
  if(!object.table)lines.addEventListener('input',e=>{for(const n of [...lines.childNodes])if(n.nodeName!=='DIV'){if(n.nodeType===3&&!n.data){n.remove();continue;}const d=html('div');n.replaceWith(d);d.append(n);this.caret(d);}if(!lines.firstChild)lines.append(this.lineNode(''));if(e.data===' ')this.autoList();this.renumber();this.saveSoon();});
  // Firefox takes everything typed in a row as one step to undo, however long the pauses. The first letter
  // after a pause, and a space every few words, go in as steps of their own, so that undo stops there.
  if(!object.table&&/Firefox\//.test(navigator.userAgent)){
   let last=0,typed=0;lines.addEventListener('beforeinput',e=>{const stop=e.timeStamp-last>1000||e.data===' '&&typed>=20;last=e.timeStamp;typed++;if(stop&&e.inputType==='insertText'&&e.data&&!e.isComposing&&e.cancelable){typed=0;e.preventDefault();document.execCommand('insertText',false,e.data);}});
  }
  if(!object.table)lines.addEventListener('keydown',e=>{e.stopPropagation();if(this.markKey(e))return;if(e.key==='Escape'){e.preventDefault();void this.commitText();}else if(!e.isComposing)this.lineKey(e);});
  lines.addEventListener('pointerdown',e=>{const line=e.target.closest?.('[data-list=todo]');if(!line||e.clientX>line.getBoundingClientRect().left+parseFloat(getComputedStyle(line).paddingLeft)*.95)return;e.preventDefault();line.toggleAttribute('data-done');this.saveSoon();});
  lines.addEventListener('paste',e=>{const text=e.clipboardData?.getData('text/plain');if(text){e.preventDefault();document.execCommand('insertText',false,text);}});
  if(!object.table){
   this.caret(lines.lastChild);
   if(document.body.classList.contains('phone-paper')){
    if(at&&object.id&&!box.classList.contains('text-expanded')){
     const r=this.frame.getBoundingClientRect(),range=document.caretRangeFromPoint?.(r.left+at.x*r.width,r.top+at.y*r.height);
     if(range&&lines.contains(range.startContainer)){const sel=getSelection();sel.removeAllRanges();sel.addRange(range);}
    }
   }
   if(!object.id)for(const mark of ['bold','underline'])if(this.marks[mark])this.toggleMark(mark);this.marks={bold:false,underline:false};this.showStyle();}
  if(object.id){edit.was=structuredClone(this.openState());edit.stored=object;}
 }
 /** Stored text shown with real bold and underline; line breaks become <br>. */
 fillStyled(node,text){
  node.replaceChildren();text.split('\n').forEach((line,i)=>{if(i)node.append(html('br'));for(const r of parseInline(line)){if(!r.text)continue;let n=document.createTextNode(r.text);if(r.bold){const b=html('b');b.append(n);n=b;}if(r.underline){const u=html('u');u.append(n);n=u;}node.append(r.color||r.fontFamily||r.fontSize?styledSpan(r,n):n);}});return node;
 }
 /** The reverse: what is typed in a line or cell, as stored text. */
 readStyled(node,{plain=false}={}){
  const lines=[[]],walk=(n,bold,underline)=>{for(const c of n.childNodes){
   if(c.nodeType===3){c.data.replace(/\u200b/g,'').replace(/\u00a0/g,' ').split('\n').forEach((text,i)=>{if(i)lines.push([]);if(text){const row=lines.at(-1),last=row.at(-1);const run={text,bold,underline,...inlineStyle(c)};if(last&&sameStyle(last,run))last.text+=text;else row.push(run);}});continue;}
   if(c.nodeType!==1)continue;if(c.tagName==='BR'){lines.push([]);continue;}const w=c.style.fontWeight,d=c.style.textDecorationLine||c.style.textDecoration;if(/^(DIV|P)$/.test(c.tagName)&&(lines.length>1||lines[0].length))lines.push([]);
   walk(c,w?/^(bold|[6-9]00)/.test(w):bold||/^(B|STRONG)$/.test(c.tagName),d?/underline/.test(d):underline||c.tagName==='U');}};
  walk(node,false,false);if(lines.length>1&&!lines.at(-1).length)lines.pop();return lines.map(r=>plain?r.map(x=>x.text).join(''):writeInline(r)).join('\n');
 }
 /** Bold or underline the selected words, or what is typed next. */
 toggleMark(mark){
  if(!this.editing){this.marks[mark]=!this.marks[mark];this.showStyle();return false;}
  if(this.formatGroup({},mark))return true;this.restoreRange();const line=!this.editing.object.table&&this.currentLine();if(getSelection().isCollapsed&&line&&this.lineStyle(line).level)return true;
  document.execCommand('styleWithCSS',false,false);document.execCommand(mark);this.showStyle();return true;
 }
 markState(){if(!this.editing)return {...this.marks};const inside=this.editing.lines.contains(getSelection().anchorNode);return {bold:inside&&document.queryCommandState('bold'),underline:inside&&document.queryCommandState('underline')};}
 markKey(e){if(!(e.ctrlKey||e.metaKey)||e.altKey||e.shiftKey)return false;const mark={b:'bold',u:'underline'}[e.key.toLowerCase()];if(!mark&&e.key.toLowerCase()!=='i')return false;e.preventDefault();if(mark)this.toggleMark(mark);return true;}
 lineNode(text,line={}){const d=html('div');if(text)this.fillStyled(d,text);else d.append(html('br'));this.styleLine(d,line);if(line.list==='number'&&line.n>1)d.dataset.start=line.n;return d;}
 styleLine(d,{level=0,list=null,depth=0,done=false}={}){
  d.className=level?'h'+level:'';for(const k of ['list','done','start','mark'])delete d.dataset[k];d.style.removeProperty('--depth');
  if(list&&!(level&&list==='todo')){d.dataset.list=list;d.style.setProperty('--depth',depth);if(done)d.dataset.done='';}
 }
 lineStyle(d){return {level:Number(/^h([123])$/.exec(d.className)?.[1])||0,list:d.dataset.list||null,depth:Number(d.style.getPropertyValue('--depth'))||0,done:'done' in d.dataset};}
 numbered(){
  const nodes=[...this.editing.lines.children];
  return numberLines(nodes.map(d=>({...this.lineStyle(d),n:Number(d.dataset.start)||1})));
 }
 renumber(){if(!this.editing||this.editing.object.table)return;const nodes=this.editing.lines.children;this.numbered().forEach((l,i)=>{if(l.list!=='number')return;nodes[i].dataset.mark=listMark(l.n,l.depth);if(!l.first)delete nodes[i].dataset.start;});}
 atLineStart(line){const s=getSelection();if(!s.isCollapsed||!s.rangeCount)return false;const r=document.createRange();r.setStart(line,0);r.setEnd(s.anchorNode,s.anchorOffset);return !r.toString();}
 pickedLines(){const s=getSelection();if(!s.rangeCount||s.isCollapsed)return [];const r=s.getRangeAt(0);return [...this.editing.lines.children].filter(n=>r.intersectsNode(n));}
 // Enter continues a list and an empty item ends it; Tab changes its level.
 lineKey(e){
  const line=this.currentLine();if(!line)return;const style=this.lineStyle(line),plain=()=>{e.preventDefault();this.styleLine(line);this.renumber();this.saveSoon();},depth=d=>{e.preventDefault();this.styleLine(line,{...style,depth:d});this.renumber();this.saveSoon();};
  if(e.key==='Enter'){if(style.list&&!line.textContent){if(style.depth)depth(style.depth-1);else plain();return;}setTimeout(()=>{const next=this.currentLine();if(!next||next===line)return;delete next.dataset.start;delete next.dataset.done;if(!next.textContent&&next.className&&!next.dataset.list)next.className='';this.renumber();});}
  else if(e.key==='Backspace'&&style.list&&this.atLineStart(line)){if(style.depth)depth(style.depth-1);else{plain();if(style.level)this.styleLine(line,{level:style.level});}}
  else if(e.key==='Tab'&&this.pickedLines().length>1){
   e.preventDefault();for(const n of this.pickedLines()){const s=this.lineStyle(n);if(s.list)this.styleLine(n,{...s,depth:clamp(s.depth+(e.shiftKey?-1:1),0,MAX_DEPTH)});}this.renumber();this.saveSoon();
  }
  else if(e.key==='Tab'){if(style.list)depth(clamp(style.depth+(e.shiftKey?-1:1),0,MAX_DEPTH));else{e.preventDefault();if(!e.shiftKey)document.execCommand('insertText',false,'    ');}}
 }
 // Typing "- ", "1. " or "[] " at the start of a line begins a list.
 autoList(){
  const line=this.currentLine(),s=getSelection();if(!line||line.dataset.list&&line.dataset.list!=='bullet'||!s.rangeCount)return;const r=document.createRange();r.setStart(line,0);r.setEnd(s.anchorNode,s.anchorOffset);
  const m=/^(?:([-*])|(\d{1,3})[.)]|\[([xX\s]?)\])\s$/.exec(r.toString());if(!m||line.dataset.list&&m[3]===undefined)return;const {depth,level}=this.lineStyle(line);if(level&&!m[1]&&!m[2])return;r.deleteContents();if(!line.textContent)line.replaceChildren(html('br'));
  this.styleLine(line,{list:m[1]?'bullet':m[2]?'number':'todo',done:/x/i.test(m[3]||''),depth,level});if(Number(m[2])>1)line.dataset.start=Number(m[2]);const c=document.createRange();c.setStart(line,0);c.collapse(true);s.removeAllRanges();s.addRange(c);
 }
 openTable(edit,at){
  const o=edit.object,grid=html('table',{class:'table-grid'}),cols=html('colgroup'),body=html('tbody'),tools=html('div',{class:'table-tools'}),foot=html('div',{class:'table-foot'}),columnBar=html('div',{class:'column-bar'}),rowBar=html('div',{class:'row-bar'});edit.lines.replaceWith(grid);edit.lines=grid;grid.append(cols,body);edit.edges=[];edit.box.classList.add('has-table');
  const caption=edit.caption=html('div',{class:'table-caption',contenteditable:'plaintext-only',role:'textbox','aria-label':'Table caption','data-hint':'Add a caption'});caption.textContent=o.caption||'';caption.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();go(body.querySelector('td'));}else if(e.key==='Escape'){e.preventDefault();void this.commitText();}});caption.addEventListener('input',()=>{if(caption.textContent.length>MAX_CAPTION)caption.textContent=caption.textContent.slice(0,MAX_CAPTION);else if(!caption.textContent)caption.replaceChildren();this.saveSoon();});
  const cell=text=>this.fillStyled(html('td',{contenteditable:'true','aria-label':'Table cell'}),text),cells=()=>[...body.querySelectorAll('td')],here=()=>{const td=document.activeElement?.closest?.('td');return td&&body.contains(td)?td:edit.cell?.isConnected?edit.cell:body.querySelector('td');},spot=td=>({r:td.parentNode.sectionRowIndex,c:td.cellIndex});
  for(const row of readCells(o.text,o.table.widths.length)){const tr=html('tr');tr.append(...row.map(cell));body.append(tr);}
  // A picked block of cells: {r1,c1,r2,c2}, or null while just typing.
  let picked=null,anchor=null;
  const mark=()=>{for(const tr of body.rows)for(const td of tr.cells){const {r,c}=spot(td);td.classList.toggle('picked',!!picked&&r>=picked.r1&&r<=picked.r2&&c>=picked.c1&&c<=picked.c2);}copy.hidden=!picked;paste.hidden=!this.cellClip;},
   pick=(a,b)=>{picked=a?{r1:Math.min(a.r,b.r),r2:Math.max(a.r,b.r),c1:Math.min(a.c,b.c),c2:Math.max(a.c,b.c)}:null;mark();},block=()=>{const p=spot(here());return picked||{r1:p.r,r2:p.r,c1:p.c,c2:p.c};},lastR=()=>body.rows.length-1,lastC=()=>o.table.widths.length-1;
  const go=(td,keep=false)=>{if(!td)return;if(!keep)pick(null);edit.cell=td;this.caret(td);};
  const addRow=after=>{const tr=html('tr');tr.append(...o.table.widths.map(()=>cell('')));after.after(tr);this.saveSoon();return tr;},addColumn=i=>{if(o.table.widths.length>=MAX_COLUMNS)return false;for(const tr of body.rows)tr.children[i].after(cell(''));o.table={widths:changeColumns(o.table.widths,i,true)};return true;};
  const read=p=>Array.from({length:p.r2-p.r1+1},(_,r)=>Array.from({length:p.c2-p.c1+1},(_,c)=>this.readStyled(body.rows[p.r1+r].cells[p.c1+c]))),clear=p=>{for(let r=p.r1;r<=p.r2;r++)for(let c=p.c1;c<=p.c2;c++)body.rows[r].cells[c].textContent='';this.saveSoon();};
  const insert=rows=>{const p=block(),wide=Math.max(...rows.map(r=>r.length));while(lastR()<p.r1+rows.length-1&&lastR()<199)addRow(body.rows[lastR()]);while(lastC()<p.c1+wide-1&&addColumn(lastC()));rows.forEach((row,r)=>row.forEach((v,c)=>{const td=body.rows[p.r1+r]?.cells[p.c1+c];if(td)this.fillStyled(td,v);}));shape();const end={r:Math.min(lastR(),p.r1+rows.length-1),c:Math.min(lastC(),p.c1+wide-1)};go(body.rows[p.r1].cells[p.c1],true);pick({r:p.r1,c:p.c1},end);this.saveSoon();};
  const take=()=>{this.cellClip=read(block());mark();return copyCells(this.cellClip.map(r=>r.map(stripInline)));};
  edit.pickedCells=()=>{if(!picked)return null;const p=picked,all=[];for(let r=p.r1;r<=p.r2;r++)for(let c=p.c1;c<=p.c2;c++)all.push(body.rows[r].cells[c]);return all;};
  const selectLines=(axis,i,extend)=>{const row=axis==='row',from=extend&&anchor?.axis===axis?anchor.i:i;anchor={axis,i:from};go(row?body.rows[i].cells[0]:body.rows[0].cells[i],true);pick(row?{r:from,c:0}:{r:0,c:from},row?{r:i,c:lastC()}:{r:lastR(),c:i});};
  const bars=()=>{
   const part=(axis,i,total)=>{const n=html('button',{type:'button','aria-label':'Select '+axis+' '+(i+1),title:'Select this '+axis+'. Shift-click for more.'});n.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();selectLines(axis,i,e.shiftKey);n.setPointerCapture(e.pointerId);const on=m=>{const r=grid.getBoundingClientRect();let k=0;if(axis==='column'){let x=(m.clientX-r.left)/r.width;for(k=0;k<lastC()&&x>o.table.widths[k];k++)x-=o.table.widths[k];}else{k=[...body.rows].findIndex(tr=>m.clientY<tr.getBoundingClientRect().bottom);if(k<0)k=lastR();}selectLines(axis,k,true);},off=()=>{n.removeEventListener('pointermove',on);n.removeEventListener('pointerup',off);n.removeEventListener('pointercancel',off);};n.addEventListener('pointermove',on);n.addEventListener('pointerup',off);n.addEventListener('pointercancel',off);});n.addEventListener('keydown',e=>e.stopPropagation());return n;};
   columnBar.replaceChildren(...o.table.widths.map((_,i)=>part('column',i)));rowBar.replaceChildren(...[...body.rows].map((_,i)=>part('row',i)));edit.measureBars();
  };
  edit.measureBars=()=>{[...columnBar.children].forEach((n,i)=>n.style.width=o.table.widths[i]*100+'%');[...rowBar.children].forEach((n,i)=>{if(body.rows[i])n.style.height=body.rows[i].offsetHeight+'px';});};
  const shape=()=>{
   cols.replaceChildren(...o.table.widths.map(()=>html('col')));for(const e of edit.edges)e.remove();
   edit.edges=o.table.widths.slice(0,-1).map((_,i)=>{const e=html('div',{class:'col-edge',title:'Drag to set the column width'});e.addEventListener('pointerdown',ev=>{if(ev.button!==0)return;ev.preventDefault();ev.stopPropagation();e.setPointerCapture(ev.pointerId);const from=[...o.table.widths],sx=ev.clientX,w=grid.getBoundingClientRect().width,on=m=>{const d=clamp((m.clientX-sx)/w,.04-from[i],from[i+1]-.04),next=[...from];next[i]+=d;next[i+1]-=d;o.table={widths:next};this.placeText();},off=()=>{e.removeEventListener('pointermove',on);e.removeEventListener('pointerup',off);e.removeEventListener('pointercancel',off);this.saveSoon();};e.addEventListener('pointermove',on);e.addEventListener('pointerup',off);e.addEventListener('pointercancel',off);});edit.box.append(e);return e;});this.placeText();bars();mark();
  };
  const tool=(text,title,fn)=>{const b=formButton(text,()=>{fn();});b.title=title;b.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();});tools.append(b);return b;},change=fn=>()=>{fn();shape();this.saveSoon();};
  const copy=tool('Copy','Copy the selected cells',()=>{const {text,html:rich}=take(),done=e=>{e.preventDefault();e.stopPropagation();e.clipboardData.setData('text/plain',text);e.clipboardData.setData('text/html',rich);};document.addEventListener('copy',done,{capture:true,once:true});document.execCommand('copy');document.removeEventListener('copy',done,true);this.toast('Copied.');}),paste=tool('Paste','Paste the copied cells here',()=>insert(this.cellClip));
  tool('+ Row','Add a row below',change(()=>{const p=block();go(addRow(body.rows[p.r2]).cells[p.c1]);}));
  tool('+ Column','Add a column to the right',change(()=>{const p=block();if(addColumn(p.c2))go(body.rows[p.r1].cells[p.c2+1]);}));
  tool('− Row','Delete the row, or the selected rows',change(()=>{const p=block();if(p.r2-p.r1>=lastR()){clear({...p,c1:0,c2:lastC()});return;}for(let r=p.r2;r>=p.r1;r--)body.rows[r].remove();go(body.rows[Math.min(p.r1,lastR())].cells[Math.min(p.c1,lastC())]);}));
  tool('− Column','Delete the column, or the selected columns',change(()=>{const p=block();if(p.c2-p.c1>=lastC()){clear({...p,r1:0,r2:lastR()});return;}for(let c=p.c2;c>=p.c1;c--){for(const tr of body.rows)tr.cells[c].remove();o.table={widths:changeColumns(o.table.widths,c,false)};}go(body.rows[p.r1].cells[Math.min(p.c1,lastC())]);}));
  foot.append(caption,tools);edit.box.append(columnBar,rowBar,foot);new ResizeObserver((_,ro)=>{if(!grid.isConnected)ro.disconnect();else edit.measureBars();}).observe(grid);
  grid.addEventListener('focusin',e=>{edit.cell=e.target.closest('td')||edit.cell;});grid.addEventListener('input',()=>{if(picked)pick(null);this.saveSoon();});
  // Dragging from one cell into another picks the block between them.
  grid.addEventListener('pointerdown',e=>{const start=e.target.closest('td');if(!start||e.button!==0)return;if(e.shiftKey){e.preventDefault();pick(spot(here()),spot(start));return;}pick(null);const a=spot(start),on=m=>{const td=document.elementFromPoint(m.clientX,m.clientY)?.closest?.('td');if(!td||!body.contains(td)||td===start&&!picked)return;getSelection().removeAllRanges();pick(a,spot(td));},off=()=>{window.removeEventListener('pointermove',on);window.removeEventListener('pointerup',off);window.removeEventListener('pointercancel',off);if(picked)this.caret(start);};window.addEventListener('pointermove',on);window.addEventListener('pointerup',off);window.addEventListener('pointercancel',off);});
  for(const kind of ['copy','cut'])grid.addEventListener(kind,e=>{if(!picked)return;e.preventDefault();e.stopPropagation();const {text,html:rich}=take();e.clipboardData.setData('text/plain',text);e.clipboardData.setData('text/html',rich);if(kind==='cut')clear(picked);});
  grid.addEventListener('paste',e=>{
   const rich=e.clipboardData?.getData('text/html')||'',plain=e.clipboardData?.getData('text/plain')||'';let rows=null;
   if(/<table/i.test(rich)){const t=new DOMParser().parseFromString(rich,'text/html').querySelector('table');for(const br of t?.querySelectorAll('br')||[])br.replaceWith('\n');rows=t?[...t.rows].map(tr=>[...tr.cells].map(td=>td.textContent.replace(/[ \t]+/g,' ').trim())).filter(r=>r.length):null;}
   if(!rows?.length&&plain.includes('\t'))rows=pasteCells(plain);e.preventDefault();e.stopPropagation();if(!rows?.length&&!picked){document.execCommand('insertText',false,plain);return;}
   // Cells copied here keep their bold and underline; the clipboard carries plain words.
   const own=this.cellClip&&rows&&JSON.stringify(this.cellClip.map(r=>r.map(c=>stripInline(c).replace(/[ \t]+/g,' ').trim())))===JSON.stringify(rows.map(r=>r.map(c=>c.trim())));insert(own?this.cellClip:(rows?.length?rows:[[plain]]).map(r=>r.map(c=>c.split('\n').map(plainInlineText).join('\n'))));
  });
  grid.addEventListener('keydown',e=>{
   e.stopPropagation();if(e.isComposing||this.markKey(e))return;const td=here(),all=cells(),i=all.indexOf(td),n=o.table.widths.length;
   if(e.key==='Enter'){e.preventDefault();document.execCommand('insertLineBreak');}
   else if(e.key==='Escape'){e.preventDefault();if(picked)pick(null);else void this.commitText();}
   else if(picked&&(e.key==='Delete'||e.key==='Backspace')){e.preventDefault();clear(picked);}
   else if(e.key==='Tab'){e.preventDefault();if(e.shiftKey)go(all[i-1]);else if(all[i+1])go(all[i+1]);else{const tr=addRow(td.parentNode);bars();go(tr.firstChild);}}
   else if((e.key==='ArrowUp'||e.key==='ArrowDown')&&!e.shiftKey){const s=getSelection(),r=s.rangeCount?s.getRangeAt(0).getBoundingClientRect():null,b=td.getBoundingClientRect(),line=parseFloat(getComputedStyle(td).lineHeight),up=e.key==='ArrowUp',edge=!r?.height||(up?r.top-b.top<line:b.bottom-r.bottom<line),to=all[i+(up?-n:n)];if(edge&&to){e.preventDefault();go(to);}}
  });
  shape();let first=body.querySelector('td');if(at){const x=(at.x-o.x)/o.w;let c=0,sum=0;while(c<o.table.widths.length-1&&x>(sum+=o.table.widths[c]))c++;const {grid:g}=this.measure(m=>textLayout(m,o,this.canvas.width,this.canvas.height)),y=(at.y-o.y)*this.canvas.height;const r=clamp(g.tops.findIndex(t=>t>y)-1,0,body.rows.length-1);first=body.rows[r].children[c];}go(first);
 }
 caret(node){const range=document.createRange(),sel=getSelection();range.selectNodeContents(node);range.collapse(false);(node.closest?.('[contenteditable]')||this.editing?.lines)?.focus({preventScroll:true});sel.removeAllRanges();sel.addRange(range);}
 currentLine(){const lines=this.editing?.lines;let n=getSelection().anchorNode;if(!lines||!lines.contains(n))return lines?.lastElementChild||null;while(n&&n.parentNode!==lines)n=n.parentNode;return n?.nodeType===1?n:lines.firstElementChild;}
 selectedLines(){const lines=this.editing.lines;if(this.editing.all)return [...lines.children];this.restoreRange();const s=getSelection();if(!s.rangeCount||!lines.contains(s.anchorNode))return [this.currentLine()].filter(Boolean);const r=s.getRangeAt(0),all=[...lines.children].filter(n=>r.intersectsNode(n));return all.length?all:[this.currentLine()].filter(Boolean);}
 /** Make the selected lines a heading or list, or plain again if they all are
  * one already. Returns false when no text box is open. */
 setBlock({level=0,list=null}){
  if(!this.editing||this.editing.object.table)return false;const nodes=this.selectedLines();if(!nodes.length)return false;
  const off=nodes.every(n=>{const s=this.lineStyle(n);return level?s.level===level:s.list===list;});
  // A heading can be a bulleted or numbered line too: each button sets only its own.
  for(const n of nodes){const s=this.lineStyle(n),next=level?{level:off?0:level,list:s.list==='todo'?null:s.list}:{level:list==='todo'?0:s.level,list:off?null:list};this.styleLine(n,{...next,depth:s.depth});if(!off&&list&&list!==s.list)delete n.dataset.start;}this.renumber();this.saveSoon();return true;
 }
 newStyle(){return {color:this.textColor||'#000000',...this.textStyle};}
 rememberRange(){
  const e=this.editing,s=getSelection();
  if(!e||!s.rangeCount||!e.lines.contains(s.anchorNode)||!e.lines.contains(s.focusNode))return;
  e.range=s.getRangeAt(0).cloneRange();this.showStyle();
 }
 restoreRange(){
  const e=this.editing,s=getSelection();
  if(!e||s.rangeCount&&e.lines.contains(s.anchorNode)&&e.lines.contains(s.focusNode))return;
  if(e.range&&e.lines.contains(e.range.startContainer)){this.focusText();s.removeAllRanges();s.addRange(e.range);}
 }
 formatGroup(patch,mark){
  const e=this.editing,group=e.all?[...(e.object.table?e.lines.querySelectorAll('td'):e.lines.children)].filter(n=>!this.lineStyle(n).level):e.pickedCells?.();
  if(!group)return false;
  if(e.all)e.groupStyle={...e.groupStyle,...patch};
  const parsed=group.map(n=>this.readStyled(n).split('\n').map(parseInline));
  if(mark)patch[mark]=!parsed.flat(2).filter(r=>r.text).every(r=>r[mark]);
  group.forEach((n,i)=>this.fillStyled(n,parsed[i].map(l=>writeInline(l.map(r=>({...r,...patch})))).join('\n')));
  this.saveSoon();this.showStyle();return true;
 }
 formatWords(patch){
  const e=this.editing;if(!e||this.formatGroup(patch))return;
  this.restoreRange();const s=getSelection();
  if(!s.rangeCount||!e.lines.contains(s.anchorNode)||!e.lines.contains(s.focusNode))return;
  const range=s.getRangeAt(0),heading=n=>(n.nodeType===3?n.parentElement:n).closest('.h1,.h2,.h3');
  if(range.collapsed){
   if(heading(range.startContainer))return;
   // A caret needs an editable host for the next character. Its marker is never stored.
   const host=styledSpan({...inlineStyle(range.startContainer),...patch},document.createTextNode('\u200b'));
   range.insertNode(host);s.collapse(host.firstChild,1);
  }else{
   const walker=document.createTreeWalker(e.lines,NodeFilter.SHOW_TEXT),picked=[];
   for(let n=walker.nextNode();n;n=walker.nextNode()){
    if(!range.intersectsNode(n)||heading(n))continue;
    const from=n===range.startContainer?range.startOffset:0,to=n===range.endContainer?range.endOffset:n.length;
    if(to>from)picked.push({n,from,to});
   }
   if(!picked.length)return;
   for(const part of picked){
    const {n,from,to}=part;if(to<n.length)n.splitText(to);
    const leaf=part.leaf=from?n.splitText(from):n,span=styledSpan(patch,'');
    leaf.replaceWith(span);span.append(leaf);
   }
   s.setBaseAndExtent(picked[0].leaf,0,picked.at(-1).leaf,picked.at(-1).leaf.length);
   this.saveSoon();
  }
  this.rememberRange();
 }
 activeStyle(){
  const e=this.editing;if(!e)return this.newStyle();
  if(e.all)return {...e.object,...e.groupStyle};
  const s=getSelection(),node=e.lines.contains(s.anchorNode)?s.anchorNode:e.range?.startContainer;
  return {...e.object,...inlineStyle(node)};
 }
 setTextStyle(patch){
  if(patch.fontFamily)void ensureFonts([patch.fontFamily]).then(()=>{if(this.editing)this.placeText();});
  if(this.editing)this.formatWords(patch);else Object.assign(this.textStyle,patch);
  this.showStyle();
 }
 focusText(){const e=this.editing;(e?.object.table?e.cell:e?.lines)?.focus({preventScroll:true});}
 showStyle(){const {color,fontFamily,fontSize}=this.activeStyle();this.onStyle({color,fontFamily,fontSize,editing:!!this.editing,...this.markState()});}
 setTextColor(color){if(!this.editing){this.textColor=color;return false;}this.formatWords({color});this.showStyle();return true;}
 placeText(){const e=this.editing;if(!e)return;const o=e.object,w=this.frame.clientWidth,h=this.frame.clientHeight,actual=o.fontSize*Math.min(w,h),expand=!o.table&&document.body.classList.contains('phone-paper')&&actual<14,size=expand?16:actual;
  e.lines.style.setProperty('--unit',size/o.fontSize+'px');e.box.classList.toggle('text-expanded',expand);Object.assign(e.box.style,{left:expand?'5%':o.x*100+'%',top:o.y*100+'%',width:expand?'90%':o.w*100+'%'});Object.assign(e.lines.style,{fontSize:size+'px',padding:Math.max(2,size*.22)+'px',color:o.color,fontFamily:familyCss(o.fontFamily),textAlign:o.align,fontWeight:o.bold?700:400,fontStyle:o.italic?'italic':'normal'});for(const n of [1,2,3])e.lines.style.setProperty('--h'+n,headingColor(n,o.color));if(o.table){e.lines.style.padding='';const cols=e.lines.querySelectorAll('col');let at=0;o.table.widths.forEach((v,i)=>{if(cols[i])cols[i].style.width=v*100+'%';at+=v;if(e.edges[i])e.edges[i].style.left=at*100+'%';});e.measureBars?.();}}
 /** Every word in the open box: a note that is too long for one box goes on in others when it is closed. */
 readText(){
  const lines=this.editing.lines;if(this.editing.object.table)return writeCells([...lines.rows].map(tr=>[...tr.cells].map(td=>this.readStyled(td))));
  const out=[],nodes=[...lines.children];for(const [i,line] of this.numbered().entries()){const parts=this.readStyled(nodes[i],{plain:false}).split('\n');for(const part of parts){const text=line.level?plainInlineText(stripInline(part)):part;out.push(text.trim()?formatLine({...line,text}):'');}}
  return out.join('\n');
 }
 saveSoon(){const e=this.editing;if(!e)return;clearTimeout(e.timer);e.timer=setTimeout(()=>void this.saveText().catch(this.report),1200);}
 measure(fn){const c=this.canvas.getContext('2d');c.save();try{return fn(c);}finally{c.restore();}}
 /** The open box as it stands on the screen. */
 openState(){const e=this.editing,o=e.object;return {text:e.tail?.length?this.readText():this.readText().slice(0,MAX_WORDS),...Object.fromEntries(OWN.map(k=>[k,o[k]])),...(o.table?{table:o.table,caption:(e.caption?.textContent||'').replace(/\s+/g,' ').trim()}:{})};}
 /** What was changed in the open box, put onto the box as it is stored now: it may have become newer meanwhile. */
 overNewer(e,mine,now){
  const {was,stored}=e,out={...mine},as=(k,v)=>JSON.stringify(v[k]);let both=false;const words=(k,merge)=>{if((now[k]||'')===(stored[k]||'')&&!e.ahead?.includes(k))return;const r=merge(was[k]||'',now[k]||'',mine[k]||'');out[k]=r.text;both||=r.both;};
  for(const k of OWN.filter(k=>!SPOT.includes(k)))if(as(k,mine)===as(k,was))out[k]=now[k];
  if(SPOT.every(k=>mine[k]===was[k]))for(const k of SPOT)out[k]=now[k];
  if(!mine.table){words('text',mergeText);return {out,both};}
  if(as('table',mine)===as('table',was)&&mine.text===was.text){out.table=now.table;out.text=now.text;words('caption',mergeText);return {out,both};}
  // Cells are put together one by one, as long as nobody changed the columns meanwhile.
  const columns=[was,now,mine].map(v=>v.table?.widths.length);words('caption',mergeText);
  if(columns.every(n=>n===columns[0]))words('text',(...v)=>{const r=mergeCells(...v.map(t=>readCells(t,columns[0])));return {text:writeCells(r.rows),both:r.both};});
  if(as('table',mine)===as('table',was)&&columns[1]===columns[2])out.table=now.table;return {out,both};
 }
 // Saves are serialized; typing continues while one is in flight.
 saveText(){const e=this.editing;if(!e)return Promise.resolve(null);const run=async()=>{
   if(!this.canEdit())return null;const o=e.object,mine=structuredClone(this.openState()),W=this.canvas.width,H=this.canvas.height;
   // Untouched since it was opened or last saved: nothing of it is written again, for it may be newer elsewhere by now.
   if(e.removed||!o.table&&!mine.text.trim()||e.was&&JSON.stringify(e.was)===JSON.stringify(mine))return null;
   if(e.tail?.length)return this.saveChain(e,mine);
   const now=e.was&&o.id?(await this.library.get(e.doc))?.objects?.find(x=>x.id===o.id):null,{out,both}=now?this.overNewer(e,mine,now):{out:mine},next={...o,...out};
   const need=this.measure(c=>textLayout(c,next,W,H).requiredHeight)+.004,patch={...out,h:Math.min(1-next.y,Math.max(.02,need)),...(o.table?this.withCaption({...next,h:Math.min(1-next.y,need)},out.caption):{})};let updated;
   if(o.id)updated=await this.library.updateObject(e.doc,o.id,patch);else{updated=await this.library.addObject(e.doc,e.page,{...o,...patch});o.id=updated.objects.at(-1).id;}
   // Where more was stored than the box shows, the next save must add to that as well.
   e.ahead=['text','caption'].filter(k=>(out[k]||'')!==(mine[k]||''));e.was=mine;e.stored=updated.objects.find(x=>x.id===o.id)||patch;e.updated=updated;if(both)this.toast(BOTH_KEPT);this.onSaved(updated);return updated;
  };e.saving=(e.saving||Promise.resolve()).catch(()=>{}).then(run);return e.saving;}
 /** The boxes of a note as they are stored now. */
 stored(e,doc){return [e.object.id,...e.tail].map(id=>doc?.objects?.find(o=>o.id===id)).filter(Boolean);}
 /** A note over several pages is saved into the boxes it has; the last one holds what is over until the note is closed. */
 async saveChain(e,mine){
  let doc=await this.library.get(e.doc);const parts=this.stored(e,doc);if(!parts.length||parts[0].id!==e.object.id)throw Error('Object not found');
  const {out,both}=this.overNewer(e,mine,{...parts[0],text:this.wholeText(parts)}),writes=[];let words=out.text,updated=null;
  for(const [i,part] of parts.entries()){
   const [W,H]=this.sizeOf(doc,part.pageId),note={...part,...out,y:i?part.y:out.y,h:part.h},last=i===parts.length-1,cut=last?{first:headOf(words,note.table)[0],rest:''}:this.measure(c=>fillPage(c,note,words,W,H)),h=Math.min(1-note.y,Math.max(.02,this.measure(c=>textLayout(c,{...note,text:cut.first},W,H).requiredHeight)+.004));
   writes.push([part,{...out,text:cut.first,y:note.y,h,...(out.table?{caption:last?out.caption:part.caption||''}:{})}]);words=cut.rest;
  }
  // From the last page back to the first, so that no word is ever in no place.
  for(const [part,patch] of writes.reverse())if(Object.keys(patch).some(k=>JSON.stringify(patch[k])!==JSON.stringify(part[k])))updated=await this.library.updateObject(e.doc,part.id,patch);
  doc=updated||doc;e.ahead=['text','caption'].filter(k=>(out[k]||'')!==(mine[k]||''));e.was=mine;e.stored={...this.stored(e,doc)[0],text:out.text};e.whole=out.text;e.updated=doc;if(both)this.toast(BOTH_KEPT);this.onSaved(doc);return doc;
 }
 async commitText(){
  const e=this.editing;if(!e||e.closing)return e?.closing;clearTimeout(e.timer);
  e.closing=(async()=>{
   let updated=null;const whole=this.readText(),long=e.tail?.length>0,text=long?whole:whole.slice(0,MAX_WORDS),tail=long?'':whole.slice(MAX_WORDS),o=e.object,empty=e.removed||!o.table&&!text.trim();
   try{
    // Opening a note to read it must not rewrite it, its height or its pages.
    if(o.id&&!e.removed&&!e.saving&&!tail&&JSON.stringify(e.was)===JSON.stringify(this.openState())){queueMicrotask(()=>this.onClosed());return;}
    await this.saveText();updated=e.updated?await this.library.get(e.doc)||e.updated:null;
    // Words emptied here go, unless newer ones came in that nobody here has seen.
    if(empty&&long)updated=await this.removeNote(e);
    else if(empty){const now=o.id&&(await this.library.get(e.doc))?.objects?.find(x=>x.id===o.id);if(now&&!e.removed&&e.stored&&now.text!==e.stored.text)updated=await this.library.get(e.doc);else if(o.id)updated=await this.library.removeObject(e.doc,o.id);}
    else{
     // What was stored may hold more than the box shows, when something newer came in while it was open.
     const kept={...o,text,...updated?.objects.find(x=>x.id===o.id)};updated=await this.flow(e,kept,long?e.whole??text:kept.text+tail)||updated;
    }
    if(updated&&empty&&!long&&e.original&&!updated.objects.some(x=>x.id===o.id))this.history.record(e.doc,e.page,e.original,null);
   }catch(error){this.report(error);}
   finally{if(long)this.veil(null);e.box.remove();this.frame.classList.remove('typing');if(this.editing===e)this.editing=null;this.paint();this.showStyle();}
   // A box closed without a change still lets go of the page.
   if(updated)await this.onChange(updated,{textPage:e.page});else this.onClosed();
  })();return e.closing;
 }
 /** The pixels a page is measured in, at the width of the open one. */
 sizeOf(doc,id){const {width,height}=this.canvas,at=x=>{const g=pageGeometry(doc?.pages.find(p=>p.id===x));return g.height/g.width;};return id===this.pageId||at(id)===at(this.pageId)?[width,height]:[width,Math.round(width*at(id))];}
 /** A note that was just closed goes on over as many pages as its words need, as one step for Undo. Where no page can
  * follow, as in a PDF, it moves up as far as it must, and what still does not fit is kept and said. */
 flow(e,kept,words){return this.together(async()=>{
  const parts=[],own=new Set(e.tail||[]),origin=new Map((e.chain||[]).map(o=>[o.id,o]));let doc=await this.library.get(e.doc),note=kept,cut=false,lost=false;this.leaving=new Set([...own,...(e.leave?[e.leave.id]:[])]);
  for(let page=e.page;;){
   const [W,H]=this.sizeOf(doc,page),{first,rest}=this.measure(c=>fillPage(c,note,words,W,H)),height=text=>this.measure(c=>textLayout(c,{...note,text},W,H).requiredHeight)+.004;
   // Empty lines at the end need no page of their own.
   if(!(note.table?rest:rest.trim())){parts.push({note,page,text:first,h:height(first)});break;}
   const after=doc.pages[doc.pages.findIndex(p=>p.id===page)+1]?.id,on=after?doc.objects?.filter(x=>x.pageId===after&&x.kind==='text'&&x.id!==e.leave?.id)||[]:[],mine=on.find(x=>own.has(x.id)),follows=mine||!e.planned&&on.find(x=>goesOn({...kept,y:0,h:1},x)&&x.y<.02);
   let next=null;if(first||note.y>.02){const {id,pageId,...fresh}=kept,more={...fresh,y:.004};
    // What stands on the next page makes way for the last words of a note. Whole pages of words get pages of their own.
    if(!e.planned&&!follows&&after&&!this.measure(c=>fillPage(c,more,rest,W,H)).rest.trim())next=await this.wayFor?.(page,this.measure(c=>textLayout(c,{...more,text:rest},W,H).requiredHeight)+.008,e.doc);
    else if(mine&&!e.planned){const need=this.measure(c=>textLayout(c,{...mine,text:rest},W,H).requiredHeight)+.008;if(need<1&&need>mine.h)await this.wayFor?.(page,mine.y+need,e.doc);next=after;}
    next??=await this.nextPage(page,!follows&&!e.planned,e.doc);}
   if(!next){
    const [text,more]=headOf(words,note.table),h=height(text),y=Math.max(0,Math.min(note.y,1-h));lost=Boolean(more.trim());cut=h-.004>1;parts.push({note:{...note,y},page,text,h,moved:y!==note.y});break;
   }
   parts.push({note,page,text:first,h:first?height(first):0});doc=await this.library.get(e.doc);
   if(follows&&next===follows.pageId){note=doc.objects.find(x=>x.id===follows.id)||follows;words=mine?rest:rest+(/^\n|\n$/.test(rest)?'':'\n')+follows.text;if(mine){const {id,pageId,y,...style}=kept;note={...note,...style,y:note.y};}}else{const {id,pageId,...fresh}=kept;note={...fresh,y:.004};words=rest;}
   page=next;
  }
  // From the last page back to the first, so that no word is ever in no place.
  let updated=null;const done=[],used=new Set(parts.map(p=>p.note.id)),was=id=>origin.get(id)||doc.objects.find(x=>x.id===id)||null;
  for(const p of [...parts].reverse()){
   const {id,pageId,...fresh}=p.note,h=Math.min(1-p.note.y,Math.max(.02,p.h)),first=p===parts[0];if(id&&id===kept.id&&parts.length===1&&!p.moved&&!e.moved&&p.text===kept.text)continue;
   const caption=p.note.table?{caption:p===parts.at(-1)?kept.caption||'':''}:{};
   if(!id)updated=await this.library.addObject(e.doc,p.page,{...fresh,...caption,text:p.text,h});
   else if(!p.text&&!first)updated=await this.library.removeObject(e.doc,id);
   else{const at=first&&parts.length===1&&!p.moved&&!e.moved?{}:{x:p.note.x,y:p.note.y,w:p.note.w,h},style=own.has(id)?Object.fromEntries(['fontSize','fontFamily','color','align','bold','italic'].map(k=>[k,p.note[k]])):{};updated=await this.library.updateObject(e.doc,id,{text:p.text,...at,...style});}
   if(!first||!id)done.push([p.page,id?was(id):null,id?updated.objects.find(x=>x.id===id)||null:updated.objects.at(-1),first]);
  }
  // Boxes it no longer needs go last.
  const now=updated||await this.library.get(e.doc);if(kept.id)this.history.record(e.doc,e.page,e.original,now?.objects.find(x=>x.id===kept.id)||null);for(const [page,before,after] of done)this.history.record(e.doc,page,before,after);
  for(const id of [...own,...(e.leave?[e.leave.id]:[])])if(!used.has(id)){const o=now.objects.find(x=>x.id===id);if(!o)continue;updated=await this.library.removeObject(e.doc,id);this.history.record(e.doc,o.pageId,origin.get(id)||o,null);}
  this.leaving=new Set();this.placed=done.find(d=>d[3])?.[2]?.id||kept.id;
  if(lost)this.toast('A note here can hold 16,000 characters. What came after that was not kept.');else if(cut)this.toast('This note is longer than the page. All of it is kept, but its end can’t be shown here or in a PDF. Make it shorter, wider or smaller.');
  return updated;
 }).finally(()=>{this.leaving=new Set();});}
 /** All boxes of an open note go, as one step for Undo. */
 removeNote(e){return this.together(async()=>{let updated=null;const doc=await this.library.get(e.doc);for(const o of this.stored(e,doc).reverse()){updated=await this.library.removeObject(e.doc,o.id);this.history.record(e.doc,o.pageId,e.chain.find(x=>x.id===o.id)||o,null);}return updated;});}
 /** A note begins somewhere else on the sheet, and goes on from there over as many pages as it needs. planned: what stands there
  * has made way already. */
 async settle(doc,chain,pageId,geom,{planned=false}={}){
  const [head]=chain,stay=pageId===head.pageId,{id,...rest}=head,kept={...(stay?head:rest),...geom,pageId,h:Math.min(1-geom.y,geom.h??head.h)};
  const updated=await this.flow({doc,page:pageId,original:head,chain,tail:chain.slice(1).map(o=>o.id),moved:true,planned,leave:stay?null:head},kept,chain.length>1?this.wholeText(chain):head.text),now=updated||await this.library.get(doc);
  return {updated:now,head:now.objects.find(o=>o.id===this.placed)};
 }
 async deleteSelected(){if(!this.canEdit())return;const o=this.getSelection(),doc=this.getDoc();if(!o||!doc)return;const updated=await this.library.removeObject(doc.id,o.id);this.history.record(doc.id,o.pageId,o,null);this.clearSelection();await this.onChange(updated,o.kind==='text'&&!o.cleanup?{textPage:o.pageId}:{});}
}
