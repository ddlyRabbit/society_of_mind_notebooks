import {sha256} from './vendor/noble-hashes/sha2.js';
export const MIB=1024**2;
// ZIP32, no compression because PDFs, audio and packed ink are already encoded.
export const MAX_BULK_ZIP=0xffffffff-16*MIB;
export const MAX_BUFFERED_ZIP=200*MIB;
export const ENTRY_CHUNK=MIB;
const utf8=new TextEncoder(),hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const check=(v,m)=>{if(!v)throw Error(m);};
const table=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?(n>>>1)^0xedb88320:n>>>1;return n>>>0;});
const header=n=>{const a=new Uint8Array(n);return [a,new DataView(a.buffer)]};
const validPath=path=>typeof path==='string'&&path.length<=480&&!path.startsWith('/')&&!path.endsWith('/')&&path.split('/').every(s=>s&&s!=='.'&&s!=='..'&&!/[\\:*?"<>|\u0000-\u001f\u007f]/u.test(s));
const asBlob=input=>input instanceof Blob?input:new Blob([input]);
export function safeBackupComponent(value){
 let s=String(value||'Untitled').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,'_').trim().replace(/^[. ]+|[. ]+$/g,'');
 s=Array.from(s).slice(0,90).join('').replace(/[. ]+$/g,'')||'Untitled';
 if(/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s))s='_'+s;
 return s;
}
function unique(value,used){
 const base=safeBackupComponent(value);let x=base,n=2;
 while(used.has(x.normalize('NFC').toLowerCase()))x=base+' ('+n+++')';
 used.add(x.normalize('NFC').toLowerCase());return x;
}
export function planBackupPaths(documents){
 check(documents.length>0&&documents.length<=10000,'Backup document count exceeds safe ZIP limit');
 const rootNames=new Set(['unfiled','manifest.json']),folders=new Map(),contents=new Map(),seen=new Set();
 return [...documents].sort((a,b)=>String(a.folderName||'').localeCompare(String(b.folderName||''),'en')||String(a.title).localeCompare(String(b.title),'en')||String(a.id).localeCompare(String(b.id),'en')).map(doc=>{
  check(doc.id&&!seen.has(doc.id)&&['notebook','pdf'].includes(doc.type),'Invalid or duplicate document');seen.add(doc.id);
  let folder='Unfiled';
  if(doc.folderKey&&doc.folderName){if(!folders.has(doc.folderKey))folders.set(doc.folderKey,unique(doc.folderName,rootNames));folder=folders.get(doc.folderKey);}
  if(!contents.has(folder))contents.set(folder,new Set());
  const title=doc.type==='pdf'?String(doc.title).replace(/\.pdf$/i,''):doc.title;
  const stem=unique(title,contents.get(folder));
  return {id:doc.id,type:doc.type,title:doc.title,folder,stem,path:folder+'/'+stem};
 });
}
// Outer ZIP writer with data descriptors, bounded per-chunk buffers, independent
// entry hashes and complete archive hash. Sink close only after verified finish.
export class BulkZipWriter{
 constructor(sink,{authorize=async()=>{},signal=null,maxBytes=MAX_BULK_ZIP}={}){
  this.sink=sink;this.authorize=authorize;this.signal=signal;this.limit=Math.min(maxBytes,MAX_BULK_ZIP);this.offset=0;this.entries=[];this.names=new Set();this.hash=sha256.create();this.closed=false;
 }
 async guard(){if(this.signal?.aborted)throw new DOMException('Cancelled','AbortError');await this.authorize();if(this.signal?.aborted)throw new DOMException('Cancelled','AbortError');}
 async write(data){await this.guard();check(this.offset+data.length<=this.limit,'Backup exceeds this device or ZIP size limit; no complete backup saved.');await this.sink.write(data);await this.guard();this.hash.update(data);this.offset+=data.length;}
 async add(path,input){
  check(!this.closed&&validPath(path)&&!this.names.has(path.toLowerCase())&&this.entries.length<60000,'Invalid or duplicate backup path');
  const blob=asBlob(input),name=utf8.encode(path);check(blob.size<=this.limit&&name.length<=1024,'Backup entry too large');this.names.add(path.toLowerCase());
  const offset=this.offset,[l,lv]=header(30);lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(6,0x808,true);lv.setUint16(12,0x21,true);lv.setUint16(26,name.length,true);
  await this.write(l);await this.write(name);
  let crc=0xffffffff;const digest=sha256.create();
  for(let off=0;off<blob.size;off+=ENTRY_CHUNK){await this.guard();const bytes=new Uint8Array(await blob.slice(off,Math.min(off+ENTRY_CHUNK,blob.size)).arrayBuffer());await this.guard();for(const b of bytes)crc=(crc>>>8)^table[(crc^b)&255];digest.update(bytes);await this.write(bytes);}
  crc=(crc^0xffffffff)>>>0;const [d,dv]=header(16);dv.setUint32(0,0x08074b50,true);dv.setUint32(4,crc,true);dv.setUint32(8,blob.size,true);dv.setUint32(12,blob.size,true);await this.write(d);
  this.entries.push({path,name,offset,crc,size:blob.size});
  return {path,size:blob.size,sha256:hex(digest.digest())};
 }
 async finish(){
  check(!this.closed&&this.entries.length>0,'Backup has no entries');const central=this.offset;
  for(const e of this.entries){const [c,v]=header(46);v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);v.setUint16(6,20,true);v.setUint16(8,0x808,true);v.setUint16(14,0x21,true);v.setUint32(16,e.crc,true);v.setUint32(20,e.size,true);v.setUint32(24,e.size,true);v.setUint16(28,e.name.length,true);v.setUint32(42,e.offset,true);await this.write(c);await this.write(e.name);}
  const [end,v]=header(22);v.setUint32(0,0x06054b50,true);v.setUint16(8,this.entries.length,true);v.setUint16(10,this.entries.length,true);v.setUint32(12,this.offset-central,true);v.setUint32(16,central,true);await this.write(end);await this.guard();this.closed=true;return {size:this.offset,sha256:hex(this.hash.digest())};
 }
}
// Conservative reserve is based on the hard cap of each editable/rendition,
// not optimistic compression or unknown ink metadata. Known source byte totals
// help interpret the ceiling; not an estimate of exact ZIP output.
export function estimateBulkBackup(docs){
 check(docs.length>0&&docs.length<=10000,'Backup document count exceeds safe ZIP limit');
 let originalBytes=0,knownMediaBytes=0,largest=0,planningEstimate=0;
 for(const d of docs){
  const original=d.type==='pdf'?d.size:0;check(Number.isSafeInteger(original)&&original>=0&&original<=200*MIB&&(d.type!=='pdf'||original>0),'Original PDF size unknown; sync metadata first.');
  originalBytes+=original;let media=0;const seen=new Set();
  for(const o of d.objects||[]){if(!o.assetHash||seen.has(o.assetHash))continue;seen.add(o.assetHash);check(Number.isSafeInteger(o.assetSize)&&o.assetSize>=1,'Media size metadata unavailable; sync first.');media+=o.assetSize;}
  for(const section of d.sections||[]){const sessions=section.records?.meetingSessions||{},removed=section.records?.meetingAudioDeletion||{};for(const c of Object.values(section.records?.meetingChunks||{})){if(sessions[c.recordingId]?.audioDeleted||sessions[c.recordingId]?.audioOmitted||removed[c.recordingId]||Object.values(removed).some(x=>x?.recordingId===c.recordingId)||seen.has(c.sha256))continue;seen.add(c.sha256);check(Number.isSafeInteger(c.size)&&c.size>=1,'Recording chunk size unavailable; sync first.');media+=c.size;}}
  knownMediaBytes+=media;
  check(original+media<200*MIB,'A document exceeds the existing 200 MiB editable-archive limit; export it separately after reducing or splitting its contents.');
  largest=Math.max(largest,original+400*MIB);
  // Planning figure only, not a bound: generous 4MiB/page and 16MiB/doc
  // unknown ink/render overhead on top of verified source metadata.
  planningEstimate+=original+Math.min(200*MIB,original+media+16*MIB+4*MIB*(d.pages?.length||1))+Math.min(200*MIB,original+16*MIB+4*MIB*(d.pages?.length||1));
 }
 const zipCeiling=docs.length*400*MIB+originalBytes+docs.length*8192+MIB;
 // Allow two whole ZIP copies (private staging + destination/atomic swap) and
 // multiple largest-document buffers, plus an explicit safety margin.
 return {count:docs.length,originalBytes,knownMediaBytes,knownSourceFloor:originalBytes*2+knownMediaBytes,planningEstimate:planningEstimate+docs.length*8192+MIB,zipCeiling,freeSpace:2*zipCeiling+3*largest+128*MIB,largest};
}
