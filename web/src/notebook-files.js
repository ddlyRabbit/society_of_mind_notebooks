// One file per notebook in Drive. The sync engine still thinks in small records that never
// change (a title, a stroke batch); here they are packed into a single file for each notebook,
// and one more for the folder names. PDFs, pictures and recordings stay files of their own.
//
// No device ever changes a file another one may be reading. A new file is written with
// everything this device has read plus what it adds, Drive confirms its checksum, and only then
// do the files it replaces go. Two devices saving at once leave two files; the next sync joins them.
import {watchClosed,isClosed} from './idb.js';
import {gzip,gunzip} from './ink.js';
import {sha256} from './library.js';
// Sending a heavy notebook again for every pause in writing would be slow. Above this size its
// latest changes wait in a second, small file until there are enough of them to be worth it.
const HEAVY=1024*1024;
const MAGIC=Uint8Array.of(83,79,77,78,1),MAX=200*1024*1024,PREFIX='n/',FOLDERS='folders';
const SMALL=/^(?:m\/([-\w]{1,80})\/[-\w]{1,80}\.json|i\/([-\w]{1,80})\/[-\w]{1,80}\/[a-f0-9]{32}\.bin|f\/v1\/[-\w]{1,80}\/[-\w]{1,80}\.json)$/;
const PACKED=/^n\/([-\w]{1,80})\/([a-f0-9]{32})\.bin$/;
/** Which notebook's file a record belongs in; null for what stays a file of its own. */
export const notebookOf=path=>{const m=SMALL.exec(path);return m?m[1]||m[2]||FOLDERS:null;};
const text=new TextEncoder(),words=new TextDecoder('utf-8',{fatal:true});
export async function pack(records){
 const rows=[...records].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([path,bytes])=>[text.encode(path),bytes]);let size=4;for(const [p,b] of rows)size+=8+p.length+b.length;if(size>MAX)throw Error('This notebook is too large to sync.');
 const raw=new Uint8Array(size),view=new DataView(raw.buffer);view.setUint32(0,rows.length,true);let at=4;
 for(const [p,b] of rows){view.setUint32(at,p.length,true);view.setUint32(at+4,b.length,true);raw.set(p,at+8);raw.set(b,at+8+p.length);at+=8+p.length+b.length;}
 const body=await gzip(raw,MAX),out=new Uint8Array(5+body.length);out.set(MAGIC);out.set(body,5);return out;
}
export async function unpack(bytes,notebook=null){
 if(bytes.length<23||!MAGIC.every((n,i)=>bytes[i]===n))throw Error('A notebook file in Drive is damaged or from a newer version. Update Notebooks.');
 const raw=await gunzip(bytes.subarray(5),MAX),view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),out=new Map();let at=4;const count=view.getUint32(0,true);
 for(let i=0;i<count;i++){if(at+8>raw.length)throw Error('Damaged notebook file');const p=view.getUint32(at,true),b=view.getUint32(at+4,true);if(at+8+p+b>raw.length)throw Error('Damaged notebook file');const path=words.decode(raw.subarray(at+8,at+8+p));if(notebookOf(path)===null||notebook!==null&&notebookOf(path)!==notebook||out.has(path))throw Error('Damaged notebook file');out.set(path,raw.slice(at+8+p,at+8+p+b));at+=8+p+b;}
 if(at!==raw.length)throw Error('Damaged notebook file');return out;
}
const wait=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
/** What this device has read from Drive or still has to send, kept apart from the notes themselves. */
class Shelf{
 constructor(name){this.name=name;}
 async connect(){return new Promise((ok,no)=>{const r=indexedDB.open(this.name,1);r.onupgradeneeded=()=>{for(const s of ['index','files','waiting','settled'])r.result.createObjectStore(s);};r.onsuccess=()=>ok(watchClosed(r.result,gone=>{if(this.db===gone)this.db=null;}));r.onerror=()=>no(r.error);r.onblocked=()=>no(Error('Close other Notebooks windows, then try again.'));});}
 async run(stores,mode,fn){this.db??=await this.connect();let t;try{t=this.db.transaction(stores,mode);}catch(e){if(!isClosed(e))throw e;this.db=await this.connect();t=this.db.transaction(stores,mode);}
  const done=new Promise((ok,no)=>{t.oncomplete=ok;t.onabort=t.onerror=()=>no(t.error||Error('Could not save on this device'));}),value=await fn(...stores.map(s=>t.objectStore(s)));await done;return value;}
 range(scope){return IDBKeyRange.bound(scope+'|',scope+'|\uffff');}
 keys(store,scope){return this.run([store],'readonly',async s=>(await wait(s.getAllKeys(this.range(scope)))).map(k=>k.slice(scope.length+1)));}
 index(scope,key){return this.run(['index'],'readonly',i=>wait(i.get(scope+'|'+key)));}
 settle(scope,rows){return this.run(['settled'],'readwrite',s=>{for(const [id,mark] of rows)s.put(mark,scope+'|'+id);});}
 all(store,scope){return this.run([store],'readonly',async s=>{const [k,v]=await Promise.all([wait(s.getAllKeys(this.range(scope))),wait(s.getAll(this.range(scope)))]);return k.map((x,i)=>[x.slice(scope.length+1),v[i]]);});}
 keep(scope,key,index,bytes){return this.run(['index','files'],'readwrite',(i,f)=>{i.put(index,scope+'|'+key);f.put(bytes,scope+'|'+key);});}
 bytes(scope,key){return this.run(['files'],'readonly',f=>wait(f.get(scope+'|'+key)));}
 forget(scope,keys){return this.run(['index','files'],'readwrite',(i,f)=>{for(const k of keys){i.delete(scope+'|'+k);f.delete(scope+'|'+k);}});}
 hold(scope,rows){return this.run(['waiting'],'readwrite',w=>{for(const [path,bytes] of rows)w.put(bytes,scope+'|'+path);});}
 sent(scope,paths){return this.run(['waiting'],'readwrite',w=>{for(const p of paths)w.delete(scope+'|'+p);});}
}
const shelves=new Map();const shelfFor=name=>{if(!shelves.has(name))shelves.set(name,new Shelf(name));return shelves.get(name);};
const each=async(items,limit,fn)=>{let next=0;await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{while(next<items.length)await fn(items[next++]);}));};
/** The same list, read and upload the sync engine already uses, plus flush(), which writes the files. */
export function notebookFiles(backend,{scope,name='som-notebook-files-v1'}){
 if(typeof backend.remove!=='function')return {...backend,flush:async()=>({written:0,removed:0})};
 const shelf=shelfFor(name),packed=new Map(),loose=new Map(),waiting=new Map(),opened=new Map(),standing=new Map(),quiet=new Set(),known=new Map(),done=new Map();let seen=new Map();
 const filesKey=map=>[...(map?.values()||[])].map(e=>e.path+'|'+e.hash).sort().join(' ');
 const group=(map,id)=>{if(!map.has(id))map.set(id,new Map());return map.get(id);};
 async function open(entry){
  const key=entry.path+'|'+entry.hash;if(opened.has(key))return opened.get(key).records;
  let bytes=await shelf.bytes(scope,key);if(bytes&&await sha256(bytes)!==entry.hash)bytes=null;
  if(!bytes){bytes=await backend.read(entry.path,entry);if(!bytes||await sha256(bytes)!==entry.hash)throw Error('Private cloud file failed integrity check');}
  const records=await unpack(bytes,PACKED.exec(entry.path)[1]);opened.set(key,{records,bytes});return records;
 }
 async function look(entry){
  const key=entry.path+'|'+entry.hash,kept=await shelf.index(scope,key);if(kept)return kept;
  const records=await open(entry),index=[];for(const [path,bytes] of records)index.push([path,await sha256(bytes),bytes.length]);
  await shelf.keep(scope,key,index,opened.get(key).bytes);return index;
 }
 // Another device may replace a file between the listing and the reading: then look once more. Drive's
 // list can also name a file for a while after it was replaced. One that is still named but not there
 // the second time counts as gone. Its notes are in the file that replaced it, or this device sends its own again.
 async function list(prefix='',options){try{return await listOnce(prefix,options);}catch(e){if(e?.status!==404)throw e;return listOnce(prefix,{...options,again:true});}}
 // events: how many changes this device holds for each notebook. One whose number and files are both
 // as they were after its last complete sync has nothing to compare, and is left out of the list.
 async function listOnce(prefix,{events=null,again=false}={}){
  if(prefix&&!'f/v1/'.startsWith(prefix)&&!prefix.startsWith('f/v1/'))return backend.list(prefix);
  const only=prefix?FOLDERS:null;standing.clear();const entries=prefix?[...await backend.list('f/v1/'),...await backend.list(PREFIX+FOLDERS+'/')]:await backend.list('');
  packed.clear();loose.clear();waiting.clear();opened.clear();quiet.clear();known.clear();done.clear();seen=new Map();const shelved=await shelf.keys('index',scope),marks=new Map(events?await shelf.all('settled',scope):[]),out=[];let files=[];
  const add=(path,hash,size,extra)=>{const old=seen.get(path);if(old){if(old.hash!==hash)throw Error('Conflicting cloud data for '+path);return;}const e={path,hash,size,...extra};seen.set(path,e);out.push(e);};
  for(const e of entries)standing.set(e.id??e.path,e);
  for(const e of entries){const m=PACKED.exec(e.path),id=notebookOf(e.path);if(m){if(m[2]!==e.hash.slice(0,32))throw Error('Private cloud file failed integrity check');group(packed,m[1]).set(e.path,e);files.push(e);}else if(id!==null){group(loose,id).set(e.path,e);add(e.path,e.hash,e.size,{loose:e});}else out.push(e);}
  const held=await shelf.all('waiting',scope),busy=new Set(held.map(([path])=>notebookOf(path)));
  for(const [id,mark] of marks){if(packed.has(id)&&!loose.has(id)&&!busy.has(id)&&mark.events===events.get(id)&&mark.files===filesKey(packed.get(id)))quiet.add(id);else if(packed.has(id)||loose.has(id))for(const key of mark.files.split(' '))for(const [path,hash] of key&&await shelf.index(scope,key)||[])known.set(path,hash);}
  await each(files.filter(e=>!quiet.has(PACKED.exec(e.path)[1])),8,async e=>{let index;try{index=await look(e);}catch(error){if(!again||error?.status!==404)throw error;const id=PACKED.exec(e.path)[1],left=packed.get(id);left.delete(e.path);if(!left.size)packed.delete(id);standing.delete(e.id??e.path);files=files.filter(f=>f!==e);return;}
   for(const [path,hash,size] of index)add(path,hash,size,{file:e});});
  for(const [path,bytes] of held){const id=notebookOf(path);if(only&&id!==only)continue;group(waiting,id).set(path,bytes);add(path,await sha256(bytes),bytes.length,{});}
  // A file this device once read is gone. If anything in it is in no other file, send it again.
  const live=new Set(files.map(e=>e.path+'|'+e.hash)),old=[];
  for(const key of shelved){if(live.has(key))continue;const path=key.split('|')[0],id=PACKED.exec(path)?.[1];if(only&&id!==only)continue;const index=await shelf.index(scope,key)||[];
   if(index.some(([p])=>!seen.has(p))){const bytes=await shelf.bytes(scope,key),records=bytes?await unpack(bytes,id):new Map();for(const [p,hash,size] of index)if(!seen.has(p)&&records.has(p)){await shelf.hold(scope,[[p,records.get(p)]]);group(waiting,id).set(p,records.get(p));add(p,hash,size,{});}}
   old.push(key);}
  if(old.length)await shelf.forget(scope,old);
  return prefix?out.filter(e=>e.path.startsWith(prefix)):out;
 }
 async function readRecord(path,entry,...more){
  const id=notebookOf(path);if(id===null)return backend.read(path,entry,...more);
  const held=waiting.get(id)?.get(path);if(held)return held;const e=seen.get(path);if(!e)return null;
  if(e.file)return (await open(e.file)).get(path)??null;return backend.read(path,e.loose,...more);
 }
 async function upload(path,bytes){
  if(notebookOf(path)===null)return backend.upload(path,bytes);return (await uploadAll([[path,bytes]]))[0];
 }
 /** Many small records at once: one write on this device instead of one for each. */
 async function uploadAll(rows){
  // On this device's shelf first: the engine counts it as sent from here on, whatever happens next.
  const out=await Promise.all(rows.map(async([path,bytes])=>({path,hash:await sha256(bytes),size:bytes.length}))),fresh=[];
  for(const [i,e] of out.entries()){const old=seen.get(e.path);if(old&&old.hash!==e.hash)throw Error('Conflicting cloud data for '+e.path);if(!old)fresh.push([rows[i],e]);}
  if(fresh.length)await shelf.hold(scope,fresh.map(([row])=>row));for(const [[path,bytes],e] of fresh){group(waiting,notebookOf(path)).set(path,bytes);seen.set(path,e);}return out;
 }
 async function write(id){
  const all=[...(packed.get(id)?.values()||[])].sort((a,b)=>b.size-a.size),small=[...(loose.get(id)?.values()||[])],held=waiting.get(id)||new Map(),weight=list=>list.reduce((n,x)=>n+(x.size??x.length),0);
  const main=all[0]?.size>HEAVY&&weight(all.slice(1))+weight(small)+weight([...held.values()])<all[0].size/4?all[0]:null,files=main?all.slice(1):all;if(!held.size&&!small.length&&files.length<2)return 0;
  const records=new Map(),put=(path,bytes)=>{const old=records.get(path);if(!old)records.set(path,bytes);else if(old.length!==bytes.length||old.some((x,i)=>x!==bytes[i]))throw Error('Conflicting cloud data for '+path);};
  for(const e of files)for(const [path,bytes] of await open(e))put(path,bytes);
  const before=records.size;await each(small.filter(e=>!records.has(e.path)),6,async e=>{const bytes=await backend.read(e.path,e);if(!bytes||await sha256(bytes)!==e.hash)throw Error('Private cloud file failed integrity check');put(e.path,bytes);});
  for(const [path,bytes] of held)put(path,bytes);
  let kept=files.length===1&&records.size===before?files[0]:null,fresh=0;
  if(!kept){const bytes=await pack(records),hash=await sha256(bytes),path=PREFIX+id+'/'+hash.slice(0,32)+'.bin';kept=files.find(e=>e.path===path&&e.hash===hash);
   if(!kept){kept={...await backend.upload(path,bytes,{latest:!!main}),path,hash,size:bytes.length};standing.set(kept.id??path,kept);fresh=1;}
   const index=[];for(const [p,b] of records)index.push([p,await sha256(b),b.length]);await shelf.keep(scope,path+'|'+hash,index,bytes);opened.set(path+'|'+hash,{records,bytes});}
  await shelf.sent(scope,[...held.keys()]);waiting.delete(id);
  // Only now, with the new file checked by Drive itself, do the ones it holds go.
  const gone=files.filter(e=>e!==kept);if(gone.length||small.length){await backend.remove({keep:kept,replaced:gone,small});for(const e of [...gone,...small])standing.delete(e.id??e.path);}
  await shelf.forget(scope,gone.map(e=>e.path+'|'+e.hash));packed.set(id,new Map([...(main?[main]:[]),kept].map(e=>[e.path,e])));loose.delete(id);return fresh;
 }
 async function flush(){let written=0;const ids=new Set([...loose.keys(),...waiting.keys(),...[...packed].filter(([,m])=>m.size>1).map(([id])=>id)]);await each([...ids],4,async id=>{written+=await write(id);});
  if(done.size)await shelf.settle(scope,[...done].filter(([id])=>packed.get(id)?.size).map(([id,events])=>[id,{files:filesKey(packed.get(id)),events}]));opened.clear();done.clear();return {written};}
 /** A record of a notebook that isQuiet() keeps out of the list, exactly as its file in Drive holds it. */
 async function quietRecord(path){
  const id=notebookOf(path);if(id===null||!quiet.has(id))return null;
  for(const e of packed.get(id)?.values()||[])for(const [p,hash,size] of await shelf.index(scope,e.path+'|'+e.hash)||[])if(p===path)return {path,hash,size};return null;
 }
 return {packs:true,list,read:readRecord,upload,uploadAll,flush,quietRecord,isQuiet:id=>quiet.has(id),
  /** Every file as it stands in Drive after flush(). heavy: a notebook whose latest changes wait in a second file. */
  standing:()=>[...standing.values()],latest:path=>{const m=PACKED.exec(path),all=m&&[...(packed.get(m[1])?.values()||[])];return !!all&&all.length>1&&all.reduce((a,b)=>b.size>a.size?b:a).path!==path;},
  /** This device already took this record in, from a file since replaced. */
  knows:(path,hash)=>known.get(path)===hash,settled:(id,events)=>{done.set(id,events);}};
}
