import {folderScope,reduceFolders,legacyFolderId,syncFolderCatalog,cleanFolderName} from './folder-model.js';
import {isCoursePdf} from './course-pdfs.js';
export function createFolderUI({library,sync,cloud,embedded,modal,close,el,button,field,input,select,actions,toast,report,getDocs,authorizeDoc,canRead,canCreate,refresh,providerName,isVisible}){
 let catalogs=new Map(),byDoc=new Map(),bindings=new Map(),generation=0;
 const items=()=>[...catalogs.values()].flatMap(c=>c).filter(f=>!f.deleted&&f.created);
 const key=f=>JSON.stringify([f.scope,f.id]);
 const lookup=k=>items().find(f=>key(f)===k);
 const scopeLabel=b=>b?providerName(b.provider)+(b.name?' · '+b.name:''):'On this device';
 function clear(){generation++;catalogs.clear();byDoc.clear();bindings.clear();}
 async function loadBindings(){
  const out=new Map();if(!embedded)out.set('local',null);
  for(const b of await cloud.listConnections().catch(()=>[])){if((b.provider==='google'||!embedded&&b.provider==='microsoft')&&b.accountId)out.set(folderScope(b),{provider:b.provider,accountId:b.accountId});}
  if(!embedded)for(const doc of await library.list({includeDeleted:true})){const b=await library.cacheState('binding:'+doc.id);if(b?.provider==='native'&&b.folder?.token)out.set(folderScope(b),b);}
  return out;
 }
 async function refreshFolders(docs){
  const mine=++generation,bs=await loadBindings(),cats=new Map(),membership=new Map();
  for(const [scope,b] of bs)cats.set(scope,reduceFolders(await library.folderEvents(b)).map(x=>({...x,scope,binding:b})));
  for(const d of docs.filter(d=>!d.lockMasked&&!isCoursePdf(d))){
   const b=await sync.bindingFor(d.id),scope=folderScope(b);if(!bs.has(scope))continue;
   const cat=cats.get(scope);
   let id=d.folderId;
   if(id===undefined&&d.study?.folder){
    id=await legacyFolderId(b,d.study.folder);
    if(!cat.some(f=>f.id===id))cat.push({id,name:d.study.folder,scope,binding:bs.get(scope),created:true,deleted:false,legacy:true});
   }
   const f=cat.find(x=>x.id===id&&x.created&&!x.deleted);
   membership.set(d.id,f?key(f):'@unfiled');
  }
  if(mine!==generation)return false;catalogs=cats;byDoc=membership;bindings=bs;return true;
 }
 function listOptions({unfiled=true,scope=null}={}){
  const fs=items().filter(f=>scope===null||f.scope===scope).sort((a,b)=>a.name.localeCompare(b.name)||key(a).localeCompare(key(b)));
  return [...(unfiled?[['@unfiled','Unfiled']]:[]),...fs.map(f=>[key(f),f.name+(bindings.size>1?' · '+scopeLabel(f.binding):'')])];
 }
 const folderFor=doc=>lookup(byDoc.get(doc.id));
 const matches=(doc,category)=>category==='@unfiled'?!doc.lockMasked&&byDoc.get(doc.id)==='@unfiled':byDoc.get(doc.id)===category;
 const label=doc=>folderFor(doc)?.name||'';
 async function checkScope(binding){
  if(!binding){if(embedded)throw Error('Connect Drive first.');return;}
  if(binding.provider==='native'){if(!(await loadBindings()).get(folderScope(binding))?.folder?.token)throw Error('Private folder access unavailable.');return;}
  if(!(await cloud.listConnections()).some(x=>folderScope(x)===folderScope(binding)))throw Error('Storage account changed. Reopen folder action.');
 }
 async function materialize(f){await checkScope(f.binding);if(f.legacy)await library.changeFolder(f.binding,'create',{id:f.id,name:f.name});if(!reduceFolders(await library.folderEvents(f.binding)).some(x=>x.id===f.id&&x.created&&!x.deleted))throw Error('Folder no longer available.');return f;}
 const folderSelect=()=>{
  const row=el('div'),picker=select([...listOptions(),['@new','New folder…']]),name=input('');name.maxLength=80;name.placeholder='Folder name';const extra=field('New folder name',name);extra.hidden=true;
  picker.onchange=()=>{extra.hidden=picker.value!=='@new';if(!extra.hidden)name.focus();};row.append(field('Notebook folder',picker),extra);
  return {element:row,get value(){if(picker.value==='@new')return {newName:cleanFolderName(name.value)};const f=lookup(picker.value);if(picker.value!=='@unfiled'&&!f)throw Error('Selected folder no longer available.');return f?{id:f.id,scope:f.scope}:null;}};
 };
 async function assignImported(docId,choice){
  // Called only after an explicit import commit to its selected storage.
  const d=await library.get(docId);if(!d||d.deleted||d.trashed||d.locked&&!await canRead(docId))throw Error('Document unavailable');
  const b=await authorizeDoc(d),binding=b.local?null:b,scope=folderScope(binding);await checkScope(binding);
  let f=null;
  if(choice?.newName){if(!await canCreate())throw Error('Read-only workspace');f=await library.changeFolder(binding,'create',{name:choice.newName});}
  else if(choice?.id){if(choice.scope!==scope)throw Error('The folder belongs to a different storage account. Your imported document stays saved.');f=items().find(x=>x.id===choice.id&&x.scope===scope);if(!f)throw Error('Folder no longer available');await materialize(f);}
  return library.setDocumentFolder(docId,f?.id||null,{binding,lockTokens:d.lockTokens||[]});
 }
 async function showFolderManager(){
  const body=el('div'),refreshManager=async()=>{await refresh();await showFolderManager();};
  body.append(el('p','One folder level. Folders organize notebooks and PDFs privately; removing a folder keeps every document in Unfiled.',{class:'muted'}));
  for(const f of items().sort((a,b)=>a.name.localeCompare(b.name))){
   const row=el('div',undefined,{class:'storage-row'}),title=el('strong',f.name);row.append(title,el('small',scopeLabel(f.binding),{class:'muted'}));
   row.append(actions(button('Rename',()=>{const n=input(f.name);modal('Rename folder',field('Folder name',n),actions(button('Cancel',showFolderManager),button('Rename',async()=>{if(!await canCreate())return;await materialize(f);await library.changeFolder(f.binding,'rename',{id:f.id,name:n.value});await refreshManager();},'primary')));}),button('Remove folder',()=>modal('Remove folder?',el('p','Every notebook and PDF in '+f.name+' moves to Unfiled. No documents or cloud originals are deleted.'),actions(button('Cancel',showFolderManager),button('Remove folder',async()=>{if(!await canCreate())return;await materialize(f);await library.changeFolder(f.binding,'delete',{id:f.id});await refreshManager();},'danger'))))));
   body.append(row);
  }
  const choices=[...bindings].map(([scope,b])=>[scope,scopeLabel(b)]);if(choices.length){const n=input(''),destination=select(choices);n.maxLength=80;body.append(field('New folder name',n),field('Storage',destination),button('Create folder',async()=>{if(!await canCreate())return;const b=bindings.get(destination.value);await checkScope(b);await library.changeFolder(b,'create',{name:n.value});await refreshManager();},'primary'));}
  body.append(actions(button('Done',close)));modal('Folders',body);
 }
 async function moveDocuments(category,onlyDoc=null){
  const all=getDocs().filter(d=>!d.lockMasked&&!d.deleted&&!d.trashed&&!isCoursePdf(d)&&(onlyDoc?d.id===onlyDoc:!category||category==='@pinned'?(!category||d.study?.pinned):matches(d,category)));
  if(!all.length){toast('No unlocked documents to move.');return;}
  const body=el('div'),selected=new Map();
  body.append(el('p','Move only changes library organization. Files stay in their original private storage account.',{class:'muted'}));
  for(const d of all){const i=el('input',undefined,{type:'checkbox'});i.checked=Boolean(onlyDoc);const label=el('label',undefined,{class:'folder-select-row'});label.append(i,el('span',d.title));body.append(label);selected.set(d.id,i);}
  const destination=select(listOptions());body.append(field('Move to folder',destination));
  modal(onlyDoc?'Move document':'Move documents',body,actions(button('Cancel',close),button('Move selected',async()=>{
   if(!await canCreate())return;const ids=[...selected].filter(([,i])=>i.checked).map(([id])=>id);if(!ids.length)throw Error('Select at least one document.');
   const f=lookup(destination.value);if(destination.value!=='@unfiled'&&!f)throw Error('Folder no longer available');
   const authority=[];
   for(const id of ids){const d=await library.get(id);if(!d||!await canRead(id)||!isVisible(id))throw Error('Document or account changed. Reopen move action.');const b=await authorizeDoc(d),binding=b.local?null:b;await checkScope(binding);if(f&&folderScope(binding)!==f.scope)throw Error('Can only move documents within their original storage account. Select a matching folder or Unfiled.');authority.push({id,binding,lockTokens:d.lockTokens||[]});}
   if(f)await materialize(f);for(const item of authority){await checkScope(item.binding);if(!await canRead(item.id))throw Error('Document locked while preparing move.');}await library.setDocumentsFolder(authority,f?.id||null);close();await refresh();toast('Documents moved. No files deleted.');
  },'primary')));
 }
 async function syncCatalog(provider=null,expectedAccountId=null){
  const bs=await loadBindings(),results=[];
  if(expectedAccountId&&!Array.from(bs.values()).some(b=>b&&b.provider===provider&&b.accountId===expectedAccountId))throw Error('Storage account changed. Retry folder sync.');
  for(const b of bs.values())if(b&&(!provider||b.provider===provider)&&(!expectedAccountId||b.accountId===expectedAccountId)){
   try{await checkScope(b);const backend=await sync._backend(b);results.push(await syncFolderCatalog(library,b,backend,{check:()=>checkScope(b),now:sync.today(b)}));}
   catch(error){results.push({error,uploaded:0,downloaded:0});}
  }
  return {changed:results.some(r=>r.uploaded||r.downloaded),error:results.find(r=>r.error)?.error||null,late:Math.max(0,...results.map(r=>r.late||0))};
 }
 /** A notebook back from Trash whose folder was deleted with it: it gets a folder of that name, the same one for all of them. */
 async function bringBack(doc,binding){
  const all=reduceFolders(await library.folderEvents(binding)),old=all.find(f=>f.id===doc.folderId&&f.deleted&&f.name);if(!old)return null;
  const made=all.find(f=>f.created&&!f.deleted&&f.name===old.name)||await library.changeFolder(binding,'create',{name:old.name});if(old.lock&&!made.lock)await library.changeFolder(binding,'lock',{id:made.id,lock:old.lock});
  await library.setDocumentFolder(doc.id,made.id,{binding,lockTokens:doc.lockTokens||[]});// A folder of that name with another password stays shut.
  return {id:made.id,name:made.name,lock:old.lock&&(!made.lock||made.lock.hash===old.lock.hash)?old.lock:null};
 }
 return {bringBack,folders:items,clear,refreshFolders,listOptions,folderFor,matches,label,lookup,folderSelect,assignImported,showFolderManager,moveDocuments,syncCatalog,materialize};
}
