// Reversible local handwriting cleanup. Original vector ink is never erased.
const eligible=new Set(['pen','ballpoint','fountain','pencil']);
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const overlap=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
function bounds(s){let x=1,y=1,X=0,Y=0,length=0,p0=null;
 for(const p of s.points||[]){if(!Number.isFinite(p.x)||!Number.isFinite(p.y))return null;x=Math.min(x,p.x);y=Math.min(y,p.y);X=Math.max(X,p.x);Y=Math.max(Y,p.y);if(p0)length+=Math.hypot(p.x-p0.x,p.y-p0.y);p0=p;}
 if(!p0)return null;const first=s.points[0],span=Math.hypot(X-x,Y-y),straight=length?Math.hypot(first.x-p0.x,first.y-p0.y)/length:1;
 return {x,y,w:X-x,h:Y-y,span,straight,length,cx:(x+X)/2,cy:(y+Y)/2};
}
function union(items){let x=1,y=1,X=0,Y=0;for(const b of items){x=Math.min(x,b.x);y=Math.min(y,b.y);X=Math.max(X,b.x+b.w);Y=Math.max(Y,b.y+b.h);}return{x,y,w:X-x,h:Y-y};}
const median=a=>{const n=[...a].sort((x,y)=>x-y);return n[Math.floor(n.length/2)]||.022;};
export function planTextRegions(strokes,{objects=[]}={}){
 if(!Array.isArray(strokes)||strokes.length>5000||strokes.reduce((n,s)=>n+(s.points?.length||0),0)>2000000)return [];
 const candidates=[],excluded=[];
 for(const s of strokes||[]){const box=bounds(s);if(!box||!s.id)continue;
  const closed=box.w>.04&&box.h>.04&&box.straight<.09,complex=box.length>box.span*2.4&&(s.points?.length||0)>20;
  const likely=eligible.has(s.tool)&&!s.nonHandwriting&&!closed&&(box.w<=.17||complex&&box.w<=.55)&&box.h<=.12&&!(box.straight>.965&&box.span>.065);
  (likely?candidates:excluded).push({...box,s});
 }
 const height=clamp(median(candidates.filter(b=>b.h>.004&&b.h<.09).map(b=>b.h)),.012,.065),rows=[];
 for(const b of candidates.sort((a,b)=>a.cy-b.cy||a.x-b.x)){
  const row=rows.find(r=>Math.abs(r.center-b.cy)<=Math.max(height*.7,b.h*.5));
  if(row){row.items.push(b);row.center=row.items.reduce((n,x)=>n+x.cy,0)/row.items.length;}else rows.push({center:b.cy,items:[b]});
 }
 const groups=[];
 for(const row of rows){const ordered=row.items.sort((a,b)=>a.x-b.x);let chunk=[],end=-1;
  const flush=()=>{if(chunk.length<3&&!chunk.some(b=>b.length>b.span*2.4&&(b.s.points?.length||0)>20)){chunk=[];return;}const box=union(chunk),padX=.004,padY=.004;
   const geom={x:clamp(box.x-padX,0,1),y:clamp(box.y-padY,0,1),w:Math.min(1-clamp(box.x-padX,0,1),Math.max(.01,box.w+padX*2)),h:Math.min(1-clamp(box.y-padY,0,1),Math.max(.012,box.h+padY*2))};
   if(box.w>=Math.max(.025,box.h*1.2)&&box.h<=.105&&!excluded.some(b=>overlap(geom,{x:b.x-.002,y:b.y-.002,w:b.w+.004,h:b.h+.004}))&&!objects.some(o=>overlap(geom,o))){
    const ids=new Set(chunk.map(b=>b.s.id));groups.push({geometry:geom,strokes:strokes.filter(s=>ids.has(s.id)),ids:[...ids]});}chunk=[];};
  for(const b of ordered){const gap=b.x-end,span=chunk.length?end-chunk[0].x:0;if(chunk.length&&(gap>Math.min(.09,Math.max(.065,height*3.6))||(span>.48&&gap>Math.max(.018,height*.65))||(b.s.color&&chunk[0].s.color&&b.s.color!==chunk[0].s.color)))flush();chunk.push(b);end=Math.max(end,b.x+b.w);}flush();
 }
 return groups.sort((a,b)=>a.geometry.y-b.geometry.y||a.geometry.x-b.geometry.x).slice(0,80);
}
// A clear, isolated terminal dot near the lower baseline must not vanish
// with an otherwise confident transcription. Dots above letters are not this case.
export function terminalMarkPreserved(group,text){
 const boxes=(group?.strokes||[]).map(bounds).filter(Boolean);
 if(boxes.length<3)return true;
 const box=union(boxes),height=clamp(median(boxes.filter(b=>b.h>.006&&b.h<.09).map(b=>b.h)),.012,.065);
 for(const dot of boxes){
  if(dot.span>Math.max(.004,height*.28)||dot.cy<box.y+box.h*.62||box.x+box.w-dot.cx>Math.max(.008,height*.45))continue;
  const column=Math.max(.006,height*.4),left=boxes.filter(b=>b.cx<dot.cx-column);
  if(left.length&&dot.x-Math.max(...left.map(b=>b.x+b.w))>=Math.max(.004,height*.2)&&!/[.!?,;:]$/.test(text))return false;
 }
 return true;
}
export function acceptedText(result){const text=String(result?.text||'').trim();
 if(!text||text.length>500||/[\r\n]/.test(text)||text.replace(/[^\p{L}]/gu,'').length<2)return null;
 // Keep equations, symbolic derivations, and likely math syntax in original ink.
 if(/[=±∓×÷∑∏∫√∞≈≠≤≥∂∇∈∉∧∨⊗⊕→←↔⇔^_{}<>\\]/u.test(text)||/\b\d+\s*[-+*/]\s*\d+\b/u.test(text)||/\b\p{L}\s*[-+*/]\s*\p{L}\b/u.test(text))return null;
 if(result?.engine==='pleias-local'&&(!/^[A-Za-z][A-Za-z'’ .,!?;:-]*[A-Za-z.!?,]$/.test(text)||text.split(/ +/).filter(w=>/^[A-Za-z]{2,}[A-Za-z'’]*[.!?,]?$/.test(w)).length<2||text.replace(/[^A-Za-z]/g,'').length<8||text.length>100))return null;
 const confidence=result?.confidence,scores=result?.scores;
 // Vision confidence is normalized. Digital Ink scores are optional and
 // lower-is-better model-specific; require decisive margin, no fabricated score.
 const accepted=Number.isFinite(confidence)?confidence>=.92:Array.isArray(scores)&&Number.isFinite(scores[0])&&Number.isFinite(scores[1])&&scores[1]-scores[0]>=1.5;
 return accepted?text:null;
}
export async function buildPageCleanup(strokes,{recognize,objects=[],pageWidth,pageHeight,language='en-US',check=()=>true,onProgress=()=>{}}={}){
 const groups=planTextRegions(strokes,{objects}),lines=[];let failed=0;
 if(!groups.length)return {object:null,accepted:0,attempted:0};
 for(const [i,group] of groups.entries()){if(!check())return {object:null,cancelled:true,accepted:0,attempted:groups.length};onProgress(i+1,groups.length);
  try{const result=await recognize(group.strokes,{pageWidth,pageHeight,language}),text=acceptedText(result);if(text&&terminalMarkPreserved(group,text)&&lines.reduce((n,l)=>n+l.text.length+1,0)+text.length<=15000&&lines.reduce((n,l)=>n+l.ids.length,0)+group.ids.length<=1600)lines.push({...group.geometry,text,ids:group.ids});}catch{failed++;}
 }
 if(!check())return {object:null,cancelled:true,accepted:0,attempted:groups.length};
 if(!lines.length)return {object:null,accepted:0,attempted:groups.length,failed};
 const geo=union(lines),object={kind:'text',...geo,text:lines.map(l=>l.text).join('\n'),color:'#252342',fontSize:.028,fontFamily:'handwriting',bold:false,italic:false,align:'left',cleanup:{version:1,lines}};
 return {object,accepted:lines.length,attempted:groups.length};
}
export function projectPageCleanup(objects,strokes){
 const present=new Set(strokes.map(s=>s.id)),hidden=new Set(),lines=new Map(),fallback=new Set();
 for(const object of objects||[]){const list=object.cleanup?.lines;if(!list)continue;const original=union(list),moved=['x','y','w','h'].some(k=>Math.abs(object[k]-original[k])>1e-7);
  if(moved||object.text!==list.map(l=>l.text).join('\n')){fallback.add(object.id);continue;}
  const active=[];for(const line of list){if(line.ids.every(id=>present.has(id)&&!hidden.has(id))){active.push(line);for(const id of line.ids)hidden.add(id);}}
  lines.set(object.id,active);
 }
 return {visible:strokes.filter(s=>!hidden.has(s.id)),lines,fallback};
}
