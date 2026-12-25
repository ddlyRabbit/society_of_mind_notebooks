// Structured tasks and elapsed-time sessions in any ordinary notebook section.
// The host owns account/lock/membership authority, storage, sync, and CAS.
export const TASKS='tasks', TIME_ENTRIES='timeEntries';
const LIMIT=365*24*3600*1000;
const MAX_TITLE=240,MAX_PERSON=100,MAX_NOTES=1000;
const finite=(v)=>typeof v==='number'&&Number.isFinite(v);
const clean=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
const safeTime=(v)=>finite(v)&&v>=0&&v<=8.64e15?Math.floor(v):0;
const bounded=(v)=>finite(v)?Math.max(0,Math.min(LIMIT,Math.floor(v))):0;
const utcDate=/^\d{4}-\d{2}-\d{2}$/;
export function normalizeDate(v){
 if(!v)return '';
 if(typeof v!=='string'||!utcDate.test(v)||!Number.isFinite(Date.parse(v+'T00:00:00Z'))||
    new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)throw Error('Use a valid calendar date.');
 return v;
}
export function localDate(ms=Date.now()){
 const d=new Date(ms),pad=n=>String(n).padStart(2,'0');
 return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
}
export function makeTask({title,assignee='',dueDate='',order=0},now=Date.now()){
 title=clean(title,MAX_TITLE);if(!title)throw Error('Enter a task title.');
 if(!finite(order))throw Error('Invalid task order.');
 return {title,assignee:clean(assignee,MAX_PERSON),dueDate:normalizeDate(dueDate),complete:false,order,createdAt:safeTime(now),updatedAt:safeTime(now)};
}
export function formatDuration(ms){
 const seconds=Math.max(0,Math.floor((finite(ms)?ms:0)/1000)),pad=n=>String(n).padStart(2,'0');
 return Math.floor(seconds/3600)+':'+pad(Math.floor(seconds/60)%60)+':'+pad(seconds%60);
}
export function parseDuration(s){
 const m=/^(\d{1,4}):([0-5]\d):([0-5]\d)$/.exec(clean(s,16));
 if(!m)throw Error('Use hours:minutes:seconds, for example 1:30:00.');
 const ms=(Number(m[1])*3600+Number(m[2])*60+Number(m[3]))*1000;
 if(ms<=0||ms>LIMIT)throw Error('Enter a duration between one second and 365 days.');
 return ms;
}
export function elapsed(entry,now=Date.now()){
 const saved=bounded(entry?.elapsedMs);
 if(entry?.status!=='running')return saved;
 const start=safeTime(entry.segmentStartedAt);
 return bounded(saved+(start?Math.max(0,safeTime(now)-start):0));
}
export function newTimeEntry({title,notes='',origin,date,manualMs=null},now=Date.now()){
 title=clean(title,MAX_TITLE);if(!title)throw Error('Enter an activity or project name.');
 if(!origin||typeof origin!=='string'||origin.length>150)throw Error('Device identity unavailable.');
 now=safeTime(now);if(!now)throw Error('Invalid device clock.');
 const isManual=manualMs!==null;
 if(isManual&&(!finite(manualMs)||manualMs<1000||manualMs>LIMIT))throw Error('Invalid manual duration.');
 return {title,notes:clean(notes,MAX_NOTES),origin,recordDate:normalizeDate(date||localDate(now)),status:isManual?'completed':'running',
  elapsedMs:isManual?bounded(manualMs):0,segmentStartedAt:isManual?null:now,createdAt:now,updatedAt:now,completedAt:isManual?now:null};
}
export function transitionTimer(entry,action,origin,now=Date.now()){
 if(entry?.origin!==origin||!origin)throw Error('This open timer belongs to another device.');
 if(!['running','paused'].includes(entry.status))throw Error('This timer has already finished.');
 now=safeTime(now);if(!now)throw Error('Invalid device clock.');
 const e={...entry,elapsedMs:elapsed(entry,now),updatedAt:now};
 if(action==='pause'&&entry.status==='running'){e.status='paused';e.segmentStartedAt=null;}
 else if(action==='resume'&&entry.status==='paused'){e.status='running';e.segmentStartedAt=now;}
 else if(action==='stop'){e.status='completed';e.segmentStartedAt=null;e.completedAt=now;}
 else throw Error('This timer state has already changed.');
 return e;
}
export function editCompletedEntry(entry,{title,notes='',recordDate,duration},now=Date.now()){
 if(entry?.status!=='completed')throw Error('Stop the timer before editing its duration.');
 title=clean(title,MAX_TITLE);if(!title)throw Error('Enter an activity or project name.');
 return {...entry,title,notes:clean(notes,MAX_NOTES),recordDate:normalizeDate(recordDate),
  elapsedMs:duration===formatDuration(entry.elapsedMs)?bounded(entry.elapsedMs):parseDuration(duration),updatedAt:safeTime(now)};
}
export function moveTaskOrder(rows,id,direction){
 const i=rows.findIndex(([k])=>k===id),j=i+direction;
 if(i<0||![-1,1].includes(direction)||j<0||j>=rows.length)return null;
 // Only one record is written. The middle rank is independent of the moved record;
 // a simultaneous remote move is resolved by deterministic order + ID.
 const before=direction<0?j-1:j,after=direction<0?j:j+1;
 const low=before>=0?rows[before][1].order:null,high=after<rows.length?rows[after][1].order:null;
 let value=low===null?(high??0)-1024:high===null?low+1024:low+(high-low)/2;
 if(!finite(value)||(low!==null&&value<=low)||(high!==null&&value>=high))throw Error('These task positions changed. Sort or refresh, then try again.');
 return value;
}
const id=()=>globalThis.crypto?.randomUUID?.()||Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
// No credentials or note metadata enter localStorage. Stable per-install identity
// restores control of the local open timer after closing or relaunching the app.
export function installationId(storage=globalThis.localStorage){
 const key='som-tracker-installation-v1';
 if(!storage||typeof storage.getItem!=='function')throw Error('Device storage is required to start a timer.');
 let token=storage.getItem(key);
 if(!token||!/^[-a-f0-9]{32,36}$/i.test(token)){
  token=id();storage.setItem(key,token);
  // Read after write so a second tab creating an identity at the same time
  // cannot silently use a transient value.
  token=storage.getItem(key);
 }
 if(!/^[-a-f0-9]{32,36}$/i.test(token||''))throw Error('Device storage is unavailable.');
 return token;
}
const element=(doc,tag,text,props={})=>{
 const el=doc.createElement(tag);
 if(text!==null&&text!==undefined)el.textContent=text;
 for(const [key,value] of Object.entries(props)){
  if(value===undefined||value===null)continue;
  if(key==='class')el.className=value;
  else if(key==='disabled'||key==='checked'||key==='required')el[key]=!!value;
  else el.setAttribute(key,String(value));
 }
 return el;
};
function rowsFor(ctx,collection){
 const values=ctx.records?.[collection]||{};
 return Object.entries(values).filter(([key,v])=>typeof key==='string'&&v&&typeof v==='object'&&typeof v.title==='string');
}
const sortManual=(a,b)=>(finite(a[1].order)?a[1].order:0)-(finite(b[1].order)?b[1].order:0)||a[0].localeCompare(b[0]);
function installStyle(doc){
 if(doc.querySelector('link[data-som-tracker-style]'))return;
 const link=element(doc,'link',null,{rel:'stylesheet',href:new URL('./tracker-section.css',import.meta.url).href,'data-som-tracker-style':''});
 doc.head.append(link);
}
export function mount(root,ctx){
 if(!root||!ctx?.section||typeof ctx.canWrite!=='function'||typeof ctx.putRecord!=='function'||typeof ctx.deleteRecord!=='function')throw Error('Tracker host is unavailable.');
 if(ctx.section.type!=='task-tracker'&&ctx.section.type!=='time-tracker')throw Error('Unknown tracker section.');
 const doc=root.ownerDocument,controller=new AbortController(),signal=controller.signal;
 const alive=()=>!signal.aborted&&!ctx.signal?.aborted;
 const canWrite=()=>alive()&&ctx.canWrite()===true;
 installStyle(doc);
 const make=(tag,text,props)=>element(doc,tag,text,props);
 const container=make('section',null,{class:'som-tracker','aria-label':ctx.section.type==='task-tracker'?'Task tracker':'Time tracker'});
 const header=make('header',null,{class:'som-tracker-head'}),summary=make('div',null,{class:'som-tracker-summary'});
 const status=make('p','',{class:'som-tracker-status',role:'status','aria-live':'polite'});
 const readOnly=make('p','Read-only. Existing entries remain visible.',{class:'som-tracker-caption'});
 const title=make('h3',ctx.section.type==='task-tracker'?'Task tracker':'Time tracker');
 header.append(title,summary);container.append(header,readOnly,status);
 const body=make('div',null,{class:'som-tracker-content'});container.append(body);root.replaceChildren(container);
 const on=(el,event,handler)=>el.addEventListener(event,handler,{signal});
 const bindListeners=(el,event,handler)=>el.addEventListener(event,handler); // rendered row listeners die with DOM
 let busy=false,interval=null,render=()=>{},tick=()=>{};
 const refreshControls=()=>{readOnly.hidden=canWrite();container.setAttribute('aria-busy',String(busy));
  for(const control of container.querySelectorAll('[data-tracker-write]')){
   const disabled=!canWrite()||busy||control.dataset.trackerBlocked==='true';
   if(control.disabled!==disabled)control.disabled=disabled;
  }
 };
 const writable=(el)=>{el.dataset.trackerWrite='';return el;};
 const btn=(label,fn,{write=true,primary=false,classes='',attrs={}}={})=>{
  const b=make('button',label,{type:'button',class:(primary?'primary ':'')+classes,...attrs});
  if(write)writable(b);bindListeners(b,'click',fn);return b;
 };
 const field=(label,type='text',options={})=>{
  const attrs={type,autocomplete:'off',...options};const control=type==='textarea'?make('textarea',null,options):make('input',null,attrs);
  const l=make('label',null,{class:'som-tracker-field'});l.append(make('span',label),writable(control));return[l,control];
 };
 const info=(text)=>make('p',text,{class:'som-tracker-caption'});
 async function persist(fn,done){
  if(busy||!canWrite()){status.textContent='Changes are not available in this view.';refreshControls();return false;}
  busy=true;status.textContent='Saving…';refreshControls();
  try{
   await fn();
   if(!alive())return false;
   status.textContent='Saved.';
   done?.();render();return true;
  }catch(error){
   if(!alive())return false;
   status.textContent=error?.message||'Could not save changes. Your previous entry is unchanged.';
   ctx.report?.(error);return false;
  }finally{busy=false;if(alive())refreshControls();}
 }
 function put(collection,key,value,expected){return persist(()=>ctx.putRecord(collection,key,value,expected));}
 function confirmDelete(slot,collection,key,entry){
  slot.replaceChildren(make('span','Remove this entry?',{class:'som-tracker-caption'}));
  slot.append(btn('Cancel',()=>render(),{write:false}),btn('Remove',()=>persist(()=>ctx.deleteRecord(collection,key,entry)),{classes:'danger'}));refreshControls();
 }
 if(ctx.section.type==='task-tracker'){
  const create=make('form',null,{class:'som-tracker-form','aria-label':'New task'});
  const [titleLabel,newTitle]=field('Task title','text',{required:true,maxlength:MAX_TITLE,placeholder:'What needs doing?'});
  const [dueLabel,newDue]=field('Due date (optional)','date');
  const [personLabel,newPerson]=field('Assignee (optional)','text',{maxlength:MAX_PERSON});
  const add=make('button','Add task',{class:'primary',type:'submit'});writable(add);
  create.append(titleLabel,dueLabel,personLabel,add);
  const controls=make('div',null,{class:'som-tracker-filters'});
  const filter=make('select',null,{'aria-label':'Task status'}),sort=make('select',null,{'aria-label':'Task sorting'});
  for(const [value,label] of [['all','All tasks'],['open','Open'],['complete','Completed']])filter.append(make('option',label,{value}));
  for(const [value,label] of [['manual','Manual order'],['due','Due date'],['title','Title']])sort.append(make('option',label,{value}));
  controls.append(filter,sort);
  const list=make('div',null,{class:'som-tracker-list','aria-label':'Tasks'});
  body.append(create,controls,list);
  on(create,'submit',event=>{
   event.preventDefault();
   if(!canWrite()||busy)return;
   const records=rowsFor(ctx,TASKS).sort(sortManual),last=records.at(-1)?.[1]?.order||0;
   let entry;try{entry=makeTask({title:newTitle.value,assignee:newPerson.value,dueDate:newDue.value,order:last+1024});}
   catch(e){status.textContent=e.message;return;}
   persist(()=>ctx.putRecord(TASKS,id(),entry,null),()=>create.reset());
  });
  on(filter,'change',()=>render());on(sort,'change',()=>render());
  function editRow(row,key,entry){
   const form=make('form',null,{class:'som-tracker-form som-tracker-edit','aria-label':'Edit task '+entry.title});
   const [t,titleInput]=field('Task title','text',{required:true,maxlength:MAX_TITLE});titleInput.value=entry.title;
   const [d,dueInput]=field('Due date (optional)','date');dueInput.value=entry.dueDate||'';
   const [a,assigneeInput]=field('Assignee (optional)','text',{maxlength:MAX_PERSON});assigneeInput.value=entry.assignee||'';
   const save=writable(make('button','Save changes',{type:'submit',class:'primary'}));
   form.append(t,d,a,btn('Cancel',()=>render(),{write:false}),save);
   bindListeners(form,'submit',event=>{
    event.preventDefault();
    let next;try{const updated=makeTask({title:titleInput.value,dueDate:dueInput.value,assignee:assigneeInput.value,order:entry.order});
     next={...entry,title:updated.title,dueDate:updated.dueDate,assignee:updated.assignee,updatedAt:Date.now()};}
    catch(e){status.textContent=e.message;return;}
    put(TASKS,key,next,entry);
   });
   row.append(form);refreshControls();titleInput.focus();
  }
  render=()=>{
   const all=rowsFor(ctx,TASKS).map(([key,value])=>[key,structuredClone(value)]).sort(sortManual),count=all.filter(([,e])=>e.complete===true).length;
   summary.textContent=count+' of '+all.length+' completed';
   let shown=all.filter(([,e])=>filter.value==='all'||(filter.value==='complete')===!!e.complete);
   if(sort.value==='due')shown=[...shown].sort((a,b)=>((a[1].dueDate||'9999-99-99').localeCompare(b[1].dueDate||'9999-99-99'))||sortManual(a,b));
   if(sort.value==='title')shown=[...shown].sort((a,b)=>a[1].title.localeCompare(b[1].title)||sortManual(a,b));
   list.replaceChildren();
   if(!shown.length)list.append(info(all.length?'No tasks match this filter.':'Add your first task to get started.'));
   shown.forEach(([key,entry],i)=>{
    const row=make('article',null,{class:'som-tracker-row','data-task-id':key});
    const top=make('div',null,{class:'som-tracker-row-top'});
    const check=writable(make('input',null,{type:'checkbox',checked:entry.complete,'aria-label':'Complete '+entry.title}));
    const textWrap=make('div',null,{class:'som-tracker-row-text'});
    textWrap.append(make('strong',entry.title,{class:entry.complete?'som-tracker-done':''}));
    const details=[entry.assignee?'Assignee: '+entry.assignee:'',entry.dueDate?'Due: '+entry.dueDate:''].filter(Boolean);
    if(details.length)textWrap.append(make('span',details.join(' · '),{class:'som-tracker-caption'}));
    const checkTarget=make('label',null,{class:'som-tracker-check-target'});checkTarget.append(check);top.append(checkTarget,textWrap);row.append(top);
    bindListeners(check,'change',()=>{
     const next={...entry,complete:check.checked,updatedAt:Date.now()};
     void put(TASKS,key,next,entry).then(ok=>{if(!ok&&alive())check.checked=!!entry.complete;});
    });
    const actions=make('div',null,{class:'som-tracker-actions'});row.append(actions);
    actions.append(btn('Edit',()=>{actions.replaceChildren();editRow(row,key,entry);},{attrs:{'aria-label':'Edit '+entry.title}}),
     btn('Remove',()=>confirmDelete(actions,TASKS,key,entry),{attrs:{'aria-label':'Remove '+entry.title}}));
    if(sort.value==='manual'&&filter.value==='all'){
     const move=direction=>{let rank;try{rank=moveTaskOrder(all,key,direction);}catch(e){status.textContent=e.message;return;}
      if(rank!==null)put(TASKS,key,{...entry,order:rank,updatedAt:Date.now()},entry);};
     const up=btn('↑',()=>move(-1),{attrs:{'aria-label':'Move '+entry.title+' up'}});
     const down=btn('↓',()=>move(1),{attrs:{'aria-label':'Move '+entry.title+' down'}});
     up.dataset.trackerBlocked=String(i===0);down.dataset.trackerBlocked=String(i===shown.length-1);
     actions.prepend(up,down);
    }
    list.append(row);
   });refreshControls();
  };
 }else{
  let origin=null;
  try{origin=installationId(doc.defaultView?.localStorage);}catch(error){status.textContent=error.message;}
  const advisory=info('Timers use elapsed wall time even when this app is closed. A device can control its own unfinished session. Concurrent sessions on different devices are kept separately, so overlapping time is included in the total.');
  const create=make('form',null,{class:'som-tracker-form','aria-label':'New time entry'});
  const [titleLabel,newTitle]=field('Activity or project','text',{required:true,maxlength:MAX_TITLE,placeholder:'What are you working on?'});
  const [notesLabel,newNotes]=field('Notes (optional)','textarea',{maxlength:MAX_NOTES,rows:2});
  const manualFields=make('div',null,{class:'som-tracker-manual'});
  const [dateLabel,newDate]=field('Date','date');newDate.value=localDate();
  const [durationLabel,newDuration]=field('Duration (H:MM:SS)','text',{placeholder:'1:30:00',inputmode:'text',maxlength:16});
  manualFields.append(dateLabel,durationLabel);manualFields.hidden=true;
  const start=writable(make('button','Start timer',{type:'submit',class:'primary'}));
  const mode=btn('Add manual entry',()=>{
   manualFields.hidden=!manualFields.hidden;start.textContent=manualFields.hidden?'Start timer':'Save entry';
   mode.textContent=manualFields.hidden?'Add manual entry':'Use timer';newDuration.required=!manualFields.hidden;newDate.required=!manualFields.hidden;updateStart();
  });
  create.append(titleLabel,notesLabel,manualFields,start,mode);
  const list=make('div',null,{class:'som-tracker-list','aria-label':'Time entries'});
  const projects=make('div',null,{class:'som-tracker-projects','aria-label':'Project totals'});
  body.append(advisory,create,projects,list);
  const ownOpen=()=>rowsFor(ctx,TIME_ENTRIES).some(([,e])=>e.origin===origin&&['running','paused'].includes(e.status));
  const updateStart=()=>{start.dataset.trackerBlocked=String(!origin||(manualFields.hidden&&ownOpen()));refreshControls();};
  on(create,'submit',event=>{
   event.preventDefault();if(!canWrite()||busy||!origin)return;
   const manual=!manualFields.hidden;
   if(!manual&&ownOpen()){status.textContent='Stop your open timer before starting another.';return;}
   let entry;try{entry=newTimeEntry({title:newTitle.value,notes:newNotes.value,origin,date:manual?newDate.value:localDate(),manualMs:manual?parseDuration(newDuration.value):null});}
   catch(e){status.textContent=e.message;return;}
   persist(()=>ctx.putRecord(TIME_ENTRIES,id(),entry,null),()=>{create.reset();newDate.value=localDate();});
  });
  function editTime(row,key,entry){
   const form=make('form',null,{class:'som-tracker-form som-tracker-edit','aria-label':'Edit time entry '+entry.title});
   const [t,titleInput]=field('Activity or project','text',{required:true,maxlength:MAX_TITLE});titleInput.value=entry.title;
   const [n,notesInput]=field('Notes (optional)','textarea',{maxlength:MAX_NOTES,rows:2});notesInput.value=entry.notes||'';
   const [d,dateInput]=field('Date','date',{required:true});dateInput.value=entry.recordDate||localDate(entry.createdAt);
   const [duration,durationInput]=field('Duration (H:MM:SS)','text',{required:true,maxlength:16});durationInput.value=formatDuration(entry.elapsedMs);
   form.append(t,n,d,duration,btn('Cancel',()=>render(),{write:false}),writable(make('button','Save changes',{type:'submit',class:'primary'})));
   bindListeners(form,'submit',event=>{
    event.preventDefault();let next;
    try{next=editCompletedEntry(entry,{title:titleInput.value,notes:notesInput.value,recordDate:dateInput.value,duration:durationInput.value});}
    catch(e){status.textContent=e.message;return;}put(TIME_ENTRIES,key,next,entry);
   });
   row.append(form);refreshControls();titleInput.focus();
  }
  let clocks=[],totals=[];
  tick=()=>{
   if(!alive())return;
   const now=Date.now();const projectTimes=new Map();let total=0;
   for(const [key,entry] of rowsFor(ctx,TIME_ENTRIES)){const current=elapsed(entry,now);total+=current;
    projectTimes.set(entry.title,(projectTimes.get(entry.title)||0)+current);
   }
   summary.textContent='Total · '+formatDuration(total);
   for(const [node,entry] of clocks)node.textContent=formatDuration(elapsed(entry,now));
   for(const [node,project] of totals)node.textContent=formatDuration(projectTimes.get(project)||0);
   refreshControls();
  };
  render=()=>{
   const entries=rowsFor(ctx,TIME_ENTRIES).map(([key,value])=>[key,structuredClone(value)]).sort((a,b)=>Number(['running','paused'].includes(b[1].status))-Number(['running','paused'].includes(a[1].status))||
      (b[1].createdAt||0)-(a[1].createdAt||0)||a[0].localeCompare(b[0]));
   list.replaceChildren();projects.replaceChildren();clocks=[];totals=[];
   const names=[...new Set(entries.map(([,e])=>e.title))].sort((a,b)=>a.localeCompare(b));
   if(names.length){projects.append(make('h4','Project totals'));
    for(const name of names){const line=make('div',null,{class:'som-tracker-project'}),duration=make('strong','',{class:'som-tracker-clock'});
     line.append(make('span',name),duration);projects.append(line);totals.push([duration,name]);}
   }
   if(!entries.length)list.append(info('No sessions yet. Start a timer or add time manually.'));
   for(const [key,entry] of entries){
    const row=make('article',null,{class:'som-tracker-row','data-time-id':key}),top=make('div',null,{class:'som-tracker-row-top'});
    const text=make('div',null,{class:'som-tracker-row-text'});
    const remote=entry.origin!==origin,open=entry.status==='running'||entry.status==='paused';
    const label=entry.status==='running'?'Running':entry.status==='paused'?'Paused':'Completed';
    text.append(make('strong',entry.title),make('span',(entry.recordDate||localDate(entry.createdAt))+' · '+label+(open&&remote?' · Other device':''),{class:'som-tracker-caption'}));
    const clock=make('strong','',{class:'som-tracker-clock','aria-label':'Elapsed time for '+entry.title});
    top.append(text,clock);row.append(top);clocks.push([clock,entry]);
    if(entry.notes)row.append(make('p',entry.notes,{class:'som-tracker-note'}));
    const actions=make('div',null,{class:'som-tracker-actions'});row.append(actions);
    if(open&&!remote){
     const act=action=>{let next;try{next=transitionTimer(entry,action,origin);}catch(e){status.textContent=e.message;return;}put(TIME_ENTRIES,key,next,entry);};
     actions.append(btn(entry.status==='running'?'Pause':'Resume',()=>act(entry.status==='running'?'pause':'resume')),btn('Stop',()=>act('stop'),{primary:true}));
    }else if(open){actions.append(info('Control this timer on the device where it started.'));}
    else {actions.append(btn('Edit',()=>{actions.replaceChildren();editTime(row,key,entry);},{attrs:{'aria-label':'Edit '+entry.title}}),
     btn('Remove',()=>confirmDelete(actions,TIME_ENTRIES,key,entry),{attrs:{'aria-label':'Remove '+entry.title}}));}
    list.append(row);
   }
   updateStart();tick();
  };
 }
 render();refreshControls();
 interval=doc.defaultView.setInterval(()=>{if(alive()){tick();refreshControls();}},1000);
 const visible=()=>{if(alive()){tick();refreshControls();}};
 on(doc,'visibilitychange',visible);
 function cleanup(){
  if(signal.aborted)return;controller.abort();ctx.signal?.removeEventListener('abort',cleanup);if(interval!==null)doc.defaultView.clearInterval(interval);
  container.remove();
 }
 ctx.signal?.addEventListener('abort',cleanup,{once:true});if(ctx.signal?.aborted)cleanup();
 return cleanup;
}
