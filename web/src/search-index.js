// Pure local search schema; no cloud dependency or credentials.
export const SEARCH_SCHEMA=1;
export const SEARCH_MAX_TEXT=120000;
export const SEARCH_MAX_RUNS=2400;
// Capitals and accents make no difference: "naive" finds "Naïve". Only the marks that Latin, Greek
// and Cyrillic letters carry are left out, not the vowel signs of Hindi and other scripts.
export const unaccent=text=>/^[\x00-\x7f]*$/.test(text)?text:text.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').normalize('NFC');
export const fold=value=>unaccent(String(value??'').normalize('NFKC').toLowerCase());
export const rowKey=(scope,docId,pageId,kind)=>JSON.stringify([scope,docId,pageId,kind]);
export const pageKey=(docId,pageId)=>JSON.stringify([docId,pageId]);
const bounded=(x)=>Math.min(1,Math.max(0,x));
export function safeRect(r){
 if(!r||![r.x,r.y,r.w,r.h].every(Number.isFinite)||r.w<=0||r.h<=0)return null;
 const x=bounded(r.x),y=bounded(r.y),right=bounded(r.x+r.w),bottom=bounded(r.y+r.h);
 return right>x&&bottom>y?{x,y,w:right-x,h:bottom-y}:null;
}
export function entry(text,rect=null){return {text:String(text??'').slice(0,SEARCH_MAX_TEXT),rect:safeRect(rect)};}
export function normalizeEntries(input){
 let budget=SEARCH_MAX_TEXT;const out=[];
 for(const e of input.slice(0,SEARCH_MAX_RUNS)){
  if(!budget)break;const text=String(e?.text??'').slice(0,budget);if(!text.trim())continue;
  budget-=text.length;out.push(entry(text,e.rect));
 }
 return out;
}
export function toSearchRow({scope,docId,pageId='',kind,revision,entries}){
 if(![scope,docId,pageId,revision].every(x=>typeof x==='string')||!scope||!docId||!revision||!['title','typed','handwriting','pdf'].includes(kind))throw Error('Invalid search row');
 return {key:rowKey(scope,docId,pageId,kind),schema:SEARCH_SCHEMA,scope,docId,pageId,kind,revision,entries:normalizeEntries(entries)};
}
export function matchRow(row,query){
 const q=fold(query).trim();if(q.length<2||q.length>200)return null;
 const pieces=[],positions=[];let position=0;
 for(const e of row.entries){const text=fold(e.text);if(pieces.length){position++;}positions.push({start:position,end:position+text.length,rect:e.rect});pieces.push(text);position+=text.length;}
 const raw=pieces.join(' '),idx=raw.indexOf(q);if(idx<0)return null;const display=row.entries.map(e=>e.text).join(' '),start=Math.max(0,idx-55),end=Math.min(display.length,idx+q.length+70);
 const boxes=positions.filter(p=>p.rect&&p.start<idx+q.length&&p.end>idx).map(p=>p.rect).slice(0,12);
 return {key:row.key,scope:row.scope,docId:row.docId,pageId:row.pageId,kind:row.kind,revision:row.revision,query:q,snippet:(start?'…':'')+display.slice(start,end)+(end<display.length?'…':''),boxes};
}
export function pdfEntries(content,viewport){
 const {width,height}=viewport,entries=[];
 for(const item of content?.items||[]){
  if(!item.str||!Array.isArray(item.transform)||item.transform.length!==6)continue;
  const t=item.transform,mag=Math.hypot(t[0],t[1])||1,up=Math.hypot(t[2],t[3])||1;
  const w=Number.isFinite(item.width)?item.width:mag,h=Number.isFinite(item.height)&&item.height>0?item.height:up;
  const dx=t[0]/mag*w,dy=t[1]/mag*w,ux=t[2]/up*h,uy=t[3]/up*h;
  const pts=[[t[4],t[5]],[t[4]+dx,t[5]+dy],[t[4]+ux,t[5]+uy],[t[4]+dx+ux,t[5]+dy+uy]].map(([x,y])=>viewport.convertToViewportPoint(x,y));
  const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]),minX=Math.min(...xs),minY=Math.min(...ys);
  entries.push(entry(item.str,{x:minX/width,y:minY/height,w:(Math.max(...xs)-minX)/width,h:(Math.max(...ys)-minY)/height}));
  if(entries.length>=SEARCH_MAX_RUNS)break;
 }
 return normalizeEntries(entries);
}
