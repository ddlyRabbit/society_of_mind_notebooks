// A page that is let go while moving goes on and slows down by itself. One glide for the finger, the hand tool and,
// where the browser has none of its own, two fingers on a touchpad.
const LONG=420,FASTEST=7,SLOWEST=.02,RECENT=90,REST=55;
/** How fast a drag is going, from where it was lately. at: ms, x and y: how far the page has been moved. */
export class Speed{
 constructor(){this.seen=[];}
 add(at,x,y){this.seen.push([at,x,y]);while(this.seen.length>2&&at-this.seen[0][0]>RECENT)this.seen.shift();}
 /** px per ms when let go at that time. Held still before letting go: none. */
 at(now){
  const a=this.seen[0],b=this.seen.at(-1);if(!a||a===b||now-b[0]>REST)return {x:0,y:0};
  const t=Math.max(8,b[0]-a[0]),limit=v=>Math.abs(v)<.12?0:Math.max(-FASTEST,Math.min(FASTEST,v));return {x:limit((b[1]-a[1])/t),y:limit((b[2]-a[2])/t)};
 }
}
export class Glide{
 constructor(area,{frame=f=>requestAnimationFrame(f),drop=id=>cancelAnimationFrame(id),now=()=>performance.now(),ended=()=>{}}={}){Object.assign(this,{area,frame,drop,now,ended,run:0,caught:null});}
 get moving(){return this.run!==0;}
 stop(){const was=this.moving;this.drop(this.run);this.run=0;if(was)this.ended();return was;}
 /** Any touch, click or key stops it. The finger that did is remembered: it stops the page and does nothing else. */
 guard(root=document){
  // Pages beside the active one are moved by the browser, which glides by its own means.
  let seen=-1e9;this.area.addEventListener('scroll',()=>{seen=this.now();},{passive:true});
  for(const name of ['pointerdown','keydown'])root.addEventListener(name,e=>{const moving=this.stop()||e.pointerType==='touch'&&this.now()-seen<50;this.caught=moving?e.pointerId??null:null;},true);return this;
 }
 start({x=0,y=0},{while:on=()=>true}={}){
  this.stop();if(Math.abs(x)<SLOWEST&&Math.abs(y)<SLOWEST)return false;
  // Where it is in fractions: a page moves by whole dots, and the last slow steps are smaller than one.
  const area=this.area,go={x:[x,area.scrollLeft,area.scrollLeft],y:[y,area.scrollTop,area.scrollTop]};let last=this.now(),still=0;
  const step=now=>{
   if(!on()){this.stop();return;}const dt=Math.max(0,Math.min(50,now-last));last=now;let moved=false;
   for(const [axis,key] of [['x','scrollLeft'],['y','scrollTop']]){
    const g=go[axis];if(!g[0])continue;const real=area[key];
    // Pages above it grew or shrank meanwhile, and the page was kept in place.
    if(Math.abs(real-g[2])>1)g[1]=real;
    const slow=Math.exp(-dt/LONG);g[1]+=g[0]*LONG*(1-slow);g[0]*=slow;area[key]=g[1];if(Math.abs(area[key]-real)>.01)moved=true;g[2]=area[key];if(Math.abs(g[0])<SLOWEST)g[0]=0;
   }
   still=moved||!dt?0:still+1;
   if(!go.x[0]&&!go.y[0]||still>6){this.stop();return;}this.run=this.frame(step);
  };
  this.run=this.frame(step);return true;
 }
}
const KNOWN='som-touchpad-glides';
/**
 * Chrome under X11 stops a page dead when two fingers leave the touchpad; other systems let it glide and report that as
 * more wheel turns that fade out. Once such a fading end was seen, this stays out of it for good.
 */
export function installTouchpadGlide(area,glide,{linux=/Linux/.test(globalThis.navigator?.platform||'')&&!/Android/.test(globalThis.navigator?.userAgent||'')&&!/Firefox/.test(globalThis.navigator?.userAgent||''),store=globalThis.localStorage}={}){
 let own=!linux;try{own||=store.getItem(KNOWN)==='1';}catch{/* asked again next time */}if(own)return ()=>{};
 let speed=null,at=0,x=0,y=0,timer=0,recent=[];
 const end=()=>{
  timer=0;const v=speed?.at(at)||{x:0,y:0},tail=recent.slice(-24);speed=null;
  // A glide of the system: many turns, each smaller than the one before, down to nothing.
  if(tail.length===24&&tail.every((d,i)=>!i||d<=tail[i-1]+.01)&&tail[23]<=2&&tail[0]>=tail[23]*3){own=true;try{store.setItem(KNOWN,'1');}catch{/* the same */}off();return;}
  glide.start(v);
 };
 const on=e=>{
  glide.stop();if(e.ctrlKey||e.metaKey||e.defaultPrevented)return;
  // A wheel with notches is not a touchpad: it goes line by line, and stops where it stops.
  if(e.deltaMode||e.wheelDeltaY&&Math.abs(e.wheelDeltaY)%120===0&&Math.abs(e.deltaY)>=50){clearTimeout(timer);timer=0;speed=null;return;}
  if(!speed||e.timeStamp-at>120){speed=new Speed();x=y=0;recent=[];speed.add(e.timeStamp-8,0,0);}
  at=e.timeStamp;x+=e.deltaX;y+=e.deltaY;speed.add(at,x,y);recent.push(Math.abs(e.deltaY));if(recent.length>60)recent.shift();clearTimeout(timer);timer=setTimeout(end,28);
 };
 const off=()=>{area.removeEventListener('wheel',on);clearTimeout(timer);};area.addEventListener('wheel',on,{passive:true});return off;
}
