// Every notebook and PDF in one zip, in the same folders as the library.
// Notebooks become PDFs. A PDF nobody has written on is copied byte for byte.
import {crc32} from './stored-zip.js';
import {bytesBase64,TRANSFER_CHUNK} from './library.js';
import {sha256} from './vendor/noble-hashes/sha2.js';
import {shareOutput} from './share-output.js';
export const MAX_ZIP=0xffffffff-64*1024*1024,PHONE_ZIP=200*1024*1024;
const utf8=new TextEncoder(),tooLarge=()=>Object.assign(Error('The export is too large for one zip file.'),{name:'TooLargeError'});
/** A file or folder name that Windows, Mac, Linux and Android all accept. */
export function fileName(name,fallback='Untitled'){
 let n=String(name||'').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim();n=[...n].slice(0,100).join('').replace(/[. ]+$/,'').replace(/^[. ]+/,'');
 return !n?fallback:/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)?'_'+n:n;
}
/** Where each document goes: [{doc,path}]. Repeated names get a number. */
export function planExport(docs,folderName){
 const used=new Set(),dirs=new Map();return docs.map(doc=>{
  const folder=folderName(doc);let dir='';if(folder){if(!dirs.has(folder.id)){let base=fileName(folder.name,'Folder'),d=base,n=2;while([...dirs.values()].some(x=>x.toLowerCase()===d.toLowerCase()))d=base+' ('+n+++')';dirs.set(folder.id,d);}dir=dirs.get(folder.id)+'/';}
  const base=fileName(doc.title);let path=dir+base+'.pdf',n=2;while(used.has(path.toLowerCase()))path=dir+base+' ('+n+++').pdf';used.add(path.toLowerCase());return {doc,path};
 });
}
/** Writes a standard zip piece by piece, so nothing but one file is held at a time. */
export class ZipStream{
 constructor(write,max=MAX_ZIP){this.write=write;this.max=max;this.at=0;this.central=[];}
 async put(bytes){if(bytes.length){await this.write(bytes,this.at);this.at+=bytes.length;}}
 async add(name,bytes,time=Date.now()){
  const n=utf8.encode(name),crc=crc32(bytes),d=new Date(Math.max(time||0,Date.UTC(1980,0,2))),clock=d.getHours()<<11|d.getMinutes()<<5|d.getSeconds()>>1,date=d.getFullYear()-1980<<9|d.getMonth()+1<<5|d.getDate();
  if(this.central.length>=65000||this.at+bytes.length+n.length*2+76+this.central.reduce((a,c)=>a+c.length,0)+22>this.max)throw tooLarge();
  const l=new Uint8Array(30+n.length),lv=new DataView(l.buffer),c=new Uint8Array(46+n.length),cv=new DataView(c.buffer);
  for(const [v,o] of [[lv,0],[cv,2]]){v.setUint16(4+o,20,true);v.setUint16(6+o,0x800,true);v.setUint16(10+o,clock,true);v.setUint16(12+o,date,true);v.setUint32(14+o,crc,true);v.setUint32(18+o,bytes.length,true);v.setUint32(22+o,bytes.length,true);v.setUint16(26+o,n.length,true);}
  lv.setUint32(0,0x04034b50,true);cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint32(42,this.at,true);l.set(n,30);c.set(n,46);
  await this.put(l);await this.put(bytes);this.central.push(c);
 }
 async finish(){const start=this.at;for(const c of this.central)await this.put(c);const e=new Uint8Array(22),v=new DataView(e.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,this.central.length,true);v.setUint16(10,this.central.length,true);v.setUint32(12,this.at-start,true);v.setUint32(16,start,true);await this.put(e);return this.at;}
}
async function openTarget(native,name,signal){
 if(native?.beginBulkExport){
  const {token}=await native.beginBulkExport({name,maxBytes:MAX_ZIP}),hash=sha256.create();let size=0;
  return {max:MAX_ZIP,async write(bytes){for(let i=0;i<bytes.length;i+=TRANSFER_CHUNK){const part=bytes.subarray(i,i+TRANSFER_CHUNK);hash.update(part);await native.appendBulkExport({token,offset:size,base64:bytesBase64(part)});size+=part.length;}},
   async save(){await native.finishBulkExport({token,size,sha256:[...hash.digest()].map(b=>b.toString(16).padStart(2,'0')).join('')});return native.presentBulkExport({token});},abort:()=>native.abortBulkExport({token}).catch(()=>{})};
 }
 const max=native?.createTransfer?PHONE_ZIP:MAX_ZIP,parts=[];return {max,async write(bytes){parts.push(new Blob([bytes]));},save:()=>shareOutput(new Blob(parts,{type:'application/zip'}),{name,mime:'application/zip',signal,maxBytes:max}),async abort(){parts.length=0;}};
}
/** render(doc,signal) returns the PDF bytes; original(doc) the untouched file or null. mayExport(doc) is asked again
 * before anything of a document goes into the zip and once more before the zip is saved: what was locked or removed
 * meanwhile is not in it. leftOut counts those. */
export async function exportEverything({docs,folderName,render,original,native,signal,name,onProgress=()=>{},mayExport=async()=>true,leftOut=0}){
 const plan=planExport(docs,folderName),target=await openTarget(native,name,signal),zip=new ZipStream((b,at)=>target.write(b,at),target.max),failed=[],unmarked=[],inside=[],broken=[];let saved=false;
 try{
  for(const [i,{doc,path}] of plan.entries()){
   signal?.throwIfAborted();onProgress(i,plan.length,doc.title);let bytes=null;
   let plain=false;if(!await mayExport(doc)){leftOut++;continue;}
   try{bytes=await render(doc,signal);}
   catch(e){signal?.throwIfAborted();if(!await mayExport(doc)){leftOut++;continue;}console.error(e);plain=true;bytes=await original(doc).catch(()=>null);}
   signal?.throwIfAborted();if(!await mayExport(doc)){leftOut++;continue;}
   if(plain)(bytes?unmarked:failed).push(doc.title);if(bytes){await zip.add(path,bytes,doc.updatedAt);inside.push(doc);}else broken.push(doc);
  }
  const now=new Set(broken);for(const doc of inside)if(await mayExport(doc))now.add(doc);
  // A zip can't give back what is in it, so it is made again without what has been locked since.
  const gone=inside.length+broken.length-now.size;if(gone){await target.abort();saved=true;return await exportEverything({docs:docs.filter(d=>now.has(d)),folderName,render,original,native,signal,name,onProgress,mayExport,leftOut:leftOut+gone});}
  if(!zip.central.length)throw Error('Nothing could be exported.');
  await zip.finish();signal?.throwIfAborted();onProgress(plan.length,plan.length,'');saved=true;const result=await target.save();return {...result,count:zip.central.length,failed,unmarked,leftOut};
 }finally{if(!saved)await target.abort();}
}
