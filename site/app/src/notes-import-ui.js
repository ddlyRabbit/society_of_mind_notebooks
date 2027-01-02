// The screens of Import notes. Everything happens in the app's own dialog, and only after the button was pressed.
import {guideFor,WRONG} from './notes-import-guide.js';
import {NotesReader,NoSpace,lookThrough,bringIn,takes,COMPUTER_LIMIT,PHONE_LIMIT} from './notes-import.js';
import {AppleLibrary,MarkdownReader,markdownFiles} from './apple-notes-reader.js';
import {stayAwake} from './stay-awake.js';
const many=(n,word)=>n.toLocaleString()+' '+word+(n===1?'':'s'),names=list=>list.slice(0,5).join(', ')+(list.length>5?' and '+(list.length-5)+' more':'');
export function openNotesImport(app){
 const {el,button,actions}=app,dialog=document.getElementById('dialog'),shut=document.getElementById('dialogClose'),line=(text,more={})=>el('p',text,more),limit=app.phone?PHONE_LIMIT:COMPUTER_LIMIT;
 // A browser on a phone has no way to choose a folder.
 const folders=app.phone?!!app.pickFolder:!/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)&&!(navigator.maxTouchPoints>1&&/Macintosh/.test(navigator.userAgent));
 // While notes are read or saved the sheet stays, so that nobody closes it by mistake. Stop is always there.
 let job=null;const hold=e=>{if(job)e.preventDefault();},back=()=>{if(job&&!dialog.open)dialog.showModal();};
 const screen=(title,nodes,buttons,focus)=>{app.modal(title,el('div',undefined,{class:'notes-import'}));const box=document.querySelector('#dialogBody>.notes-import');box.append(...nodes,actions(...buttons));shut.hidden=!!job;(focus||box.querySelector('.form-actions .primary')||box.querySelector('button'))?.focus({preventScroll:true});return box;};
 const end=()=>{job=null;shut.hidden=false;dialog.removeEventListener('cancel',hold);dialog.removeEventListener('close',back);};
 const start=controller=>{job=controller;dialog.addEventListener('cancel',hold);dialog.addEventListener('close',back);};

 function pick(){
  const choice=(name,fn)=>{const b=button(name,fn,'notes-import-app');b.append(app.icon('next'));return b;};
  const list=el('div',undefined,{class:'notes-import-apps'});list.append(choice('OneNote',()=>steps('onenote')),choice('Apple Notes',()=>steps('apple')),choice('Samsung Notes',()=>steps('samsung')),choice('Obsidian',()=>{app.close();app.obsidian();}));
  screen('Import notes',[line('Where are your notes?'),list],[button('Cancel',app.close)],list.firstChild);
 }
 function steps(from){
  const guide=guideFor(from,{platform:app.platform,phone:app.phone,folders,library:!!app.appleNotes}),nodes=[];if(guide.intro)nodes.push(line(guide.intro));
  for(const part of guide.parts){if(guide.parts.length>1)nodes.push(el('h3',part.title));const ol=el('ol',undefined,{class:'notes-import-steps'});ol.append(...part.steps.map(s=>el('li',s)));nodes.push(ol);}
  nodes.push(line('Your originals stay as they are.'+(app.browser?' If your browser says “upload”: nothing comes to us.':''),{class:'muted small'}));
  const choose={files:()=>files(from),folder:()=>folder(from),library},label={files:'Choose files',folder:'Choose folder',library:'Choose folder'};
  screen('From '+guide.name,nodes,[button('Back',pick),...[...guide.pick].reverse().map(p=>button(label[p],choose[p],p===guide.pick[0]?'primary':''))]);
 }
 function files(from){
  const input=app.filesInput;input.value='';
  // Phones do not know these endings and would grey the files out.
  input.accept=app.phone||/Android|iPhone|iPad/i.test(navigator.userAgent)?'':{onenote:'.onepkg,.one,.zip',samsung:'.sdocx,.zip',apple:'.zip,.md'}[from];
  input.onchange=()=>{const list=[...input.files];input.value='';if(list.length)void read(from,list.map(f=>({path:f.name,read:async()=>f})),'');};input.click();
 }
 async function folder(from){
  if(app.pickFolder){
   const got=await app.pickFolder(()=>screen('From '+guideFor(from).name,[line('Reading the folder…',{role:'status'})],[]));if(got)await read(from,got.files,got.name);return;
  }
  const input=app.folderInput;input.value='';
  input.onchange=()=>{const list=[...input.files];input.value='';if(list.length)void read(from,list.map(f=>({path:f.webkitRelativePath.split('/').slice(1).join('/')||f.name,read:async()=>f})).filter(f=>!f.path.split('/').some(p=>p.startsWith('.'))),list[0].webkitRelativePath.split('/')[0]);};input.click();
 }
 // The whole library, on a Mac. Our Mac app copies it and reads the copy.
 async function library(){
  const retry=text=>screen('From Apple Notes',[line(text)],[button('Cancel',app.close),button('Choose folder',library,'primary')]);
  screen('From Apple Notes',[line('Waiting for your Notes folder…',{role:'status'})],[]);let got;
  try{got=await app.appleNotes.open();}catch(e){console.error(e);return finish(['This Notes library could not be read.']);}
  if(got.cancelled)return steps('apple');if(got.wrong)return retry(WRONG.library);if(got.refused)return retry(WRONG.refused);
  await read('apple',[{path:'Apple Notes',read:async()=>null}],'',new AppleLibrary(app.appleNotes,got));
 }
 const again=from=>screen('From '+guideFor(from).name,[line(WRONG[from])],[button('Cancel',app.close),button(guideFor(from,{folders}).pick[0]==='folder'?'Choose folder':'Choose files',()=>guideFor(from,{folders}).pick[0]==='folder'?folder(from):files(from),'primary')]);
 const finish=text=>screen('Import notes',text.map((t,i)=>line(t,i?{class:'muted'}:{role:'status'})),[button('Done',app.close,'primary')]);

 async function read(from,list,root,reader){
  if(job){reader?.end();return;}if(!list.some(f=>takes(from,f.path)&&!/\.pdf$/i.test(f.path)||from==='apple'&&/\.zip$/i.test(f.path)))return again(from);
  const controller=new AbortController();let zip=false;reader??=from==='apple'?{end(){}}:new NotesReader();start(controller);
  const box=screen('From '+guideFor(from).name,[line('Reading your files…',{role:'status'}),el('progress',undefined,{'aria-label':'Reading'})],[button('Stop',()=>{controller.abort();reader.end();})]);
  let found;
  try{
   if(from==='apple'&&!(reader instanceof AppleLibrary)){({files:list,root,zip}=await markdownFiles(list,root));reader=new MarkdownReader(list);}
   found=await stayAwake(()=>lookThrough({kind:from,files:list,root,zip,library:app.library,reader,limit,signal:controller.signal,onProgress:(n,all)=>{if(all>1){const bar=box.querySelector('progress');bar.max=all;bar.value=n;}}}));}
  catch(e){reader.end();end();if(controller.signal.aborted){app.close();return;}finish([e instanceof NoSpace?'Not enough space on this device.':e.away?e.message:'These files could not be read.']);console.error(e);return;}
  end();
  if(found.none||!found.notes.length&&!found.locked&&!found.bad.length){reader.end();return again(from);}
  check(from,found,reader);
 }
 function check(from,found,reader){
  const todo=found.notes.filter(n=>n.state!=='here'),size=list=>list.reduce((a,n)=>a+(n.pages||1),0),here=size(found.notes)-size(todo),groups=new Map();for(const n of todo)groups.set(n.folder,(groups.get(n.folder)||0)+(n.pages||1));
  const inFolders=[...groups.keys()].filter(Boolean).length,left=[...(here?[here.toLocaleString()+' already here']:[]),...(found.locked?[found.locked.toLocaleString()+' locked, left out']:[]),...(found.bad.length?[many(found.bad.length,'file')+' could not be read: '+names(found.bad)]:[])];
  const leave=()=>{reader.end();dialog.removeEventListener('close',gone);app.close();},gone=()=>reader.end();
  if(!todo.length){reader.end();finish([here?'Nothing new. '+left[0]+'.':'Nothing to import.',...left.slice(here?1:0).map(t=>t+'.')]);return;}
  dialog.addEventListener('close',gone,{once:true});
  const ul=el('ul',undefined,{class:'notes-import-folders'});for(const [name,n] of [...groups].sort((a,b)=>!a[0]-!b[0]||a[0].localeCompare(b[0]))){const li=el('li');li.append(el('span',name||'No folder'),el('b',n.toLocaleString()));ul.append(li);}
  screen('From '+guideFor(from).name,[line((inFolders?many(inFolders,'folder')+', ':'')+many(size(todo),'note'),{class:'notes-import-sum'}),ul,...left.map(t=>line(t+'.',{class:'muted small'}))],[button('Cancel',leave),button('Import',()=>{dialog.removeEventListener('close',gone);return bring(from,found,reader);},'primary')]);
 }
 async function bring(from,found,reader){
  const controller=new AbortController(),{signal}=controller;start(controller);
  const text=line('',{role:'status'}),bar=el('progress',undefined,{'aria-label':'Importing'}),stop=button('Stop',()=>{stop.disabled=true;controller.abort();});screen('Import notes',[text,bar,line('Keep this open.',{class:'muted small'})],[stop]);
  let r;
  try{r=await stayAwake(()=>bringIn({kind:from,notes:found.notes,library:app.library,ink:app.ink,reader,limit,signal,file:app.file,importPdf:app.importPdf,template:app.template,paper:app.paper,onProgress:(n,all,title)=>{text.textContent=(n+1).toLocaleString()+' of '+all.toLocaleString()+' · '+title;bar.max=all;bar.value=n;}}));}
  catch(e){console.error(e);r={error:e};}
  reader.end();end();await app.finished().catch(e=>console.error(e));
  if(r.error)return finish(['The import stopped. What came in is complete; import again to get the rest.']);
  const out=r.stopped?['Stopped. '+r.imported.toLocaleString()+' of '+r.total.toLocaleString()+' imported. Import again to get the rest.']:r.full?['Not enough space on this device.',many(r.imported,'note')+' imported.']:[many(r.imported,'note')+' imported.'];
  const bad=[...r.failed,...found.bad];if(bad.length)out.push(bad.length.toLocaleString()+' could not be read: '+names(bad)+'.');
  if(found.locked)out.push(found.locked.toLocaleString()+' locked, left out.');
  if(r.partly.length)out.push('Placed pictures, text boxes or PDF pages are not in: '+names(r.partly)+'.');
  if(r.pictures)out.push(many(r.pictures,'picture')+' could not be read.');if(r.files)out.push(many(r.files,'attached file')+' left out, with the name kept in the note.');
  finish(out);
 }
 pick();
}
