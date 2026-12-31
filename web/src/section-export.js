// Puts a notebook's PDF together as the notebook looks: its name at the start, and each meeting, task list and time list
// where it stands in its page. There the page is cut, as on the screen, and goes on below. Paper with writing on it is
// never broken; only a card that is too long for its page goes on over the next ones.
import {PDFDocument,PDFName,PDFDict,PDFArray,PDFObjectCopier,PDFOperator,StandardFonts,rgb,pushGraphicsState,popGraphicsState,moveTo,lineTo,appendBezierCurve,closePath,clip,endPath} from '../vendor/pdf-lib.mjs';
import {sectionsFor,blockSpot} from './section-model.js';
import {abortIfNeeded} from './pdf-byte-source.js';
import {HiddenWords} from './pdf-words.js';
import {WIDE,PAPER,blockLines,blockRows,titleRows} from './page-blocks.js';
export {blockLines as structuredSectionLines};
const N=PDFName.of,MAX_PAGES=2000,MAX_TEXT=2_000_000,TOP=24,BOTTOM=20,ROOM=230;
const colour=hex=>rgb(...[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255));
/** What is drawn beside the paper on each page: {pageId: [{y,section}]}, from the top down. @end is below the last page. */
export function blocksOf(doc){
 const out=new Map();for(const section of sectionsFor(doc)){if(!section.pageIds.length||section.type==='handwritten'&&!blockLines(section).length)continue;const spot=blockSpot(doc,section);if(!out.has(spot.pageId))out.set(spot.pageId,[]);out.get(spot.pageId).push({y:spot.y,section});}
 for(const list of out.values())list.sort((a,b)=>a.y-b.y);return out;
}
/** Where everything goes. pages: [{number,width,height,lowest,pieces:[{rows}|{from,to}]}]; returns sheets of paper, {copy} or {w,h,cuts,rows}. */
export function layOut(pages){
 const sheets=[];
 for(const page of pages){
  if(page.pieces.every(p=>!p.rows)){sheets.push({copy:page.number});continue;}
  const {width:w,height:h}=page,k=w/WIDE;let sheet=null,at=0;
  const open=()=>{sheet={w,h:0,cuts:[],rows:[]};at=0;sheets.push(sheet);if(sheets.length>MAX_PAGES)throw Error('This is too long for one PDF. Choose fewer pages.');},close=full=>{sheet.h=Math.max(full?h:at,72);};open();
  for(const piece of page.pieces){
   if(!piece.rows){const tall=h*(piece.to-piece.from);if(tall<.01)continue;if(at>0&&at+tall>h*1.5){close();open();}sheet.cuts.push({number:page.number,from:piece.from,to:piece.to,at});at+=tall;continue;}
   // A card starts where there is room for its head and a few lines.
   if(at>0&&!piece.title&&h-at<ROOM*k){close();open();}
   const total=piece.rows.length;for(let i=0;i<total;i++){
    const row=piece.rows[i];if(row.space&&at<=TOP*k+.01&&sheet.rows.length+sheet.cuts.length===0&&i)continue;
    let need=row.h;for(let j=i;piece.rows[j]?.keep&&j+1<total;j++)need+=piece.rows[j+1].h;
    if(!piece.title&&row.panels&&!row.space&&at+(need+BOTTOM)*k>h&&at>TOP*k+.01){close(true);open();at=TOP*k;}
    sheet.rows.push({row,at});at+=row.h*k;
   }
  }
  close();
 }
 return sheets;
}
/** Draws on one sheet, in the measures of page-blocks.js: from the top left, the page 885 wide. */
class Pen{
 constructor(pdf,fonts,later=null){Object.assign(this,{pdf,...fonts,later});this.c=typeof document==='undefined'?null:document.createElement('canvas').getContext('2d');}
 on(page){this.page=page;this.k=page.getWidth()/WIDE;this.tall=page.getHeight();this.later=[];return this;}
 face(bold){return bold?this.bold:this.plain;}
 plainWords(s,bold){try{this.face(bold).encodeText(s);return true;}catch{return false;}}
 css(size,bold){return (bold?'700 ':'400 ')+size+'px system-ui,sans-serif';}
 width(s,size,bold=false){if(this.plainWords(s,bold))return this.face(bold).widthOfTextAtSize(s,size);if(!this.c)return s.length*size*.6;this.c.font=this.css(size,bold);return this.c.measureText(s).width;}
 text(s,x,y,size,{bold=false,color='#1c1e2a'}={}){if(!s)return;if(this.plainWords(s,bold))this.page.drawText(s,{x:x*this.k,y:this.tall-y*this.k,size:size*this.k,font:this.face(bold),color:colour(color)});else this.later.push({s,x,y,size,bold,color});}
 line(x,y,X,Y,width,color){this.page.drawLine({start:{x:x*this.k,y:this.tall-y*this.k},end:{x:X*this.k,y:this.tall-Y*this.k},thickness:width*this.k,color:colour(color)});}
 dot(x,y,r,color){this.page.drawCircle({x:x*this.k,y:this.tall-y*this.k,size:r*this.k,color:colour(color)});}
 round(w,h,r){r=Math.min(r,w/2,h/2);const z=r*.4477;return `M ${r} 0 L ${w-r} 0 C ${w-z} 0 ${w} ${z} ${w} ${r} L ${w} ${h-r} C ${w} ${h-z} ${w-z} ${h} ${w-r} ${h} L ${r} ${h} C ${z} ${h} 0 ${h-z} 0 ${h-r} L 0 ${r} C 0 ${z} ${z} 0 ${r} 0 Z`;}
 box(x,y,w,h,r,{fill,stroke,opacity}={}){this.page.drawSvgPath(this.round(w,h,r),{x:x*this.k,y:this.tall-y*this.k,scale:this.k,...(fill?{color:colour(fill)}:{}),...(opacity?{opacity}:{}),...(stroke?{borderColor:colour(stroke),borderWidth:1}:{})});}
 check(x,y,s,done){this.box(x,y,s,s,3,{stroke:'#4d418d',...(done?{fill:'#4d418d'}:{})});if(done){this.line(x+3.5,y+8.5,x+6.8,y+11.8,1.8,'#ffffff');this.line(x+6.8,y+11.8,x+12.5,y+5,1.8,'#ffffff');}}
 mark(x,y,s){this.box(x,y,s,s,11,{fill:'#4e418e'});const u=(s-12)/24;for(const [a,b,c] of [[5,10,14],[9.7,6.5,17.5],[14.3,9,15],[19,7.5,16.5]])this.line(x+6+a*u,y+6+b*u,x+6+a*u,y+6+c*u,2.2*u,'#fff2e4');}
 /** The tinted top of a meeting card: round above, straight below. */
 head(x,y,w,h,r){
  const k=this.k,at=(a,b)=>[(x+a)*k,this.tall-(y+b)*k],z=r*.4477,c=this.pdf.context,shade=(a,b)=>({FunctionType:2,Domain:[0,1],C0:a,C1:b,N:1}),A=[.855,.831,.91],B=[.937,.918,.965],C=[.98,.925,.871];
  const ref=c.register(c.obj({ShadingType:2,ColorSpace:'DeviceRGB',Coords:[...at(0,h*.3),...at(w,h*.7)],Extend:[true,true],Function:{FunctionType:3,Domain:[0,1],Bounds:[.45],Encode:[0,1,0,1],Functions:[shade(A,B),shade(B,C)]}}));
  const {Resources:res}=this.page.node.normalizedEntries();let set=res.lookupMaybe(N('Shading'),PDFDict);if(!set){set=c.obj({});res.set(N('Shading'),set);}const name=N('SomHead'+set.keys().length);set.set(name,ref);
  this.page.pushOperators(pushGraphicsState(),moveTo(...at(0,h)),lineTo(...at(0,r)),appendBezierCurve(...at(0,z),...at(z,0),...at(r,0)),lineTo(...at(w-r,0)),appendBezierCurve(...at(w-z,0),...at(w,z),...at(w,r)),lineTo(...at(w,h)),closePath(),clip(),endPath(),PDFOperator.of('sh',[name]),popGraphicsState());this.line(x,y+h,x+w,y+h,1,'#c8c1dd');
 }
 ink(points,x,y,w,h){const at=p=>[x+p.x*w,y+p.y*h];for(let i=1;i<points.length;i++)this.line(...at(points[i-1]),...at(points[i]),Math.max(1,.045*h),'#202020');if(points.length===1)this.dot(...at(points[0]),1.2,'#202020');}
 /** Writing the PDF's own fonts lack, such as Hindi, as one picture over the sheet. */
 async finish(signal){
  if(!this.later.length)return;if(!this.c)throw Error('This text needs a browser to be drawn');abortIfNeeded(signal);
  const wide=t=>{this.c.font=this.css(t.size,t.bold);return this.c.measureText(t.s).width;},x0=Math.max(0,Math.min(...this.later.map(t=>t.x))-4),x1=Math.min(WIDE,Math.max(...this.later.map(t=>t.x+wide(t)))+6),y0=Math.min(...this.later.map(t=>t.y-t.size*1.3)),y1=Math.max(...this.later.map(t=>t.y+t.size*.6)),s=Math.min(2.4,8000/(y1-y0));
  const canvas=document.createElement('canvas');canvas.width=Math.ceil((x1-x0)*s);canvas.height=Math.ceil((y1-y0)*s);const c=canvas.getContext('2d');c.scale(s,s);c.translate(-x0,-y0);for(const t of this.later){c.font=this.css(t.size,t.bold);c.fillStyle=t.color;c.fillText(t.s,t.x,t.y);}
  const blob=await new Promise((ok,no)=>canvas.toBlob(b=>b?ok(b):no(Error('The text could not be drawn')),'image/png'));canvas.width=canvas.height=0;
  const image=await this.pdf.embedPng(new Uint8Array(await blob.arrayBuffer()));this.page.drawImage(image,{x:x0*this.k,y:this.tall-y1*this.k,width:(x1-x0)*this.k,height:(y1-y0)*this.k});
 }
}
/** The colour behind the rows, then each panel once for all of its rows on this sheet, then the words. */
function paintRows(pen,rows){
 for(const {row,at} of rows)pen.page.drawRectangle({x:0,y:pen.tall-at-row.h*pen.k-.4,width:pen.page.getWidth(),height:row.h*pen.k+.8,color:colour(PAPER)});
 const panels=new Map();for(const {row,at} of rows)for(const [depth,p] of (row.panels||[]).entries()){const seen=panels.get(p.id),top=at/pen.k;if(seen)seen.bottom=top+row.h;else panels.set(p.id,{p,depth,top,bottom:top+row.h});}
 for(const {p,top,bottom} of [...panels.values()].sort((a,b)=>a.depth-b.depth))pen.box(p.x,top,p.w,bottom-top,p.r,{fill:p.fill,stroke:p.stroke});
 for(const {row,at} of rows)row.draw?.(pen,at/pen.k);
}
/** Notes that stay editable are annotations: each goes to where its piece of paper went. */
function moveNotes(from,to,cut,copier,h){
 const notes=from.node.Annots();if(!notes)return;const fonts=from.node.Resources()?.lookupMaybe(N('Font'),PDFDict),top=h*(1-cut.from),bottom=h*(1-cut.to),dy=to.getHeight()-cut.at-top;
 for(let i=0;i<notes.size();i++){
  const old=notes.lookup(i,PDFDict),rect=old.lookup(N('Rect'),PDFArray).asRectangle(),middle=rect.y+rect.height/2;if(!(middle<=top&&(middle>bottom||cut.to===1)))continue;
  const note=copier.copy(old),shift=a=>{for(let n=1;n<a.size();n+=2)a.set(n,to.doc.context.obj(a.lookup(n).asNumber()+dy));};
  for(const key of ['Rect','QuadPoints']){const a=note.lookupMaybe(N(key),PDFArray);if(a)shift(a);}const ink=note.lookupMaybe(N('InkList'),PDFArray);if(ink)for(let n=0;n<ink.size();n++)shift(ink.lookup(n,PDFArray));
  to.node.addAnnot(to.doc.context.register(note));
 }
 if(fonts){const {Font:mine}=to.node.normalizedEntries();for(const [name,ref] of fonts.entries())if(!mine.has(name))mine.set(name,copier.copy(ref));}
}
const places=(doc,selected,whole)=>{const blocks=blocksOf(doc),here=selected.map(n=>doc.pages[n-1]),last=here.length-1;return {here,last,on:(p,i)=>[...(blocks.get(p.id)||[]),...(whole&&i===last?(blocks.get('@end')||[]).map(b=>({...b,y:1})):[])]};};
/** Which of the selected pages composeNotebook cuts: the words on those are put in there, where each piece of paper goes. */
export function cutPages(doc,selected,whole=selected.length===doc.pages.length){if(doc.type!=='notebook')return selected.map(()=>false);const {here,on}=places(doc,selected,whole);return here.map((p,i)=>p.id===doc.pages[0].id||on(p,i).length>0);}
/** bytes: the plain pages in the order of selected (from 1). whole: everything is exported, so what is empty at the end is
 * left out. contents: what the screen lists below the name. lowest: how far down each of those pages is written on, 0 to 1. */
export async function composeNotebook(bytes,doc,selected,{whole=selected.length===doc.pages.length,contents=[],lowest=[],hidden=[],title=doc.title,signal,authorize=async()=>{}}={}){
 if(doc.type!=='notebook')return bytes;
 const {here,last,on}=places(doc,selected,whole),first=here[0]?.id===doc.pages[0].id;
 if(!first&&!here.some((p,i)=>on(p,i).length))return bytes;
 let words=0;for(const [i,p] of here.entries())for(const b of on(p,i))words+=blockLines(b.section).join('\n').length;if(words>MAX_TEXT)throw Error('This is too long for one PDF. Choose fewer pages.');
 abortIfNeeded(signal);await authorize();
 const source=await PDFDocument.load(bytes,{updateMetadata:false}),plain=source.getPages(),pdf=await PDFDocument.create(),pen=new Pen(pdf,{plain:await pdf.embedFont(StandardFonts.Helvetica),bold:await pdf.embedFont(StandardFonts.HelveticaBold)}),now=Date.now(),unseen=new HiddenWords(pdf);
 const pages=here.map((p,i)=>{
  const {width,height}=plain[i].getSize(),list=on(p,i),pieces=[];if(p.id===doc.pages[0].id)pieces.push({title:true,rows:titleRows(pen,title||'Untitled',contents)});let from=0;
  for(const b of list){if(b.y>from){pieces.push({from,to:b.y});from=b.y;}pieces.push({rows:blockRows(pen,b.section,now)});}
  // Below the last card, paper nobody wrote on is no page of its own at the end.
  if(from<1&&!(whole&&i===last&&list.length&&(lowest[i]??1)<=from))pieces.push({from,to:1});return {number:i,width,height,pieces};
 });
 const sheets=layOut(pages),cuts=sheets.flatMap(s=>s.cuts||[]),copies=sheets.filter(s=>s.copy!==undefined).map(s=>s.copy),copied=copies.length?await pdf.copyPages(source,copies):[];
 const parts=cuts.length?await pdf.embedPages(cuts.map(c=>plain[c.number]),cuts.map(c=>{const {width,height}=plain[c.number].getSize();return {left:0,right:width,top:height*(1-c.from),bottom:height*(1-c.to)};})):[],copier=PDFObjectCopier.for(source.context,pdf.context);
 for(const sheet of sheets){
  abortIfNeeded(signal);if(sheet.copy!==undefined){pdf.addPage(copied[copies.indexOf(sheet.copy)]);continue;}
  await authorize();const page=pdf.addPage([sheet.w,sheet.h]);page.drawRectangle({x:0,y:0,width:sheet.w,height:sheet.h,color:colour(PAPER)});
  paintRows(pen.on(page),sheet.rows);
  for(const cut of sheet.cuts){const part=parts[cuts.indexOf(cut)],whole=plain[cut.number].getSize().height;page.drawPage(part,{x:0,y:sheet.h-cut.at-whole*(cut.to-cut.from)});moveNotes(plain[cut.number],page,cut,copier,whole);
   unseen.draw(page,(hidden[cut.number]||[]).filter(v=>v.y>cut.from&&(v.y<=cut.to||cut.to===1)).map(v=>({text:v.text,x:v.x*sheet.w,y:sheet.h-cut.at-(v.y-cut.from)*whole,width:v.width*sheet.w,size:v.size*whole})));}
  await pen.finish(signal);
 }
 abortIfNeeded(signal);await authorize();unseen.close();return pdf.save({useObjectStreams:true,objectsPerTick:50,updateFieldAppearances:false});
}
