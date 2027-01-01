import {cleanLock} from './folder-lock.js';
const enc=new TextEncoder();
const ID=/^[-\w]{1,80}$/;
/** A change dated further ahead than this comes from a device with a wrong date. */
export const FAR_AHEAD=7*86400000;
export const cleanFolderName=name=>{if(typeof name!=='string'||!name.trim()||name.trim().length>80)throw Error('Enter a folder name (up to 80 characters).');return name.trim();};
export function folderScope(binding){
 if(!binding||binding.local)return 'local';
 if(!['google','microsoft','native'].includes(binding.provider)||typeof binding.accountId!=='string'||!binding.accountId||binding.accountId.length>256)throw Error('Invalid private folder scope');
 return JSON.stringify([binding.provider,binding.accountId]);
}
export const equalFolderScope=(a,b)=>folderScope(a)===folderScope(b);
export async function legacyFolderId(binding,name){const digest=await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify(['legacy-folder-v1',folderScope(binding),name])));return 'folder-'+Array.from(new Uint8Array(digest)).slice(0,16).map(x=>x.toString(16).padStart(2,'0')).join('');}
export function cleanFolderEvent(e){
 if(!e||e.v!==1||typeof e.id!=='string'||!ID.test(e.id)||typeof e.folderId!=='string'||!ID.test(e.folderId)||!['create','rename','delete','lock'].includes(e.op)||!Number.isSafeInteger(e.clock)||e.clock<0)throw Error('Invalid folder event');
 return {v:1,id:e.id,folderId:e.folderId,clock:e.clock,op:e.op,...(e.op==='delete'?{}:e.op==='lock'?{lock:cleanLock(e.lock)}:{name:cleanFolderName(e.name)})};
}
export function mergeFolderEvents(previous,incoming){
 const map=new Map(previous.map(e=>[e.id,cleanFolderEvent(e)]));
 for(const raw of incoming){const e=cleanFolderEvent(raw),old=map.get(e.id);if(old&&JSON.stringify(old)!==JSON.stringify(e))throw Error('Conflicting folder event identity');map.set(e.id,e);}
 if(map.size>50000)throw Error('Folder history exceeds the safe limit');
 return [...map.values()].sort((a,b)=>a.clock-b.clock||a.id.localeCompare(b.id));
}
export function reduceFolders(events){
 const map=new Map();
 for(const e of mergeFolderEvents([],events)){
  const x=map.get(e.folderId)||{id:e.folderId,name:'',created:false,deleted:false};
  if(e.op==='delete')x.deleted=true;
  else if(e.op==='create'){x.created=true;x.name=e.name;}
  else if(e.op==='lock'){if(e.lock)x.lock=e.lock;else delete x.lock;}
  else x.name=e.name;
  map.set(e.folderId,x);
 }
 return [...map.values()];
}
export function folderPath(event){return 'f/v1/'+event.folderId+'/'+event.id+'.json';}
// Same isolated, immutable, already-verified private storage adapter as the
// document sync. No new auth, no document data, and no cloud physical folders.
export async function syncFolderCatalog(library,binding,backend,{check=async()=>{},now=Date.now()}={}){
 const scope=folderScope(binding);if(scope==='local')return {uploaded:0,downloaded:0};
 await check();const remote=await backend.list('f/v1/'),inventory=new Map(),incoming=[];let late=0;
 if(remote.length>50000)throw Error('Folder inventory exceeds safe limit');
 for(const entry of remote){
  if(!/^f\/v1\/[-\w]{1,80}\/[-\w]{1,80}\.json$/.test(entry.path)||!/^[a-f0-9]{64}$/.test(entry.hash))continue;
  const old=inventory.get(entry.path);if(old&&old.hash!==entry.hash)throw Error('Conflicting folder data');inventory.set(entry.path,entry);
 }
 const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');
 const local=await library.folderEvents(binding),known=new Map(local.map(e=>[folderPath(e),e]));
 for(const e of inventory.values()){
  if(known.has(e.path)){if(await hash(enc.encode(JSON.stringify(known.get(e.path))))!==e.hash)throw Error('Folder history integrity mismatch');continue;}
  if(e.size>4096)throw Error('Folder metadata too large');await check();const bytes=await backend.read(e.path,e);if(!bytes||bytes.length>4096||await hash(bytes)!==e.hash)throw Error('Folder metadata integrity mismatch');
  const row=cleanFolderEvent(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));if(folderPath(row)!==e.path)throw Error('Folder identity mismatch');
  // Written on a device whose date is far ahead: it waits in Drive, and everything else goes on.
  if(row.clock>now+FAR_AHEAD){late=Math.max(late,row.clock);continue;}incoming.push(row);
 }
 await check();if(incoming.length)await library.mergeFolderEvents(binding,incoming);
 let uploaded=0;
 for(const e of await library.folderEvents(binding)){const path=folderPath(e);if(inventory.has(path))continue;await check();await backend.upload(path,enc.encode(JSON.stringify(e)));uploaded++;}
 await backend.flush?.();return {uploaded,downloaded:incoming.length,...(late?{late}:{})};
}
