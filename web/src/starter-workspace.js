// When the welcome is shown, and what happens to starter notebooks nobody has written in.
// They are only ever made in an empty library. If the person then signs in to a Drive that already has notebooks,
// the untouched ones go again instead of joining it, so nobody finds a second "Getting started" or empty folders.
import {starterPlan,planEvents} from './starter-notebooks.js';
import {reduceFolders} from './folder-model.js';
export const WELCOME_KEY='welcome-v1',STARTERS_KEY='starters-v1';

/**
 * There is no notebook here: nobody has started yet, or someone has thrown everything away and starts over. What is in
 * Trash and folders left empty do not count. Only who skipped the welcome is not asked again, until they sign out.
 */
export async function isNew(library){
 const kept=await library.cacheState(WELCOME_KEY);if(kept&&!kept.persona)return false;return !(await library.list()).length;
}
export const welcomed=(library,persona=null)=>library.setCacheState(WELCOME_KEY,{v:1,persona,at:Date.now()});
/** Signed out: whoever comes next with nothing here is welcome again. */
export const forgetWelcome=library=>library.setCacheState(WELCOME_KEY,null);

/** The notebooks for a persona, or only Getting started. null: something arrived meanwhile, so nothing is added. */
export async function makeStarters(library,persona,device,{settled=false}={}){
 return library.addPlan(({uuid,clock})=>planEvents(starterPlan(persona,device),{uuid,clock}),{onlyIfEmpty:true,
  note:{key:STARTERS_KEY,value:(docs,folders)=>({v:1,settled,docs:Object.fromEntries(docs.map(d=>[d.id,d.updatedAt])),folders:folders.map(f=>f.folderId)})}});
}
/** Written, renamed, moved, drawn on or recorded in: then it is the person's own. */
async function untouched(library,ink,id,since){
 const doc=await library.get(id);return !!doc&&!doc.deleted&&doc.updatedAt===since&&!(await ink.pageIds(id)).length;
}
/**
 * Before this device's notebooks join an account. holds() says whether that account already has notebooks; it may
 * fail when offline. Returns the notebooks that have to wait, because that is not known yet.
 */
export async function settleStarters({library,ink,holds,bindingFor,onRemove=async()=>{}}){
 const kept=await library.cacheState(STARTERS_KEY);if(!kept||kept.settled)return new Set();
 const local=[];for(const [id,since] of Object.entries(kept.docs))if(!await bindingFor(id)&&await untouched(library,ink,id,since))local.push(id);
 if(local.length){
  let full;try{full=await holds();}catch{return new Set(local);}
  if(full){
   for(const id of local){await onRemove(id);await library.remove(id);}
   const used=new Set((await library.list({includeTrashed:true})).map(d=>d.folderId));
   for(const f of reduceFolders(await library.folderEvents(null)))if(kept.folders.includes(f.id)&&f.created&&!f.deleted&&!used.has(f.id))await library.changeFolder(null,'delete',{id:f.id});
  }
 }
 await library.setCacheState(STARTERS_KEY,{...kept,settled:true});return new Set();
}
/** Folder history that joins the account: not that of starter folders which have just gone. */
export async function joiningFolders(library,waiting=false){
 const events=await library.folderEvents(null),kept=await library.cacheState(STARTERS_KEY);if(!kept)return events;
 const gone=new Set(reduceFolders(events).filter(f=>(f.deleted||waiting)&&kept.folders.includes(f.id)).map(f=>f.id));return events.filter(e=>!gone.has(e.folderId));
}
