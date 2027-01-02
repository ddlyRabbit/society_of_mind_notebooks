// Turns what the readers found into our own sheets: text, tables, pictures and ink. Typed text is laid out again by the
// same code as an Obsidian note; handwriting keeps its shape and stays editable.
import {formatLine,parseLine,writeInline,plainInlineText,stripInline,writeCells,numberLines,MAX_COLUMNS,MAX_DEPTH} from './text-blocks.js';
import {layoutBlocks} from './obsidian-import.js';
// A sheet is A4. Ink comes in hundredths of a millimetre from OneNote, and in the page's own units from Samsung Notes.
const SHEET=21000,RATIO=595.28/841.89,LEFT=.06,ROOM=.88,TALLEST=.9,EDGE=.965,MOST=250000,HALF_INCH=1270;
const clamp=x=>Math.min(1,Math.max(0,x)),web=url=>/^(?:https?|mailto|tel):/i.test(url);
/** Ordinary words must not turn into a list or a heading here. */
const plain=line=>{const p=parseLine(line);return p.level||p.list?' '+line:line;};
const label=(text,url)=>!web(url)||text.trim()===url||'mailto:'+text.trim()===url||'tel:'+text.trim()===url?text:text+' ('+url+')';

// ---- Ink ------------------------------------------------------------------------------------------------------------
const boxOf=strokes=>{let a=Infinity,b=Infinity,c=-Infinity,d=-Infinity;for(const s of strokes)for(let i=0;i<s.p.length;i+=2){const x=s.p[i],y=s.p[i+1];if(x<a)a=x;if(x>c)c=x;if(y<b)b=y;if(y>d)d=y;}return {left:a,top:b,right:c,bottom:d};};
/** Strokes that stand on one line, or touch one another from above, stay together. gap: how far apart still counts as one. */
function rowsOf(strokes,gap=0){
 const all=strokes.map(s=>({s,...boxOf([s])})).sort((a,b)=>a.top-b.top),rows=[];
 for(const x of all){const last=rows.at(-1);if(last&&x.top<=last.bottom+gap){last.strokes.push(x.s);last.bottom=Math.max(last.bottom,x.bottom);last.left=Math.min(last.left,x.left);last.right=Math.max(last.right,x.right);}else rows.push({strokes:[x.s],top:x.top,bottom:x.bottom,left:x.left,right:x.right});}
 return rows;
}
/** Parts no taller than high, cut between lines of writing where there is a gap, and between strokes where there is none. */
function partsOf(strokes,high){
 const out=[],add=row=>{const last=out.at(-1);if(last&&row.bottom-last.top<=high){last.strokes.push(...row.strokes);last.bottom=Math.max(last.bottom,row.bottom);}else out.push({strokes:[...row.strokes],top:row.top,bottom:row.bottom});};
 for(const row of rowsOf(strokes))if(row.bottom-row.top<=high)add(row);else for(const s of row.strokes){const b=boxOf([s]);add({strokes:[s],top:b.top,bottom:b.bottom});}
 return out;
}
const pen=(s,scale,at)=>({tool:s.marker?'highlighter':'pen',color:s.color||'#000000',width:Math.min(1,Math.max(.0004,s.w*scale)),points:at(s.p)});
// The pen's own pressure answer is 1.5 times what is stored, so this draws the width as it was.
const points=(p,fx,fy)=>{const out=[];for(let i=0;i<p.length&&out.length<MOST;i+=2)out.push({x:clamp(fx(p[i])),y:clamp(fy(p[i+1])),pressure:2/3});return out;};
/** Ink as blocks the text layout can place: it sees a picture of the right size, which is changed back afterwards. */
function inkBlocks(strokes,inks,{unit=1/SHEET}={}){
 strokes=strokes.filter(s=>s.p.length>=2&&s.p.every(Number.isFinite));if(!strokes.length)return [];
 const all=boxOf(strokes),wide=Math.max(1,all.right-all.left);let scale=Math.min(unit,ROOM/wide);
 // One stroke taller than a sheet, such as a long margin line: everything gets smaller together.
 const tallest=Math.max(...strokes.map(s=>{const b=boxOf([s]);return b.bottom-b.top;}));if(tallest*scale*RATIO>TALLEST)scale=TALLEST/(tallest*RATIO);
 const high=TALLEST/(scale*RATIO),x=Math.max(.05,Math.min(all.left*scale,.97-wide*scale));
 return partsOf(strokes,high).map(part=>{
  const w=Math.max(.06,wide*scale),h=Math.max(.012,(part.bottom-part.top)*scale*RATIO),id='ink:'+inks.length;
  inks.push({strokes:part.strokes,scale,left:all.left-x/scale,top:part.top});
  return {kind:'image',width:w*794,image:{assetHash:id,assetSize:1,mime:'image/png',pixelWidth:w*1e5,pixelHeight:h/RATIO*1e5,name:''}};
 });
}
/** Lays the blocks out and turns the stand-ins back into ink. → [{objects,strokes}] */
function sheetsFrom(ctx,blocks,inks){
 return layoutBlocks(ctx,blocks).map(list=>{
  const objects=[],strokes=[];
  for(const o of list){
   const over=o.assetHash&&inks.over?.get(o.assetHash+'\n'+o.name);
   if(o.kind!=='image'||!String(o.assetHash).startsWith('ink:')){objects.push(o);if(over)for(const s of over.strokes)strokes.push(pen(s,o.w/over.w,p=>points(p,x=>o.x+(x-over.x)/over.w*o.w,y=>o.y+(y-over.y)/over.h*o.h)));continue;}
   const k=inks[Number(o.assetHash.slice(4))];for(const s of k.strokes)strokes.push(pen(s,k.scale,p=>points(p,x=>(x-k.left)*k.scale,y=>o.y+(y-k.top)*k.scale*RATIO)));
  }
  return {objects,strokes};
 }).filter((s,i,all)=>s.objects.length||s.strokes.length||all.length===1);
}

// ---- Text -----------------------------------------------------------------------------------------------------------
/** Collects lines into blocks. Lists keep their depth, numbers go on counting. */
class Lines{
 constructor(){this.blocks=[];this.lines=[];this.levels=[];}
 text(line){this.levels=[];for(const l of line.split('\n'))this.lines.push({text:plain(l),made:true});}
 heading(level,text){this.levels=[];const t=stripInline(text).replace(/\s+/g,' ').trim();if(t)this.lines.push({text:formatLine({level:Math.min(3,Math.max(1,level)),text:t}),made:true});}
 item(list,depth,text,{done=false,n=1}={}){
  while(this.levels.length&&this.levels.at(-1)>=depth)this.levels.pop();this.levels.push(depth);const [first,...rest]=text.split('\n');
  this.lines.push({list,depth:Math.min(MAX_DEPTH,this.levels.length-1),done,n:Math.min(9999,Math.max(1,n||1)),text:first});for(const l of rest)this.lines.push({text:plain(l),made:true,inside:true});
 }
 block(b){this.flush();this.levels=[];this.blocks.push(b);}
 flush(){
  // A line inside an item does not end the list for its numbers.
  const items=numberLines(this.lines.filter(l=>!l.inside));let i=0;const body=this.lines.map(l=>{const x=l.inside?l:items[i++];return x.list?formatLine(x):x.text;}).join('\n').replace(/^\n+|\s+$/g,'').replace(/\n{3,}/g,'\n\n');
  this.lines=[];if(body)this.blocks.push({kind:'text',text:body});
 }
 done(){this.flush();return this.blocks;}
}
/** At most as many columns as our tables have; what is over stays, in the last one. One column is a box round text. */
function addTable(out,rows){
 const n=Math.min(MAX_COLUMNS,Math.max(1,...rows.map(r=>r.length)));
 if(n===1){for(const [text] of rows)out.text(text||'');return;}
 out.block({kind:'table',rows:rows.map(r=>r.length>n?[...r.slice(0,n-1),r.slice(n-1).join(' | ')]:[...r,...Array(n-r.length).fill('')])});
}

// ---- OneNote --------------------------------------------------------------------------------------------------------
const BOLD=1,UNDER=4,HIDDEN=16;
// OneNote writes equations with marks of its own between the letters, and holds places with others.
const tidy=s=>s.replace(/[\ufdd0-\ufdef\ufffc\u0000-\u0008\u000e-\u001f]/g,'').replace(/[\u000b\u000c\r]/g,'\n').replace(/\t/g,'    ').replace(/\u00a0/g,' ');
/**
 * An equation in one line: a/b, x^2, √(x). OneNote keeps its parts between marks and what each part is beside the text;
 * left out, 1 over 2 would read as 12. An operator that the file does not name shows as □.
 */
function mathLine(o){
 const inside=s=>[...s.trim()].length<2||/^\d+$/.test(s.trim())?s.trim():'('+s.trim()+')',low=(a,b)=>(a.trim()?'_'+inside(a):'')+(b?.trim()?'^'+inside(b):''),kinds={
  10:(a,m)=>a[0]+(m[2]||''),13:(a,m)=>(m[2]||'(')+a.join(', ')+(m[3]||')'),14:(a,m)=>(m[2]||'(')+a.join(', ')+(m[3]||')'),15:a=>a.join('; '),16:a=>inside(a[0])+'/'+inside(a[1]),17:a=>a[0].trim()+' '+a[1].trim(),
  18:a=>low(a[0],a[1])+a.slice(2).join(''),19:a=>a[0]+low(a[1]),20:(a,m)=>{const n=m[1]||Math.round(Math.sqrt(a.length))||1,rows=[];for(let i=0;i<a.length;i+=n)rows.push(a.slice(i,i+n).join(', '));return '['+rows.join('; ')+']';},21:(a,m)=>(m[2]||'□')+low(a[0],a[1])+' '+a.slice(2).join(' ').trim(),
  25:(a,m)=>a.length>1&&a[0].trim()?'root '+a[0].trim()+' of '+inside(a[1]):'√'+inside(a.at(-1)),26:a=>inside(a[0])+'/'+inside(a[1]),27:a=>'('+a.join(' over ')+')',29:a=>a[0]+low(a[1]),30:a=>a[0]+low(a[1],a[2]),31:a=>a[0]+low('',a[1]),33:a=>a[0]+low('',a[1])};
 const open=[{args:['']}],put=t=>{const a=open.at(-1).args;a[a.length-1]+=t;},end=()=>{const {args,part}=open.pop(),as=args.length>1||[10,13,14,20,25].includes(part[0])?kinds[part[0]]:null;put(as?as(args,part):args.join(' '));};
 let run=0;for(let i=0;i<o.s.length;i++){while(run<o.runs.length-1&&o.runs[run][0]>=0&&i>=o.runs[run][0])run++;const c=o.s[i];if(c==='\ufdd0')open.push({args:[''],part:o.math[run]||[0]});else if(c==='\ufdee')open.at(-1).args.push('');else if(c==='\ufdef'){if(open.length>1)end();}else put(c);}
 while(open.length>1)end();return open[0].args.join(' ');
}
/** One OneNote paragraph with our bold and underline marks, its links written out. */
export function oneNoteText(o,{marks=true}={}){
 if(o.math&&/\ufdd0/.test(o.s)&&!o.links)return plainInlineText(tidy(mathLine(o)));
 const runs=[],cuts=new Set([0,o.s.length]),links=o.links||[];let at=0;const styles=[];
 for(const [end,flags] of o.runs||[]){const to=end<0?o.s.length:Math.min(end,o.s.length);if(to>at){styles.push({from:at,to,flags});cuts.add(at);cuts.add(to);at=to;}}
 for(const [a,b] of links){cuts.add(Math.min(a,o.s.length));cuts.add(Math.min(b,o.s.length));}
 const order=[...cuts].sort((a,b)=>a-b);
 for(let i=0;i+1<order.length;i++){
  const [a,b]=[order[i],order[i+1]],style=styles.find(s=>s.from<=a&&a<s.to)?.flags||0,link=links.find(l=>l[0]<=a&&a<l[1]);
  if(!(style&HIDDEN))runs.push({text:tidy(o.s.slice(a,b)),bold:marks&&!!(style&BOLD),underline:marks&&!!(style&UNDER)&&!link});
  if(link&&b===Math.min(link[1],o.s.length)){const shown=tidy(o.s.slice(link[0],link[1])),all=label(shown,link[2]);if(all!==shown)runs.push({text:all.slice(shown.length),bold:false,underline:false});}
 }
 // Marks do not cross a line.
 return runs.flatMap(r=>r.text.split('\n').flatMap((t,i)=>i?[null,{...r,text:t}]:[{...r,text:t}])).reduce((lines,r)=>{if(r)lines.at(-1).push(r);else lines.push([]);return lines;},[[]])
  // A mark round nothing but spaces would show as stars.
  .map(line=>writeInline(line.map(r=>r.text.trim()?r:{text:r.text,bold:false,underline:false}))).join('\n');
}
const headingOf=style=>{const m=/^h([1-6])$/i.exec(style||'');return m?Math.min(3,Number(m[1])):/^PageTitle$/i.test(style||'')?1:0;};
const oneStroke=s=>({p:s.p,w:Math.max(s.w||0,1),color:s.color,marker:(s.alpha||0)>0});
/** Words written by hand into a line of text: each has its own corner, and they follow one another. */
function wordsInk(parts){
 const strokes=[];let x=0,y=0,line=0;
 for(const w of parts){
  if(w.t==='break'){x=0;y+=line||HALF_INCH/2;line=0;continue;}
  const wide=(w.w||0)*HALF_INCH,high=(w.h||0)*HALF_INCH;line=Math.max(line,high);
  if(w.t==='word'){const all=w.strokes||[];if(all.length){const box=boxOf(all),dx=x-(w.x??box.left/HALF_INCH)*HALF_INCH,dy=y-(w.y??box.top/HALF_INCH)*HALF_INCH;for(const s of all)strokes.push({...oneStroke(s),p:s.p.map((v,i)=>v+(i%2?dy:dx))});}}
  x+=wide;
 }
 return strokes;
}
/**
 * One OneNote section as sheets, each OneNote page on a new one.
 * picture(blob,name) → a prepared image or null; pdf(blob,name) takes an attached PDF.
 */
/** A OneNote page's title: the words of its title box, without the date and time under them. */
export function oneNotePageTitle(page){
 return (page?.head||[]).filter(e=>!e.c.some(c=>/^PageDateTime$/i.test(c.style||''))).flatMap(e=>e.c.filter(c=>c.t==='text').map(c=>oneNoteText(c,{marks:false}))).join(' ').replace(/\s+/g,' ').trim().slice(0,200).trim();
}
export async function oneNoteSheets(ctx,section,{picture,pdf=async()=>false,signal}={}){
 const sheets=[],assets=new Map(),left={files:[],pictures:0};
 const image=async(o,out,inks,over)=>{
  const got=o.blob===undefined?null:await picture(o.blob,o.ext?'picture.'+o.ext.replace(/^\./,''):'picture');
  if(!got){left.pictures++;out.text('['+(o.alt?.replace(/\s+/g,' ').trim().slice(0,120)||'picture')+']');return;}
  assets.set(got.assetHash,got.bytes);const name=over?.length?'Picture '+(inks.over.size+1):got.name;
  if(over?.length)inks.over.set(got.assetHash+'\n'+name,{strokes:over,x:(o.x||0)*HALF_INCH,y:(o.y||0)*HALF_INCH,w:(o.w||1)*HALF_INCH,h:(o.h||1)*HALF_INCH});
  out.block({kind:'image',image:{...got,name},width:o.w?o.w*48:null});
 };
 const file=async(o,out)=>{const name=(o.name||'file').replace(/\s+/g,' ').trim(),kept=/\.pdf$/i.test(name)&&o.blob!==undefined&&await pdf(o.blob,name);if(!kept)left.files.push(name);out.text('['+name+(kept?'':' · left out')+']');};
 const cellText=async(elements,after)=>{const lines=[];for(const e of elements)for(const c of e.c){if(c.t==='text'){const t=oneNoteText(c),box=c.tags?.find(x=>x.box);if(c.ink)after.push(c);else lines.push((box?(box.done?'☑ ':'☐ '):e.list==='bullet'?'• ':'')+t);}else if(c.t==='table')for(const row of c.rows)lines.push((await Promise.all(row.map(cell=>cellText(cell,after)))).join(' | '));else after.push(c);}return lines.join('\n').trim();};
 async function elements(list,out,inks,title=false){
  for(const e of list)for(const [i,c] of e.c.entries()){
   if(signal?.aborted)return;
   if(c.t==='text'){
    if(c.ink){for(const b of inkBlocks(wordsInk(c.ink),inks))out.block(b);if(!c.s.trim())continue;}
    const box=c.tags?.find(x=>x.box),level=title?1:headingOf(c.style),text=oneNoteText(c);
    if(box&&text.trim())out.item('todo',e.d,text,{done:!!box.done});else if(e.list&&!i&&text.trim())out.item(e.list,e.d,text,{n:e.start});else if(level)out.heading(level,text);else out.text(text);
   }else if(c.t==='table'){const after=[],rows=[];for(const row of c.rows){const cells=[];for(const cell of row)cells.push(await cellText(cell,after));rows.push(cells);}if(rows.length)addTable(out,rows);if(after.length)await elements([{d:0,c:after}],out,inks);}
   else if(c.t==='image')await image(c,out,inks);else if(c.t==='file')await file(c,out);
   else if(c.t==='ink')for(const b of inkBlocks(c.strokes.map(oneStroke),inks))out.block(b);
  }
 }
 for(const page of section.pages){
  if(signal?.aborted)break;
  const out=new Lines(),inks=[],name=[],when=[];inks.over=new Map();
  // The title box holds the title, then the date and the time.
  for(const e of page.head||[])if(!e.c.some(c=>/^PageDateTime$/i.test(c.style||'')))name.push(e);else when.push(e.c.filter(c=>c.t==='text').map(c=>oneNoteText(c,{marks:false}).trim()).join(' '));
  await elements(name,out,inks,true);const date=when.filter(Boolean).join(' · ');if(date)out.text(date);
  const items=page.items.map((o,i)=>({o,i,x:o.x||0,y:o.y||0})),drawn=[];
  for(const {o} of items)if(o.t==='ink')for(const s of o.strokes)drawn.push({...oneStroke(s),p:s.p.map((v,i)=>v+((i%2?o.y:o.x)||0)*HALF_INCH)});
  const typed=items.filter(({o})=>o.t!=='ink'&&!(o.t==='outline'&&!o.c.some(e=>e.c.some(c=>c.t!=='text'||c.ink||tidy(c.s).trim()))));
  // What was written on a picture stays on it.
  const pictures=typed.filter(({o})=>o.t==='image'&&o.w&&o.h),on=new Map(),free=[];
  for(const s of drawn){const b=boxOf([s]),x=(b.left+b.right)/2/HALF_INCH,y=(b.top+b.bottom)/2/HALF_INCH,at=pictures.findLast(({o})=>x>=(o.x||0)&&x<=(o.x||0)+o.w&&y>=(o.y||0)&&y<=(o.y||0)+o.h);if(at)on.set(at.o,[...(on.get(at.o)||[]),s]);else free.push(s);}
  // A page with only handwriting keeps its layout. Otherwise writing goes where it stood among the rest, from top to bottom.
  const groups=!free.length?[]:typed.length?rowsOf(free,HALF_INCH/2).map(r=>({ink:r.strokes,x:r.left/HALF_INCH,y:r.top/HALF_INCH,i:1e6})):[{ink:free,x:0,y:0,i:1e6}];
  for(const t of [...typed,...groups].sort((a,b)=>a.y-b.y||a.x-b.x||a.i-b.i)){
   if(t.ink)for(const b of inkBlocks(t.ink,inks))out.block(b);
   else if(t.o.t==='outline'){await elements(t.o.c,out,inks);out.text('');}
   else if(t.o.t==='image')await image(t.o,out,inks,on.get(t.o));else if(t.o.t==='file')await file(t.o,out);
  }
  const blocks=out.done();if(blocks.length)sheets.push(...sheetsFrom(ctx,blocks,inks));
 }
 return {sheets:sheets.length?sheets:[{objects:[],strokes:[]}],assets,left};
}

// ---- Samsung Notes --------------------------------------------------------------------------------------------------
const HOLE='\ufffc',SPAN={bold:5,underline:7,link:9},FORMAT={indent:2,bullet:5,style:10};
function samsungLine(source,from,to,{bold=true}={}){
 const n=to-from,flags=new Uint8Array(n),urls=Array(n);
 for(const s of source.spans){const a=Math.max(0,s.start-from),b=Math.min(n,s.end-from);if(s.type===SPAN.link){if(s.url)for(let i=a;i<b;i++)urls[i]=s.url;continue;}const bit=s.type===SPAN.bold?1:s.type===SPAN.underline?2:0;if(bit)for(let i=a;i<b;i++)flags[i]=s.value?flags[i]|bit:flags[i]&~bit;}
 const runs=[];for(let i=0;i<n;){let j=i+1;while(j<n&&flags[j]===flags[i]&&urls[j]===urls[i])j++;const text=source.text.slice(from+i,from+j).replaceAll(HOLE,'').replace(/\t/g,'    ');const solid=!!text.trim();runs.push({text,bold:solid&&bold&&!!(flags[i]&1),underline:solid&&!!(flags[i]&2)&&!urls[i]});if(urls[i]){const all=label(text,urls[i]);if(all!==text)runs.push({text:all.slice(text.length),bold:false,underline:false});}i=j;}
 return writeInline(runs);
}
function samsungFormat(source,index){const f={indent:0,bullet:0,n:1,style:3};for(const r of source.paragraphs){if(index<r.start||index>=Math.max(r.end,r.start+1))continue;if(r.type===FORMAT.indent)f.indent=r.first;else if(r.type===FORMAT.bullet){f.bullet=r.first;f.n=r.second||1;}else if(r.type===FORMAT.style)f.style=r.first;}return f;}
/** One Samsung note as sheets: its typed text first, then each page that was written on, as it was. */
export async function samsungSheets(ctx,note,{picture}={}){
 const out=new Lines(),inks=[],assets=new Map(),left={files:[],pictures:0};
 if(note.body){
  const s=note.body,things=new Map(s.objects.map(o=>[o.offset,o]));let from=0;
  const cell=c=>{let at=0;return c.text.split('\n').map(l=>{const t=samsungLine(c,at,at+l.length);at+=l.length+1;return t;}).join('\n').trim();};
  for(const [index,line] of s.text.split('\n').entries()){
   const to=from+line.length,f=samsungFormat(s,index),here=[];for(let i=from;i<to;i++)if(things.has(i))here.push(things.get(i));
   const heading=f.style>=0&&f.style<=2,text=samsungLine(s,from,to,{bold:!heading});
   if(text.trim()){if(heading)out.heading(f.style+1,text);else if(f.bullet)out.item(f.bullet===2?'todo':f.bullet>=4&&f.bullet<=7?'number':'bullet',f.indent,text,{n:f.n});else out.text(text);}else if(!here.length)out.text('');
   for(const o of here){
    if(o.kind==='table'&&o.rows.length)addTable(out,o.rows.map(r=>r.map(cell)));
    else if(o.kind==='code')out.block({kind:'code',text:o.code.replace(/\t/g,'    ').replace(/\s+$/,'')});
    else if(o.kind==='image'){const name=note.media.get(o.bindId),got=name?await picture(name):null;if(got){assets.set(got.assetHash,got.bytes);out.block({kind:'image',image:got,width:null});}else{left.pictures++;out.text('[picture]');}}
   }
   from=to+1;
  }
 }
 const blocks=out.done(),sheets=blocks.length?sheetsFrom(ctx,blocks,inks):[];
 for(const page of note.drawings){
  const strokes=page.strokes.map(s=>({p:s.points.flatMap(p=>[p.x,p.y]),w:s.kind==='shape'||s.color>>>24<255?s.size:s.size*.45,color:'#'+(s.color&0xffffff).toString(16).padStart(6,'0'),marker:s.color>>>24<255})).filter(s=>s.p.length>=2);if(!strokes.length)continue;
  // Markers were under the pen.
  strokes.sort((a,b)=>Number(b.marker)-Number(a.marker));
  const width=page.width||Math.max(1,boxOf(strokes).right*1.05),scale=1/width,down=scale*RATIO,box=boxOf(strokes);
  // A page of ours has the same shape. A longer one goes on over several sheets, cut between the lines.
  const parts=box.bottom*down<=1.02?[{strokes,top:0}]:partsOf(strokes,EDGE/down-.03/down).map(p=>({...p,top:p.top-.03/down}));
  for(const part of parts)sheets.push({objects:[],strokes:part.strokes.map(s=>pen(s,scale,p=>points(p,x=>x*scale,y=>(y-part.top)*down)))});
 }
 return {sheets:sheets.length?sheets:[{objects:[],strokes:[]}],assets,left};
}
// ---- Apple Notes ----------------------------------------------------------------------------------------------------
const NEWLINE=/\u2028|\u2029/g,DRAWN=/^com\.apple\.(?:drawing|paper)/,PICTURE=/\.(?:png|jpe?g|gif|webp|bmp|hei[cf]|tiff?|svg|avif)$/i,APPLE={title:0,small:2,code:4,bullet:100,dash:101,number:102,todo:103};
/** Part of an Apple note with our bold and underline marks. Names of people and tags stand in the text. */
function appleLine(note,from,to,things,{marks=true}={}){
 const runs=[];for(const r of note.runs){
  const a=Math.max(from,r.from),b=Math.min(to,r.to);if(b<=a)continue;
  const t=r.thing&&things.get(r.thing.key),text=r.thing?(/inlinetextattachment/.test(r.thing.type)?t?.alt||'':''):note.text.slice(a,b).replace(/\ufffc/g,'').replace(/\t/g,'    ').replace(NEWLINE,'\n');if(!text)continue;
  const last=runs.at(-1),link=r.link||'';if(last&&last.link===link&&link){last.text+=text;continue;}runs.push({text,link,bold:marks&&r.bold,underline:marks&&r.underline&&!link});
 }
 const lines=[[]];for(const r of runs)(r.link?label(r.text,r.link):r.text).split('\n').forEach((text,i)=>{if(i)lines.push([]);if(text)lines.at(-1).push({text,bold:r.bold&&!!text.trim(),underline:r.underline&&!!text.trim()});});
 return lines.map(writeInline).join('\n');
}
/** One Apple note as sheets. Drawings come as pictures, which is how Notes keeps them for other apps. */
export async function appleSheets(ctx,{note,things},{picture,pdf=async()=>false}={}){
 const out=new Lines(),assets=new Map(),left={files:[],pictures:0};let code=null;
 const show=async(blob,name)=>{const got=await picture(blob,name);if(got){assets.set(got.assetHash,got.bytes);out.block({kind:'image',image:{...got,name:''},width:null});}else{left.pictures++;out.text('[picture]');}};
 const thing=async({key,type})=>{
  const t=things.get(key),file=t?.file||'',name=(t?.title||t?.name||file||'file').replace(/\s+/g,' ').trim();
  if(/inlinetextattachment/.test(type))return;
  if(/table/.test(type)){const after=[],rows=(t?.rows||[]).map(r=>r.map(c=>{if(!c)return '';for(const x of c.runs)if(x.thing)after.push(x.thing);return appleLine(c,0,c.text.length,things).trim();}));if(rows.length)addTable(out,rows);else{left.files.push('table');out.text('[table · left out]');}for(const x of after)await thing(x);return;}
  if(t?.pages?.length){for(const page of t.pages)await show('scan:'+page,'page.jpg');return;}
  if(type==='public.url'&&t?.url){out.text(label(plainInlineText((t.title||t.url).replace(/\s+/g,' ')),t.url));return;}
  if(/\.pdf$/i.test(file)){const called=/^FallbackPDF/.test(file)?(t.title||'Scan').trim()+'.pdf':name.replace(/(?:\.pdf)?$/i,'.pdf');if(await pdf(key,called)){out.text('['+called+']');return;}}
  else if(PICTURE.test(file||t?.name||'')||DRAWN.test(type)&&!/\.doc/.test(type)){await show(key,file||'drawing');return;}
  // What is still only in iCloud has no file here.
  left.files.push(name);out.text('['+name+' · left out]');
 };
 let from=0;const lines=note.text.split('\n');
 for(const line of lines){
  const to=from+line.length,run=note.runs.find(r=>r.from<=from&&from<r.to)||{style:-1,depth:0},here=note.runs.filter(r=>r.thing&&r.from>=from&&r.to<=to&&r.from<to),style=run.style;
  if(style===APPLE.code&&!here.length){(code??=[]).push(line.replace(NEWLINE,'\n').replace(/\t/g,'    '));from=to+1;continue;}
  if(code){if(code.join('').trim())out.block({kind:'code',text:code.join('\n').replace(/\s+$/,'')});code=null;}
  const heading=style>=APPLE.title&&style<=APPLE.small,text=appleLine(note,from,to,things,{marks:!heading}),list={[APPLE.bullet]:'bullet',[APPLE.dash]:'bullet',[APPLE.number]:'number',[APPLE.todo]:'todo'}[style];
  if(text.trim()){if(heading)out.heading(style+1,text);else if(list)out.item(list,run.depth,text,{done:!!run.done});else out.text(text);}else if(!here.length)out.text('');
  for(const r of here)await thing(r.thing);
  from=to+1;
 }
 if(code?.join('').trim())out.block({kind:'code',text:code.join('\n').replace(/\s+$/,'')});
 const blocks=out.done(),sheets=blocks.length?sheetsFrom(ctx,blocks,[]):[];return {sheets:sheets.length?sheets:[{objects:[],strokes:[]}],assets,left};
}
/** A Markdown file as sheets, by the code that reads an Obsidian note. */
export async function markdownSheets(ctx,blocks,{picture}={}){
 const assets=new Map(),left={files:[],pictures:0};
 for(const b of blocks)if(b.kind==='image'){const got=await picture(b.target,b.target.split(/[?#]/)[0].split('/').pop());if(got){b.image=got;assets.set(got.assetHash,got.bytes);}else{left.pictures++;b.kind='text';b.text='[picture]';}}
 return {sheets:sheetsFrom(ctx,blocks,[]),assets,left};
}
/** All the words of some sheets, for checks. */
export const wordsOf=sheets=>sheets.flatMap(s=>s.objects).filter(o=>o.kind==='text').map(o=>o.text).join('\n');
