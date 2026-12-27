import {fields,speakerOf} from './meeting-details.js';
import {normalizeText} from './meeting-model.js';
import {rosterEntries,rosterRecord,speakerName,assignmentFor,SPEAKERS} from './meeting-speakers.js';

const node=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;n.className=cls;return n;};
function tool(text,label,run){
 const b=node('button',text,'meeting-edit-tool');b.type='button';b.title=label;b.setAttribute('aria-label',label);
 b.onclick=e=>{e.preventDefault();e.stopPropagation();run();};return b;
}
export function summaryEditor(summary,{parent,card,editable,save,report}){
 // Serialize writes against the version actually shown. A simultaneous edit
 // elsewhere must cause a conflict, never a replacement of unseen text.
 let base=summary,queued=Promise.resolve(),changed=new Set(),timer,failed=false;
 const lists=Object.fromEntries(fields.map(([,k])=>[k,structuredClone(summary[k]||[])]));
 const snapshot=()=>Object.fromEntries(fields.map(([,k])=>[k,lists[k].filter(r=>r.text.trim()).map(r=>({...r}))]));
 function flush(){
  clearTimeout(timer);
  if(!changed.size||failed)return;
  const keys=[...changed],data=snapshot();changed.clear();
  queued=queued.then(async()=>{
   if(failed)return;
   const next={...base,...data,edited:true,editedParts:[...new Set([...(base.editedParts||[]),...keys])]};
   await save(next,base);base=next;
  }).catch(error=>{failed=true;report(error);});
 }
 function toggle(){
  const editing=parent.classList.toggle('editing-summary');
  edit.textContent=editing?'Done':'Edit';
  edit.setAttribute('aria-label',editing?'Finish editing summary':'Edit summary');
  if(!editing)flush();
 }
 const edit=tool('Edit','Edit summary',toggle);
 if(editable)parent.querySelector('summary').querySelector('span').after(edit);
 const parts=card?node('div','','meeting-parts'):parent;if(card)parent.append(parts);
 for(const [title,key,empty] of fields){
  const rows=lists[key],part=node('div','','meeting-part');part.dataset.part=key;parts.append(part);
  const head=node('h4',title),list=node('ul'),placeholder=node('p',empty,'muted');
  part.append(head,list,placeholder);
  function draw(focus=-1){
   list.replaceChildren();placeholder.hidden=!!rows.length;list.hidden=!rows.length;
   rows.forEach((row,i)=>{
    const item=node('li'),point=node('span',row.text,'meeting-point');item.append(point);list.append(item);
    if(!editable)return;
    point.contentEditable='plaintext-only';point.setAttribute('role','textbox');point.setAttribute('aria-label',title+' '+(i+1));
    point.oninput=()=>{
     row.text=normalizeText(point.textContent,4000);
     changed.add(key);clearTimeout(timer);timer=setTimeout(flush,450);
    };
    point.onblur=()=>{flush();if(!row.text&&!point.textContent.trim())queueMicrotask(()=>{
     if(rows.includes(row)&&!row.text&&!part.contains(document.activeElement)){rows.splice(rows.indexOf(row),1);draw();}
    });};
    point.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();point.blur();}};
    const controls=node('span','','point-actions');
    const change=to=>{
     rows.splice(i,1);if(to>=0)rows.splice(to,0,row);
     changed.add(key);flush();draw();
    };
    if(i>0)controls.append(tool('↑','Move point up',()=>change(i-1)));
    if(i<rows.length-1)controls.append(tool('↓','Move point down',()=>change(i+1)));
    controls.append(tool('−','Remove point',()=>change(-1)));item.append(controls);
    if(i===focus)point.focus();
   });
  }
  if(editable)head.append(tool('+','Add to '+title,()=>{rows.push({text:''});draw(rows.length-1);}));
  draw();
 }
}

// Rename changes one roster entry. Reassign changes only this paragraph.
export async function speakerDialog({block,blocks,records,ask,save,signal}){
 const who=block&&speakerOf(block,records);
 const choices=new Map(rosterEntries(records).map(r=>[r.id,{id:r.id,name:r.speakerName}]));
 for(const b of blocks){
  const s=speakerOf(b,records);
  if(s.name&&!choices.has(s.id||s.alias))choices.set(s.id||s.alias,s);
 }
 const picker=node('select');picker.setAttribute('aria-label','Speaker');
 if(block)picker.add(new Option('Unassigned',''));
 for(const [key,s] of choices)picker.add(new Option(s.name,key));
 picker.add(new Option('New speaker…','new'));
 if(block)picker.value=who.id||who.alias||'';
 const name=node('input');name.type='text';name.maxLength=40;name.placeholder='Speaker name';name.setAttribute('aria-label','Speaker name');
 const hint=node('p','','muted');
 const update=()=>{name.value=choices.get(picker.value)?.name||'';name.hidden=!picker.value;
  hint.textContent=!picker.value?'Leave this passage unassigned.':picker.value==='new'?'Enter a name for this meeting.':'Renaming a speaker changes every matching passage in this meeting.';};
 picker.onchange=update;update();
 const answer=await ask(block?'Assign speaker':'Speaker names',[picker,name,hint],[['Cancel',()=>false],[block?'Apply':'Save',()=>true,true]],signal);
 if(!answer||signal?.aborted)return;
 const selected=choices.get(picker.value);
 let id=selected?.id;
 if(picker.value){
  const text=speakerName(name.value);
  if(!id||text!==selected.name){
   id||=crypto.randomUUID();
   const old=records[SPEAKERS]?.[id],alias=selected?.alias||old?.alias;
   await save(SPEAKERS,id,{...rosterRecord(id,text,old?.createdAt),...(alias?{alias}:{})},old??null);
  }
 }
 if(block&&(id!==who.id||!id&&who.alias)){
  const {id:key,...prior}=block;
  const assigned=assignmentFor(prior,id,records);
  await save('meetingText',key,{...assigned,speakerEdited:true},prior);
 }
}
