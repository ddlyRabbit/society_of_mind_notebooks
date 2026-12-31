// Standard interoperable PDF output. No original is rasterized: flattened ink
// uses PDF vector paths, editable ink uses real annotation dictionaries/APs.
// Only the pencil is a small picture per line, because its shade and grain are.
// PDF-lib runs in a module worker where supported. All PDF operators below are
// composed exclusively from finite validated coordinates and standard fonts.
import {PDFDocument,PDFName,PDFString,PDFHexString,PDFDict,PDFArray,StandardFonts} from '../vendor/pdf-lib.mjs';
import {nibWidth} from './ink.js';
import {isPencil,PencilLine} from './graphite.js';
import {HiddenWords} from './pdf-words.js';
const N=PDFName.of;
const alphaFor=s=>s.tool==='highlighter'?.30:s.tool==='marker'?.68:1;
const allowedTools=new Set(['pen','ballpoint','fountain','pencil','marker','highlighter']);
const modeFor=x=>{if(!['flattened','editable'].includes(x))throw Error('Invalid PDF export format');return x;};
const num=x=>{if(!Number.isFinite(x))throw Error('Invalid PDF coordinate');return String(Math.round(x*1000)/1000);};
const rgb=x=>{if(!/^#[a-f\d]{6}$/i.test(x))throw Error('Invalid ink or text color');return [1,3,5].map(i=>parseInt(x.slice(i,i+2),16)/255);};
const join=a=>a.map(num).join(' ');
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const clamped=(x,a,b)=>Math.max(a,Math.min(b,x));
const XY=(p,g)=>{const {x,y,width:w,height:h,rotation:r}=g;switch(r){case 0:return [x+p.x*w,y+(1-p.y)*h];case 90:return [x+p.y*w,y+p.x*h];case 180:return [x+(1-p.x)*w,y+p.y*h];case 270:return [x+(1-p.y)*w,y+(1-p.x)*h];default:throw Error('Unsupported PDF rotation');}};
const rel=(p,offset)=>[p[0]-offset[0],p[1]-offset[1]];
export function pageSelection(total,value){
 if(!Number.isSafeInteger(total)||total<1||total>20000)throw Error('Invalid PDF page count');
 if(value==null||value==='all')return Array.from({length:total},(_,i)=>i+1);
 let selected=[];
 if(Array.isArray(value)){selected=value;if(value.length>total)throw Error('Too many selected pages');}
 else if(typeof value==='string'){
  if(value.length>100000)throw Error('Page selection is too long');
  const seen=new Set();
  for(const item of value.split(',')){
   const m=/^\s*(\d{1,5})\s*(?:-\s*(\d{1,5}))?\s*$/.exec(item);if(!m)throw Error('Enter pages or ranges, e.g. 1, 3-5');
   const first=Number(m[1]),last=Number(m[2]||m[1]);if(first<1||last<first||last>total)throw Error('Page selection is outside this document.');
   for(let i=first;i<=last;i++)seen.add(i);
  }
  selected=[...seen];
 }else throw Error('Invalid PDF page selection');
 if(!selected.length||selected.some(x=>!Number.isSafeInteger(x)||x<1||x>total))throw Error('Page selection is outside this document.');
 return [...new Set(selected)].sort((a,b)=>a-b);
}
export function geometryOf(page){
 const {x,y,width,height}=page.getCropBox(),rotation=((page.getRotation().angle%360)+360)%360;
 if(![0,90,180,270].includes(rotation)||![x,y,width,height].every(finite)||width<=0||height<=0||width>14400||height>14400)throw Error('Unsupported PDF page geometry.');
 return {x,y,width,height,rotation,viewW:rotation%180?height:width,viewH:rotation%180?width:height};
}
function verifyStroke(s){
 if(!s||!allowedTools.has(s.tool)||!finite(s.width)||s.width<=0||s.width>1||!Array.isArray(s.points)||!s.points.length||s.points.length>250000)throw Error('Invalid ink stroke for export.');
 rgb(s.color);for(const p of s.points)if(!p||![p.x,p.y,p.pressure].every(v=>finite(v)&&v>=0&&v<=1))throw Error('Invalid ink geometry for export.');
 return s;
}
function minPenWidth(g){const ratio=Math.min(2,2400/Math.max(g.viewW,g.viewH));return .5/ratio;}
function nibPt(s,p,g){return Math.max(minPenWidth(g),nibWidth(s,p)*Math.min(g.viewW,g.viewH));}
function circle(x,y,r,end='f'){const z=.5522847498307936*r;return [num(x+r)+' '+num(y)+' m',join([x+r,y+z,x+z,y+r,x,y+r])+' c',join([x-z,y+r,x-r,y+z,x-r,y])+' c',join([x-r,y-z,x-z,y-r,x,y-r])+' c',join([x+z,y-r,x+r,y-z,x+r,y])+' c',end].join('\n');}
function inkCommands(s,g,offset=[0,0],gs){
 verifyStroke(s);const pts=s.points,p=pts.map(q=>rel(XY(q,g),offset)),color=join(rgb(s.color)),commands=['q',color+' RG',color+' rg','1 J','1 j'];
 if(gs)commands.push(gs+' gs');
 if(s.tool==='marker'||s.tool==='highlighter'){
  const w=Math.max(minPenWidth(g),s.width*Math.min(g.viewW,g.viewH));commands.push(num(w)+' w',join(p[0])+' m');
  if(p.length===1)commands.push(join([p[0][0]+.001,p[0][1]])+' l');else for(let i=1;i<p.length;i++)commands.push(join(p[i])+' l');
  commands.push('S');
 }else if(p.length===1){commands.push(circle(...p[0],nibPt(s,pts[0],g)/2));}
 else{
  // Preserve the existing pressure-sensitive renderer's per-segment width,
  // round cap and opacity, including intentional overlapping pencil segments.
  for(let i=1;i<p.length;i++)commands.push(num((nibPt(s,pts[i-1],g)+nibPt(s,pts[i],g))/2)+' w',join(p[i-1])+' m',join(p[i])+' l','S');
 }
 commands.push('Q');return commands.join('\n');
}
function bounds(points,pad,g){
 let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
 for(const [x,y] of points){minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);}
 minX=clamped(minX-pad,g.x,g.x+g.width);minY=clamped(minY-pad,g.y,g.y+g.height);
 maxX=clamped(maxX+pad,g.x,g.x+g.width);maxY=clamped(maxY+pad,g.y,g.y+g.height);
 if(maxX-minX<.01){minX=Math.max(g.x,maxX-.01);maxX=Math.min(g.x+g.width,minX+.01);}
 if(maxY-minY<.01){minY=Math.max(g.y,maxY-.01);maxY=Math.min(g.y+g.height,minY+.01);}
 return [minX,minY,maxX,maxY];
}
function nearHorizontalHighlight(s,g){
 if(s.tool!=='highlighter'||s.points.length<2)return null;
 let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
 for(const p of s.points){minX=Math.min(minX,p.x*g.viewW);maxX=Math.max(maxX,p.x*g.viewW);minY=Math.min(minY,p.y*g.viewH);maxY=Math.max(maxY,p.y*g.viewH);}
 const w=Math.max(minPenWidth(g),s.width*Math.min(g.viewW,g.viewH));
 if(maxX-minX<Math.max(4,2*w)||maxY-minY>w*.30)return null;
 const a=Math.max(0,minX-w/2)/g.viewW,b=Math.min(g.viewW,maxX+w/2)/g.viewW,c=Math.max(0,minY-w/2)/g.viewH,d=Math.min(g.viewH,maxY+w/2)/g.viewH;
 return [{x:a,y:c},{x:b,y:c},{x:a,y:d},{x:b,y:d}].flatMap(p=>XY(p,g));
}
export function isEditableText(o){
 return o?.kind==='text'&&!o.cleanup&&['sans','serif','mono','calibri'].includes(o.fontFamily)&&typeof o.text==='string'&&o.text.length<=16000&&/^[\x20-\x7e\n\r\t]*$/.test(o.text)&&o.text.trim().length>0&&!o.table&&!/\*\*|<\/?u>/.test(o.text)&&!/^(?:#{1,3}| *-| *\d{1,4}\.) /m.test(o.text);
}
function fontFor(o){
 if(o.fontFamily==='mono')return o.bold?(o.italic?StandardFonts.CourierBoldOblique:StandardFonts.CourierBold):(o.italic?StandardFonts.CourierOblique:StandardFonts.Courier);
 if(o.fontFamily==='serif')return o.bold?(o.italic?StandardFonts.TimesRomanBoldItalic:StandardFonts.TimesRomanBold):(o.italic?StandardFonts.TimesRomanItalic:StandardFonts.TimesRoman);
 return o.bold?(o.italic?StandardFonts.HelveticaBoldOblique:StandardFonts.HelveticaBold):(o.italic?StandardFonts.HelveticaOblique:StandardFonts.Helvetica);
}
function wrapText(text,font,size,width){
 const result=[];for(const line of text.replace(/\r\n?/g,'\n').replace(/\t/g,'    ').split('\n')){
  if(!line){result.push('');continue;}
  let acc='';for(const token of line.match(/\s+|\S+/g)||[]){
   if(font.widthOfTextAtSize(acc+token,size)<=width){acc+=token;continue;}
   if(acc.trim()){result.push(acc.trimEnd());acc='';}
   if(/^\s+$/.test(token))continue;
   for(const char of token){if(acc&&font.widthOfTextAtSize(acc+char,size)>width){result.push(acc);acc='';}acc+=char;}
  }result.push(acc.trimEnd());
 }return result;
}
// Strip active script/launch actions from the exported copy, not the source.
// Keep normal HTTP(S)/mailto links and safe internal destinations for full
// exports. Selected-page output removes internal links before copyPages, which
// avoids recursively importing references to pages that were not selected.
function safeAction(action,selected){
 if(!(action instanceof PDFDict))return false;const kind=action.get(N('S'))?.asString?.();
 if(kind==='/GoTo'&&!selected){action.delete(N('Next'));return true;}
 if(kind!=='/URI')return false;
 const uri=action.get(N('URI'))?.decodeText?.();
 try{const u=new URL(uri);if(!['http:','https:','mailto:'].includes(u.protocol)||u.username||u.password)return false;}catch{return false;}
 action.delete(N('Next'));return true;
}
function sanitizeNode(dict,context,selected=false){
 if(!(dict instanceof PDFDict))return;
 dict.delete(N('AA'));
 try{const action=dict.lookupMaybe(N('A'),PDFDict);if(action&&!safeAction(action,selected))dict.delete(N('A'));else if(dict.has(N('A'))&&!action)dict.delete(N('A'));}catch{dict.delete(N('A'));}
 if(selected){dict.delete(N('Dest'));dict.delete(N('B'));dict.delete(N('StructParents'));dict.delete(N('StructParent'));}
}
function sanitizePdf(pdf,selected){
 const c=pdf.context,cat=pdf.catalog;cat.delete(N('AA'));
 const open=cat.get(N('OpenAction'));
 if(open){try{const a=c.lookup(open);if(!(a instanceof PDFArray)&&!safeAction(a,selected))cat.delete(N('OpenAction'));}catch{cat.delete(N('OpenAction'));}}
 try{cat.lookupMaybe(N('Names'),PDFDict)?.delete(N('JavaScript'));}catch{cat.delete(N('Names'));}
 // Form field parent dictionaries can carry actions independently of widgets.
 try{const form=cat.lookupMaybe(N('AcroForm'),PDFDict);if(form){form.delete(N('XFA'));form.delete(N('AA'));const visited=new Set();function fields(arr){if(!(arr instanceof PDFArray))return;for(let i=0;i<arr.size();i++){const ref=arr.get(i),id=ref?.toString();if(visited.has(id)||visited.size>=20000)continue;visited.add(id);const field=c.lookup(ref);if(field instanceof PDFDict){sanitizeNode(field,c,selected);fields(field.lookupMaybe(N('Kids'),PDFArray));}}}fields(form.lookupMaybe(N('Fields'),PDFArray));}}catch{cat.delete(N('AcroForm'));}
 for(const page of pdf.getPages()){
  sanitizeNode(page.node,c,selected);
  const annots=page.node.Annots();
  if(!annots)continue;
  for(let i=annots.size()-1;i>=0;i--){
   try{
    const annot=c.lookup(annots.get(i));
    if(!(annot instanceof PDFDict)){annots.remove(i);continue;}
    const subtype=annot.get(N('Subtype'))?.asString?.();
    // Never re-export active rich media / executable interaction.
    if(['/RichMedia','/Movie','/Screen','/3D','/Sound','/FileAttachment','/Widget'].includes(subtype)){if(selected||subtype!=='/Widget')annots.remove(i);else sanitizeNode(annot,c,selected);continue;}
    sanitizeNode(annot,c,selected);
   }catch{annots.remove(i);}
  }
 }
}
/** A PDF that opens without a password, but whose maker allows no changes. */
export const LOCKED_PDF='This PDF is locked by its maker, so it can’t be exported with your notes. They stay here.';
export async function createPdfExport({type,bytes,pageSpecs,selection,mode='flattened'}){
 mode=modeFor(mode);if(!['pdf','notebook'].includes(type)||!Array.isArray(pageSpecs)||!pageSpecs.length)throw Error('Invalid export document');
 let pdf,selected=pageSelection(pageSpecs.length,selection);
 const all=selected.length===pageSpecs.length;
 if(type==='pdf'){
  if(!(bytes instanceof Uint8Array)||!bytes.length)throw Error('Verified original PDF is not available.');
  let source;try{source=await PDFDocument.load(bytes,{ignoreEncryption:false,updateMetadata:false,throwOnInvalidObject:true});}
  catch(e){if(/encrypted/i.test(String(e?.message)))throw Error(LOCKED_PDF);throw e;}
  if(source.getPageCount()!==pageSpecs.length)throw Error('PDF page count changed; reopen the verified original.');
  sanitizePdf(source,!all);
  if(all)pdf=source;else{pdf=await PDFDocument.create();const copied=await pdf.copyPages(source,selected.map(n=>n-1));for(const page of copied)pdf.addPage(page);}
 }else{pdf=await PDFDocument.create();for(const n of selected){const {width,height}=pageSpecs[n-1];if(![width,height].every(finite)||width<144||height<144||width>1440||height>1440)throw Error('Invalid notebook page dimensions');pdf.addPage([width,height]);}}
 const pages=pdf.getPages(),geometry=pages.map(geometryOf),fonts=new Map(),alphaRefs=new Map(),paperImages=new Map();
 const context=pdf.context,hidden=new HiddenWords(pdf);
 function alphaRef(value){
  if(!alphaRefs.has(value))alphaRefs.set(value,context.register(context.obj({Type:'ExtGState',CA:value,ca:value})));
  return alphaRefs.get(value);
 }
 // About 200 dots per inch on ordinary paper, the pencil exactly as it is on the page.
 const PENCIL_DOTS=1700;
 function pencilImage(s,g){
  const k=PENCIL_DOTS/Math.min(g.viewW,g.viewH),line=new PencilLine(verifyStroke(s),g.viewW*k,g.viewH*k);line.add(s.points);if(!line.box)return null;
  const [x0,y0,x1,y1]=line.box,w=x1-x0,h=y1-y0,alpha=new Uint8Array(w*h);line.opacity(line.box,(i,a)=>{alpha[i]=a;});
  const mask=context.register(context.flateStream(alpha,{Type:'XObject',Subtype:'Image',Width:w,Height:h,ColorSpace:'DeviceGray',BitsPerComponent:8}));
  // One colour everywhere; the mask says how much of it.
  const ref=context.register(context.flateStream(new Uint8Array(Math.ceil(w/8)*h),{Type:'XObject',Subtype:'Image',Width:w,Height:h,ColorSpace:['Indexed','DeviceRGB',0,PDFHexString.of(s.color.slice(1))],BitsPerComponent:1,SMask:mask}));
  const at=(x,y)=>XY({x:x/line.width,y:y/line.height},g);return {ref,corner:at(x0,y1),right:at(x1,y1),top:at(x0,y0)};
 }
 const pencilCommands=({corner:c,right:r,top:t},name,offset=[0,0])=>'q '+join([r[0]-c[0],r[1]-c[1],t[0]-c[0],t[1]-c[1],c[0]-offset[0],c[1]-offset[1]])+' cm '+name+' Do Q';
 function appearance(rect,content,resources={}){
  const w=rect[2]-rect[0],h=rect[3]-rect[1];
  const stream=context.flateStream('q\n0 0 '+join([w,h])+' re W n\n'+content+'\nQ\n',{Type:'XObject',Subtype:'Form',FormType:1,BBox:[0,0,w,h],Resources:resources});
  return context.register(stream);
 }
 function annotation(page,fields){
  const dict=context.obj({Type:'Annot',F:4,Border:[0,0,0],...fields});const ref=context.register(dict);page.node.addAnnot(ref);
 }
 function drawFlattened(page,strokes,g){
  if(!strokes.length)return;
  const names=new Map(),commands=['q',join([g.x,g.y,g.width,g.height])+' re W n'];
  for(const s of strokes){if(isPencil(s)){const image=pencilImage(s,g);if(image)commands.push(pencilCommands(image,page.node.newXObject('SomPencil',image.ref).asString()));continue;}const a=alphaFor(s);if(!names.has(a))names.set(a,page.node.newExtGState('SomInk',alphaRef(a)).asString());commands.push(inkCommands(s,g,[0,0],names.get(a)));}
  commands.push('Q');page.node.addContentStream(context.register(context.flateStream(commands.join('\n')+'\n')));
 }
 function drawInkAnnot(page,s,g){
  verifyStroke(s);const pts=s.points.map(p=>XY(p,g)),pad=s.points.reduce((max,p)=>Math.max(max,nibPt(s,p,g)),s.width*Math.min(g.viewW,g.viewH)*2)/2+1;
  const rect=bounds(pts,pad,g),image=isPencil(s)?pencilImage(s,g):null,a=isPencil(s)?.75:alphaFor(s),quad=nearHorizontalHighlight(s,g),width=Math.max(minPenWidth(g),s.width*Math.min(g.viewW,g.viewH));
  const ap=isPencil(s)?appearance(rect,image?pencilCommands(image,'/SomP',rect):'',image?{XObject:{SomP:image.ref}}:{}):appearance(rect,inkCommands(s,g,[rect[0],rect[1]],'/SomA'),{ExtGState:{SomA:alphaRef(a)}});
  const common={Subtype:quad?'Highlight':'Ink',Rect:rect,C:rgb(s.color),CA:a,AP:{N:ap},NM:PDFString.of(String(s.id||'').slice(0,180)),M:PDFString.fromDate(new Date())};
  if(quad)annotation(page,{...common,QuadPoints:quad});else annotation(page,{...common,InkList:[(pts.length===1?[pts[0],[pts[0][0]+.001,pts[0][1]]]:pts).flat()],BS:{W:width,S:'S'}});
 }
 async function freeText(page,o,g){
  if(!isEditableText(o))throw Error('Unsupported editable text object');
  if(![o.x,o.y,o.w,o.h,o.fontSize].every(finite)||o.w<=0||o.h<=0||o.x<0||o.y<0||o.x+o.w>1.000001||o.y+o.h>1.000001)throw Error('Invalid text geometry for export.');
  const standard=fontFor(o);let font=fonts.get(standard);if(!font){font=await pdf.embedFont(standard);fonts.set(standard,font);}
  const w=o.w*g.viewW,h=o.h*g.viewH,full=Math.max(1,o.fontSize*Math.min(g.viewW,g.viewH)*(o.fontFamily==='calibri'?.9:1));let size=full,pad,lineHeight,lines;
  // This font may wrap to more lines than the one on the page: a little smaller, so that the last lines stay in the box.
  for(;;size*=.97){pad=Math.max(2/Math.min(2,2400/Math.max(g.viewW,g.viewH)),size*.22);lineHeight=size*1.35;lines=wrapText(o.text,font,size,Math.max(size*.25,w-pad*2));if(pad+(lines.length-1)*lineHeight+size<=h+1||size<full*.72)break;}
  const rect=bounds([{x:o.x,y:o.y},{x:o.x+o.w,y:o.y+o.h}].map(p=>XY(p,g)),0,g);
  const color=join(rgb(o.color)),direction={0:[1,0,0,1],90:[0,1,-1,0],180:[-1,0,0,-1],270:[0,-1,1,0]}[g.rotation],linesOps=[];
  for(let i=0;i<lines.length;i++){
   if(pad+i*lineHeight+size>h+1)break;
   const line=lines[i],lw=font.widthOfTextAtSize(line,size),left=o.align==='center'?(w-lw)/2:o.align==='right'?w-pad-lw:pad;
   const baseline=XY({x:o.x+left/g.viewW,y:o.y+(pad+i*lineHeight+size*.85)/g.viewH},g),pos=rel(baseline,[rect[0],rect[1]]);
   linesOps.push(join([...direction,...pos])+' Tm',font.encodeText(line).toString()+' Tj');
  }
  const ap=appearance(rect,['BT','/SomFt '+num(size)+' Tf',color+' rg',...linesOps,'ET'].join('\n'),{Font:{SomFt:font.ref}});
  const pageFont=page.node.newFontDictionary('SomFt',font.ref).asString();
  annotation(page,{Subtype:'FreeText',Rect:rect,Contents:PDFHexString.fromText(o.text),DA:PDFString.of(pageFont+' '+num(size)+' Tf '+color+' rg'),Q:o.align==='center'?1:o.align==='right'?2:0,AP:{N:ap},NM:PDFString.of(String(o.id||'').slice(0,180))});
 }
 let cursor=0;
 return {geometry,selected,
  async addPage({index,paper,raster,strokes=[],texts=[],words=[]}){
   if(index!==cursor||index>=pages.length)throw Error('PDF export page order changed');if(strokes.reduce((n,s)=>n+(s.points?.length||0),0)>2000000)throw Error('This page has too much ink to export safely. Simplify a private copy or export other pages.');const page=pages[index],g=geometry[index];cursor++;
   if(paper){let image=paperImages.get(paper.key);if(!image){if(!paper.png)throw Error('Notebook paper export is incomplete');image=await pdf.embedPng(paper.png);paperImages.set(paper.key,image);}page.drawImage(image,{x:g.x,y:g.y,width:g.width,height:g.height});}
   if(raster?.length){const image=await pdf.embedPng(raster);page.drawImage(image,{x:g.x,y:g.y,width:g.width,height:g.height});}
   if(mode==='editable'){for(const o of texts)await freeText(page,o,g);for(const s of strokes)drawInkAnnot(page,s,g);}
   else drawFlattened(page,strokes,g);
   if(words.length)hidden.draw(page,words.map(v=>{const [x,y]=XY(v,g);return {text:v.text,x,y,width:v.width*g.viewW,size:v.size*g.viewH};}),{0:[1,0,0,1],90:[0,1,-1,0],180:[-1,0,0,-1],270:[0,-1,1,0]}[g.rotation]);
  },
  async finish(){if(cursor!==pages.length)throw Error('PDF export is incomplete');hidden.close();return pdf.save({useObjectStreams:true,objectsPerTick:50,updateFieldAppearances:false});}
 };
}
