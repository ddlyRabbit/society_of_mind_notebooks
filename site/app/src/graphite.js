// How a pencil line looks: darkest along its middle, fading to nothing without a step, and broken up by the tooth of the
// paper. Press harder and it gets darker and fills the grain; lean it over and it is broad and light.
// Every pixel keeps the darkest touch of the line, so neither slow drawing nor many samples make it blotchy.
// remarkable/src/graphite.cpp is the same in C++: change both, or one drawing looks different on two devices.
const clamp=v=>v<0?0:v>1?1:v,ease=t=>t*t*(3-2*t);
export const isPencil=s=>s.tool==='pencil';
/** 0 for a writing hand, 1 for the side of the lead. */
export const graphiteLean=p=>ease(clamp(((p.tilt||0)-30)/65));
export const graphiteWidth=p=>.45+.8*p.pressure+graphiteLean(p)*(2.8+2*p.pressure);
/** dark: along the middle. core: the part of the half width that is that dark; from there it fades. */
export function graphiteTouch(p){const t=graphiteLean(p);return {dark:clamp(.4+.58*p.pressure-t*(.1+.12*p.pressure)),core:(.12+.42*p.pressure)*(1-.35*t)};}
export const DARKEST=.9;
const TILE=256,TOOTH=1400,ROUGH=.5;
let tooth=null,shades=null;
/** The paper: 256 × 256 heights from 0 to 255, each as frequent as the next, that repeat without a seam. */
export function paperTooth(){
 if(tooth)return tooth;const n=TILE,at=(x,y)=>((y+n)%n)*n+(x+n)%n;let seed=0x1f3d5b79,v=new Float64Array(n*n);
 for(let i=0;i<v.length;i++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;v[i]=(seed>>>0)&1023;}
 const soften=(from,step)=>{const out=new Float64Array(n*n);for(let y=0;y<n;y++)for(let x=0;x<n;x++)out[at(x,y)]=4*from[at(x,y)]+2*(from[at(x-step,y)]+from[at(x+step,y)]+from[at(x,y-step)]+from[at(x,y+step)])+from[at(x-step,y-step)]+from[at(x+step,y-step)]+from[at(x-step,y+step)]+from[at(x+step,y+step)];return out;};
 // Fine grain on slightly uneven paper.
 const fine=soften(v,1),broad=soften(soften(fine,2),3),order=new Float64Array(n*n);for(let i=0;i<order.length;i++)order[i]=(fine[i]*256*3+broad[i])*65536+i;order.sort();
 tooth=new Uint8Array(n*n);for(let i=0;i<order.length;i++)tooth[order[i]%65536]=i>>8;return tooth;
}
/** Opacity for a darkness and a height of the paper, both 0 to 255. */
export function graphiteShades(){
 if(shades)return shades;shades=new Uint8Array(65536);
 for(let d=0;d<256;d++)for(let g=0;g<256;g++){const D=d/255;shades[d<<8|g]=Math.round(255*DARKEST*clamp(D+2*ROUGH*(g/255-.5)*D*(1-D)));}
 return shades;
}
/** One pencil line on a page of width × height pixels. add() takes the samples that are new, paint() draws it all. */
export class PencilLine{
 constructor(stroke,width,height){
  this.width=Math.round(width);this.height=Math.round(height);this.unit=stroke.width*Math.min(width,height);this.color=[1,3,5].map(i=>parseInt(stroke.color.slice(i,i+2),16));
  this.box=null;this.dark=null;this.last=null;this.taken=0;this.canvas=null;
 }
 sample(p){const {dark,core}=graphiteTouch(p);return {x:p.x*this.width,y:p.y*this.height,r:Math.max(.5,this.unit*graphiteWidth(p))/2+.5,dark:dark*255,core};}
 /** Room for these samples; what is there already keeps its place. spare: room around it, for a line that goes on. */
 reach(samples,spare){
  let [a,b,c,d]=this.box||[Infinity,Infinity,-Infinity,-Infinity];const was=[a,b,c,d].join();
  for(const s of samples){if(s.x-s.r<a)a=s.x-s.r-spare;if(s.y-s.r<b)b=s.y-s.r-spare;if(s.x+s.r>c)c=s.x+s.r+spare;if(s.y+s.r>d)d=s.y+s.r+spare;}
  const next=[Math.max(0,Math.floor(a)),Math.max(0,Math.floor(b)),Math.min(this.width,Math.ceil(c)),Math.min(this.height,Math.ceil(d))];if(next.join()===was)return true;if(next[2]<=next[0]||next[3]<=next[1])return false;
  const w=next[2]-next[0],h=next[3]-next[1],dark=new Uint8Array(w*h);
  if(this.dark){const [x,y,x2,y2]=this.box,old=x2-x;for(let row=0;row<y2-y;row++)dark.set(this.dark.subarray(row*old,(row+1)*old),(row+y-next[1])*w+x-next[0]);}
  const before=this.canvas,box=this.box;this.box=next;this.dark=dark;this.canvas=null;if(before){this.canvas=sheet(w,h);this.canvas.getContext('2d').drawImage(before,box[0]-next[0],box[1]-next[1]);}
  return true;
 }
 /** Returns the part that changed, as [left, top, right, bottom], or null. */
 add(points,spare=0){
  const fresh=[];let last=this.last;
  for(;this.taken<points.length;this.taken++){const s=this.sample(points[this.taken]);
   // A sample on top of the last one adds nothing to see.
   if(last&&Math.hypot(s.x-last.x,s.y-last.y)<Math.max(.3,.12*Math.min(s.r,last.r))&&Math.abs(s.r-last.r)<.08*last.r&&Math.abs(s.dark-last.dark)<6)continue;fresh.push(s);last=s;}
  if(!fresh.length||!this.reach(fresh,spare))return null;
  let changed=null;for(const s of fresh){const part=this.touch(this.last||s,s);this.last=s;if(part)changed=changed?[Math.min(changed[0],part[0]),Math.min(changed[1],part[1]),Math.max(changed[2],part[2]),Math.max(changed[3],part[3])]:part;}
  return changed;
 }
 touch(a,b){
  const [left,top,right,bottom]=this.box,w=right-left,x0=Math.max(left,Math.floor(Math.min(a.x-a.r,b.x-b.r))),y0=Math.max(top,Math.floor(Math.min(a.y-a.r,b.y-b.r))),x1=Math.min(right,Math.ceil(Math.max(a.x+a.r,b.x+b.r))),y1=Math.min(bottom,Math.ceil(Math.max(a.y+a.r,b.y+b.r)));if(x1<=x0||y1<=y0)return null;
  const dx=b.x-a.x,dy=b.y-a.y,span=dx*dx+dy*dy,most=Math.max(a.r,b.r);
  for(let y=y0;y<y1;y++){const py=y+.5-a.y;let i=(y-top)*w+x0-left;
   for(let x=x0;x<x1;x++,i++){
    const px=x+.5-a.x;let t=span?(px*dx+py*dy)/span:0;t=t<0?0:t>1?1:t;const ex=px-t*dx,ey=py-t*dy,far=ex*ex+ey*ey;if(far>=most*most)continue;
    const r=a.r+t*(b.r-a.r),q=Math.sqrt(far)/r;if(q>=1)continue;const core=a.core+t*(b.core-a.core);let d=a.dark+t*(b.dark-a.dark);if(q>core){const f=(q-core)/(1-core);d*=1-f*f*(3-2*f);}
    if(d>this.dark[i])this.dark[i]=d+.5;
   }}
  return [x0,y0,x1,y1];
 }
 /** Opacity of each pixel in a part of the page: the line on the paper's own grain, which stays where it is. */
 opacity([x0,y0,x1,y1],set){
  const grain=paperTooth(),shade=graphiteShades(),[left,top,right]=this.box,w=right-left,k=TOOTH/Math.min(this.width,this.height),n=x1-x0,col=new Int32Array(n),next=new Int32Array(n),mix=new Float64Array(n);
  for(let i=0;i<n;i++){const u=(x0+i+.5)*k,f=Math.floor(u);col[i]=f&255;next[i]=f+1&255;mix[i]=u-f;}
  for(let y=y0,o=0;y<y1;y++){const v=(y+.5)*k,f=Math.floor(v),g=v-f,rowA=(f&255)<<8,rowB=(f+1&255)<<8;let i=(y-top)*w+x0-left;
   for(let x=0;x<n;x++,i++,o++){const d=this.dark[i];if(!d){set(o,0);continue;}const m=mix[x],p=grain[rowA|col[x]],q=grain[rowB|col[x]],up=p+m*(grain[rowA|next[x]]-p),low=q+m*(grain[rowB|next[x]]-q);set(o,shade[d<<8|(up+g*(low-up)+.5)]);}}
 }
 paint(ctx,part=this.box){
  if(!this.box)return;const [left,top,right,bottom]=this.box;this.canvas||=sheet(right-left,bottom-top);
  if(part){const w=part[2]-part[0],h=part[3]-part[1],img=new ImageData(w,h),data=img.data,[r,g,b]=this.color;this.opacity(part,(i,a)=>{if(a){i*=4;data[i]=r;data[i+1]=g;data[i+2]=b;data[i+3]=a;}});this.canvas.getContext('2d').putImageData(img,part[0]-left,part[1]-top);}
  ctx.drawImage(this.canvas,left,top);
 }
}
function sheet(w,h){if(typeof OffscreenCanvas==='function')return new OffscreenCanvas(w,h);const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
// The line being drawn is kept while it grows, so each move only draws what is new.
const growing=new WeakMap();
export function drawPencil(ctx,stroke,width,height,{live=false}={}){
 let line=live&&growing.get(stroke.points);if(!line||line.width!==Math.round(width)||line.height!==Math.round(height)||line.taken>stroke.points.length)line=new PencilLine(stroke,width,height);
 const part=line.add(stroke.points,live?96:0);if(live)growing.set(stroke.points,line);ctx.globalAlpha=1;line.paint(ctx,part);
}
