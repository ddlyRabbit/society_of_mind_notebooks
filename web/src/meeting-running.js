// The piece of a recording that is still being made. Its sound comes in about once a second and is put down here at once,
// so that a crash costs a second or two and not the whole piece. A piece that is finished is stored as before
// (meeting-storage.js) and goes from here. For the computer apps: the web app has its own (web-record.js), and phones
// record outside the page.
import {scopeKey,chunkRecord,sha256,MAX_CHUNK_BYTES} from './meeting-model.js';
import {isAudioBytes} from './audio.js';
import {watchClosed,isClosed} from './idb.js';
const DB='som-meeting-running-v1',LIVE=5000,OLD=30*86400000;
const req=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
export class RunningPieces{
 constructor(indexedDB=globalThis.indexedDB){this.indexedDB=indexedDB;this.opened=null;}
 open(){if(!this.opened){this.opened=new Promise((ok,no)=>{const r=this.indexedDB.open(DB,1);r.onupgradeneeded=()=>r.result.createObjectStore('parts',{keyPath:'key'}).createIndex('session','session');r.onsuccess=()=>ok(watchClosed(r.result,()=>{this.opened=null;}));r.onerror=()=>no(r.error);r.onblocked=()=>no(Error('Close other notebook tabs'));});this.opened.catch(()=>{this.opened=null;});}return this.opened;}
 async run(mode,fn){let t;try{t=(await this.open()).transaction('parts',mode);}catch(e){if(!isClosed(e))throw e;this.opened=null;t=(await this.open()).transaction('parts',mode);}const done=new Promise((ok,no)=>{t.oncomplete=ok;t.onabort=t.onerror=()=>no(t.error||Error('Audio storage failed'));}),out=await fn(t.objectStore('parts'));await done;return out;}
 async keep(scope,id,{index,part,startMs,mime,source},data){const session=scopeKey(scope,id),bytes=await data.arrayBuffer();await this.run('readwrite',s=>req(s.put({key:session+'/'+index+'/'+part,session,index,part,startMs,mime,...(source?{source}:{}),at:Date.now(),bytes})));}
 async drop(scope,id,index=null){const session=scopeKey(scope,id),range=IDBKeyRange.bound(session+'/'+(index===null?'':index+'/'),session+'/'+(index===null?'':index+'/')+'\uffff');await this.run('readwrite',s=>req(s.delete(range)));}
 async rows(scope,id){return this.run('readonly',s=>req(s.index('session').getAll(scopeKey(scope,id))));}
 /** What a recorder that is gone had put down, as finished pieces. Null while it may still be recording, in another window. */
 async take(scope,id,{wait=ms=>new Promise(r=>setTimeout(r,ms)),duration=decodedMs}={}){
  let rows=await this.rows(scope,id);const last=()=>rows.reduce((n,r)=>Math.max(n,r.at),0);
  if(rows.length&&Date.now()-last()<LIVE){const before=last();await wait(LIVE);rows=await this.rows(scope,id);if(last()!==before)return null;}
  const out=[];for(const index of new Set(rows.map(r=>r.index))){
   const parts=rows.filter(r=>r.index===index).sort((a,b)=>a.part-b.part),[first]=parts;if(first.part!==0||parts.some((p,i)=>p.part!==i))continue;
   const bytes=new Uint8Array(await new Blob(parts.map(p=>p.bytes)).arrayBuffer());if(!bytes.length||bytes.length>MAX_CHUNK_BYTES||!isAudioBytes(bytes,first.mime))continue;
   // Only what can really be played becomes a part of the recording.
   const durationMs=await duration(bytes).catch(()=>0);if(!(durationMs>0))continue;
   out.push({bytes,row:chunkRecord({recordingId:id,index,startMs:first.startMs,durationMs,mime:first.mime,size:bytes.length,sha256:await sha256(bytes),...(first.source?{source:first.source}:{})})});
  }
  return out.sort((a,b)=>a.row.index-b.row.index);
 }
 /** Pieces nobody came back for. */
 async tidy(){const limit=Date.now()-OLD;await this.run('readwrite',async s=>{for(const r of await req(s.getAll()))if(r.at<limit)await req(s.delete(r.key));});}
}
async function decodedMs(bytes){const C=globalThis.AudioContext||globalThis.webkitAudioContext,context=new C();try{return Math.round((await context.decodeAudioData(bytes.buffer.slice(0))).duration*1000);}finally{await context.close().catch(()=>{});}}
export const runningPieces=new RunningPieces();
