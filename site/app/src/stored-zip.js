// Strict, bounded ZIP-store profile for portable editable notebook archives.
// No extraction to filesystem, no ZIP64, compression, descriptors or paths
// outside the format allowlist. Individual ink records are already compressed.
export const MAX_ARCHIVE_BYTES=200*1024*1024;
const maxEntries=5000,utf8=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const nameOk=n=>/^(manifest\.json|manifest\.sha256|pdf\/original\.pdf|ink\/[-\w]{1,80}\.wink|(?:media|meeting)\/[a-f0-9]{64}\.bin)$/.test(n);
const table=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?(n>>>1)^0xedb88320:n>>>1;return n>>>0;});
export function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=(c>>>8)^table[(c^b)&255];return(c^0xffffffff)>>>0;}
const header=n=>{const a=new Uint8Array(n);return [a,new DataView(a.buffer)]};
const ensure=(ok,msg='Invalid editable archive')=>{if(!ok)throw Error(msg);};
export function packStoredZip(entries){
 ensure(entries.length>0&&entries.length<=maxEntries);let offset=0;const parts=[],central=[],names=new Set();
 for(const {name,bytes} of entries){ensure(nameOk(name)&&!names.has(name));names.add(name);ensure(bytes instanceof Uint8Array&&bytes.length<=MAX_ARCHIVE_BYTES);const n=utf8.encode(name),crc=crc32(bytes),[l,lv]=header(30),[c,cv]=header(46);
 lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint32(14,crc,true);lv.setUint32(18,bytes.length,true);lv.setUint32(22,bytes.length,true);lv.setUint16(26,n.length,true);
 cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint32(16,crc,true);cv.setUint32(20,bytes.length,true);cv.setUint32(24,bytes.length,true);cv.setUint16(28,n.length,true);cv.setUint32(42,offset,true);
 parts.push(l,n,bytes);central.push(c,n);offset+=l.length+n.length+bytes.length;ensure(offset<=MAX_ARCHIVE_BYTES,'Archive exceeds 200 MiB');
 }
 const centralSize=central.reduce((n,b)=>n+b.length,0),[e,ev]=header(22);ev.setUint32(0,0x06054b50,true);ev.setUint16(8,entries.length,true);ev.setUint16(10,entries.length,true);ev.setUint32(12,centralSize,true);ev.setUint32(16,offset,true);
 ensure(offset+centralSize+22<=MAX_ARCHIVE_BYTES,'Archive exceeds 200 MiB');return new Blob([...parts,...central,e],{type:'application/zip'});
}
export async function readStoredZip(file){
 ensure(file instanceof Blob&&file.size>=52&&file.size<=MAX_ARCHIVE_BYTES,'Invalid archive size');
 const read=async(start,length)=>{ensure(Number.isSafeInteger(start)&&Number.isSafeInteger(length)&&start>=0&&length>=0&&start+length<=file.size);return new Uint8Array(await file.slice(start,start+length).arrayBuffer());};
 const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength),end=view(await read(file.size-22,22)),count=end.getUint16(10,true),start=end.getUint32(16,true),size=end.getUint32(12,true);
 ensure(end.getUint32(0,true)===0x06054b50&&end.getUint16(4,true)===0&&end.getUint16(6,true)===0&&end.getUint16(8,true)===count&&count>0&&count<=maxEntries&&end.getUint16(20,true)===0&&start+size===file.size-22);
 ensure(size<=maxEntries*160);const c=await read(start,size),cv=view(c),entries=new Map();let at=0,expected=0;
 for(let i=0;i<count;i++){ensure(at+46<=size&&cv.getUint32(at,true)===0x02014b50);const crc=cv.getUint32(at+16,true),length=cv.getUint32(at+24,true),nl=cv.getUint16(at+28,true),offset=cv.getUint32(at+42,true);
 ensure(cv.getUint16(at+8,true)===0&&cv.getUint16(at+10,true)===0&&cv.getUint32(at+20,true)===length&&cv.getUint16(at+30,true)===0&&cv.getUint16(at+32,true)===0&&cv.getUint16(at+34,true)===0&&offset===expected&&nl>0&&nl<=100&&at+46+nl<=size);
 const name=decoder.decode(c.subarray(at+46,at+46+nl));ensure(nameOk(name)&&!entries.has(name),'Invalid or duplicate archive path');
 const l=view(await read(offset,30));ensure(l.getUint32(0,true)===0x04034b50&&l.getUint16(6,true)===0&&l.getUint16(8,true)===0&&l.getUint32(14,true)===crc&&l.getUint32(18,true)===length&&l.getUint32(22,true)===length&&l.getUint16(26,true)===nl&&l.getUint16(28,true)===0&&decoder.decode(await read(offset+30,nl))===name);
 const dataStart=offset+30+nl;expected=dataStart+length;ensure(expected<=start);
 entries.set(name,{length,read:async()=>{const data=await read(dataStart,length);ensure(crc32(data)===crc,'Archive entry CRC mismatch');return data;}});at+=46+nl;
 }
 ensure(at===size&&expected===start);return entries;
}
