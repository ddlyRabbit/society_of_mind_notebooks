// Used both when serving the page and when its count changes in an open tab.
function availability(signups, places) {
  const left = Math.max(0, places - signups);
  return {
    invite: left ? 'Download Notebooks or open the web app. Connect Google Drive to sign up.' : 'Existing users can still sign in.',
    spots: left === 0 ? `All ${places} spots are taken.` :
      left === 1 ? 'Only 1 spot remains.' : `Only ${left} spots remain.`
  };
}
// The ink here is the app's own: nibWidth, fillNib, penStroke and renderInk are
// copied from web/src/ink.js, so a line drawn on this page looks as it does in the app.
const nibWidth=(s,p)=>s.width*Math.max(.2,p[2]*1.5);
const PEN_POINTS=1.8,MARKER_POINTS=14;
const penStroke=e=>({width:PEN_POINTS*1.6/1.5/595.28,pressure:e.pointerType==='pen'?(.4+1.2*Math.max(0,Math.min(1,e.pressure||0)))/1.6:1/1.6});
function fillNib(ctx,pts,radius,X,Y){
 let last=null;ctx.beginPath();
 for(const p of pts){const x=X(p),y=Y(p),r=radius(p);
  ctx.moveTo(x+r,y);for(let j=1;j<12;j++){const a=j*Math.PI/6;ctx.lineTo(x+r*Math.cos(a),y+r*Math.sin(a));}ctx.closePath();
  if(last){const a=Math.atan2(y-last.y,x-last.x),dx=Math.sin(a),dy=-Math.cos(a);ctx.moveTo(last.x+last.r*dx,last.y+last.r*dy);ctx.lineTo(x+r*dx,y+r*dy);ctx.lineTo(x-r*dx,y-r*dy);ctx.lineTo(last.x-last.r*dx,last.y-last.r*dy);ctx.closePath();}
  last={x,y,r};
 }ctx.fill();
}
const css=getComputedStyle(document.documentElement),probe=document.createElement('i');probe.hidden=true;document.body.append(probe);
const resolve=v=>{probe.style.color=v;const c=getComputedStyle(probe).color;return c;};
const TOKENS={ink:'var(--ink)',soft:'var(--soft)',plum:'var(--link)',amber:'var(--amber)',mark:'#FFC21F',moon:'var(--ink)'};
const still=matchMedia('(prefers-reduced-motion: reduce)'),$=(q,r=document)=>r.querySelector(q),$$=(q,r=document)=>[...r.querySelectorAll(q)];
const colour=c=>TOKENS[c]?resolve(TOKENS[c]):c;
/** Draws one stroke, or the part of it from point a to point b. box: where the unit square of the drawing sits. */
function draw(ctx,s,box,a=0,b=s.p.length){
 const pts=a||b<s.p.length?s.p.slice(Math.max(0,a-1),b):s.p;if(!pts.length)return;const X=p=>box.x+p[0]*box.w,Y=p=>box.y+p[1]*box.w,c=colour(s.c);ctx.fillStyle=ctx.strokeStyle=c;
 if(s.t==='m'){ctx.save();ctx.globalAlpha=.42;ctx.lineCap=ctx.lineJoin='round';ctx.lineWidth=s.width*box.w;ctx.beginPath();s.p.forEach((p,i)=>i?ctx.lineTo(X(p),Y(p)):ctx.moveTo(X(p),Y(p)));if(s.p.length===1)ctx.lineTo(X(s.p[0])+.01,Y(s.p[0]));ctx.stroke();ctx.restore();return;}
 fillNib(ctx,pts,p=>Math.max(.5,nibWidth(s,p)*box.w)/2,X,Y);
}
const unpack=d=>d.map(s=>({c:s[0],width:s[1]/1e5,p:s[2].reduce((o,n,i)=>{if(i%2===0)o.push([n/1e4,s[2][i+1]/1e4,.5+.14*Math.sin(Math.PI*(i/2)/Math.max(1,s[2].length/2-1))]);return o;},[])}));
const load=name=>fetch(new URL('ink/'+name+'.json',ROOT)).then(r=>r.json()).then(unpack);
const ROOT=new URL('.',document.currentScript?.src||$('script[data-root]').src);
function fit(canvas){const r=canvas.getBoundingClientRect(),d=Math.min(2.5,devicePixelRatio||1);canvas.width=Math.round(r.width*d);canvas.height=Math.round(r.height*d);const ctx=canvas.getContext('2d');ctx.setTransform(d,0,0,d,0,0);return {ctx,w:r.width,h:r.height};}
/** Writes the strokes at the speed of a hand. */
function play(strokes,paint,done,speed=1){
 const total=strokes.reduce((n,s)=>n+s.p.length+5,0),ms=Math.min(9000,total*5)/speed;let i=0,j=0,spent=0,t0=null,stop=false;
 const step=t=>{if(stop)return;t0??=t;const want=Math.min(total,(t-t0)/ms*total);while(spent<want&&i<strokes.length){const s=strokes[i],take=Math.min(s.p.length-j,Math.ceil(want-spent));if(take>0){paint(s,j,j+take);j+=take;spent+=take;}if(j>=s.p.length){spent+=5;i++;j=0;}}if(i<strokes.length)requestAnimationFrame(step);else done?.();};
 requestAnimationFrame(step);return ()=>{stop=true;};
}
/* A film never competes with the page itself for a slow connection. */
const loaded=new Promise(ok=>{const soon=()=>setTimeout(ok,500);if(document.readyState==='complete')soon();else addEventListener('load',soon,{once:true});});
const seen=(el,fn,opt={threshold:.25})=>{const o=new IntersectionObserver(es=>{if(es.some(e=>e.isIntersecting)){o.disconnect();fn();}},opt);o.observe(el);};
const calm=()=>still.matches||document.documentElement.classList.contains('still');

{ // Small drawings beside headings.
 for(const canvas of $$('canvas[data-ink]'))load(canvas.dataset.ink).then(strokes=>{let halt=null;
  const box=v=>{const a=Number(canvas.dataset.ratio||1),w=Math.min(v.w,v.h*a);return {x:(v.w-w)/2,y:(v.h-w/a)/2,w};};
  const all=()=>{halt?.();const v=fit(canvas),b=box(v);for(const s of strokes)draw(v.ctx,s,b);};
  if(calm())all();else seen(canvas,()=>{const v=fit(canvas),b=box(v);halt=play(strokes,(s,a,z)=>draw(v.ctx,s,b,a,z),()=>{halt=null;});});
  let w=canvas.clientWidth;const ro=new ResizeObserver(()=>{if(canvas.clientWidth!==w){w=canvas.clientWidth;all();}});ro.observe(canvas);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change',all);
 }).catch(()=>{});
}
{ // The hero: a drawing made in front of you, on a page you can write on too.
 const canvas=$('#pad'),hero=$('.hero'),art=$('.hero .art');
 if(canvas){let art0=[],mine=[],v=null,halt=null,live=null,tool='pen',c='ink',ready=false;
  const abox=()=>{const h=hero.getBoundingClientRect(),r=art.getBoundingClientRect();return {x:r.left-h.left,y:r.top-h.top,w:r.width};},page=()=>({x:0,y:0,w:v.w});
  const redraw=()=>{v=fit(canvas);if(ready)for(const s of art0)draw(v.ctx,s,abox());for(const s of mine)draw(v.ctx,s,page());if(live)draw(v.ctx,live,page());};
  const finish=()=>{halt?.();halt=null;ready=true;redraw();};
  load('moon').then(s=>{art0=s;v=fit(canvas);if(calm()){finish();return;}const b=abox();halt=play(art0,(s,a,z)=>draw(v.ctx,s,b,a,z),()=>{halt=null;ready=true;});}).catch(()=>{});
  const writing=on=>{hero.classList.toggle('writing',on);$('#write').setAttribute('aria-pressed',String(on));$('#write').textContent=on?'Put the pen down':'Pick up the pen';for(const b of $$('.pens [data-pen]'))b.hidden=!on;};
  $('#write').onclick=()=>writing(!hero.classList.contains('writing'));
  const pick=(t,k)=>{tool=t;c=k;for(const b of $$('.pens [data-pen]'))if(b.dataset.c)b.setAttribute('aria-pressed',String(b.dataset.pen===t&&b.dataset.c===k));};
  for(const b of $$('.pens [data-pen]'))b.onclick=()=>{const k=b.dataset.pen;if(k==='undo'){mine.pop();finish();}else if(k==='clear'){mine=[];ready=false;halt?.();halt=null;const keep=art0;art0=[];redraw();art0=keep;ready=false;}else pick(k,b.dataset.c);};
  const at=e=>{const r=canvas.getBoundingClientRect(),k=penStroke(e);return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.width,k.pressure];};
  hero.addEventListener('pointerdown',e=>{if(e.pointerType==='pen'&&!hero.classList.contains('writing')&&!e.target.closest('a,button'))writing(true);},true);
  canvas.addEventListener('pointerdown',e=>{if(!hero.classList.contains('writing')||e.button)return;e.preventDefault();if(halt)finish();canvas.setPointerCapture(e.pointerId);
   // Page width stands for an A4 sheet about 900 px wide, so the nib is the size it has in the app.
   const scale=Math.min(1,900/v.w);live={t:tool==='marker'?'m':'p',c,width:(tool==='marker'?MARKER_POINTS/595.28:penStroke(e).width)*scale,p:[at(e)]};draw(v.ctx,live,page());});
  canvas.addEventListener('pointermove',e=>{if(!live)return;const from=live.p.length;for(const m of e.getCoalescedEvents?.().length?e.getCoalescedEvents():[e])live.p.push(at(m));if(live.t==='m')redraw();else draw(v.ctx,live,page(),from,live.p.length);});
  const up=()=>{if(live){mine.push(live);live=null;}};canvas.addEventListener('pointerup',up);canvas.addEventListener('pointercancel',up);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&hero.classList.contains('writing')){writing(false);$('#write').focus();}});
  let w=innerWidth;const ro=new ResizeObserver(()=>{if(canvas.clientWidth!==w){w=canvas.clientWidth;if(art0.length)finish();}});ro.observe(canvas);matchMedia('(prefers-color-scheme: dark)').addEventListener('change',finish);pick('pen','ink');
 }
}
{ // The drawings of sending a page move only on screen, never with reduced motion, and can be stopped.
 for(const box of $$('.scene')){const b=$('.play',box);let stopped=calm(),near=false;const set=()=>{box.classList.toggle('go',near&&!stopped);b.textContent=stopped?'Play':'Pause';};b.hidden=calm();b.onclick=()=>{stopped=!stopped;set();};new IntersectionObserver(es=>{for(const e of es)near=e.isIntersecting;set();},{threshold:.35}).observe(box);set();}
}
{ // Films play only on screen, never with reduced motion, and can always be stopped.
 for(const box of $$('.film')){const f=$('video',box),b=$('.play',box);let asked=null;const label=()=>{b.textContent=f.paused?'Play':'Pause';};f.addEventListener('play',label);f.addEventListener('pause',label);
  // The picture stays until the film really moves: no flash, and nothing to wait for.
  for(const moving of ['playing','seeked'])f.addEventListener(moving,()=>box.classList.add('rolling'),{once:true});
  b.onclick=()=>{asked=f.paused;if(f.paused)void f.play();else f.pause();};label();
  let near=false;const o=new IntersectionObserver(es=>{for(const e of es){near=e.isIntersecting;if(near)void loaded.then(()=>{if(near&&asked!==false&&(!calm()||asked))f.play().catch(()=>{});});else if(!f.paused)f.pause();}},{threshold:.45});o.observe(box);
  // The steps beside a film light up as it plays. A press on one jumps there.
  const cue=$('.cue',box.parentElement);if(cue&&box.parentElement.classList.contains('show')){const items=$$('li',cue),at=items.map(i=>Number(i.dataset.at));
   const mark=()=>{let n=0;at.forEach((t,i)=>{if(f.currentTime>=t-.05)n=i;});items.forEach((x,i)=>x.classList.toggle('on',i===n));};
   items.forEach((x,i)=>{const h=$('h3',x),go=document.createElement('button');go.type='button';go.textContent=h.textContent;h.replaceChildren(go);go.onclick=()=>{const jump=()=>{f.currentTime=at[i]+.02;mark();};if(f.readyState)jump();else{f.addEventListener('loadedmetadata',jump,{once:true});f.load();}if(!calm()){asked=true;void f.play().catch(()=>{});}};});
   f.addEventListener('timeupdate',mark);f.addEventListener('seeked',mark);mark();}
  // One large point at a time: the old one leaves upwards as the next comes in, together with the film.
  const points=$$('.points li',box.parentElement);if(points.length&&box.parentElement.classList.contains('reelshow')){const at=points.map(p=>Number(p.dataset.at)),marks=$$('.marks button',box.parentElement);let raf=0;
   const now=()=>{const t=f.currentTime,end=f.duration||at.at(-1)+4;let n=0;at.forEach((a,i)=>{if(t>=a)n=i;});points.forEach((p,i)=>{p.className=i===n?'on':i<n?'past':'';});marks.forEach((m,i)=>{m.toggleAttribute('aria-current',i===n);m.firstElementChild.style.setProperty('--n',i<n?1:i>n?0:f.paused&&!t?1:Math.min(1,(t-at[i])/((at[i+1]??end)-at[i])));});};
   const run=()=>{now();raf=f.paused?0:requestAnimationFrame(run);};f.addEventListener('play',()=>{cancelAnimationFrame(raf);run();});f.addEventListener('seeked',now);
   marks.forEach((m,i)=>{m.onclick=()=>{const jump=()=>{f.currentTime=i?at[i]+.3:0;};if(f.readyState)jump();else{f.addEventListener('loadedmetadata',jump,{once:true});f.load();}if(!calm()){asked=true;void f.play().catch(()=>{});}};});now();}
 }
}
{ // One long notebook.
 const long=$('.long'),reel=$('.reel');
 if(long){const items=$$('.toc li'),img=$('img',reel),marks=items.map(i=>Number(i.dataset.at)),wide=matchMedia('(min-width:1001px)');
  const show=()=>{const at=(reel.scrollTop+reel.clientHeight*.4)/Math.max(1,img.clientHeight);let n=0;marks.forEach((m,i)=>{if(at>=m)n=i;});items.forEach((x,i)=>x.classList.toggle('on',i===n));};
  const link=()=>{if(calm()||!wide.matches)return;const r=long.getBoundingClientRect(),run=r.height-innerHeight;if(run>0)reel.scrollTop=Math.max(0,Math.min(1,-(r.top-66)/run))*(reel.scrollHeight-reel.clientHeight);};
  if(!calm()&&wide.matches)reel.style.overflow='hidden';addEventListener('scroll',link,{passive:true});reel.addEventListener('scroll',show,{passive:true});img.addEventListener('load',()=>{link();show();});link();show();}
}
{ // One download button, the right file for this computer.
 const u=navigator.userAgent,os=/Android|iPhone|iPad|iPod|CrOS/.test(u)||/Mac/.test(u)&&navigator.maxTouchPoints>1?'':/Windows/.test(u)?'windows':/Mac/.test(u)?'mac':'linux';
 const put=k=>{for(const a of $$('[data-os]')){const all=JSON.parse(a.dataset.os),[label,url]=all[k]||all.mac;const b=document.createElement(url?'a':'span');b.className=a.className;b.dataset.os=a.dataset.os;b.textContent=label;b.classList.toggle('soon',!url);if(url)b.href=url;a.replaceWith(b);}};
 if(os)put(os);
 // Only some browsers tell an Intel Mac from a newer one. The others get the newer one, with the Intel file listed below it.
 if(os==='mac')navigator.userAgentData?.getHighEntropyValues?.(['architecture']).then(v=>{if(v.architecture==='x86')put('macIntel');}).catch(()=>{});
}
{ // Tabs, with arrow keys.
 for(const list of $$('[role=tablist]')){const tabs=$$('[role=tab]',list),open=t=>{for(const x of tabs){const on=x===t;x.setAttribute('aria-selected',String(on));x.tabIndex=on?0:-1;document.getElementById(x.getAttribute('aria-controls')).hidden=!on;}};
  tabs.forEach((t,i)=>{t.onclick=()=>open(t);t.onkeydown=e=>{const n={ArrowRight:i+1,ArrowLeft:i-1,Home:0,End:tabs.length-1}[e.key];if(n===undefined)return;e.preventDefault();const to=tabs[(n+tabs.length)%tabs.length];open(to);to.focus();};});open(tabs[0]);}
 for(const r of $$('.ba input'))r.oninput=()=>r.parentElement.style.setProperty('--x',r.value+'%');
}
{ // How sync behaves: each device adds small entries, and nothing is overwritten.
 const lab=$('.lab');if(lab){const LINES=['Red torches, not white','Ask about the car park lights','Ten minutes per group','Bring the spare eyepiece','Hot chocolate at nine','Moon sets just after midnight'];
  let next=0,clock=0;const drive=[],devs=$$('.dev',lab).map(n=>({n,name:n.dataset.name,on:true,has:[],wait:[]})),status=$('[role=status]',lab);
  const li=(t,k)=>{const x=document.createElement('li');x.textContent=t;if(k)x.className=k;return x;};
  const paint=()=>{for(const d of devs){$('ul',d.n).replaceChildren(...[...d.has].sort((a,b)=>a.at-b.at).slice(-5).map(e=>li(e.text,(d.wait.includes(e)?'wait ':'')+(e.fresh===d?'new':''))));$('.net',d.n).textContent=d.on?'Online':'Offline';const b=$('.flip',d.n);b.textContent=d.on?'Go offline':'Go online';$('.add',d.n).disabled=false;}
   $('.drive ul',lab).replaceChildren(...drive.slice(-6).map(e=>li(e.file,e.fresh?'new':'')));for(const e of drive)e.fresh=null;};
  const sync=()=>{let sent=0,got=0;for(const d of devs)if(d.on){for(const e of d.wait.splice(0)){e.fresh=true;drive.push(e);sent++;}}for(const d of devs)if(d.on)for(const e of drive)if(!d.has.includes(e)){d.has.push(e);got++;}return [sent,got];};
  for(const d of devs){$('.add',d.n).onclick=()=>{const e={text:LINES[next++%LINES.length],at:++clock,file:'note '+String(clock).padStart(2,'0')+' from '+d.name.toLowerCase(),fresh:d};d.has.push(e);d.wait.push(e);const [s]=sync();status.textContent=d.on?'Saved on the '+d.name.toLowerCase()+', then copied to your Drive and the other device.':'Saved on the '+d.name.toLowerCase()+'. It waits there until it is online again.';paint();};
   $('.flip',d.n).onclick=()=>{d.on=!d.on;const [s,g]=sync();status.textContent=d.on?(s+g?'Back online. Both sets of notes were kept and put in order.':'Back online. Nothing was waiting.'):'The '+d.name.toLowerCase()+' is offline. Keep writing on it.';paint();};}
  for(const t of [0,1]){const d=devs[t],e={text:LINES[next++],at:++clock,file:'note 0'+clock+' from '+d.name.toLowerCase()};d.has.push(e);d.wait.push(e);}sync();for(const e of drive)e.fresh=null;paint();}
}
{const b=$('#menu'),n=$('.top nav');b.onclick=()=>{const on=n.classList.toggle('open');b.setAttribute('aria-expanded',String(on));b.textContent=on?'Close':'Menu';};n.addEventListener('click',e=>{if(e.target.closest('a')&&n.classList.contains('open'))b.click();});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&n.classList.contains('open')){b.click();b.focus();}});}
{ // Version, size and checksum of the newest downloads. Without an answer the page simply leaves them out.
 const at=$$('[data-newest],[data-sum]'),FIXED='/releases/download/notebooks-downloads/',links=$$('a[href*="'+FIXED+'"]');
 // GitHub may hand out the last version under a fixed address for a while. Under the version's own address it can't.
 // The list names the release a file is on. Without that it is the app's own one.
 const OWN={android:['notebooks-android-V','Notebooks-V.apk'],ubuntu:['notebooks-ubuntu-V','Notebooks-V-ubuntu-amd64.deb'],mac:['notebooks-mac-V','Notebooks-V-mac-apple-silicon.dmg'],windows:['notebooks-windows-V','Notebooks-V-windows.exe'],remarkable:['remarkable-vV','']};
 const own=(app,{version,tag},name)=>{const [t,file]=OWN[app].map(x=>(x||name).replace('V',version));return [tag||t,file];};
 if(at.length||links.length)fetch('/api/versions').then(r=>r.ok?r.json():{}).then(all=>{
  for(const a of links){const name=a.href.split(FIXED)[1],app=Object.keys(OWN).find(k=>all[k]?.files?.[name]);if(app)a.href=a.href.split(FIXED)[0]+'/releases/download/'+own(app,all[app],name).join('/');}
  for(const n of at){const [app,name]=(n.dataset.newest||n.dataset.sum).split(' '),v=all[app],f=v?.files?.[name];if(!f)continue;
  if(n.dataset.newest)n.textContent='Version '+v.version+', '+Math.round(f.size/1e6)+' MB';else $('code',n).textContent=(app==='mac'?'shasum -a 256 ':app==='windows'?'certutil -hashfile ':'sha256sum ')+own(app,v,name)[1]+(app==='windows'?' SHA256':'')+'\n'+f.sha256;n.hidden=false;}}).catch(()=>{});
}
// The live numbers: filled in when the page is sent, and looked at again while somebody reads it.
const numbers=$$('[data-live]');
if(numbers.length){const look=async()=>{if(document.hidden)return;try{const t=await (await fetch('/api/places',{cache:'no-store'})).json();if(!Number.isInteger(t.signups)||!Number.isInteger(t.places))return;const v={...availability(t.signups,t.places),installs:t.installs};for(const n of numbers)n.textContent=v[n.dataset.live];}catch{/* the numbers from before stay */}};setInterval(look,30000);document.addEventListener('visibilitychange',look);}
