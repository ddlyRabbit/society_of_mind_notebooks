import {mergeText,BOTH_KEPT} from './keep-both.js';
import {suggestedFields} from './meeting-details.js';
// Title and participants of a meeting. Type with keyboard or touch, or write
// with a pen: pen strokes are kept as ink and also read into text on-device.
import {renderInk} from './ink.js';
import {searchRecognizer} from './search-content.js';
export const MEETING_INFO='meetingInfo',HEADER='header';
const FIELDS=[['title','Title','Meeting title'],['participants','Participants','Who is here?']],RATIO=14; // field is RATIO times wider than tall
const pack=points=>points.map(p=>[p.x,p.y,p.pressure].map(n=>Math.round(n*1e4)).join(',')).join(';');
const unpack=text=>String(text).split(';').map(t=>{const [x,y,p]=t.split(',').map(n=>Number(n)/1e4);return {x,y,pressure:p};}).filter(p=>[p.x,p.y,p.pressure].every(Number.isFinite));
const strokeOf=points=>({tool:'pen',color:'#202020',width:.045,points});
/** Typed text wins; otherwise what was read from the handwriting. */
// Derived defaults stay on the summary. They never write over a header
// edited on another device or cover unrecognised handwriting.
export function meetingInfo(records){
 const h=records?.[MEETING_INFO]?.[HEADER]||{},auto=suggestedFields(records||{});
 const value=k=>(h[k]||h.read?.[k]||(!h.ink?.[k]?.length&&!h.manual?.[k]&&auto[k])||'').trim();
 return {title:value('title'),participants:value('participants')};
}
/** What stands in the two fields: typed words, and handwriting as lines of {x,y} from 0 to 1. */
export function meetingFields(records){
 const h=records?.[MEETING_INFO]?.[HEADER]||{},auto=suggestedFields(records||{});
 return Object.fromEntries(FIELDS.map(([k])=>{const ink=(h.ink?.[k]||[]).map(unpack).filter(p=>p.length);return [k,{text:String(h[k]||(!ink.length&&!h.manual?.[k]&&auto[k])||'').trim(),ink}];}));
}
export function mountMeetingHeader({get,defaults=()=>({}),save,canWrite,signal,report,note=()=>{}}){
 const host=document.createElement('div');host.className='meeting-fields';const draws=[];
 const change=async(field,patch)=>{await save(newest=>{const old=newest||{};return {...old,...patch(old)};});};
 for(const [key,label,hint] of FIELDS){
  const row=document.createElement('label'),name=document.createElement('span'),pad=document.createElement('div'),input=document.createElement('input'),canvas=document.createElement('canvas'),clear=document.createElement('button');
  row.className='meeting-field';name.textContent=label;pad.className='meeting-pad';input.maxLength=300;input.disabled=!canWrite();input.setAttribute('aria-label',label);canvas.setAttribute('aria-hidden','true');clear.type='button';clear.textContent='×';clear.title='Erase handwriting';clear.setAttribute('aria-label','Erase handwritten '+label.toLowerCase());
  pad.append(input,canvas,clear);row.append(name,pad);host.append(row);
  let live=null,timer=0,was='',saving=0;const ink=()=>get()?.ink?.[key]||[];
  const draw=()=>{const w=pad.clientWidth,h=pad.clientHeight,r=Math.min(3,devicePixelRatio||1);if(!w)return;if(canvas.width!==Math.round(w*r)){canvas.width=Math.round(w*r);canvas.height=Math.round(h*r);}const c=canvas.getContext('2d');c.clearRect(0,0,canvas.width,canvas.height);renderInk(c,[...ink().map(t=>strokeOf(unpack(t))),...(live?[strokeOf(live)]:[])],canvas.width,canvas.height);const has=ink().length>0||!!live;clear.hidden=!has||!canWrite();input.placeholder=has?'':hint;};
  const sync=()=>{if(document.activeElement!==input)input.value=was=get()?.[key]||(ink().length?'':defaults()[key]||'');draw();};draws.push(sync);
  // Saved shortly after the last letter, so Contents follows and closing the page loses nothing.
  let typed=0;const keep=()=>{clearTimeout(typed);const text=input.value.trim(),before=was;if(!canWrite()||signal?.aborted||text===before.trim())return;was=text;saving++;let both=false;
   // Measured against what stood here. A suggestion that came meanwhile is no edit; words typed on another device are.
   void change(key,old=>{const merged=mergeText(before,old[key]||before,text);both=merged.both;return {[key]:merged.text,manual:{...old.manual,[key]:true}};}).then(()=>{saving--;sync();if(both)note(BOTH_KEPT);}).catch(e=>{saving--;if(was===text)was=before;report(e);});};
  // What came in while the field was open shows once it is left.
  input.onblur=()=>{if(!saving)sync();};
  input.oninput=()=>{clearTimeout(typed);typed=setTimeout(keep,600);};input.onchange=keep;signal?.addEventListener('abort',()=>clearTimeout(typed),{once:true});input.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter')input.blur();};
  const read=()=>{clearTimeout(timer);timer=setTimeout(async()=>{const strokes=ink().map(t=>strokeOf(unpack(t)));if(!strokes.length||signal?.aborted)return;let engine=null;try{engine=await searchRecognizer('en-US',signal);const r=await engine?.recognize(strokes,{pageWidth:100*RATIO,pageHeight:100});const text=String(r?.text||'').trim();if(text&&!signal?.aborted)await change(key,old=>({read:{...(old.read||{}),[key]:text}}));}catch{/* The ink itself is saved; reading it is optional. */}finally{engine?.stop?.();}},1500);};
  clear.onclick=e=>{e.preventDefault();clearTimeout(timer);void change(key,old=>({ink:{...(old.ink||{}),[key]:[]},read:{...(old.read||{}),[key]:''}})).then(draw).catch(report);};
  // A pen that moves is writing; a pen or finger that taps wants the keyboard.
  pad.addEventListener('pointerdown',e=>{
   if(e.pointerType!=='pen'||e.button!==0||!canWrite()||e.target===clear)return;const id=e.pointerId,at=m=>{const r=pad.getBoundingClientRect();return {x:Math.max(0,Math.min(1,(m.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(m.clientY-r.top)/r.height)),pressure:(.4+1.2*Math.min(1,m.pressure||.5))/1.6};};
   e.preventDefault();pad.setPointerCapture(id);const start={x:e.clientX,y:e.clientY};live=[at(e)];let moved=false;
   const move=m=>{if(m.pointerId!==id)return;for(const x of m.getCoalescedEvents?.()||[m])live.push(at(x));if(Math.hypot(m.clientX-start.x,m.clientY-start.y)>4)moved=true;if(moved)draw();},
   end=m=>{if(m.pointerId!==id)return;pad.removeEventListener('pointermove',move);pad.removeEventListener('pointerup',end);pad.removeEventListener('pointercancel',end);const points=live;live=null;if(!moved){draw();if(m.type==='pointerup')input.focus();return;}void change(key,old=>({ink:{...(old.ink||{}),[key]:[...(old.ink?.[key]||[]),pack(points)].slice(-400)}})).then(()=>{draw();read();}).catch(report);};
   pad.addEventListener('pointermove',move);pad.addEventListener('pointerup',end);pad.addEventListener('pointercancel',end);
  });
  const size=new ResizeObserver(draw);size.observe(pad);signal?.addEventListener('abort',()=>{size.disconnect();clearTimeout(timer);},{once:true});
 }
 return {element:host,sync:()=>draws.forEach(f=>f())};
}
