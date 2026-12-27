// Import an Obsidian vault: each Markdown note becomes a notebook, filed under the
// folder it sits in directly, however deep that is. Files are only read; the vault never changes.
import {formatLine,parseLine,writeCells,MAX_COLUMNS,MAX_DEPTH} from './text-blocks.js';
import {createTextObject,createImageObject,prepareImage,textLayout,splitOverflow} from './objects.js';
import {sha256} from './library.js';
import {ensureFonts,DEFAULT_FONT} from './fonts.js';
import {stripInline} from './text-blocks.js';
const IMAGE=/\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i,TOP=.035,BOTTOM=.965,LEFT=.06,WIDTH=.88,GAP=.012,W=1190,H=W*841.89/595.28,CSS_WIDTH=794;
const baseName=p=>p.split('/').pop(),stem=p=>baseName(p).replace(/\.[^.]+$/,'');
/** Obsidian's inline marks as readable text. Bold and underline stay; other formatting is dropped. */
export function plainInline(text){
 const kept=[],keep=s=>'\u0001'+(kept.push(s)-1)+'\u0002';
 let t=text.replace(/(`+)(.+?)\1/g,(_,q,c)=>keep(c.trim())).replace(/\\([\\`*_{}[\]()#+\-.!|~=>])/g,(_,c)=>keep(c));
 t=t.replace(/!?\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g,(_,to,label)=>keep(label||to.replace(/^#/,'').replace(/#\^?/g,' > ')))
  .replace(/!?\[([^\]]*)\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g,(_,label,to)=>keep(/^[a-z][a-z\d+.-]*:/i.test(to)&&label!==to?(label?label+' ('+to+')':to):label||to)).replace(/<(https?:[^>\s]+)>/g,(_,u)=>keep(u)).replace(/https?:\/\/\S+/g,u=>keep(u));
 t=t.replace(/\*\*\*(?=\S)(.+?)(?<=\S)\*\*\*/g,'**$1**').replace(/(?<![\p{L}\p{N}_])__(?=[^\s_])(.+?)(?<=[^\s_])__(?![\p{L}\p{N}_])/gu,'**$1**');
 for(const mark of ['==','~~'])t=t.replace(new RegExp(mark+'(?=\\S)(.+?)(?<=\\S)'+mark,'g'),'$1');
 t=t.replace(/(?<![\p{L}\p{N}_])_(?=\S)(.+?)(?<=\S)_(?![\p{L}\p{N}_])/gu,'$1').replace(/(?<![*\p{L}\p{N}])\*(?=\S)([^*]+?)(?<=\S)\*(?!\*)/gu,'$1');
 for(let i=0;i<4&&t.includes('\u0001');i++)t=t.replace(/\u0001(\d+)\u0002/g,(_,n)=>kept[n]);
 return t;
}
const splitCells=line=>line.trim().replace(/^\|/,'').replace(/(?<!\\)\|$/,'').replace(/\[\[[^\]]*\]\]/g,m=>m.replace(/(?<!\\)\|/g,'\\|')).split(/(?<!\\)\|/).map(c=>plainInline(c.trim().replace(/\\\|/g,'|').replace(/<br\s*\/?>/gi,'\n')));
/** Markdown → [{kind:'text',text}|{kind:'code',text}|{kind:'table',rows}|{kind:'image',target,width}] */
export function parseMarkdown(source){
 let text=source.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n').replace(/^---\n(?:[\s\S]*?\n)?---(?:\n|$)/,'');
 const blocks=[],lines=text.split('\n');let out=[],levels=[],comment=null;
 const flush=()=>{const body=out.join('\n').replace(/^\n+|\s+$/g,'').replace(/\n{3,}/g,'\n\n');out=[];if(body)blocks.push({kind:'text',text:body});};
 for(let i=0;i<lines.length;i++){
  let line=lines[i];
  if(comment){const at=line.indexOf(comment);if(at<0)continue;line=line.slice(at+comment.length);comment=null;if(!line.trim())continue;}
  const fence=/^\s*(?:>\s?)*(`{3,}|~{3,})/.exec(line);
  if(fence){const code=[],end=new RegExp('^\\s*(?:>\\s?)*'+fence[1][0]+'{'+fence[1].length+',}\\s*$');while(++i<lines.length&&!end.test(lines[i]))code.push(lines[i]);flush();if(code.join('').trim())blocks.push({kind:'code',text:code.join('\n').replace(/\t/g,'    ').replace(/\s+$/,'')});levels=[];continue;}
  for(const [a,z] of [['%%','%%'],['<!--','-->']]){
   for(let at=line.indexOf(a);at>=0&&!/`[^`]*$/.test(line.slice(0,at));at=line.indexOf(a,at)){const to=line.indexOf(z,at+a.length);if(to<0){comment=z;line=line.slice(0,at);break;}line=line.slice(0,at)+line.slice(to+z.length);}
   if(comment)break;
  }
  if(line!==lines[i]&&!line.trim())continue;
  const quoted=/^\s{0,3}(?:>\s?)+/.exec(line);if(quoted){line=line.slice(quoted[0].length);const c=/^\[!([\w-]+)\][+-]?\s*(.*)$/.exec(line);if(c)line=c[2]||c[1][0].toUpperCase()+c[1].slice(1);}
  if(line.includes('|')&&/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test((lines[i+1]||'').replace(/^\s{0,3}(?:>\s?)+/,''))&&(lines[i+1]||'').includes('|')){
   const rows=[splitCells(line)];i++;while(i+1<lines.length&&lines[i+1].includes('|')&&lines[i+1].trim())rows.push(splitCells(lines[++i].replace(/^\s{0,3}(?:>\s?)+/,'')));
   const n=Math.min(MAX_COLUMNS,Math.max(...rows.map(r=>r.length)));flush();blocks.push({kind:'table',rows:rows.map(r=>r.length>n?[...r.slice(0,n-1),r.slice(n-1).join(' | ')]:[...r,...Array(n-r.length).fill('')])});levels=[];continue;
  }
  // Pictures leave the line and follow it.
  const pictures=[];line=line.replace(/!\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]|!\[([^\]]*)\]\(<?([^)>]+?)>?(?:\s+"[^"]*")?\)/g,(all,wiki,size,alt,url)=>{const target=wiki||url;if(!IMAGE.test(target.split(/[?#]/)[0])||/^(?:https?|data):/i.test(target))return all;const w=/(\d{2,4})(?:x\d+)?$/.exec((wiki?size:alt)||'');pictures.push({kind:'image',target:target.trim(),width:w?Number(w[1]):null});return '';});
  if(pictures.length&&!line.replace(/^\s*(?:[-*+]|\d+[.)])\s*$/,'').trim()){flush();blocks.push(...pictures);continue;}
  const heading=/^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(line),item=/^(\s*)([-*+]|\d{1,9}[.)])(?:\s+\[(.)\](?=\s))?(?:\s+(.*))?$/.exec(line);
  if(/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)){out.push('');levels=[];}
  else if(heading){levels=[];const t=stripInline(plainInline(heading[2]));if(t)out.push(formatLine({level:Math.min(3,heading[1].length),text:t}));}
  else if(item){
   const indent=item[1].replace(/\t/g,'    ').length;while(levels.length&&levels.at(-1)>=indent)levels.pop();levels.push(indent);
   const body=plainInline(item[4]||'');if(body.trim())out.push(formatLine({list:item[3]!==undefined?'todo':/\d/.test(item[2])?'number':'bullet',depth:Math.min(MAX_DEPTH,levels.length-1),done:item[3]!==undefined&&!' />?!'.includes(item[3]),n:Math.min(9999,parseInt(item[2])||1),text:body}));
  }else{
   if(line.trim()&&!/^\s/.test(line))levels=[];let t=plainInline(line.replace(/\s+$/,'').replace(/<br\s*\/?>/gi,'\n')).replace(/\t/g,'    ');
   // Ordinary words must not turn into a list or heading here.
   t=t.split('\n').map(l=>{const p=parseLine(l);return p.level||p.list?' '+l:l;}).join('\n');out.push(t);
  }
  if(pictures.length){flush();blocks.push(...pictures);}
 }
 flush();return blocks;
}
function chunks(text,max=6000){const out=[];let part=[],n=0;for(const line of text.split('\n')){if(n&&n+line.length>max){out.push(part.join('\n'));part=[];n=0;}part.push(line);n+=line.length+1;}out.push(part.join('\n'));return out;}
/** Place blocks down as many pages as they need. Returns [[object,…],…]. */
export function layoutBlocks(ctx,blocks,{color='#000000'}={}){
 const pages=[[]];let y=TOP;const next=()=>{pages.push([]);y=TOP;},put=(o,h)=>{pages.at(-1).push({...o,x:LEFT,y,h:Math.min(1-y,h)});y+=h+GAP;},high=o=>textLayout(ctx,o,W,H).requiredHeight+.004;
 function place(o){
  for(let guard=0;guard<2000;guard++){
   const need=high(o);if(y+need<=BOTTOM){put(o,need);return;}
   const s=splitOverflow(ctx,{...o,y:y/BOTTOM},W,H*BOTTOM);if(!s){put(o,Math.min(need,1-y));next();return;}
   if(s.first){const part={...o,text:s.first};put(part,Math.min(high(part),1-y));next();o={...o,text:s.rest};continue;}
   if(y>TOP){next();continue;}
   // One table row taller than a page: keep its words as ordinary text.
   if(o.table){const [row,...rest]=o.text.split('\n');place(createTextObject(row.split('\t').join('\n').replaceAll('\u2028','\n'),{color,w:WIDTH}));if(!rest.length)return;o={...o,text:rest.join('\n')};continue;}
   put(o,1-y);return;
  }
 }
 for(const b of blocks){
  if(b.kind==='text')for(const text of chunks(b.text))place(createTextObject(text,{color,w:WIDTH}));
  else if(b.kind==='code')for(const text of chunks(b.text))place(createTextObject(text.split('\n').map(l=>{const p=parseLine(l);return p.level||p.list?' '+l:l;}).join('\n'),{color,w:WIDTH,fontFamily:'mono',fontSize:.0135}));
  else if(b.kind==='table'){
   // Columns share the width by how much they hold, within reason.
   const n=b.rows[0].length,size=Array.from({length:n},(_,i)=>Math.max(4,Math.min(40,Math.max(...b.rows.map(r=>Math.max(...r[i].split('\n').map(x=>x.length))))))),floor=Math.min(.08,.6/n),sum=size.reduce((a,c)=>a+c,0),widths=size.map(s=>floor+(1-floor*n)*s/sum);
   place(createTextObject(writeCells(b.rows),{color,w:WIDTH,table:{widths}}));
  }else if(b.image){let w=Math.min(WIDTH,Math.max(.05,(b.width||b.image.pixelWidth)/CSS_WIDTH)),h=w*W/H*b.image.pixelHeight/b.image.pixelWidth;const most=BOTTOM-TOP;if(h>most){w*=most/h;h=most;}h=Math.max(.01,h);w=Math.max(.01,w);if(y+h>BOTTOM)next();put({...createImageObject(b.image),w,h},h);}
 }
 return pages;
}
async function rasterFile(file){
 if(/\.(png|jpe?g)$/i.test(file.name))return file;const url=URL.createObjectURL(/\.svg$/i.test(file.name)?new Blob([file],{type:'image/svg+xml'}):file);
 try{const img=new Image();await new Promise((ok,no)=>{img.onload=ok;img.onerror=()=>no(Error('Unreadable picture'));img.src=url;});const w=img.naturalWidth||600,h=img.naturalHeight||400,k=Math.min(1,2400/Math.max(w,h)),c=document.createElement('canvas');c.width=Math.max(1,w*k);c.height=Math.max(1,h*k);c.getContext('2d').drawImage(img,0,0,c.width,c.height);const blob=await new Promise(r=>c.toBlob(r,'image/png'));if(!blob)throw Error('Unreadable picture');return new File([blob],file.name+'.png',{type:'image/png'});}finally{URL.revokeObjectURL(url);}
}
/** Which files of a vault are notes, PDFs and pictures. files: [{path,read()}] with paths inside the vault. */
export function planVault(files){
 const seen=files.filter(f=>!f.path.split('/').some(p=>p.startsWith('.'))),notes=seen.filter(f=>/\.(md|markdown)$/i.test(f.path)),pdfs=seen.filter(f=>/\.pdf$/i.test(f.path)),byPath=new Map(),byName=new Map();
 for(const f of seen){byPath.set(f.path.toLowerCase(),f);const n=baseName(f.path).toLowerCase();if(!byName.has(n)||byName.get(n).path.length>f.path.length)byName.set(n,f);}
 const find=(target,from)=>{let t=target.split(/[?#]/)[0];try{t=decodeURIComponent(t);}catch{}t=t.replace(/\\/g,'/').toLowerCase();const dir=from.split('/').slice(0,-1),parts=[...dir];for(const p of t.split('/')){if(p==='..')parts.pop();else if(p&&p!=='.')parts.push(p);}return byPath.get(parts.join('/').toLowerCase())||byPath.get(t.replace(/^\/|^\.\//,''))||byName.get(baseName(t))||null;};
 // Two different folders with one name are told apart by where they are.
 const parent=f=>f.path.split('/').slice(0,-1),places=new Map();for(const f of [...notes,...pdfs]){const dir=parent(f),k=(dir.at(-1)||'').toLowerCase();if(k)places.set(k,(places.get(k)||new Set()).add(dir.join('/').toLowerCase()));}
 const describe=f=>{const dir=parent(f),name=dir.at(-1)||'';return {file:f,title:stem(f.path),folder:name&&places.get(name.toLowerCase()).size>1&&dir.length>1?name+' ('+dir.at(-2)+')':name};};
 return {notes:notes.map(describe),pdfs:pdfs.map(describe),find,other:seen.filter(f=>!/\.(md|markdown|pdf)$/i.test(f.path)&&!IMAGE.test(f.path)).length};
}
/**
 * Import everything, one document at a time. Unchanged notes imported before are
 * left alone, so an interrupted import can simply be run again.
 */
export async function importVault({files,vault,library,template,paper,importPdf,file,signal,onProgress=()=>{}}){
 await ensureFonts([DEFAULT_FONT,'mono']);const plan=planVault(files),ctx=document.createElement('canvas').getContext('2d'),all=[...plan.notes,...plan.pdfs],done=new Set((await library.list()).filter(d=>d.source?.obsidian).map(d=>d.source.obsidian.path+'\n'+d.source.obsidian.hash)),result={notes:0,pdfs:0,unchanged:0,skipped:plan.other,failed:[],missing:0,imported:[]};
 try{for(const [i,entry] of all.entries()){
  if(signal?.aborted)break;onProgress(i,all.length,entry.title);const path=vault+'/'+entry.file.path;
  try{
   const raw=await entry.file.read(),bytes=new Uint8Array(await raw.arrayBuffer()),hash=await sha256(bytes);if(done.has(path+'\n'+hash)){result.unchanged++;continue;}const source={obsidian:{path,hash}};
   if(/\.pdf$/i.test(entry.file.path)){const d=await importPdf(entry.title,bytes,source);result.pdfs++;result.imported.push({id:d.id,folder:entry.folder});continue;}
   const text=new TextDecoder().decode(bytes);if(/^---\n[\s\S]*?\bexcalidraw-plugin:/.test(text.slice(0,2000).replace(/\r/g,''))){result.skipped++;continue;}
   const blocks=parseMarkdown(text),assets=new Map();
   for(const b of blocks)if(b.kind==='image'){const f=plan.find(b.target,entry.file.path);try{if(!f)throw Error('Missing');b.image=await prepareImage(await rasterFile(await f.read()));assets.set(b.image.assetHash,b.image.bytes);}catch{result.missing++;b.kind='text';b.text='['+baseName(b.target)+']';}}
   const doc=await library.createFilledNotebook(entry.title,layoutBlocks(ctx,blocks),{template,paper,source,assets});result.notes++;result.imported.push({id:doc.id,folder:entry.folder});
  }catch(e){if(signal?.aborted)break;result.failed.push(entry.title);console.error(e);}
 }}finally{if(result.imported.length)await file(result.imported);}
 return {...result,cancelled:!!signal?.aborted};
}
