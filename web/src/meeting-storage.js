import {scopeKey,chunkRecord,sha256,MAX_CHUNK_BYTES,validId} from './meeting-model.js';
import {watchClosed,isClosed} from './idb.js';
const DB='som-meeting-audio-v1';
function req(r){return new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
export class MeetingStorage{
 constructor(indexedDB=globalThis.indexedDB){this.indexedDB=indexedDB;this.opened=null;}
 open(){if(!this.indexedDB)throw Error('Durable local storage unavailable');if(!this.opened)this.opened=new Promise((ok,no)=>{const r=this.indexedDB.open(DB,1);r.onupgradeneeded=()=>{const audio=r.result.createObjectStore('chunks',{keyPath:'key'});audio.createIndex('session','session');r.result.createObjectStore('deletions',{keyPath:'session'});};r.onsuccess=()=>ok(watchClosed(r.result,()=>{this.opened=null;}));r.onerror=()=>no(r.error);r.onblocked=()=>no(Error('Close other notebook tabs before recording'));});this.opened.catch(()=>{this.opened=null;});return this.opened;}
 async run(stores,mode,fn){let t;try{t=(await this.open()).transaction(stores,mode);}catch(e){if(!isClosed(e))throw e;this.opened=null;t=(await this.open()).transaction(stores,mode);}const done=new Promise((ok,no)=>{t.oncomplete=ok;t.onabort=()=>no(t.error||Error('Audio storage aborted'));t.onerror=()=>no(t.error||Error('Audio storage failed'));});try{const out=await fn(t);await done;return out;}catch(e){try{t.abort();}catch{}await done.catch(()=>{});throw e;}}
 async put(scope,id,record,bytes){const session=scopeKey(scope,id);const rec=chunkRecord(record);if(rec.recordingId!==id)throw Error('Audio session mismatch');const data=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);if(data.byteLength!==rec.size||data.byteLength>MAX_CHUNK_BYTES||await sha256(data)!==rec.sha256)throw Error('Audio chunk failed integrity check');return this.run(['chunks','deletions'],'readwrite',async t=>{if(await req(t.objectStore('deletions').get(session)))throw Error('Recording audio was permanently removed');let old=await req(t.objectStore('chunks').get(session+'/'+rec.index));if(old&&old.sha256!==rec.sha256)throw Error('Conflicting immutable audio chunk');if(!old)await req(t.objectStore('chunks').add({key:session+'/'+rec.index,session,...rec,bytes:data}));return rec;});}
 async list(scope,id){const session=scopeKey(scope,id);return this.run(['chunks','deletions'],'readonly',async t=>{if(await req(t.objectStore('deletions').get(session)))return [];const result=await req(t.objectStore('chunks').index('session').getAll(session));return result.map(({bytes,key,session,...rest})=>rest).sort((a,b)=>a.index-b.index);});}
 /** Which pieces are on this device, without reading them. */
 async have(scope,id){const session=scopeKey(scope,id);return this.run(['chunks','deletions'],'readonly',async t=>{if(await req(t.objectStore('deletions').get(session)))return new Set();return new Set((await req(t.objectStore('chunks').index('session').getAllKeys(session))).map(k=>Number(k.slice(session.length+1))));});}
 async read(scope,id,index){const session=scopeKey(scope,id);return this.run(['chunks','deletions'],'readonly',async t=>{if(await req(t.objectStore('deletions').get(session)))return null;return (await req(t.objectStore('chunks').get(session+'/'+index)))?.bytes??null;});}
 /** Refile a recording when its notebook joins a storage account. */
 async move(from,to,id){if(from===to)return;const a=scopeKey(from,id),b=scopeKey(to,id);await this.run(['chunks','deletions'],'readwrite',async t=>{const c=t.objectStore('chunks'),d=t.objectStore('deletions'),gone=await req(d.get(a));if(gone)await req(d.put({...gone,session:b}));for(const row of await req(c.index('session').getAll(a))){const key=b+'/'+row.index;if(!gone&&!await req(c.get(key)))await req(c.add({...row,key,session:b}));await req(c.delete(row.key));}});}
 async deleted(scope,id){return this.run(['deletions'],'readonly',async t=>!!await req(t.objectStore('deletions').get(scopeKey(scope,id))));}
 async purge(scope,id,packet={}){const session=scopeKey(scope,id);return this.run(['chunks','deletions'],'readwrite',async t=>{const c=t.objectStore('chunks');const prev=await req(t.objectStore('deletions').get(session));await req(t.objectStore('deletions').put({session,at:prev?.at||Date.now(),cloudConfirmed:!!packet.cloudConfirmed||!!prev?.cloudConfirmed}));for(const key of await req(c.index('session').getAllKeys(session)))await req(c.delete(key));});}
 async markCloudDeleted(scope,id){return this.purge(scope,id,{cloudConfirmed:true});}
 async deletion(scope,id){return this.run(['deletions'],'readonly',t=>req(t.objectStore('deletions').get(scopeKey(scope,id))));}
}
export function audioPath(scope,id,index){return 'r/'+scopeKey(scope,id)+'/'+String(index).padStart(4,'0')+'.bin';}
export function deletionPath(scope,id){return 'r/'+scopeKey(scope,id)+'/deleted.json';}
export const deletionBytes=(scope,id)=>new TextEncoder().encode(JSON.stringify({schema:1,scope,id:validId(id),deleted:true}));
// Private cloud transport must be the same scoped adapter used by notebook sync.
// No third-party audio or note upload; immutable paths are scoped by owner+document+section.
const LANES=4,RECENT=20000;
// The last look at each recording's files, for whoever reads the next piece.
const looks=new Map();
export class MeetingCloud{
 constructor({cloud,authority,scope,storage}){this.cloud=cloud;this.authority=authority;this.scope=scope;this.storage=storage;}
 async access(){const a=await this.authority();if(a.scope!==this.scope)throw Error('Notebook owner changed during audio operation');return a;}
 async backend(){const a=await this.access();if(!a.binding)return null;const {provider,accountId}=a.binding;if(!['google','microsoft','native'].includes(provider))throw Error('Recording audio stays on device for this storage connector');const c=this.cloud;if(provider==='native'&&c?.portableNativeAudio!==true)throw Error('Verified portable native audio workspace required');if(!c?.listPrivate||!c?.uploadPrivate||!c?.readPrivate)throw Error('Private audio sync is not available');return {provider,options:{accountId},c};}
 async checkDeleted(id){const b=await this.backend();if(!b)return false;const path=deletionPath(this.scope,id),rows=(await b.c.listPrivate(b.provider,path,b.options)).filter(x=>x.path===path);if(!rows.length)return false;const expected=await sha256(deletionBytes(this.scope,id));if(rows.some(x=>x.hash!==expected))throw Error('Invalid audio deletion record');const marker=await b.c.readPrivate(b.provider,path,b.options);if(!marker||await sha256(marker)!==expected)throw Error('Invalid audio deletion marker bytes');await this.access();await this.storage.purge(this.scope,id);return true;}
 async upload(id,record,bytes){const b=await this.backend();if(!b)return false;if(await this.storage.deleted(this.scope,id)||await this.checkDeleted(id))return false;await this.access();const path=audioPath(this.scope,id,record.index);await b.c.uploadPrivate(b.provider,path,bytes,b.options);await this.access();if(await this.checkDeleted(id)){await this.eraseRemote(id);return false;}return true;}
 /** What is in Drive for this recording, or null when its audio was deleted for good. One look at the list says both. */
 async look(b,id){
  // A private folder lists one notebook's recordings together; Drive lists just this one.
  const mine='r/'+scopeKey(this.scope,id)+'/',rows=await b.c.listPrivate(b.provider,b.provider==='native'?'r/'+this.scope+'/':mine,b.options),files=new Map(rows.filter(f=>f.path.startsWith(mine)).map(f=>[f.path,f]));
  // The deletion record itself is still read and checked, as for any other deletion.
  if(files.has(deletionPath(this.scope,id))&&await this.checkDeleted(id)){looks.delete(this.key(b,id));return null;}
  looks.set(this.key(b,id),{at:Date.now(),files});return files;
 }
 key(b,id){return JSON.stringify([b.provider,b.options.accountId,scopeKey(this.scope,id)]);}
 async read(id,record){
  const b=await this.backend();if(!b||await this.storage.deleted(this.scope,id))return null;const path=audioPath(this.scope,id,record.index),seen=looks.get(this.key(b,id));
  // Listening goes from piece to piece: the list is looked at again only for a piece that was not there, or after a while.
  let files=seen&&Date.now()-seen.at<RECENT?seen.files:null;if(!files?.has(path))files=await this.look(b,id);const entry=files?.get(path);if(!entry)return null;
  return this.fetch(b,id,record,entry);
 }
 async fetch(b,id,record,entry){
  await this.access();const bytes=await b.c.readPrivate(b.provider,audioPath(this.scope,id,record.index),typeof entry?.id==='string'?{...b.options,entry}:b.options);await this.access();if(!bytes)return null;
  if(bytes.byteLength!==record.size||await sha256(bytes)!==record.sha256)throw Error('Private recording failed integrity check');return bytes;
 }
 // Notebook sync carries the manifest, never the audio. Reconcile only its
 // declared chunks, including the case where a peer has no local bytes yet.
 // An hour is 240 pieces: one look at the list, then a piece is one upload, and several go at a time.
 // fetch: false only sends. onProgress({done,total}) counts the pieces that are where they belong.
 async reconcile(id,chunks,{origin=false,fetch=true,onProgress=()=>{}}={}){
  const b=await this.backend();
  if(!b)throw Error('Reconnect the original recording account.');
  if(await this.storage.deleted(this.scope,id))return 'deleted';
  const files=await this.look(b,id);if(!files)return 'deleted';
  const rows=chunks.map(raw=>{const rec=chunkRecord(raw);if(rec.recordingId!==id)throw Error('Wrong audio recording');return rec;}),here=await this.storage.have(this.scope,id),total=rows.length;
  let missing=0,done=0,sent=false,next=0,failure=null;onProgress({done,total});
  const piece=async rec=>{
   const path=audioPath(this.scope,id,rec.index),entry=files.get(path);
   if(entry&&entry.hash!==rec.sha256)throw Error('Private recording failed integrity check');
   if(here.has(rec.index)){
    if(entry)return true;if(!origin)return false;
    const local=await this.storage.read(this.scope,id,rec.index);if(!local)return false;
    if(local.byteLength!==rec.size||await sha256(local)!==rec.sha256)throw Error('Local recording failed integrity check');
    await this.access();const made=await b.c.uploadPrivate(b.provider,path,local,{...b.options,knownAbsent:true,recent:true});sent=true;files.set(path,made||{path,hash:rec.sha256});return true;
   }
   if(!entry)return false;if(!fetch)return true;
   const bytes=await this.fetch(b,id,rec,entry);if(!bytes)return false;
   await this.storage.put(this.scope,id,rec,bytes);return true;
  };
  const lane=async()=>{while(next<rows.length&&!failure){const rec=rows[next++];try{if(await piece(rec))done++;else missing++;onProgress({done,total});}catch(e){failure??=e;}}};
  await Promise.all(Array.from({length:Math.min(b.provider==='native'?1:LANES,rows.length)},lane));
  if(failure)throw failure;
  await this.access();
  // Deleted on another device meanwhile: what was sent goes as well.
  if(await this.storage.deleted(this.scope,id)||await this.checkDeleted(id)){if(sent)await this.eraseRemote(id);return 'deleted';}
  return missing||!total?'pending':'synced';
 }
 async eraseRemote(id){const b=await this.backend();if(!b)return false;looks.delete(this.key(b,id));const path=deletionPath(this.scope,id);await this.access();await b.c.uploadPrivate(b.provider,path,deletionBytes(this.scope,id),b.options);await this.access();if(typeof b.c.deletePrivateAudioSession!=='function')throw Error('Cloud audio deletion pending: remote cleanup not supported by this connector');await b.c.deletePrivateAudioSession(b.provider,{scope:this.scope,id},b.options);await this.access();await this.storage.markCloudDeleted(this.scope,id);return true;}
 async erase(id){await this.access();await this.storage.purge(this.scope,id);if(await this.backend())return this.eraseRemote(id);return false;}
}
