// Bounded, integrity-checked range source for the immutable local PDF cache.
// Partial reads are enabled only after the full original SHA has been verified
// and independent (local) chunk hashes have been committed atomically.
export const PDF_RANGE_THRESHOLD=8*1024*1024;
export const PDF_RANGE_CHUNK=256*1024;
export function abortIfNeeded(signal){
 if(signal?.aborted)throw new DOMException('PDF operation cancelled','AbortError');
}
const isSha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const validRange=(begin,end,length)=>Number.isSafeInteger(begin)&&Number.isSafeInteger(end)&&begin>=0&&end>begin&&end<=length;
export function validatePdfRangeMeta(meta,doc,chunkSize,maxBytes){
 if(!meta||meta.version!==2||meta.contentHash!==doc.contentHash||!isSha(meta.contentHash)||
  !Number.isSafeInteger(meta.size)||meta.size<1||meta.size>maxBytes||meta.size!==doc.size||
  meta.chunkSize!==chunkSize||meta.count!==Math.ceil(meta.size/chunkSize)||
  !Array.isArray(meta.chunkHashes)||meta.chunkHashes.length!==meta.count||!meta.chunkHashes.every(isSha))throw Error('PDF cache integrity metadata is invalid. Reimport the verified original.');
 return meta;
}
export class VerifiedPdfByteSource{
 constructor(meta,{readChunk,sha256,signal=null,maxCachedChunks=3,onProgress=()=>{}}={}){
  this.meta=meta;this.length=meta.size;this.readChunk=readChunk;this.sha256=sha256;this.signal=signal;
  this.maxCachedChunks=Math.max(1,Math.min(4,maxCachedChunks));this.cache=new Map();this.pending=new Map();this.seen=new Set();this.bytesRead=0;this.closed=false;this.onProgress=onProgress;
  signal?.addEventListener('abort',()=>this.close(),{once:true});
 }
 _live(){abortIfNeeded(this.signal);if(this.closed)throw new DOMException('PDF closed','AbortError');}
 async _chunk(i){
  this._live();if(!Number.isSafeInteger(i)||i<0||i>=this.meta.count)throw Error('Invalid PDF cache range');
  if(this.cache.has(i)){const cached=this.cache.get(i);this.cache.delete(i);this.cache.set(i,cached);return cached;}
  if(this.pending.has(i))return this.pending.get(i);
  // No unbounded simultaneous storage reads if PDF.js requests many ranges.
  if(this.pending.size>=2){await Promise.race([...this.pending.values()].map(p=>p.catch(()=>{})));return this._chunk(i);}
  const req=(async()=>{
   const input=await this.readChunk(i);this._live();
   const value=input instanceof Uint8Array?input:input instanceof ArrayBuffer?new Uint8Array(input):null;
   const expected=Math.min(this.meta.chunkSize,this.meta.size-i*this.meta.chunkSize);
   if(!value||value.byteLength!==expected||await this.sha256(value)!==this.meta.chunkHashes[i])throw Error('PDF cache chunk failed integrity verification. Reimport the verified original.');
   this._live();this.cache.set(i,value);while(this.cache.size>this.maxCachedChunks)this.cache.delete(this.cache.keys().next().value);
   if(!this.seen.has(i)){this.seen.add(i);this.bytesRead+=value.byteLength;this.onProgress({phase:'reading',loaded:this.bytesRead,total:this.length});}
   return value;
  })().finally(()=>this.pending.delete(i));
  this.pending.set(i,req);return req;
 }
 async read(begin,end){
  this._live();if(!validRange(begin,end,this.length))throw Error('Invalid PDF range');
  const output=new Uint8Array(end-begin),size=this.meta.chunkSize;
  // Read one storage chunk at a time; no concatenated original or worker
  // payload outside requested range. LRU holds at most three 512 KiB verified chunks by default.
  for(let offset=begin;offset<end;){const i=Math.floor(offset/size),chunk=await this._chunk(i),start=offset-i*size,n=Math.min(end-offset,chunk.length-start);if(n<1)throw Error('Truncated PDF cache range');output.set(chunk.subarray(start,start+n),offset-begin);offset+=n;}
  this._live();return output;
 }
 close(){this.closed=true;this.cache.clear();this.pending.clear();}
 snapshot(){return {length:this.length,readBytes:this.bytesRead,cachedBytes:[...this.cache.values()].reduce((n,x)=>n+x.length,0),cachedChunks:this.cache.size,pending:this.pending.size};}
}
export function memoryPdfByteSource(input,{signal,onProgress=()=>{}}={}){
 let bytes=input instanceof Uint8Array?input:new Uint8Array(input),closed=false,seen=0,length=bytes.length;
 return {length,async read(begin,end){abortIfNeeded(signal);if(closed||!validRange(begin,end,length))throw Error('Invalid PDF range');const result=bytes.slice(begin,end);seen+=result.length;onProgress({phase:'reading',loaded:Math.min(length,seen),total:length});return result;},close(){closed=true;bytes=null;}};
}
