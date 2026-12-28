import {nibWidth} from './ink.js';
/** All point and displacement coordinates are normalized [0,1] page coordinates.
 * Eraser radius is in the same display-pixel units as size.width / size.height. */
const EPS=1e-9;
const clamp=(x,lo=0,hi=1)=>Math.max(lo,Math.min(hi,x));
const mix=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,pressure:(a.pressure??.5)+((b.pressure??.5)-(a.pressure??.5))*t,...(a.tilt!==undefined?{tilt:Math.round(a.tilt+(b.tilt-a.tilt)*t)}:{})});
const same=(a,b)=>Math.abs(a.x-b.x)<EPS&&Math.abs(a.y-b.y)<EPS;
const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const intersect=(a,b)=>{if(!a||!b)return null;const start=Math.max(a[0],b[0]),end=Math.min(a[1],b[1]);return end>=start?[start,end]:null;};
function rangeForLinear(q,v,lo,hi){if(Math.abs(v)<EPS)return q>=lo&&q<=hi?[0,1]:null;const a=(lo-q)/v,b=(hi-q)/v;return intersect([0,1],[Math.min(a,b),Math.max(a,b)]);}
function disk(a,b,c,r){const dx=b.x-a.x,dy=b.y-a.y,x=a.x-c.x,y=a.y-c.y,A=dx*dx+dy*dy,B=2*(x*dx+y*dy),C=x*x+y*y-r*r;
 if(A<EPS)return C<=0?[0,1]:null;const disc=B*B-4*A*C;if(disc<0)return null;const root=Math.sqrt(Math.max(0,disc));return intersect([0,1],[(-B-root)/(2*A),(-B+root)/(2*A)]);
}
function capsuleIntervals(a,b,c,d,r){const dx=d.x-c.x,dy=d.y-c.y,len=Math.hypot(dx,dy);if(len<EPS)return [disk(a,b,c,r)].filter(Boolean);
 const ux=dx/len,uy=dy/len,x=a.x-c.x,y=a.y-c.y,vx=b.x-a.x,vy=b.y-a.y;
 const t=intersect(rangeForLinear(x*ux+y*uy,vx*ux+vy*uy,0,len),rangeForLinear(x*uy-y*ux,vx*uy-vy*ux,-r,r));
 return [t,disk(a,b,c,r),disk(a,b,d,r)].filter(Boolean);
}
function union(rs){const out=[];for(const r of rs.sort((a,b)=>a[0]-b[0])){const last=out.at(-1);if(last&&r[0]<=last[1]+EPS)last[1]=Math.max(last[1],r[1]);else out.push([...r]);}return out;}
function bounds(p){let xmin=Infinity,ymin=Infinity,xmax=-Infinity,ymax=-Infinity;for(const x of p){xmin=Math.min(xmin,x.x);ymin=Math.min(ymin,x.y);xmax=Math.max(xmax,x.x);ymax=Math.max(ymax,x.y);}return {xmin,ymin,xmax,ymax};}
const overlaps=(a,b,r=0)=>a.xmin<=b.xmax+r&&a.xmax>=b.xmin-r&&a.ymin<=b.ymax+r&&a.ymax>=b.ymin-r;
export function erasePath(strokes,path,radius,{width,height}){
 if(!path.length||!(radius>0)||!(width>0)||!(height>0))return [];
 const xy=p=>({x:p.x*width,y:p.y*height}),trail=path.map(xy),trailBounds=bounds(trail),segments=trail.map((p,i)=>{const q=trail[i+1]||p;return [p,q,bounds([p,q])];});
 // Spatially index the swept path. Normal gestures avoid the quadratic scan of
 // every eraser segment against every sampled stroke point on a busy page.
 const cell=Math.max(16,2*radius),grid=new Map(),broad=[],cellRanges=(b,r=0)=>[Math.floor((b.xmin-r)/cell),Math.floor((b.xmax+r)/cell),Math.floor((b.ymin-r)/cell),Math.floor((b.ymax+r)/cell)];
 const cellCount=([x,X,y,Y])=>(X-x+1)*(Y-y+1);
 for(const segment of segments){const range=cellRanges(segment[2]);if(cellCount(range)>512){broad.push(segment);continue;}const [x,X,y,Y]=range;for(let i=x;i<=X;i++)for(let j=y;j<=Y;j++){const key=i+','+j,arr=grid.get(key);if(arr)arr.push(segment);else grid.set(key,[segment]);}}
 function nearby(b,r){const range=cellRanges(b,r);if(cellCount(range)>512)return segments;const found=new Set(broad),[x,X,y,Y]=range;for(let i=x;i<=X;i++)for(let j=y;j<=Y;j++)for(const segment of grid.get(i+','+j)||[])found.add(segment);return [...found];}
 const changes=[];
 for(const s of strokes){const pts=s.points,physical=pts.map(xy),maxNib=pts.reduce((m,p)=>Math.max(m,nibWidth(s,p)),0)*Math.min(width,height)/2;
  const margin=radius+Math.max(.25,maxNib);if(!overlaps(bounds(physical),trailBounds,margin))continue;
  const fragments=[];let fragment=[];let touched=false;
  const flush=()=>{if(fragment.length){fragments.push({...s,points:fragment});fragment=[];}};
  const append=p=>{if(!fragment.length||!same(fragment.at(-1),p))fragment.push(p);};
  if(pts.length===1){if(nearby(bounds(physical),margin).some(([c,d,b])=>overlaps(bounds(physical),b,margin)&&capsuleIntervals(physical[0],physical[0],c,d,margin).length))changes.push({id:s.id,fragments:[]});continue;}
  for(let j=1;j<pts.length;j++){
   const a=physical[j-1],b=physical[j],r=radius+Math.max(.25,Math.max(nibWidth(s,pts[j-1]),nibWidth(s,pts[j]))*Math.min(width,height)/2),ab=bounds([a,b]);
   const intervals=union(nearby(ab,r).flatMap(([c,d,cd])=>overlaps(ab,cd,r)?capsuleIntervals(a,b,c,d,r):[]));
   if(!intervals.length){append(pts[j-1]);append(pts[j]);continue;}
   touched=true;let cursor=0;
   for(const [from,to] of intervals){if(from>cursor+EPS){append(mix(pts[j-1],pts[j],cursor));append(mix(pts[j-1],pts[j],from));}flush();cursor=Math.max(cursor,to);}
   if(cursor<1-EPS){append(mix(pts[j-1],pts[j],cursor));append(pts[j]);}
  }
  flush();if(touched)changes.push({id:s.id,fragments});
 }
 return changes;
}
function within(p,a,b){return Math.abs(cross(a,b,p))<=EPS&&p.x>=Math.min(a.x,b.x)-EPS&&p.x<=Math.max(a.x,b.x)+EPS&&p.y>=Math.min(a.y,b.y)-EPS&&p.y<=Math.max(a.y,b.y)+EPS;}
function intersects(a,b,c,d){const x=cross(a,b,c),y=cross(a,b,d),z=cross(c,d,a),w=cross(c,d,b);return ((x>EPS&&y<-EPS||x<-EPS&&y>EPS)&&(z>EPS&&w<-EPS||z<-EPS&&w>EPS))||within(c,a,b)||within(d,a,b)||within(a,c,d)||within(b,c,d);}
function contains(p,polygon){let inside=false;for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){const a=polygon[i],b=polygon[j];if(within(p,a,b))return true;if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)inside=!inside;}return inside;}
export function selectLasso(strokes,polygon){if(!Array.isArray(polygon)||polygon.length<3)return [];const bb=bounds(polygon);return strokes.filter(s=>{
 const p=s.points;if(!overlaps(bounds(p),bb))return false;if(p.some(pt=>contains(pt,polygon)))return true;
 for(let i=1;i<p.length;i++)for(let j=0;j<polygon.length;j++)if(intersects(p[i-1],p[i],polygon[j],polygon[(j+1)%polygon.length]))return true;return false;
 }).map(s=>s.id);}
export function selectionBounds(strokes,ids){const selected=new Set(ids);return bounds(strokes.filter(s=>selected.has(s.id)).flatMap(s=>s.points));}
/** Uniform scaling and translation; clamp the selection as a group, not individual points. */
export function transformSelection(strokes,ids,{dx=0,dy=0,scale=1,origin}={}){
 const set=new Set(ids),selected=strokes.filter(s=>set.has(s.id));if(!selected.length)return [];
 if(![dx,dy,scale].every(Number.isFinite)||scale<=0)throw Error('Invalid selection transform');
 const b=selectionBounds(strokes,ids);origin??={x:(b.xmin+b.xmax)/2,y:(b.ymin+b.ymax)/2};
 if(!Number.isFinite(origin.x)||!Number.isFinite(origin.y))throw Error('Invalid transform origin');
 const maxScale=Math.min(1/Math.max(EPS,b.xmax-b.xmin),1/Math.max(EPS,b.ymax-b.ymin));scale=Math.min(scale,maxScale);
 const X=x=>origin.x+(x-origin.x)*scale;const Y=y=>origin.y+(y-origin.y)*scale;
 dx=clamp(dx,-X(b.xmin),1-X(b.xmax));dy=clamp(dy,-Y(b.ymin),1-Y(b.ymax));
 return selected.map(s=>({id:s.id,fragments:[{...s,width:clamp(s.width*scale,0.000001,1),points:s.points.map(p=>({...p,x:clamp(X(p.x)+dx),y:clamp(Y(p.y)+dy)}))}]}));
}
export function shapePoints(kind,start,end,{width=1,height=1}={}){
 const a={...start,pressure:start.pressure??.5},b={...end,pressure:end.pressure??.5},p=(x,y)=>({x:clamp(x),y:clamp(y),pressure:a.pressure});
 if(kind==='line')return [a,b];
 if(kind==='rectangle')return [a,p(b.x,a.y),b,p(a.x,b.y),a];
 if(kind==='ellipse'){const cx=(a.x+b.x)/2,cy=(a.y+b.y)/2,rx=Math.abs(a.x-b.x)/2,ry=Math.abs(a.y-b.y)/2;return Array.from({length:65},(_,i)=>p(cx+rx*Math.cos(i*Math.PI/32),cy+ry*Math.sin(i*Math.PI/32)));}
 if(kind==='arrow'){const angle=Math.atan2((b.y-a.y)*height,(b.x-a.x)*width),length=Math.min(22,Math.hypot((b.x-a.x)*width,(b.y-a.y)*height)*.3);return [a,b,p(b.x-length*Math.cos(angle-.5)/width,b.y-length*Math.sin(angle-.5)/height),b,p(b.x-length*Math.cos(angle+.5)/width,b.y-length*Math.sin(angle+.5)/height)];}
 throw Error('Unknown shape');
}
