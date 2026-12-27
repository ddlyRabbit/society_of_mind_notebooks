import {scopeKey,chunkRecord,sha256,MAX_CHUNK_BYTES,validId} from './meeting-model.js';
const DB='som-meeting-audio-v1';
function req(r){return new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
export class MeetingStorage{
 constructor(indexedDB=globalThis.indexedDB){this.indexedDB=indexedDB;this.opened=null;}
 open(){if(!this.indexedDB)throw Error('Durable local storage unavailable');if(!this.opened)this.opened=new Promise((ok,no)=>{const r=this.indexedDB.open(DB,1);r.onupgradeneeded=()=>{const audio=r.result.createObjectStore('chunks',{keyPath:'key'});audio.createIndex('session','session');r.result.createObjectStore('deletions',{keyPath:'session'});};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);r.onblocked=()=>no(Error('Close other notebook tabs before recording'));});return this.opened;}
 async run(stores,mode,fn){const db=await this.open(),t=db.transaction(stores,mode),done=new Promise((ok,no)=>{t.oncomplete=ok;t.onabort=()=>no(t.error||Error('Audio storage aborted'));t.onerror=()=>no(t.error||Error('Audio storage failed'));});try{const out=await fn(t);await done;return out;}catch(e){try{t.abort();}catch{}await done.catch(()=>{});throw e;}}
 async put(scope,id,record,bytes){const session=scopeKey(scope,id);const rec=chunkRecord(record);if(rec.recordingId!==id)throw Error('Audio session mismatch');const data=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);if(data.byteLength!==rec.size||data.byteLength>MAX_CHUNK_BYTES||await sha256(data)!==rec.sha256)throw Error('Audio chunk failed integrity check');return this.run(['chunks','deletions'],'readwrite',async t=>{if(await req(t.objectStore('deletions').get(session)))throw Error('Recording audio was permanently removed');let old=await req(t.objectStore('chunks').get(session+'/'+rec.index));if(old&&old.sha256!==rec.sha256)throw Error('Conflicting immutable audio chunk');if(!old)await req(t.objectStore('chunks').add({key:session+'/'+rec.index,session,...rec,bytes:data}));return rec;});}
 async list(scope,id){const session=scopeKey(scope,id);return this.run(['chunks','deletions'],'readonly',async t=>{if(await req(t.objectStore('deletions').get(session)))return [];const result=await req(t.objectStore('chunks').index('session').getAll(session));return result.map(({bytes,key,session,...rest})=>rest).sort((a,b)=>a.index-b.index);});}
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
export class MeetingCloud{
 constructor({cloud,authority,scope,storage}){this.cloud=cloud;this.authority=authority;this.scope=scope;this.storage=storage;}
 async access(){const a=await this.authority();if(a.scope!==this.scope)throw Error('Notebook owner changed during audio operation');return a;}
 async backend(){const a=await this.access();if(!a.binding)return null;const {provider,accountId}=a.binding;if(!['google','microsoft','native'].includes(provider))throw Error('Recording audio stays on device for this storage connector');const c=this.cloud;if(provider==='native'&&c?.portableNativeAudio!==true)throw Error('Verified portable native audio workspace required');if(!c?.listPrivate||!c?.uploadPrivate||!c?.readPrivate)throw Error('Private audio sync is not available');return {provider,options:{accountId},c};}
 async checkDeleted(id){const b=await this.backend();if(!b)return false;const path=deletionPath(this.scope,id),rows=(await b.c.listPrivate(b.provider,path,b.options)).filter(x=>x.path===path);if(!rows.length)return false;const expected=await sha256(deletionBytes(this.scope,id));if(rows.some(x=>x.hash!==expected))throw Error('Invalid audio deletion record');const marker=await b.c.readPrivate(b.provider,path,b.options);if(!marker||await sha256(marker)!==expected)throw Error('Invalid audio deletion marker bytes');await this.access();await this.storage.purge(this.scope,id);return true;}
 async upload(id,record,bytes){const b=await this.backend();if(!b)return false;if(await this.storage.deleted(this.scope,id)||await this.checkDeleted(id))return false;await this.access();const path=audioPath(this.scope,id,record.index);await b.c.uploadPrivate(b.provider,path,bytes,b.options);await this.access();if(await this.checkDeleted(id)){await this.eraseRemote(id);return false;}return true;}
 async read(id,record){const b=await this.backend();if(!b||await this.storage.deleted(this.scope,id)||await this.checkDeleted(id))return null;await this.access();const bytes=await b.c.readPrivate(b.provider,audioPath(this.scope,id,record.index),b.options);await this.access();if(!bytes)return null;if(bytes.byteLength!==record.size||await sha256(bytes)!==record.sha256)throw Error('Private recording failed integrity check');return bytes;}
 // Notebook sync carries the manifest, never the audio. Reconcile only its
 // declared chunks, including the case where a peer has no local bytes yet.
 async reconcile(id,chunks,{origin=false}={}){
  const b=await this.backend();
  if(!b)throw Error('Reconnect the original recording account.');
  if(await this.storage.deleted(this.scope,id)||await this.checkDeleted(id))return 'deleted';
  const entries=await b.c.listPrivate(b.provider,'r/'+scopeKey(this.scope,id)+'/',b.options);
  const files=new Map(entries.map(f=>[f.path,f]));
  let missing=false;
  for(const raw of chunks){
   const rec=chunkRecord(raw);
   if(rec.recordingId!==id)throw Error('Wrong audio recording');
   await this.access();
   const entry=files.get(audioPath(this.scope,id,rec.index));
   if(entry&&entry.hash!==rec.sha256)throw Error('Private recording failed integrity check');
   const local=await this.storage.read(this.scope,id,rec.index);
   if(local){
    if(!entry&&origin){
     if(local.byteLength!==rec.size||await sha256(local)!==rec.sha256)throw Error('Local recording failed integrity check');
     if(!await this.upload(id,rec,local))return 'deleted';
    }else if(!entry)missing=true;
   }else if(entry){
    const bytes=await this.read(id,rec);
    if(!bytes){missing=true;continue;}
    await this.access();
    await this.storage.put(this.scope,id,rec,bytes);
   }else missing=true;
  }
  await this.access();
  if(await this.storage.deleted(this.scope,id)||await this.checkDeleted(id))return 'deleted';
  return missing||!chunks.length?'pending':'synced';
 }
 async eraseRemote(id){const b=await this.backend();if(!b)return false;const path=deletionPath(this.scope,id);await this.access();await b.c.uploadPrivate(b.provider,path,deletionBytes(this.scope,id),b.options);await this.access();if(typeof b.c.deletePrivateAudioSession!=='function')throw Error('Cloud audio deletion pending: remote cleanup not supported by this connector');await b.c.deletePrivateAudioSession(b.provider,{scope:this.scope,id},b.options);await this.access();await this.storage.markCloudDeleted(this.scope,id);return true;}
 async erase(id){await this.access();await this.storage.purge(this.scope,id);if(await this.backend())return this.eraseRemote(id);return false;}
}
