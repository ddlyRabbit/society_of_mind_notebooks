// How typed notes store headings, lists and tables. Everything is plain text, so
// it syncs, searches, exports and reaches the meeting summary like any note:
//   "# Heading"  "## Subheading"  "### Smaller"  "- bullet"  "1. numbered"  "- [ ] to do"
// A bulleted or numbered line can be a heading as well: "- # Heading"  "1. ## Subheading".
// Two spaces per level indent a list. A table keeps one row per line with cells
// separated by tabs; a line break inside a cell is U+2028.
// Inside a line, **words** are bold and <u>words</u> underlined, as in Markdown
// notes. A mark typed as ordinary text is stored with a backslash before it.
// The patterns stay with what the reMarkable app's JavaScript knows: no look-behind, no "s" flag.
// Optional colour, face and size (millionths of the short page edge). The
// token is data, never HTML. Only identifiers, hex colours and numbers fit.
const FORMAT=/<fmt:(?:[A-Fa-f0-9]{6})?,[a-z0-9-]{0,32},\d{0,6}>|<\/fmt>/;
const TOKEN=new RegExp('\\\\?('+FORMAT.source+'|\\*\\*|<\\/?u>)','g');
export const hasInline=t=>t.includes('**')||/<\/?u>/.test(t)||FORMAT.test(t);
export const sameStyle=(a,b)=>!!a.bold===!!b.bold&&!!a.underline===!!b.underline&&a.color===b.color&&a.fontFamily===b.fontFamily&&a.fontSize===b.fontSize;
/** One line of stored text → [{text,bold,underline}]. */
export function parseInline(line){
 const runs=[];let bold=false,underline=false,at=0,style=null;if(!hasInline(line))return [{text:line,bold,underline}];
 const push=text=>{if(!text)return;const last=runs.at(-1);const r={text,bold,underline,...style};if(last&&sameStyle(last,r))last.text+=text;else runs.push(r);};
 for(const m of line.matchAll(TOKEN)){
  push(line.slice(at,m.index));at=m.index+m[0].length;const rest=line.slice(at);
  if(m[0][0]==='\\')push(m[1]);
  else if(m[0].startsWith('<fmt:')){
   if(style||!/(^|[^\\])<\/fmt>/.test(rest)){push(m[0]);continue;}
   const [hex,fontFamily,n]=m[0].slice(5,-1).split(','),fontSize=Number(n)/1e6;
   style={...(hex&&{color:'#'+hex}),...(fontFamily&&{fontFamily}),...(fontSize>=.008&&fontSize<=.2&&{fontSize})};
  }else if(m[0]==='</fmt>'){if(style)style=null;else push(m[0]);}
  else if(m[0]==='**'){if(bold)bold=false;else if(/(^|[^\\])\*\*/.test(rest))bold=true;else push('**');}
  else if(m[0]==='<u>'){if(!underline&&/(^|[^\\])<\/u>/.test(rest))underline=true;else push('<u>');}
  else if(underline)underline=false;else push('</u>');
 }
 push(line.slice(at));return runs.length?runs:[{text:'',bold:false,underline:false}];
}
export const plainInlineText=t=>t.replace(TOKEN,m=>'\\'+m);
const joinRuns=runs=>runs.reduce((out,r)=>{const last=out.at(-1);if(!r.text)return out;if(last&&sameStyle(last,r))last.text+=r.text;else out.push({...r});return out;},[]);
export const writeInline=runs=>joinRuns(runs).map(r=>{let t=plainInlineText(r.text);if(r.bold)t='**'+t+'**';if(r.underline)t='<u>'+t+'</u>';
 const hex=/^#[0-9a-f]{6}$/i.test(r.color)?r.color.slice(1):'',face=/^[a-z0-9-]{1,32}$/.test(r.fontFamily||'')?r.fontFamily:'',size=r.fontSize>=.008&&r.fontSize<=.2?Math.round(r.fontSize*1e6):'';
 return hex||face||size?'<fmt:'+hex+','+face+','+size+'>'+t+'</fmt>':t;}).join('');
/** Stored text without its bold and underline marks, for search, contents and summaries. */
export const stripInline=text=>hasInline(text)?text.split('\n').map(l=>parseInline(l).map(r=>r.text).join('')).join('\n'):text;
export const MAX_COLUMNS=12,LIST_INDENT=1.55,MAX_DEPTH=3;
const BREAK='\u2028';
export function parseLine(line){
 const h=/^(#{1,3}) ([^]*)$/.exec(line);if(h)return {level:h[1].length,text:h[2]};
 const m=/^((?: {2}){0,3})(?:-(?: \[([ xX])\])?|(\d{1,4})\.) ([^]*)$/.exec(line);if(!m)return {level:0,text:line};
 const both=m[2]===undefined&&/^(#{1,3}) ([^]*)$/.exec(m[4]),base={level:both?both[1].length:0,text:both?both[2]:m[4],depth:m[1].length/2};
 return m[3]!==undefined?{...base,list:'number',n:Number(m[3])}:m[2]!==undefined?{...base,list:'todo',done:m[2]!==' '}:{...base,list:'bullet'};
}
export function formatLine({level=0,list,depth=0,done=false,n=1,text}){
 const head=level?'#'.repeat(level)+' ':'';if(level&&list==='todo')list=null;
 return (list?'  '.repeat(depth)+(list==='number'?n+'.':list==='todo'?'- ['+(done?'x':' ')+']':'-')+' ':'')+head+text;
}
/** Give numbered lines their number. A run starts from its first line's own n. Numbered headings count on over what stands
 * below each of them, up to a heading of a higher level. */
export function numberLines(lines){
 const at=[],heads=new Map();return lines.map(l=>{
  if(l.level){
   at.length=0;for(const k of [...heads.keys()])if(k>l.level*10+9)heads.delete(k);if(l.list!=='number')return l;
   const k=l.level*10+(l.depth||0),first=!heads.has(k),n=first?l.n||1:heads.get(k)+1;heads.set(k,n);return {...l,n,first};
  }
  if(!l.list){at.length=0;return l;}const d=l.depth||0;at.length=Math.min(at.length,d+1);
  if(l.list!=='number'){at.length=Math.min(at.length,d);return l;}
  const first=at[d]===undefined;at[d]=first?l.n||1:at[d]+1;return {...l,n:at[d],first};
 });
}
/** How a numbered line is marked: 1, a, i, and 1 again on the fourth level. */
export function listMark(n,depth=0){
 if(depth%3===1){let s='';for(let k=n;k>0;k=Math.floor((k-1)/26))s=String.fromCharCode(97+(k-1)%26)+s;return s+'.';}
 if(depth%3===2){let s='',k=n;for(const [v,t] of [[1000,'m'],[900,'cm'],[500,'d'],[400,'cd'],[100,'c'],[90,'xc'],[50,'l'],[40,'xl'],[10,'x'],[9,'ix'],[5,'v'],[4,'iv'],[1,'i']])while(k>=v){s+=t;k-=v;}return s+'.';}
 return n+'.';
}
/** Outline numbers for headings in order: 1, 1.1, 1.1.1. A skipped level is closed up. */
export function outlineNumbers(levels){
 const open=[],count=[];return levels.map(level=>{while(open.length&&open.at(-1)>level)open.pop();if(open.at(-1)!==level)open.push(level);count.length=Math.min(count.length,open.length);const d=open.length-1;count[d]=(count[d]||0)+1;return count.slice(0,d+1).join('.');});
}
export function toggleTodo(text,index){return text.split('\n').map((line,i)=>{if(i!==index)return line;const p=parseLine(line);return p.list==='todo'?formatLine({...p,done:!p.done}):line;}).join('\n');}
export function cleanTable(raw){
 const w=raw?.widths;if(!Array.isArray(w)||!w.length||w.length>MAX_COLUMNS||w.some(x=>typeof x!=='number'||!Number.isFinite(x)||x<.02||x>1)||Math.abs(w.reduce((a,b)=>a+b,0)-1)>.001)throw Error('Invalid table');
 return {widths:[...w]};
}
export const readCells=(text,columns)=>text.split('\n').map(row=>{const cells=row.split('\t').map(c=>c.replaceAll(BREAK,'\n'));while(cells.length<columns)cells.push('');return cells.slice(0,columns);});
export const writeCells=rows=>rows.map(r=>r.map(c=>String(c).replace(/\u00a0/g,' ').replace(/\n+$/,'').replace(/\t/g,' ').replace(/\r?\n/g,BREAK)).join('\t')).join('\n');
/** A block of cells for other apps: tab-separated text and an HTML table. */
export function copyCells(rows){
 const quote=c=>/[\t\n"]/.test(c)?'"'+c.replace(/"/g,'""')+'"':c,safe=c=>c.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>');
 return {text:rows.map(r=>r.map(quote).join('\t')).join('\n'),html:'<table>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+safe(c)+'</td>').join('')+'</tr>').join('')+'</table>'};
}
/** Tab-separated text (as spreadsheets copy it) back to rows of cells. */
export function pasteCells(text){
 const rows=[[]];let cell='',quoted=false;const t=text.replace(/\r\n?/g,'\n').replace(/\n$/,'');
 for(let i=0;i<t.length;i++){const c=t[i];if(quoted){if(c==='"'&&t[i+1]==='"'){cell+='"';i++;}else if(c==='"')quoted=false;else cell+=c;}else if(c==='"'&&!cell)quoted=true;else if(c==='\t'||c==='\n'){rows.at(-1).push(cell);cell='';if(c==='\n')rows.push([]);}else cell+=c;}
 rows.at(-1).push(cell);return rows;
}
/** Widths after adding (after column i) or removing column i. Always sums to 1. */
export function changeColumns(widths,i,add){
 const next=[...widths];if(add)next.splice(i+1,0,1/widths.length);else next.splice(i,1);
 const total=next.reduce((a,b)=>a+b,0);return next.map(w=>w/total);
}
