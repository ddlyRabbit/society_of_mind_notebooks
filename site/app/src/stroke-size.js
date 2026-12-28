// How thick the pen, the pencil and the highlighter draw. Each keeps its own, on this device. A line stays as it was drawn.
import {renderInk,penStroke,MARKER_POINTS} from './ink.js';
const KEY='som-stroke-size-v1';
export const SIZED=Object.freeze(['pen','pencil','highlighter']),STEPS=7,NORMAL=3;
/** Every two steps double it: from about a third to four times the usual line. */
export const sizeFactor=step=>2**((step-NORMAL)/2);
export class StrokeSizes{
 constructor(store=globalThis.localStorage){this.store=store;let kept={};try{kept=JSON.parse(store.getItem(KEY)||'{}')||{};}catch{}this.steps=Object.fromEntries(SIZED.map(t=>[t,Number.isInteger(kept[t])&&kept[t]>=0&&kept[t]<=STEPS?kept[t]:NORMAL]));}
 of(tool){return this.steps[tool]??NORMAL;}
 factor(tool){return sizeFactor(this.of(tool));}
 set(tool,step){if(!SIZED.includes(tool))return;this.steps[tool]=Math.max(0,Math.min(STEPS,Math.round(step)));try{this.store.setItem(KEY,JSON.stringify(this.steps));}catch{/* only for this visit then */}}
}
const NAMES={pen:'Pen',pencil:'Pencil',highlighter:'Marker'};
/** A slider under the button, with the line it will draw. */
export function openStrokeSize(anchor,{tool,color,sizes,points=595.28,onChange=()=>{}}){
 const open=document.querySelector('.stroke-size');if(open){open.close();return;}
 const make=(tag,props={})=>Object.assign(document.createElement(tag),props),menu=make('div',{className:'stroke-size'}),sample=make('canvas'),slider=make('input',{type:'range',min:0,max:STEPS,step:1,value:sizes.of(tool)});menu.setAttribute('role','dialog');menu.setAttribute('aria-label',NAMES[tool]+' width');slider.setAttribute('aria-label',NAMES[tool]+' width');sample.setAttribute('aria-hidden','true');menu.append(sample,slider);
 const draw=()=>{
  const w=sample.clientWidth,h=sample.clientHeight,k=Math.min(3,devicePixelRatio||1),zoom=1.6;if(!w)return;sample.width=Math.round(w*k);sample.height=Math.round(h*k);
  // As thick as on a page that is shown a little larger than on paper.
  const base=tool==='highlighter'?MARKER_POINTS:penStroke({},1).width,width=base*zoom*sizes.factor(tool)/h,line=Array.from({length:40},(_,i)=>({x:.08+.84*i/39,y:.5+Math.sin(i/39*Math.PI*2)*.12,pressure:tool==='pencil'?.5:.625,...(tool==='pencil'?{tilt:10}:{})}));
  renderInk(sample.getContext('2d'),[{tool,color,width,points:line}],sample.width,sample.height);
 };
 const outside=e=>{if(!menu.contains(e.target)&&!anchor.contains(e.target))menu.close();},key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();menu.close();anchor.focus({preventScroll:true});}};
 menu.close=()=>{menu.remove();anchor.setAttribute('aria-expanded','false');document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',key,true);window.removeEventListener('resize',menu.close);};
 slider.oninput=()=>{sizes.set(tool,Number(slider.value));draw();onChange();};
 document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',key,true);window.addEventListener('resize',menu.close);document.body.append(menu);anchor.setAttribute('aria-expanded','true');
 const r=anchor.getBoundingClientRect();menu.style.left=Math.max(6,Math.min(innerWidth-menu.offsetWidth-6,r.left+r.width/2-menu.offsetWidth/2))+'px';menu.style.top=Math.min(innerHeight-menu.offsetHeight-6,r.bottom+6)+'px';draw();slider.focus({preventScroll:true});
}
