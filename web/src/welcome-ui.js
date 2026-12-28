// The first start, in two screens and the library itself: a notebook being written in, one choice, and there it is.
// Nothing is asked twice, nothing needs an account, and nothing of it stays on the screen afterwards.
import {PERSONAS} from './starter-notebooks.js';
import {WELCOME_ART,DRAWN} from './welcome-art.js';
import {drawPaper} from './paper.js';
import {renderInk} from './ink.js';
import {ensureFonts} from './fonts.js';

const NS='http://www.w3.org/2000/svg';
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;};
const svg=(d,cls,box='0 0 24 24')=>{const s=document.createElementNS(NS,'svg');s.setAttribute('viewBox',box);s.setAttribute('class',cls);s.setAttribute('aria-hidden','true');for(const [i,one] of [].concat(d).entries()){const p=document.createElementNS(NS,'path');p.setAttribute('d',one);if(i)p.setAttribute('class','soft');s.append(p);}return s;};
const FOLDER='M3 7h6l2 2h10v10H3z',NOTE='M6 4h12v16H6zM10 4v16';

/** The page that writes itself. Returns a function that finishes it at once. */
function writePage(box,still){
 const canvas=el('canvas'),pen=svg('M4 28 7 19 24 2l6 6L13 25zM20 6l6 6','hello-pen','0 0 32 32');box.append(canvas,pen);
 const strokes=WELCOME_ART.map(([c,w,f])=>({tool:'pen',nonHandwriting:false,color:{ink:'#1c1e2a',soft:'#8a8794',plum:'#4d418d'}[c]||'#1c1e2a',width:w/1e5,points:Array.from({length:f.length/2},(_,i)=>({x:f[i*2]/1e4,y:f[i*2+1]/1e4,pressure:.62}))}));
 let halt=false,frame=0,i=0,j=0;
 const setup=()=>{
  const r=box.getBoundingClientRect(),d=Math.min(2.5,devicePixelRatio||1),W=Math.round(r.width*d),H=Math.round(r.height*d);canvas.width=W;canvas.height=H;const x=canvas.getContext('2d');drawPaper(x,W,H,'ruled',{width:595.28,height:595.28*H/W,spacing:19,margin:37,color:'#fffdf8'});
  const side=Math.min(W*.84,H*.86),at={x:(W-side*.86)/2,y:H*.17};return {x,W,H,d,side,at};};
 let v=setup();
 // Only the new part of the name each time: drawn over itself its edges turn rough.
 let shown=0;const title=part=>{const {x,W,H}=v,size=Math.max(20,H*.1),from=shown?Math.floor(W*(.09+.45*shown)):0,to=Math.floor(W*(.09+.45*part));if(to<=from)return;shown=part;x.save();x.beginPath();x.rect(from,0,to-from,H*.18);x.clip();x.font='700 '+size+'px Caveat, cursive';x.textBaseline='alphabetic';x.fillStyle='#1c1e2a';x.fillText('The Moon',W*.09,H*.135);x.restore();};
 const part=(s,a,b)=>{const {x,side,at}=v;x.save();x.translate(at.x,at.y);renderInk(x,[{...s,points:s.points.slice(Math.max(0,a-1),b)}],side,side);x.restore();};
 const place=p=>{pen.style.transform=`translate(${(v.at.x+p.x*v.side)/v.d}px,${(v.at.y+p.y*v.side)/v.d-30}px)`;};
 const whole=()=>{v=setup();shown=0;title(1);for(const s of strokes)part(s,0,s.points.length);pen.style.opacity=0;};
 const finish=()=>{if(halt)return;halt=true;cancelAnimationFrame(frame);whole();};
 let width=box.clientWidth;const ro=new ResizeObserver(()=>{if(box.clientWidth!==width){width=box.clientWidth;halt=false;finish();}});ro.observe(box);
 if(still)finish();
 else void ensureFonts(['handwriting']).catch(()=>{}).then(()=>{
  // The title first, then every stroke at the speed of a hand.
  const total=strokes.reduce((n,s)=>n+s.points.length+3,0),NAME=650,DRAW=4200;let t0=null,spent=0,last=null;
  const step=t=>{if(halt)return;t0??=t;const now=t-t0;if(now<NAME){title(now/NAME);frame=requestAnimationFrame(step);return;}if(!last)title(1);
   const want=Math.min(total,(now-NAME)/DRAW*total);while(spent<want&&i<strokes.length){const s=strokes[i],take=Math.min(s.points.length-j,Math.ceil(want-spent));if(take>0){part(s,j,j+take);j+=take;spent+=take;last=s.points[j-1];}if(j>=s.points.length){spent+=3;i++;j=0;}}
   if(last){pen.style.opacity=1;place(last);}else last={x:0,y:0};if(i<strokes.length)frame=requestAnimationFrame(step);else{halt=true;pen.style.opacity=0;}};
  frame=requestAnimationFrame(step);
 });
 return {finish,stop(){halt=true;cancelAnimationFrame(frame);ro.disconnect();}};
}
function shelf(p){
 // What the library will look like, small.
 const box=el('span','hello-shelf'),row=(icon,text)=>{const r=el('span');r.append(svg(icon,'hello-glyph'),el('span','',text));box.append(r);};
 for(const b of p.loose)row(NOTE,b.title);for(const [name] of p.folders)row(FOLDER,name);return box;
}
/**
 * choose(persona or null) makes the notebooks; signIn(), where there is an account to sign in to, answers
 * 'found' when the person's own notebooks came, or 'empty'.
 */
export function openWelcome({choose,signIn=null,report=console.error}){
 const dialog=el('dialog','hello'),still=matchMedia('(prefers-reduced-motion:reduce)').matches;let art=null,busy=false,done=false,screen=0;
 const button=(text,cls,run)=>{const b=el('button',cls,text);b.type='button';b.onclick=()=>void run();return b;},note=el('p','hello-note');note.setAttribute('role','status');
 const hold=on=>{busy=on;dialog.classList.toggle('busy',on);for(const b of dialog.querySelectorAll('button'))b.disabled=on;};
 const close=()=>{done=true;art?.stop();dialog.close();dialog.remove();};
 async function finish(persona){
  if(busy)return;hold(true);note.textContent='';try{await choose(persona);close();}catch(e){hold(false);note.textContent=String(e?.message||'That didn’t work. Try again.');}
 }
 function first(){
  screen=1;const page=el('div','hello-page'),text=el('div','hello-text'),title=el('h1','','A place for your thoughts.');title.id='helloTitle';
  text.append(title,el('p','','Write, draw, type and record, all in one notebook.'),button('Get started','primary',second));
  if(signIn){const link=button('I already have notebooks','link',()=>already(link));link.disabled=asking;text.append(link);}text.append(note);
  const wrap=el('div','hello-first');wrap.append(page,text);dialog.replaceChildren(wrap);art?.stop();art=writePage(page,still);text.querySelector('button').focus({preventScroll:true});
 }
 // Signing in happens elsewhere and may never be finished, so the other way on stays open meanwhile.
 let asking=false;
 async function already(link){
  if(busy||asking)return;asking=true;link.disabled=true;note.textContent='Finish signing in, then come back here.';
  try{const found=await signIn(text=>{if(screen===1)note.textContent=text;});if(done||busy)return;if(found==='found'){close();return;}if(screen===1){note.textContent='';if(found==='empty')second();}}
  catch(e){if(!done&&screen===1)note.textContent=String(e?.message||'That didn’t work. Try again.');}
  finally{asking=false;link.disabled=false;}
 }
 function second(){
  screen=2;art?.stop();art=null;const wrap=el('div','hello-second'),title=el('h1','','What will you use it for?'),grid=el('div','hello-grid');title.id='helloTitle';title.tabIndex=-1;note.textContent='';
  for(const p of PERSONAS){const b=button('','hello-card',()=>finish(p.id)),head=el('span','hello-name');head.append(el('strong','',p.name),el('span','',p.line));b.append(svg(DRAWN[p.id],'hello-drawn','0 0 64 64'),head,shelf(p));b.dataset.persona=p.id;grid.append(b);}
  wrap.append(title,grid,button('Skip','link',()=>finish(null)),note);dialog.replaceChildren(wrap);title.focus({preventScroll:true});
 }
 dialog.setAttribute('aria-labelledby','helloTitle');
 // Back and Escape go back one screen; they never leave someone in an empty app by accident.
 const back=()=>{if(!busy&&screen===2)first();};
 dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();back();}});dialog.addEventListener('cancel',e=>{e.preventDefault();back();});
 // A browser may close a dialog all the same, for example on a phone's Back before anything was touched.
 dialog.addEventListener('close',()=>{if(!done){dialog.showModal();back();}});
 dialog.addEventListener('pointerdown',e=>{if(screen===1&&!e.target.closest('button'))art?.finish();});
 document.body.append(dialog);dialog.showModal();first();return {close,get open(){return !done;}};
}
