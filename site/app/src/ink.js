/* Page-scoped append-only vector ink. No original PDF bytes or cloud credentials. */
import {watchClosed,isClosed} from './idb.js';
import {isPencil,graphiteWidth,drawPencil} from './graphite.js';
const DB='workspace-ink-v1', MAX_BYTES=64*1024*1024, MAX_OPS=100000, MAX_POINTS=250000;
const utf8=new TextEncoder(), decodeUtf8=new TextDecoder('utf-8',{fatal:true});
const uuid=()=>{if(typeof crypto.randomUUID==='function')return crypto.randomUUID();const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const h=[...b].map(x=>x.toString(16).padStart(2,'0')).join('');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`};
const validId=x=>typeof x==='string'&&x.length>0&&x.length<=256&&!/[\x00-\x1f]/.test(x);
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const normalized=x=>finite(x)&&x>=0&&x<=1;
export const INK_TOOLS=Object.freeze(['pen','ballpoint','fountain','pencil','marker','highlighter']);
const validPage=page=>validId(page)||(Number.isSafeInteger(page)&&page>=0);
const pageKey=(doc,page)=>{if(!validId(doc)||!validPage(page))throw new Error('Invalid document/page identity');return [doc,page]};
function validateStroke(s){
 if(!s||(s.nonHandwriting!==undefined&&s.nonHandwriting!==true)||!validId(s.id)||!INK_TOOLS.includes(s.tool)||typeof s.color!=='string'||!/^#[\da-fA-F]{6}$/.test(s.color)||!finite(s.width)||s.width<=0||s.width>1||!Array.isArray(s.points)||!s.points.length||s.points.length>MAX_POINTS)throw new Error('Invalid vector stroke');
 const graphite=s.points[0]?.tilt!==undefined;
 for(const p of s.points){
  if(!p||!normalized(p.x)||!normalized(p.y)||!normalized(p.pressure))throw new Error('Invalid stroke point');
  if((p.tilt!==undefined)!==graphite||graphite&&(s.tool!=='pencil'||!Number.isInteger(p.tilt)||p.tilt<0||p.tilt>100))throw Error('Invalid pencil tilt');
 }
 return s;
}
export function validateOp(op){
 if(!op||!validId(op.id)||!Number.isSafeInteger(op.time)||op.time<0||!validId(op.doc)||!validPage(op.page))throw new Error('Invalid ink operation');
 if(op.kind==='add'){validateStroke(op.stroke);if(op.stroke.id!==op.id)throw new Error('Mismatched stroke identity')}
 else if(op.kind==='erase'){if(!Array.isArray(op.targets)||!op.targets.length||op.targets.length>MAX_OPS||!op.targets.every(validId))throw new Error('Invalid erasure')}
 else throw new Error('Invalid operation kind');
 return op;
}
const compare=(a,b)=>(a.time-b.time)||(a.id<b.id?-1:a.id>b.id?1:0);
// Erasures always win, even if the add arrives afterwards. Identical retries are idempotent.
function canonical(op){return op.kind==='add'?JSON.stringify([op.id,op.doc,op.page,op.time,'add',op.stroke.tool,op.stroke.color,op.stroke.width,op.stroke.points.map(p=>[p.x,p.y,p.pressure,p.tilt]),op.stroke.nonHandwriting===true]):JSON.stringify([op.id,op.doc,op.page,op.time,'erase',[...new Set(op.targets)].sort()]);}
const leaned=op=>op.kind==='add'&&op.stroke.points[0]?.tilt!==undefined;
const upright=op=>leaned(op)?{...op,stroke:{...op.stroke,points:op.stroke.points.map(({tilt,...p})=>p)}}:op;
// A version from before tilt kept a pencil stroke without it. That copy is the same stroke; the one with tilt is kept.
function checkSame(a,b){if(leaned(a)!==leaned(b)){a=upright(a);b=upright(b);}if(canonical(a)!==canonical(b))throw new Error('Conflicting immutable operation ID')}
export function materialize(ops){
 const seen=new Map(), gone=new Set(), added=[];
 for(const op of ops){validateOp(op);const twin=seen.get(op.id);if(twin){checkSame(twin,op);if(leaned(op)&&!leaned(twin)){seen.set(op.id,op);added[added.indexOf(twin)]=op;}continue;}seen.set(op.id,op);if(op.kind==='erase')for(const id of op.targets)gone.add(id);else added.push(op);}
 return added.sort(compare).filter(op=>!gone.has(op.id)).map(op=>op.stroke);
}
export async function sha256(input){const bytes=input instanceof Blob?await input.arrayBuffer():input;return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('')}
const request=r=>new Promise((res,rej)=>{r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
// Whoever waits for a request hears of its failure there; the end of the transaction then says it to nobody.
const transactionDone=t=>{const p=new Promise((res,rej)=>{t.oncomplete=()=>res();t.onabort=t.onerror=()=>rej(t.error||Error('Handwriting could not be read or saved just now'));});p.catch(()=>{});return p;};
// No finer than a pen writes (0.003 mm on a page), so a page of handwriting stays small.
const fine=(v,n)=>typeof v==='number'?Math.round(v*n)/n:v;
export class InkStore{
 static async connect(){const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>{const db=req.result;const ops=db.createObjectStore('ops',{keyPath:['doc','page','id']});ops.createIndex('byPage',['doc','page']);ops.createIndex('pending','pending');const history=db.createObjectStore('history',{keyPath:['doc','page','key']});history.createIndex('byPage',['doc','page']);};return request(req)}
 static async open(){return new InkStore(await InkStore.connect())}
 constructor(db){this.db=watchClosed(db,()=>{});}
 close(){this.db.close()}
 /** With a connection that the browser has closed meanwhile, on a new one. */
 async _begin(stores,mode='readonly'){try{return this.db.transaction(stores,mode);}catch(e){if(!isClosed(e))throw e;this.db=watchClosed(await InkStore.connect(),()=>{});return this.db.transaction(stores,mode);}}
 async _records(doc,page){const key=pageKey(doc,page);const tx=await this._begin('ops');const done=transactionDone(tx);const rows=await request(tx.objectStore('ops').index('byPage').getAll(key));await done;return rows}
 async getPage(doc,page){return materialize((await this._records(doc,page)).map(x=>x.op))}
 // Page identities only: avoids loading or decoding ink across a notebook at startup.
 async pageIds(doc){
  if(!validId(doc))throw Error('Invalid ink document');
  const tx=await this._begin('ops'),done=transactionDone(tx),store=tx.objectStore('ops'),pages=new Set();
  // WebKit can fail opening a key cursor just after restarting. Read
  // primary keys in batches. An array sorts after any valid page or id,
  // so we can skip the rest of the last page, even on a very large sheet.
  const end=[doc,[]],limit=1024;
  let start=[doc];
  for(;;){
   const keys=await request(store.getAllKeys(IDBKeyRange.bound(start,end),limit));
   for(const [,page] of keys)pages.add(page);
   if(keys.length<limit)break;
   start=[doc,keys.at(-1)[1],[]];
  }
  await done;return [...pages];
 }

 async _apply(doc,page,make){
  return (await this._applyPages(doc,new Map([[page,make]]))).get(page);
 }
 // Moving between pages must either write every fragment and undo record
 // or leave all pages intact, even if a sync deleted one of the sources.
 async changeSelection(doc,changes){
  const jobs=new Map();
  for(const [page,{ids,add}] of changes)jobs.set(page,ops=>{
   const keep=new Set(ids),before=materialize(ops).filter(s=>keep.has(s.id));
   if(before.length!==ids.length)throw Error('Handwriting changed. Select it again.');
   return this._change(doc,page,before,add,before);
  });
  return this._applyPages(doc,jobs);
 }
 async _applyPages(doc,jobs){
 const tx=await this._begin(['ops','history'],'readwrite'),done=transactionDone(tx),os=tx.objectStore('ops'),hs=tx.objectStore('history');
 const result=new Map(),changed=[];
 try{
 for(const [page,make] of jobs){
 const key=pageKey(doc,page),rows=await request(os.index('byPage').getAll(key)), history=await request(hs.index('byPage').getAll(key));
 const out=make(rows.map(r=>r.op),history);const byId=new Map(rows.map(x=>[x.id,x.op]));
 for(const op of out.ops){validateOp(op);if(op.doc!==doc||op.page!==page)throw new Error('Operation belongs to a different document/page');const twin=byId.get(op.id);if(twin){checkSame(twin,op);if(leaned(op)&&!leaned(twin)){byId.set(op.id,op);const row=rows.find(r=>r.id===op.id);if(row)os.put({...row,op});}continue;}byId.set(op.id,op);os.add({doc,page,id:op.id,op,pending:out.remote?0:1});}
 if(out.history)hs.add({...out.history,doc,page,seq:1+history.reduce((max,h)=>Math.max(max,h.seq||0),0)});
 if(out.undone)hs.delete([doc,page,out.undone]);
 if(out.clearRedo)for(const h of history)if(h.state==='redo')hs.delete([doc,page,h.key]);
 if(out.remap?.size)for(const h of history){if(h.key===out.undone)continue;
 let changed=false;const remapId=id=>{const fresh=out.remap.get(id);if(fresh){changed=true;return fresh;}return id;};
 const remapStroke=stroke=>{const id=remapId(stroke.id);return id!==stroke.id?{...stroke,id}:stroke;};
 const next={...h};if(h.ids)next.ids=h.ids.map(remapId);
 for(const key of ['before','after','strokes'])if(Array.isArray(h[key]))next[key]=h[key].map(remapStroke);
 if(changed)hs.put(next);
 }
 if(out.newHistory)hs.put({...out.newHistory,doc,page});
 result.set(page,out.result);if(byId.size>rows.length)changed.push({doc,page});
 }
 await done;if(this.onChange)for(const change of changed)queueMicrotask(()=>{try{this.onChange?.(change);}catch{}});
 return result;
 }catch(e){try{tx.abort()}catch{} await done.catch(()=>{});throw e}
 }
 _op(doc,page,kind,details){return {id:uuid(),doc,page,time:Date.now(),kind,...details}}
 _addOp(doc,page,stroke){
 const op=this._op(doc,page,'add',{});op.stroke={id:op.id,tool:stroke.tool||'pen',...(stroke.nonHandwriting===true?{nonHandwriting:true}:{}),color:stroke.color||'#202020',width:stroke.width??.003,points:stroke.points.map(p=>({x:fine(p.x,65536),y:fine(p.y,65536),pressure:fine(p.pressure??.5,1024),...(p.tilt!==undefined?{tilt:p.tilt}:{})}))};validateStroke(op.stroke);return op;
 }
 _change(doc,page,live,fragments,before){
 const ops=[];if(live.length)ops.push(this._op(doc,page,'erase',{targets:live.map(s=>s.id)}));
 const adds=fragments.map(s=>this._addOp(doc,page,s));ops.push(...adds);
 const after=adds.map(o=>o.stroke);if(!ops.length)return {ops,result:[]};
 return {ops,history:{key:uuid(),time:Date.now(),state:'undo',kind:'change',before,after:after.map(s=>({id:s.id}))},clearRedo:true,result:after};
 }
 async addStroke(doc,page,stroke){return this._apply(doc,page,()=>{const out=this._change(doc,page,[],[stroke],[]);return {...out,result:out.result[0]};})}
 /** Several strokes as one step, for writing that moves here from another page. */
 async addStrokes(doc,page,strokes){return this._apply(doc,page,()=>this._change(doc,page,[],strokes,[]));}
 async erase(doc,page,ids){if(!Array.isArray(ids))throw new Error('Invalid targets');return this._apply(doc,page,ops=>{const wanted=new Set(ids),selected=materialize(ops).filter(s=>wanted.has(s.id));if(!selected.length)return {ops:[],result:[]};const out=this._change(doc,page,selected,[],selected);return {...out,result:selected.map(s=>s.id)};})}
 // Replacements (partial erase, shape correction, move/resize) are committed atomically.
 // A concurrent deletion wins against the replaced ID: stale replacements are skipped.
 async replaceStrokes(doc,page,changes){if(!Array.isArray(changes))throw Error('Invalid replacements');return this._apply(doc,page,ops=>{
 const live=new Map(materialize(ops).map(s=>[s.id,s])),seen=new Set(),selected=[],fragments=[];
 for(const change of changes){if(!change||!validId(change.id)||!Array.isArray(change.fragments)||seen.has(change.id))throw Error('Invalid replacements');seen.add(change.id);const s=live.get(change.id);if(!s)continue;selected.push(s);fragments.push(...change.fragments);}
 if(!selected.length)return {ops:[],result:[]};return this._change(doc,page,selected,fragments,selected);
 });}
 /** The page written on last, from what each page remembers of earlier sessions. */
 async lastPage(doc){if(!validId(doc))throw Error('Invalid ink document');const tx=await this._begin('history'),done=transactionDone(tx),rows=await request(tx.objectStore('history').index('byPage').getAll(IDBKeyRange.bound([doc,''],[doc,'\uffff'])));await done;let last=null;for(const h of rows)if(h.state!=='redo'&&(!last||h.time>last.time||h.time===last.time&&(h.seq||0)>(last.seq||0)))last=h;return last?.page??null;}
 async undo(doc,page){return this._apply(doc,page,(ops,history)=>{
 const h=history.filter(x=>x.state!=='redo').sort((a,b)=>(b.seq||0)-(a.seq||0)||b.time-a.time||(a.key<b.key?1:-1))[0];if(!h)return {ops:[],result:false};
 const live=new Map(materialize(ops).map(s=>[s.id,s]));
 const before=h.kind==='change'?h.before:h.kind==='erase'?h.strokes:[],after=h.kind==='change'?h.after:h.kind==='add'?h.ids.map(id=>live.get(id)).filter(Boolean):[];
 const selected=after.map(s=>live.get(s.id)).filter(Boolean),newOps=[];
 if(selected.length)newOps.push(this._op(doc,page,'erase',{targets:selected.map(s=>s.id)}));
 const restored=before.map(s=>this._addOp(doc,page,s));newOps.push(...restored);
 return {ops:newOps,undone:h.key,remap:new Map(before.map((s,i)=>[s.id,restored[i].id])),newHistory:{...h,state:'redo',kind:'change',before:restored.map(o=>o.stroke),after:selected,redoOrder:1+history.reduce((n,row)=>Math.max(n,row.redoOrder||0),0)},result:true};
 });}
 async redo(doc,page){return this._apply(doc,page,(ops,history)=>{
 const h=history.filter(x=>x.state==='redo').sort((a,b)=>(b.redoOrder||0)-(a.redoOrder||0))[0];if(!h)return {ops:[],result:false};
 const live=new Map(materialize(ops).map(s=>[s.id,s])),selected=h.before.map(s=>live.get(s.id)).filter(Boolean),newOps=[];
 if(selected.length)newOps.push(this._op(doc,page,'erase',{targets:selected.map(s=>s.id)}));
 const added=h.after.map(s=>this._addOp(doc,page,s));newOps.push(...added);
 return {ops:newOps,undone:h.key,remap:new Map(h.after.map((s,i)=>[s.id,added[i].id])),newHistory:{...h,state:'undo',before:selected,after:added.map(o=>({id:o.id})),redoOrder:0},result:true};
 });}
 async pending(doc,page){return (await this._records(doc,page)).filter(x=>x.pending===1).map(x=>x.op)}
 async pendingPages(){
  const tx=await this._begin('ops'),done=transactionDone(tx),result=[];
  // The pending index returns primary keys in (doc,page,id) order.
  // Never read the stroke payloads or acknowledge them during discovery.
  const keys=await request(tx.objectStore('ops').index('pending').getAllKeys(1));
  await done;
  for(const [doc,page] of keys){
   const prev=result.at(-1);
   if(!prev||prev.doc!==doc||prev.page!==page)result.push({doc,page});
  }
  return result;
 }
 async getOperations(doc,page){return (await this._records(doc,page)).map(r=>r.op)}
 async markSynced(doc,page,ids){pageKey(doc,page);const idSet=new Set(ids),tx=await this._begin('ops','readwrite'),done=transactionDone(tx),store=tx.objectStore('ops');const rows=await request(store.index('byPage').getAll([doc,page]));for(const row of rows){if(idSet.has(row.id)&&row.pending===1){row.pending=0;store.put(row)}}await done}
 async operationIds(doc,page){const tx=await this._begin('ops'),finished=transactionDone(tx),keys=await request(tx.objectStore('ops').index('byPage').getAllKeys(pageKey(doc,page)));await finished;return keys.map(k=>k[2]).sort();}
 // Only a never-published, fresh archive import namespace may be discarded.
 async discardImportStage(doc,pages){if(!/^[-0-9a-f]{36}(?::[a-f0-9]{64})?$/.test(doc)||!Array.isArray(pages)||pages.length>3000)throw Error('Invalid unpublished import stage');const tx=await this._begin(['ops','history'],'readwrite'),finished=transactionDone(tx);for(const page of pages)for(const store of ['ops','history']){const os=tx.objectStore(store),ids=await request(os.index('byPage').getAllKeys(pageKey(doc,page)));for(const key of ids)os.delete(key);}await finished;}
 async importPageOperations(doc,page,ops){if(!Array.isArray(ops)||ops.length>MAX_OPS)throw Error('Invalid operation batch');return this._apply(doc,page,existing=>{if(existing.length)throw Error('Archive destination already contains ink');return {ops,remote:false,result:materialize(ops)};});}
 async mergeRemote(doc,page,ops){if(!Array.isArray(ops)||ops.length>MAX_OPS)throw Error('Invalid operation batch');return this._apply(doc,page,existing=>({ops,remote:true,result:materialize([...existing,...ops])}))}
}
// Compact, exact Float64 coordinate blocks; metadata is UTF-8. Optionally gzip,
// using the browser's streaming implementation off the critical drawing path.
const magic=Uint8Array.of(87,73,78,75,1); // WINK 1
// Gzip integrity check also covers older fallback inflate APIs that can return
// a partial output without flagging an incomplete gzip trailer.
const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n&1)?(n>>>1)^0xedb88320:n>>>1;return n>>>0;});
function verifyGzip(gzip,raw){if(gzip.length<18||gzip[0]!==0x1f||gzip[1]!==0x8b||gzip[2]!==8)throw Error('Invalid gzip ink archive');let crc=0xffffffff;for(const byte of raw)crc=(crc>>>8)^crcTable[(crc^byte)&255];crc=(crc^0xffffffff)>>>0;const trailer=new DataView(gzip.buffer,gzip.byteOffset+gzip.length-8,8);if(trailer.getUint32(0,true)!==crc||trailer.getUint32(4,true)!==raw.length)throw Error('Ink gzip integrity check failed');}

function toU8(data){if(data instanceof Uint8Array)return data;if(data instanceof ArrayBuffer)return new Uint8Array(data);if(ArrayBuffer.isView(data))return new Uint8Array(data.buffer,data.byteOffset,data.byteLength);throw Error('Expected binary data')}
async function transform(bytes,kind,max=MAX_BYTES){
 if(typeof (kind==='compress'?globalThis.CompressionStream:globalThis.DecompressionStream)!=='function'){
 const {default:pako}=await import('./ink-pako.js');const codec=kind==='compress'?new pako.Deflate({gzip:true}):new pako.Inflate();const chunks=[];let size=0;codec.onData=chunk=>{size+=chunk.length;if(size>max)throw Error('Ink archive exceeds safe size');chunks.push(chunk)};codec.push(bytes,true);if(codec.err||!codec.ended)throw Error(codec.msg||'Invalid compressed ink archive');const result=new Uint8Array(size);let offset=0;for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.length;}return result;
 }
 const trans=kind==='compress'?new CompressionStream('gzip'):new DecompressionStream('gzip');const reader=new Blob([bytes]).stream().pipeThrough(trans).getReader();const chunks=[];let size=0;try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max)throw Error('Ink archive exceeds safe size');chunks.push(value);}}catch(e){await reader.cancel().catch(()=>{});throw e}const result=new Uint8Array(size);let offset=0;for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.length}return result}
export const gzip=(bytes,max)=>transform(bytes,'compress',max);
export async function gunzip(bytes,max){const raw=await transform(bytes,'decompress',max);verifyGzip(bytes,raw);return raw;}
export async function encodeOps(ops,{compress=true}={}){
 if(!Array.isArray(ops)||ops.length>MAX_OPS)throw Error('Invalid operation batch');let size=4;const encoded=ops.map(op=>{validateOp(op);const meta=op.kind==='add'?{id:op.id,doc:op.doc,page:op.page,time:op.time,kind:'add',tool:op.stroke.tool,color:op.stroke.color,width:op.stroke.width,...(op.stroke.points[0].tilt!==undefined?{pencilTilt:op.stroke.points.map(p=>p.tilt)}:{}),...(op.stroke.nonHandwriting===true?{nonHandwriting:true}:{})}:op;
 const metaBytes=utf8.encode(JSON.stringify(meta)),points=op.kind==='add'?op.stroke.points:[];size+=8+metaBytes.length+points.length*24;if(size>MAX_BYTES)throw Error('Ink archive exceeds safe size');return {metaBytes,points}});
 const raw=new Uint8Array(size),dv=new DataView(raw.buffer);let off=0;dv.setUint32(off,ops.length,true);off+=4;
 for(const {metaBytes,points} of encoded){dv.setUint32(off,metaBytes.length,true);dv.setUint32(off+4,points.length,true);off+=8;raw.set(metaBytes,off);off+=metaBytes.length;for(const p of points){dv.setFloat64(off,p.x,true);dv.setFloat64(off+8,p.y,true);dv.setFloat64(off+16,p.pressure,true);off+=24}}
 let body=raw,flag=0;if(compress&&raw.length>1024){const zipped=await transform(raw,'compress');if(zipped.length<raw.length){body=zipped;flag=1}}
 const out=new Uint8Array(6+body.length);out.set(magic);out[5]=flag;out.set(body,6);return out;
}
export async function decodeOps(data){
 const bytes=toU8(data);if(bytes.length<10||bytes.length>MAX_BYTES+6||!magic.every((n,i)=>bytes[i]===n)||![0,1].includes(bytes[5]))throw Error('Unknown or invalid ink archive');const raw=bytes[5]?await transform(bytes.subarray(6),'decompress'):bytes.subarray(6);if(bytes[5])verifyGzip(bytes.subarray(6),raw);const dv=new DataView(raw.buffer,raw.byteOffset,raw.byteLength);let off=0;const requireBytes=n=>{if(!Number.isSafeInteger(n)||n<0||n>raw.length-off)throw Error('Truncated ink archive')};requireBytes(4);const count=dv.getUint32(off,true);off+=4;if(count>MAX_OPS)throw Error('Too many ink operations');const ops=[];
 for(let i=0;i<count;i++){requireBytes(8);const len=dv.getUint32(off,true),n=dv.getUint32(off+4,true);off+=8;if(n>MAX_POINTS)throw Error('Too many points');requireBytes(len+n*24);const meta=JSON.parse(decodeUtf8.decode(raw.subarray(off,off+len)));off+=len;let op=meta;
 if(meta.kind==='add'){
  // WINK v1 retains the original x/y/pressure triples for older readers.
  const tilt=meta.pencilTilt;
  if(tilt!==undefined&&(!Array.isArray(tilt)||tilt.length!==n))throw Error('Invalid pencil tilt count');
  const points=[];for(let j=0;j<n;j++){points.push({x:dv.getFloat64(off,true),y:dv.getFloat64(off+8,true),pressure:dv.getFloat64(off+16,true),...(tilt?{tilt:tilt[j]}:{})});off+=24}op={id:meta.id,doc:meta.doc,page:meta.page,time:meta.time,kind:'add',stroke:{id:meta.id,tool:meta.tool,color:meta.color,width:meta.width,points,...(meta.nonHandwriting===true?{nonHandwriting:true}:{})}}}else if(n!==0)throw Error('Invalid points on an erasure');ops.push(validateOp(op))}
 if(off!==raw.length)throw Error('Unexpected trailing ink bytes');return ops;
}
// Legacy 'pen' uses its original pressure response; newer pen styles share the same
// normalized geometry and exact binary coordinate format.
export const nibWidth=(s,p)=>s.width*(s.tool==='ballpoint'?.85+.3*p.pressure:s.tool==='fountain'?.2+1.75*Math.pow(p.pressure,1.15):s.tool==='pencil'?graphiteWidth(p):s.tool==='marker'||s.tool==='highlighter'?1:Math.max(.2,p.pressure*1.5));
// Learn's annotation pen: a round nib at every sample joined by tapered sides,
// filled once so joins stay solid.
function fillNib(ctx,pts,radius,width,height){
 let last=null;ctx.beginPath();
 for(const p of pts){const x=p.x*width,y=p.y*height,r=radius(p);
  ctx.moveTo(x+r,y);for(let j=1;j<12;j++){const a=j*Math.PI/6;ctx.lineTo(x+r*Math.cos(a),y+r*Math.sin(a));}ctx.closePath();
  if(last){const a=Math.atan2(y-last.y,x-last.x),dx=Math.sin(a),dy=-Math.cos(a);ctx.moveTo(last.x+last.r*dx,last.y+last.r*dy);ctx.lineTo(x+r*dx,y+r*dy);ctx.lineTo(x-r*dx,y-r*dy);ctx.lineTo(last.x-last.r*dx,last.y-last.r*dy);ctx.closePath();}
  last={x,y,r};
 }ctx.fill();
}
// Learn draws a 1.8 pt line whose nib is 0.4 + 1.2 × pressure (mouse and touch:
// exactly 1). The stored pressure makes the existing 1.5 × pressure pen format
// produce that same width on every device.
export const PEN_POINTS=1.8,MARKER_POINTS=14;
export const penStroke=(e,pageSize)=>({width:PEN_POINTS*1.6/1.5/pageSize,pressure:e.pointerType==='pen'?(.4+1.2*Math.max(0,Math.min(1,e.pressure||0)))/1.6:1/1.6});
// How far a pencil leans, 0 to 100, on the scale of reMarkable's Marker: up to 30 is a writing hand, near 100 the side
// of the lead. A pen on glass is held further over than a pencil and reports little past 60 degrees, so its angles are
// spread over the same range. A pen that reports no angle stays upright and still answers to pressure.
export function penLean(e){
 const rad=Math.PI/180,tan=v=>Math.tan(Math.max(-89,Math.min(89,v||0))*rad);
 const lean=Number.isFinite(e.altitudeAngle)&&(e.altitudeAngle<Math.PI/2||!e.tiltX&&!e.tiltY)?90-e.altitudeAngle/rad:Math.atan(Math.hypot(tan(e.tiltX),tan(e.tiltY)))/rad;
 return Math.round(Math.max(0,Math.min(100,lean<=35?lean/35*30:30+(lean-35)/27*65)));
}
/** One sample of the pencil. A finger or mouse draws an even, upright line. */
export const pencilPoint=e=>e.pointerType==='pen'?{pressure:Math.max(0,Math.min(1,e.pressure||0)),tilt:penLean(e)}:{pressure:.5,tilt:0};
// live: the last stroke is still being drawn, so a pencil keeps what it has.
export function renderInk(ctx,strokes,width,height,{live=false}={}){
 const dim=Math.min(width,height);ctx.save();ctx.lineCap='round';ctx.lineJoin='round';for(const s of strokes){const pts=s.points;if(!pts.length)continue;if(isPencil(s)){drawPencil(ctx,s,width,height,{live});continue;}ctx.strokeStyle=s.color;ctx.fillStyle=s.color;ctx.globalAlpha=s.tool==='highlighter'?.30:s.tool==='marker'?.68:1;const penWidth=p=>Math.max(.5,nibWidth(s,p)*dim);
 // A continuous path avoids alpha accumulation at translucent marker/highlighter joints.
 if(s.tool==='highlighter'||s.tool==='marker'){ctx.lineWidth=Math.max(.5,s.width*dim);ctx.beginPath();ctx.moveTo(pts[0].x*width,pts[0].y*height);for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i].x*width,pts[i].y*height);if(pts.length===1)ctx.lineTo(pts[0].x*width+.001,pts[0].y*height);ctx.stroke();continue;}
 if(s.tool==='pen'&&s.nonHandwriting!==true){fillNib(ctx,pts,p=>penWidth(p)/2,width,height);continue;}
 if(pts.length===1){ctx.beginPath();ctx.arc(pts[0].x*width,pts[0].y*height,penWidth(pts[0])/2,0,Math.PI*2);ctx.fill();continue;}
 // Pressure-sensitive styles use the original measured samples with no random texture,
 // keeping re-rendering and exported PDF geometry deterministic across devices.
 for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i];ctx.lineWidth=(penWidth(a)+penWidth(b))/2;ctx.beginPath();ctx.moveTo(a.x*width,a.y*height);ctx.lineTo(b.x*width,b.y*height);ctx.stroke();}
 }ctx.restore();
}
