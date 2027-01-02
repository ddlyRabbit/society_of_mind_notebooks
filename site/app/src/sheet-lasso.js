import {selectionBounds,selectLasso} from './ink-tools.js';

// A continuous sheet uses one vertical unit per page, excluding meeting
// cards and gaps. Strokes are still stored in each page's own coordinates.
const clamp=(v,min=0,max=1)=>Math.max(min,Math.min(max,v));
export function sheetPoint(view,e){
 const rect=view.root.getBoundingClientRect(),y=e.clientY-rect.top;
 const r=view.rows.find(r=>y<=r.top+r.h)||view.rows.at(-1);
 return {x:clamp((e.clientX-rect.left-(view.layoutWidth-r.w)/2)/r.w),y:r.index+clamp(r.start+(y-r.top)/r.fullH,r.start,r.end)};
}
export async function sheetPick(pages,points,read){
 if(points.length<3)return [];
 const box=selectionBounds([{id:1,points}],[1]),items=[];
 for(let n=Math.floor(box.ymin);n<=box.ymax&&n<pages.length;n++){
  const page=pages[n].id,all=await read(page),local=points.map(p=>({x:p.x,y:p.y-n}));
  const ids=new Set(selectLasso(all,local));
  for(const s of all)if(ids.has(s.id))items.push({...s,page,points:s.points.map(p=>({...p,y:p.y+n}))});
 }
 return items;
}
export const sheetBounds=items=>selectionBounds(items,items.map(s=>s.id));
export function sheetChanges(items,pages,{dx=0,dy=0,scale=1,remove=false}={}){
 if(![dx,dy,scale].every(Number.isFinite)||scale<=0||!items.length)throw Error('Invalid selection');
 const b=sheetBounds(items),cx=(b.xmin+b.xmax)/2,cy=(b.ymin+b.ymax)/2;
 scale=Math.min(scale,1/(b.xmax-b.xmin),pages.length/(b.ymax-b.ymin));
 const X=x=>cx+(x-cx)*scale,Y=y=>cy+(y-cy)*scale;
 dx=clamp(dx,-X(b.xmin),1-X(b.xmax));dy=clamp(dy,-Y(b.ymin),pages.length-Y(b.ymax));
 const changes=new Map(),at=id=>{
  if(!changes.has(id))changes.set(id,{ids:[],add:[]});
  return changes.get(id);
 };
 for(const s of items){
  at(s.page).ids.push(s.id);if(remove)continue;
  const points=s.points.map(p=>({...p,x:clamp(X(p.x)+dx),y:clamp(Y(p.y)+dy,0,pages.length)}));
  const pageAt=p=>Math.min(pages.length-1,Math.floor(p.y));
  // An endpoint exactly on the seam belongs to its segment, avoiding
  // a stray dot in the next page when the stroke just touches the edge.
  let page=pageAt(points[0]),run=[];
  if(points[0].y===page&&points[1]?.y<page)page--;
  const push=p=>run.push({...p,y:clamp(p.y-page)});
  const flush=()=>{at(pages[page].id).add.push({...s,width:clamp(s.width*scale,.000001),points:run});run=[];};
  for(const [i,p] of points.entries()){
   const dest=p.y===page+1?page:pageAt(p),step=Math.sign(dest-page);
   // Cut at the exact seam, interpolating pressure and pencil tilt too.
   while(page!==dest){
    const prev=points[i-1],y=step>0?page+1:page,t=(y-prev.y)/(p.y-prev.y);
    const mix=k=>(prev[k]??p[k])+((p[k]??prev[k])-(prev[k]??p[k]))*t;
    const edge={x:mix('x'),y,pressure:prev.pressure==null&&p.pressure==null?.5:mix('pressure'),...(p.tilt===undefined?{}:{tilt:Math.round(mix('tilt'))})};
    if(t>0)push(edge);flush();page+=step;push(edge);
   }
   push(p);
  }
  flush();
 }
 return changes;
}
