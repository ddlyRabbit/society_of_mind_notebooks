import {scrollJumps} from './scroll-jumps.js';
// The paper keeps its shared coordinates. Only gestures and editor chrome are local.
import {objectAt} from './objects.js';
import {numberLines,parseLine,parseInline,listMark,readCells} from './text-blocks.js';

const node=(tag,cls='',text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;};
const paths={
 space:'M4 3h16M4 21h16M12 7v10m-3-7 3-3 3 3m-6 4 3 3 3-3',
 meeting:'M4 10v4M8 6v12M12 9v6M16 4v16M20 8v8',
 type:'M4 7V4h16v3M12 4v16m-4 0h8',
 check:'M4 12l5 5L20 6',
 read:'M3 5h6q3 0 3 3 0-3 3-3h6v14h-6q-3 0-3 2 0-2-3-2H3zM12 8v13'
};
function glyph(key,icon){
 if(!paths[key])return icon(key);
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),p=document.createElementNS(svg.namespaceURI,'path');
 svg.setAttribute('class','ui-icon');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
 p.setAttribute('d',paths[key]);svg.append(p);return svg;
}
function command(title,run){
 const b=node('button');b.type='button';b.title=title;b.setAttribute('aria-label',title);b.onclick=run;return b;
}

export function installPhoneEditor({enabled,doc,page,area,bar,editor,pages,icon,prepare,insertSpace,meeting,ready,report,canEdit,afterGesture}){
 const tabs=bar.querySelector('.bar-tabs');
 const add=command('Insert here',()=>void choose().catch(report)),done=command('Done editing',()=>void editor.commitText().catch(report));
 add.id='phoneAdd';done.id='phoneDone';add.append(icon('plus'));done.append(glyph('check',icon));
 tabs.prepend(add);bar.querySelector('.history').prepend(done);
 for(const [key,label,symbol] of [['insert','Format text',null],['draw','Draw','pen'],['page','Page','pages']]){
  const b=tabs.querySelector('[data-show='+key+']');
  const original=node('span','regular-label',b.textContent),mini=node('span','phone-label');
  mini.append(symbol?icon(symbol):'Aa');b.replaceChildren(original,mini);b.title=label;
 }
 const reader=command('Read text',()=>void editor.commitText().then(read).catch(report));reader.append(glyph('read',icon),'Read text');reader.id='phoneRead';reader.dataset.tab='page';bar.querySelector('#findText').before(reader);
 const style=bar.querySelector('.style-row'),strip=node('div','phone-format');
 const ids=['textBold','textUnderline','textColor','bulletList','todoList','numberList','textSmaller','textSize','textLarger','textFont','heading1','heading2','heading3'];
 // Move the actual formatting controls so selection, changes and undo stay shared.
 const controls=ids.map(id=>{const b=document.getElementById(id),mark=document.createComment(id);b.before(mark);return {b,mark};});
 let compact=false;
 function layout(){
  const active=!!enabled();document.body.classList.toggle('phone-paper',active);
  if(compact!==active){
   compact=active;
   if(active){for(const {b} of controls)strip.append(b);style.prepend(strip);}
   else{for(const {b,mark} of controls)mark.after(b);strip.remove();bar.classList.remove('phone-typing');}
  }
  if(active)for(const b of tabs.querySelectorAll('[data-show]'))b.setAttribute('aria-label',b.title);
  else for(const b of tabs.querySelectorAll('[data-show]'))b.removeAttribute('aria-label');
  add.disabled=!canEdit();
 }
 // Keep only the active line above the soft keyboard. Never scroll while reading.
 function keepCaret(){
  const edit=editor.editing,sel=getSelection();
  if(!enabled()||!edit||!sel?.isCollapsed||!sel.rangeCount||!edit.lines.contains(sel.anchorNode))return;
  const r=sel.getRangeAt(0).getBoundingClientRect(),a=area.getBoundingClientRect();
  if(!r.height)return;
  const bottom=Math.min(a.bottom,window.visualViewport?.height||innerHeight);
  if(r.bottom>bottom-26)area.scrollTop+=r.bottom-bottom+26;
  else if(r.top<a.top+12)area.scrollTop+=r.top-a.top-12;
 }
 area.addEventListener('input',e=>{if(e.target.closest('.text-lines'))requestAnimationFrame(keepCaret);});
 window.visualViewport?.addEventListener('resize',()=>requestAnimationFrame(keepCaret));
 const sheet=node('dialog','phone-insert'),list=node('div','insert-options'),line=node('div','insert-point');
 sheet.setAttribute('aria-label','Insert here');
 const head=node('div','insert-head'),dismiss=command('Close',()=>sheet.close());
 dismiss.append(icon('close'));head.append(node('strong','','Insert here'),dismiss);
 sheet.append(head,list);document.body.append(sheet);
 sheet.addEventListener('pointerdown',e=>{if(e.target===sheet&&e.clientY<sheet.getBoundingClientRect().top)sheet.close();});
 sheet.addEventListener('close',()=>{line.remove();afterGesture();});
 function location(){
  const edit=editor.editing;
  if(edit){
   const y=Math.min(.99,edit.object.y+edit.box.offsetHeight/Math.max(1,editor.frame.clientHeight)+.025);
   return {id:edit.page,y,x:.06,key:pages.rowAt(edit.page,y)?.key};
  }
  const view=area.getBoundingClientRect(),mid=view.top+view.height*.36;
  const hit=pages.locate(view.left+view.width/2,mid);
  if(hit)return hit;
  const spot=pages.spotAt(mid-pages.root.getBoundingClientRect().top);
  const end=spot?.pageId==='@end',id=end?page().id:spot?.pageId||page().id,y=end ? .92 : spot?.y||.055;
  return {id,y,x:.06,key:pages.rowAt(id,y)?.key};
 }
 async function activate(hit,owner){
  await editor.commitText();
  if(owner!==doc()?.id||!canEdit())return false;
  const key=pages.rowAt(hit.id,hit.y)?.key;
  await pages.request(hit.id,true,key);
  return doc()?.id===owner&&page()?.id===hit.id&&ready()&&canEdit();
 }
 async function choose(hit=location()){
  const owner=doc()?.id;if(!owner||!await activate(hit,owner))return;
  prepare();editor.clearSelection();
  const y=pages.topOf(hit.id,hit.y);
  if(y!=null){line.style.top=y+'px';pages.root.append(line);}
  const options=[
   ['type','Text box',()=>editor.phoneText(hit)],
   ['space','Extra space',()=>insertSpace(hit)],
   ['meeting','Meeting',()=>meeting({pageId:hit.id,y:hit.y})],
   ['image','Image',()=>editor.pickImage(hit.y)],
   ['camera','Camera',()=>editor.takePhoto(hit.y)],
   ['table','Table',()=>editor.insertTable(3,3,hit.y)]
  ];
  list.replaceChildren();
  for(const [key,label,fn] of options){
   const b=command(label,()=>{sheet.close();if(owner===doc()?.id&&hit.id===page()?.id&&canEdit())Promise.resolve().then(fn).catch(report);});
   b.append(glyph(key,icon),label);list.append(b);
  }
  sheet.showModal();
 }
 // A text-only view lets a dense desktop page wrap naturally without moving its ink.
 const view=node('dialog','phone-reader');view.setAttribute('aria-label','Read text');document.body.append(view);
 const readerJumps=scrollJumps(view,{canShow:()=>view.open,report});
 view.onclose=()=>{readerJumps.hide();view.replaceChildren();afterGesture();};
 async function editLine(o,owner){
  view.close();
  if(!await activate({id:o.pageId,y:o.y},owner))return;
  const original=editor.objects.find(x=>x.id===o.id);
  if(!original||original.cleanup)return;
  prepare();area.scrollTop=Math.max(0,pages.topOf(o.pageId,o.y)-75);editor.openText(original);
 }
 function read(){
  const d=doc();if(!d||!enabled())return;
  const close=command('Close reading view',()=>view.close());close.append(icon('close'));
  const row=node('div','reader-head');row.append(node('span','','Read text'),close);
  view.replaceChildren(row,node('h1','',d.title));
  const positions=new Map(d.pages.map((p,i)=>[p.id,i]));
  const items=(d.objects||[]).filter(o=>positions.has(o.pageId)&&o.kind==='text').sort((a,b)=>positions.get(a.pageId)-positions.get(b.pageId)||a.y-b.y||a.x-b.x);
  if(!items.length)view.append(node('p','','There’s no typed text in this notebook yet.'));
  for(const o of items){
   const block=node('article');if(o.bold)block.style.fontWeight='650';if(o.italic)block.style.fontStyle='italic';
   if(canEdit()&&!o.cleanup){block.tabIndex=0;block.setAttribute('role','button');block.onclick=()=>void editLine(o,d.id).catch(report);block.onkeydown=e=>{if(e.key==='Enter')block.click();};}
   const text=o.table?readCells(o.text,o.table.widths.length).map(r=>r.join('   ·   ')).join('\n'):o.text;
   for(const l of numberLines(text.split('\n').map(parseLine))){
    const p=node(l.level?'h'+(l.level+1):'p');
    if(l.list){p.style.paddingLeft=(l.depth*16)+'px';p.append((l.list==='number'?listMark(l.n,l.depth):l.list==='todo'?(l.done?'☑':'☐'):'•')+' ');}
    for(const run of parseInline(l.text)){const span=node('span','',run.text);if(run.bold)span.style.fontWeight='700';if(run.underline)span.style.textDecoration='underline';p.append(span);}
    block.append(p);
   }
   view.append(block);
  }
  view.append(readerJumps.group);bar.classList.add('tools-folded');view.showModal();view.scrollTop=0;readerJumps.hide();
 }
 // Capture on the scroll area so the finger stays attached if a preview becomes active.
 let gesture=null,coast=0;
 function cancel(){
  cancelAnimationFrame(coast);const g=gesture;if(!g)return;
  gesture=null;clearTimeout(g.timer);
  if(g.insert)line.remove();
  if(g.drag)void editor.pointerUp({pointerId:g.id},true).catch(report);
  afterGesture();
 }
 const paper=e=>e.target.closest('#inkCanvas,.continuous-preview');
 area.addEventListener('contextmenu',e=>{if(enabled()&&paper(e))e.preventDefault();});
 area.addEventListener('pointerdown',e=>{
  cancelAnimationFrame(coast);
  if(!enabled()||e.pointerType!=='touch')return;
  if(gesture&&!e.isPrimary)cancel();
  if(!paper(e))return;
  e.stopPropagation();e.preventDefault();
  if(!e.isPrimary||gesture){cancel();return;}
  if(!ready())return;
  const hit=pages.locate(e.clientX,e.clientY);if(!hit)return;
  const g=gesture={id:e.pointerId,x:e.clientX,y:e.clientY,top:area.scrollTop,hit,owner:doc().id,last:e.clientY,at:e.timeStamp,speed:0};
  area.setPointerCapture(g.id);
  if(!canEdit())return;
  g.timer=setTimeout(async()=>{
   try{
    if(gesture!==g||g.scroll)return;
    if(!await activate(hit,g.owner)||gesture!==g||g.scroll)return;
    const found=objectAt(editor.objects.filter(o=>!o.paperBackground&&!o.cleanup),hit.x,hit.y);
    if(!found){
     g.insert=true;line.style.top=pages.topOf(hit.id,hit.y)+'px';pages.root.append(line);navigator.vibrate?.(12);return;
    }
    g.drag=true;editor.beginTouchDrag(found,hit,g.id,area);navigator.vibrate?.(15);
   }catch(err){cancel();report(err);}
  },420);
 },true);
 area.addEventListener('pointermove',e=>{
  const g=gesture;if(!g||e.pointerId!==g.id)return;
  if(g.drag){editor.pointerMove(e);return;}
  if(!g.scroll&&Math.hypot(e.clientX-g.x,e.clientY-g.y)<8)return;
  clearTimeout(g.timer);if(g.insert){g.insert=false;line.remove();}g.scroll=true;
  area.scrollTop=g.top+g.y-e.clientY;
  g.speed=Math.max(-2.6,Math.min(2.6,(g.last-e.clientY)/Math.max(8,e.timeStamp-g.at)));
  g.last=e.clientY;g.at=e.timeStamp;
 },true);
 area.addEventListener('pointerup',e=>{
  const g=gesture;if(!g||e.pointerId!==g.id)return;
  clearTimeout(g.timer);gesture=null;
  if(g.insert){line.remove();void choose(g.hit).catch(report);return;}
  if(g.drag){void editor.pointerUp(e).catch(report).finally(afterGesture);return;}
  if(g.scroll){
   if(e.timeStamp-g.at<70&&Math.abs(g.speed)>.2){
    let prev=performance.now();
    const frame=now=>{if(doc()?.id!==g.owner||!enabled())return;const dt=Math.min(34,now-prev);prev=now;area.scrollTop+=dt*g.speed;g.speed*=Math.exp(-dt/180);if(Math.abs(g.speed)>.08)coast=requestAnimationFrame(frame);};
    coast=requestAnimationFrame(frame);
   }
   afterGesture();return;
  }
  if(!canEdit()||Math.hypot(e.clientX-g.x,e.clientY-g.y)>=8)return;
  void (async()=>{
   if(!await activate(g.hit,g.owner))return;
   const found=objectAt(editor.objects.filter(o=>!o.paperBackground),g.hit.x,g.hit.y);
   if(!found&&bar.dataset.active==='draw'&&!bar.classList.contains('tools-folded'))return;
   prepare();
   if(found?.kind==='text'&&!found.cleanup)editor.clickAt(g.hit);
   else if(found){editor.selected=found.id;editor.positionSelection(found);}
   else if(editor.selected)editor.clearSelection();
   else editor.phoneText(g.hit);
  })().catch(report);
 },true);
 for(const name of ['pointercancel','lostpointercapture'])area.addEventListener(name,e=>{if(gesture?.id===e.pointerId)cancel();},true);
 window.addEventListener('blur',cancel);
 document.addEventListener('visibilitychange',()=>{if(document.hidden){cancel();view.close();sheet.close();}});
 return {layout,stopCoast:()=>cancelAnimationFrame(coast),blocking:()=>!!gesture?.scroll||sheet.open||view.open,close:()=>{cancel();sheet.close();view.close();}};
}
