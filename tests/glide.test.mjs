import test from 'node:test';import assert from 'node:assert/strict';
import {Glide,Speed,installTouchpadGlide} from '../web/src/glide.js';
function rig(top=1000,most=10000){
 let next=null,t=0,ended=0;const area={get scrollTop(){return this.v;},set scrollTop(v){this.v=Math.max(0,Math.min(most,Math.round(v)));},v:top,scrollLeft:0,on:{},addEventListener(k,f){this.on[k]=f;},removeEventListener(k){delete this.on[k];}};
 const g=new Glide(area,{frame:f=>{next=f;return 1;},drop:()=>{next=null;},now:()=>t,ended:()=>ended++});
 return {area,g,ended:()=>ended,run(ms=16,limit=1e6){let n=0;while(next&&n<limit){const f=next;next=null;t+=ms;f(t);n++;}return n*ms;}};
}
test('speed is that of the last moment, and none when held still before letting go',()=>{
 const s=new Speed();for(let i=0;i<=10;i++)s.add(i*10,0,i*20);assert.ok(Math.abs(s.at(100).y-2)<1e-9);assert.deepEqual(s.at(180),{x:0,y:0});
 const slow=new Speed();slow.add(0,0,0);slow.add(80,0,4);assert.deepEqual(slow.at(80),{x:0,y:0});
 // Turned around at the end: it goes where the finger went last.
 const back=new Speed();for(let i=0;i<=10;i++)back.add(i*10,0,i*20);for(let i=1;i<=10;i++)back.add(100+i*10,0,200-i*20);assert.ok(back.at(200).y<-1.5);
});
test('a page goes on after it is let go, slows down and stops, however fast the screen is',()=>{
 const ways=[8,16,33].map(ms=>{const r=rig();r.g.start({y:2});const took=r.run(ms);assert.equal(r.g.moving,false);assert.equal(r.ended(),1);return [r.area.scrollTop-1000,took];});
 for(const [far,took] of ways){assert.ok(far>780&&far<860,'far '+far);assert.ok(took>1200&&took<2600,'took '+took);}assert.ok(Math.abs(ways[0][0]-ways[2][0])<8);
});
test('it stops at the end of the paper, at a touch, and with another notebook',()=>{
 const end=rig(9900);end.g.start({y:4});assert.ok(end.run()<700);assert.equal(end.area.scrollTop,10000);
 const touch=rig();touch.g.start({y:3});touch.run(16,5);const at=touch.area.scrollTop;assert.equal(touch.g.stop(),true);touch.run();assert.equal(touch.area.scrollTop,at);assert.equal(touch.g.stop(),false);
 let same=true;const other=rig();other.g.start({y:3},{while:()=>same});other.run(16,4);same=false;const was=other.area.scrollTop;other.run();assert.equal(other.area.scrollTop,was);assert.equal(other.g.moving,false);
});
test('paper that grows above it does not throw it back',()=>{const r=rig();r.g.start({y:2});r.run(16,10);r.area.scrollTop+=500;r.run();assert.ok(r.area.scrollTop-1500>770&&r.area.scrollTop-1500<870);});
test('two fingers on a touchpad: on where the system stops dead, left alone where it glides or a wheel has notches',async()=>{
 const wait=ms=>new Promise(r=>setTimeout(r,ms)),store=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),m};};
 const send=async(r,list,more={})=>{let at=1000;for(const d of list)r.area.on.wheel?.({deltaX:0,deltaY:d,deltaMode:0,wheelDeltaY:-d*3,timeStamp:at+=16,...more});await wait(45);};
 const a=rig(),sa=store();installTouchpadGlide(a.area,a.g,{linux:true,store:sa});await send(a,Array(12).fill(30));assert.equal(a.g.moving,true);a.run();assert.ok(a.area.scrollTop>1600);
 const wheel=rig();installTouchpadGlide(wheel.area,wheel.g,{linux:true,store:store()});await send(wheel,[120,120,120],{wheelDeltaY:-120});assert.equal(wheel.g.moving,false);
 const own=rig(),so=store();installTouchpadGlide(own.area,own.g,{linux:true,store:so});await send(own,Array.from({length:60},(_,i)=>40*Math.exp(-i/12)));assert.equal(own.g.moving,false);assert.equal(own.area.on.wheel,undefined);assert.equal(so.m.size,1);
 const other=rig();installTouchpadGlide(other.area,other.g,{linux:false,store:store()});assert.equal(other.area.on.wheel,undefined);
});
