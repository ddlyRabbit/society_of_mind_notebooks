// Conservative normalized stroke grouping shared with the page cleanup planner.
// Does not alter annotations or make recognition requests.
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const overlap=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
function bounds(s){let x=1,y=1,X=0,Y=0,length=0,p0=null;
 for(const p of s.points||[]){if(!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<0||p.x>1||p.y<0||p.y>1)return null;x=Math.min(x,p.x);y=Math.min(y,p.y);X=Math.max(X,p.x);Y=Math.max(Y,p.y);if(p0)length+=Math.hypot(p.x-p0.x,p.y-p0.y);p0=p;}
 if(!p0)return null;const first=s.points[0],span=Math.hypot(X-x,Y-y),ends=Math.hypot(first.x-p0.x,first.y-p0.y),straight=length?ends/length:1;
 return {x,y,w:X-x,h:Y-y,span,straight,length,ends,cx:(x+X)/2,cy:(y+Y)/2};
}
function union(items){let x=1,y=1,X=0,Y=0;for(const b of items){x=Math.min(x,b.x);y=Math.min(y,b.y);X=Math.max(X,b.x+b.w);Y=Math.max(Y,b.y+b.h);}return{x,y,w:X-x,h:Y-y};}
const median=a=>{const n=[...a].sort((x,y)=>x-y);return n[Math.floor(n.length/2)]||.022;};
export const MAX_GROUPS=80;
export function planTextRegions(strokes){
 const candidates=[],excluded=[];
 for(const s of strokes||[]){const b=bounds(s);if(!b||!s.id)continue;
  // A joined-up word is one long stroke that keeps turning; a drawn line or
  // outline covers little more ink than its own extent.
  const joined=b.w>.02&&b.w<=.6&&b.h<=.09&&b.w>b.h*1.1&&b.length>b.span*2.1&&b.ends>b.span*.25;
  const likely=s.tool==="pen"&&!s.nonHandwriting&&(joined||(b.w<=.17&&b.h<=.12&&!(b.straight>.965&&(b.span>.065||(b.w>.035&&b.h<.005)))&&!(b.w>.045&&b.h>.045&&b.ends<b.span*.12)));
  b.joined=joined;
  (likely?candidates:excluded).push({...b,s});
 }
 const height=clamp(median(candidates.filter(b=>b.h>.004&&b.h<.09).map(b=>b.h)),.012,.065),rows=[];
 for(const b of candidates.sort((a,b)=>a.cy-b.cy||a.x-b.x)){
  const row=rows.find(r=>Math.abs(r.center-b.cy)<=Math.max(height*.7,b.h*.5));
  if(row){row.items.push(b);row.center=row.items.reduce((n,x)=>n+x.cy,0)/row.items.length;}
  else rows.push({center:b.cy,items:[b]});
 }
 const groups=[];
 for(const row of rows){const ordered=row.items.sort((a,b)=>a.x-b.x);let chunk=[],end=-1;
  // Split very long text only at a genuine empty horizontal gap. Every
  // stroke remains intact; short chunks improve handwriting recognition.
  function emit(items){
   const box=union(items);
   if(items.length<2&&!items[0].joined)return;
   if(box.w>Math.max(.28,height*12)&&items.length>=8){
    let boundary=-1,best=-Infinity,right=items[0].x+items[0].w;
    const gaps=[];
    for(let i=1;i<items.length;i++){
     const gap=items[i].x-right;
     if(gap>0)gaps.push({i,gap});
     right=Math.max(right,items[i].x+items[i].w);
    }
    // Never split uniform letter spacing or divide into single words. Both
    // resulting groups need another genuine internal word gap. Pen-width
    // clearance protects dots and punctuation near adjacent handwriting.
    const cutoff=Math.max(.008,height*.48,median(gaps.map(g=>g.gap))*1.65);
    const wordGaps=gaps.filter(g=>g.gap>=cutoff);
    for(let k=1;k<wordGaps.length-1;k++){
     const {i,gap}=wordGaps[k],relative=(items[i].x-box.x)/box.w;
     if(i>=3&&items.length-i>=3&&relative>=.3&&relative<=.7){
      const score=gap-height*.8*Math.abs(relative-.5);
      if(score>best){best=score;boundary=i;}
     }
    }
    if(boundary>0){emit(items.slice(0,boundary));emit(items.slice(boundary));return;}
   }
   const pad=Math.max(.004,...items.map(b=>Math.min(.2,b.s.width||0)*.8));
   const x=clamp(box.x-pad,0,1),y=clamp(box.y-pad,0,1),geom={x,y,w:Math.min(1-x,box.w+2*pad),h:Math.min(1-y,Math.max(.012,box.h+2*pad))};
   const ids=new Set(items.map(b=>b.s.id));
   // Highlights, underlines and frames around text stay where they are. A
   // drawn shape crossing the writing itself means this is not plain text.
   const blocks=excluded.filter(b=>b.s.tool==="pen"&&!(b.straight>.965)&&b.s.points.some(p=>p.x>box.x&&p.x<box.x+box.w&&p.y>box.y&&p.y<box.y+box.h));
   const occupied=b=>{const p=Math.max(.0015,Math.min(.2,b.s.width||0)*.8);return {x:b.x-p,y:b.y-p,w:b.w+2*p,h:b.h+2*p};};
   if(box.w>=Math.max(.012,box.h*.8)&&box.h<=.105&&!blocks.some(b=>overlap(geom,occupied(b)))){
    groups.push({geometry:geom,strokes:strokes.filter(s=>ids.has(s.id)),ids:[...ids]});
   }
  }
  const flush=()=>{emit(chunk);chunk=[];end=-1;};
  for(const b of ordered){if(chunk.length&&b.x-end>Math.max(.075,height*3.8))flush();chunk.push(b);end=Math.max(end,b.x+b.w);}
  flush();
 }
 // A stray stroke of the same writing (a dot, crossbar or tail that landed in
 // another row) joins the group it sits in instead of being left behind.
 const used=new Set(groups.flatMap(g=>g.ids));
 for(const b of candidates){
  if(used.has(b.s.id))continue;
  const g=groups.find(({geometry:q})=>b.cx>=q.x&&b.cx<=q.x+q.w&&b.cy>=q.y-q.h*.35&&b.cy<=q.y+q.h*1.35&&b.h<=q.h*1.2&&b.w<=q.w);
  if(!g)continue;
  const q=g.geometry,x=Math.min(q.x,b.x),y=Math.min(q.y,b.y);
  g.geometry={x,y,w:Math.max(q.x+q.w,b.x+b.w)-x,h:Math.max(q.y+q.h,b.y+b.h)-y};
  g.ids.push(b.s.id);g.strokes=strokes.filter(s=>g.ids.includes(s.id));used.add(b.s.id);
 }
 return groups.sort((a,b)=>a.geometry.y-b.geometry.y||a.geometry.x-b.geometry.x).slice(0,MAX_GROUPS);
}
// A low dot or short comma after the last letter: closing punctuation the
// writer actually made. The model tends to add or drop one.
export function hasTerminalMark(group){
 const boxes=(group?.strokes||[]).map(bounds).filter(Boolean);
 if(boxes.length<2)return false;
 const box=union(boxes),height=clamp(median(boxes.filter(b=>b.h>.006&&b.h<.09).map(b=>b.h)),.012,.065);
 for(const dot of boxes){
  if(dot.span>Math.max(.004,height*.28)||dot.cy<box.y+box.h*.62||box.x+box.w-dot.cx>Math.max(.008,height*.45))continue;
  const column=Math.max(.006,height*.4),left=boxes.filter(b=>b.cx<dot.cx-column);
  if(left.length&&dot.x-Math.max(...left.map(b=>b.x+b.w))>=Math.max(.004,height*.2))return true;
 }
 return false;
}
// Any dot-sized mark low on the line, at its end or (anywhere) inside it.
function lowDot(group,anywhere){
 const boxes=(group?.strokes||[]).map(bounds).filter(Boolean);
 // Without separate strokes there is no evidence against the model's reading.
 if(!boxes.length)return true;
 const box=union(boxes),height=clamp(median(boxes.filter(b=>b.h>.006&&b.h<.09).map(b=>b.h)),.012,.065);
 return boxes.some(b=>b.span<=Math.max(.006,height*.4)&&b.cy>=box.y+box.h*.5&&(anywhere||box.x+box.w-b.cx<=Math.max(.012,height*.7)));
}
// Reconcile recognized text with the pen marks: no invented full stop, no lost
// one, and digits of one number kept together.
export function reconcileText(group,value){
 let text=String(value||"").replace(/(^|[^\d])(\d) (?=\d(?!\d))/g,"$1$2").replace(/\. (?=[a-z])/g," ").trim();
 if(!lowDot(group,true))text=text.replace(/(\d)\.(?=\d)/g,"$1");
 if(!lowDot(group,false))text=text.replace(/([A-Za-z0-9])\.$/,"$1");
 else if(hasTerminalMark(group)&&!/[.!?,;:'"’)]$/.test(text))text+=".";
 return text;
}
// Plain writing: words, optionally with numbers and ordinary punctuation.
// Equations and small sketches read as lone letters, "#", "=" or "0 0".
export function plainText(text,confidence=1){
 if(!text||text.length>100||!/^[A-Za-z0-9 .,!?;:'"’()/%&-]+$/.test(text)||text.split("(").length!==text.split(")").length)return false;
 const words=text.split(/ +/).map(w=>w.replace(/^[.,!?;:'"’()-]+|[.,!?;:'"’()-]+$/g,""));
 if(words.some(w=>!w||(/^[A-Za-z]$/.test(w)&&!/^[aAI]$/.test(w))))return false;
 if(!words.some(w=>/^[A-Za-z][A-Za-z'’-]*[A-Za-z]$/.test(w)&&new Set(w.toLowerCase()).size>1))return false;
 return text.replace(/[^A-Za-z]/g,"").length>2||confidence>=.75;
}
export function acceptedText(result){
 const text=String(result?.text||'').trim();
 if(!text||text.length>100||/[\r\n]/.test(text))return null;
 if(result.accepted===true)return text;
 const confidence=result?.confidence,scores=result?.scores;
 const accepted=Number.isFinite(confidence)?confidence>=.92:
  Array.isArray(scores)&&Number.isFinite(scores[0])&&Number.isFinite(scores[1])&&scores[1]-scores[0]>=1.5;
 return accepted?text:null;
}
