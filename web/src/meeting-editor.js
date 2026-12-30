import {fields,speakerOf} from './meeting-details.js';
import {mergePoints,BOTH_KEPT} from './keep-both.js';
import {normalizeText} from './meeting-model.js';
import {rosterEntries,rosterRecord,speakerName,assignmentFor,SPEAKERS} from './meeting-speakers.js';

const node=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;n.className=cls;return n;};
// The summary is three lists. Click one and type: Enter starts the next point, Backspace joins it to the one before.
const plain=line=>line.replace(/^\s*(?:[-*•◦–]|\d+[.)])\s+/,'').replace(/^\[[ xX]?\]\s+/,'').trim();
export const pastedPoints=text=>String(text).split(/\r?\n+/).map(plain).filter(Boolean);
export function summaryEditor(summary,{parent,card,editable,save,report,note=()=>{}}){
 // One write at a time. What was typed goes onto the newest summary, measured against the points that were on the
 // page, so an edit made elsewhere meanwhile is never replaced by text that nobody saw.
 let written=summary.generatedAt,queued=Promise.resolve(),timer;const changed=new Set(),lists={},seen={};
 function flush(){
  clearTimeout(timer);if(!changed.size)return;
  const keys=[...changed],data=Object.fromEntries(keys.map(k=>[k,lists[k]()]));changed.clear();
  queued=queued.then(async()=>{
   let both=false,at;
   await save(latest=>{
    latest??=summary;both=false;at=latest.generatedAt;const next={};
    for(const k of keys){
     // A summary the model wrote anew leaves a list that someone edits as it is, the way retainEdits does.
     if(at!==written&&!latest.pasted&&!latest.editedParts?.includes(k)){next[k]=data[k];continue;}
     const merged=mergePoints(seen[k],latest[k]||[],data[k]);next[k]=merged.rows;both||=merged.both;
    }
    return {...latest,...next,edited:true,editedParts:[...new Set([...(latest.editedParts||[]),...keys])]};
   });
   written=at;Object.assign(seen,data);if(both)note(BOTH_KEPT);
  }).catch(error=>{for(const k of keys)changed.add(k);report(error);});
 }
 const parts=card?node('div','','meeting-parts'):parent;if(card)parent.append(parts);
 for(const [title,key,empty] of fields){
  const rows=summary[key]||[],part=node('div','','meeting-part'),list=node('ul','','meeting-list');part.dataset.part=key;parts.append(part);part.append(node('h4',title),list);
  // A point may carry more than its words; that stays with it.
  const about=new WeakMap(),add=(text='',row=null)=>{const li=node('li',text);if(!text)li.append(document.createElement('br'));if(row)about.set(li,row);list.append(li);return li;};
  for(const row of rows)add(row.text,row);
  if(!editable){if(!rows.length){list.remove();part.append(node('p',empty,'muted'));}continue;}
  const words=li=>normalizeText(li.textContent,4000),blank=()=>[...list.children].every(li=>!words(li)),show=()=>list.classList.toggle('empty',blank());
  lists[key]=()=>[...list.children].map(li=>({...(about.get(li)||{}),text:words(li)})).filter(p=>p.text);
  const caret=li=>{const s=getSelection(),r=document.createRange();r.selectNodeContents(li);r.collapse(false);s.removeAllRanges();s.addRange(r);};
  const here=()=>{let n=getSelection()?.anchorNode;while(n&&n.parentNode!==list)n=n.parentNode;return n;};
  // Everything in the list is a point, whatever the keyboard or the browser put there.
  function tidy(){
   for(const n of [...list.childNodes])if(n.nodeName!=='LI'){if(n.nodeType===3&&!n.data.trim()||n.nodeName==='BR'){n.remove();continue;}const at=here()===n,li=node('li');n.replaceWith(li);li.append(n);if(at)caret(li);}
   if(!list.firstChild)caret(add());show();
  }
  seen[key]=lists[key]();if(!rows.length)add();show();list.dataset.empty=empty;
  list.contentEditable='true';list.setAttribute('role','textbox');list.setAttribute('aria-multiline','true');list.setAttribute('aria-label',title);
  list.addEventListener('beforeinput',e=>{
   const li=here(),bare=li&&!words(li);
   if(e.inputType.startsWith('format')||e.inputType==='insertParagraph'&&bare||e.inputType==='deleteContentBackward'&&bare&&list.children.length===1)e.preventDefault();
   else if(e.inputType==='insertLineBreak'){e.preventDefault();if(!bare)document.execCommand('insertParagraph');}
  });
  list.addEventListener('paste',e=>{e.preventDefault();pastedPoints(e.clipboardData?.getData('text/plain')||'').forEach((line,i)=>{if(i)document.execCommand('insertParagraph');document.execCommand('insertText',false,line);});});
  list.addEventListener('drop',e=>e.preventDefault());
  list.addEventListener('input',()=>{tidy();changed.add(key);clearTimeout(timer);timer=setTimeout(flush,450);});
  list.addEventListener('blur',()=>{flush();for(const li of [...list.children])if(!words(li)&&list.children.length>1)li.remove();show();});
  part.addEventListener('click',e=>{if(!list.contains(e.target)&&getSelection()?.isCollapsed!==false){list.focus();caret(list.lastElementChild);}});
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
