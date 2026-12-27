// Reversible local handwriting cleanup. Original vector ink is never erased.
// Finding lines and judging readings is Learn's page-cleanup.mjs, unchanged.
// Added here: every pen of this app, one colour per line, and staying clear of
// text and pictures already on the page.
import {planTextRegions as planLines,acceptedText as readAccepted,reconcileText,plainText,MAX_GROUPS} from '../page-cleanup.mjs';
const eligible=new Set(['pen','ballpoint','fountain','pencil']);
const overlap=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
function union(items){let x=1,y=1,X=0,Y=0;for(const b of items){x=Math.min(x,b.x);y=Math.min(y,b.y);X=Math.max(X,b.x+b.w);Y=Math.max(Y,b.y+b.h);}return{x,y,w:X-x,h:Y-y};}
export function planTextRegions(strokes,{objects=[]}={}){
 if(!Array.isArray(strokes)||strokes.length>5000||strokes.reduce((n,s)=>n+(s.points?.length||0),0)>2000000)return [];
 const byId=new Map(strokes.map(s=>[s.id,s])),colors=new Set(strokes.filter(s=>eligible.has(s.tool)&&!s.nonHandwriting).map(s=>s.color)),groups=[];
 for(const color of colors)groups.push(...planLines(strokes.map(s=>({id:s.id,points:s.points,width:s.width,nonHandwriting:s.nonHandwriting,tool:!eligible.has(s.tool)||s.color!==color&&!s.nonHandwriting?'excluded':'pen'}))));
 return groups.filter(g=>!objects.some(o=>overlap(g.geometry,o))).map(g=>({...g,strokes:g.ids.map(id=>byId.get(id))})).sort((a,b)=>a.geometry.y-b.geometry.y||a.geometry.x-b.geometry.x).slice(0,MAX_GROUPS);
}
export function acceptedText(result){
 // Equations and symbols stay in ink, whichever engine read them.
 const text=readAccepted(result);if(!text||text.replace(/[^\p{L}]/gu,'').length<2)return null;
 if(/[=±∓×÷∑∏∫√∞≈≠≤≥∂∇∈∉∧∨⊗⊕→←↔⇔^_{}<>\\]/u.test(text)||/\b\d+\s*[-+*/]\s*\d+\b/u.test(text)||/\b\p{L}\s*[-+*/]\s*\p{L}\b/u.test(text))return null;
 return text;
}
/** The text to use for a group of strokes, or null to leave the ink as it is. */
export function cleanReading(group,result){
 const read=acceptedText(result),text=read&&reconcileText(group,read);if(!text)return null;
 // The plain-writing check knows English letters only; other languages come from
 // the phone's own reader.
 return /[^\x00-\x7f’]/.test(text)&&result.accepted!==true||plainText(text,result.confidence??1)?text:null;
}
export async function buildPageCleanup(strokes,{recognize,objects=[],pageWidth,pageHeight,language='en-US',check=()=>true,onProgress=()=>{}}={}){
 const groups=planTextRegions(strokes,{objects}),lines=[];let failed=0;
 if(!groups.length)return {object:null,accepted:0,attempted:0};
 for(const [i,group] of groups.entries()){if(!check())return {object:null,cancelled:true,accepted:0,attempted:groups.length};onProgress(i+1,groups.length);
  try{const result=await recognize(group.strokes,{pageWidth,pageHeight,language}),text=cleanReading(group,result);if(text&&lines.reduce((n,l)=>n+l.text.length+1,0)+text.length<=15000&&lines.reduce((n,l)=>n+l.ids.length,0)+group.ids.length<=1600)lines.push({...group.geometry,text,ids:group.ids});}catch{failed++;}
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
