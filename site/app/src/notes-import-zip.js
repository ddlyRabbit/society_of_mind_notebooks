// Reads a zip someone chose. Sizes, counts and paths are checked before anything is unpacked, so a small file cannot fill
// the device. The app's own stored-zip.js takes only our archives and stays as it is.
export const ZIP_LIMITS=Object.freeze({entries:20000,one:500*1024*1024,all:4*1024*1024*1024,ratio:1100});
const refuse=text=>{throw Error(text);},BAD='This zip is damaged.';
async function bytesOf(blob,at,length){if(!Number.isSafeInteger(at)||!Number.isSafeInteger(length)||at<0||length<0||at+length>blob.size)refuse(BAD);return new Uint8Array(await blob.slice(at,at+length).arrayBuffer());}
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength),big=(v,at)=>{const n=v.getBigUint64(at,true);if(n>BigInt(Number.MAX_SAFE_INTEGER))refuse(BAD);return Number(n);};
function nameOf(bytes,flag){
 if(!(flag&0x800))try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{return new TextDecoder('windows-1252').decode(bytes);}
 return new TextDecoder().decode(bytes);
}
/** → [{path:[…],name,size,locked,read()}], folders and what a Mac adds left out. */
export async function openZip(blob,limits=ZIP_LIMITS){
 if(blob.size<22)refuse(BAD);
 const tail=await bytesOf(blob,Math.max(0,blob.size-66000),Math.min(66000,blob.size)),t=view(tail);let end=-1;
 for(let i=tail.length-22;i>=0;i--)if(t.getUint32(i,true)===0x06054b50&&i+22+t.getUint16(i+20,true)<=tail.length){end=i;break;}
 if(end<0)refuse(BAD);
 let count=t.getUint16(end+10,true),size=t.getUint32(end+12,true),start=t.getUint32(end+16,true);
 if((count===0xffff||size===0xffffffff||start===0xffffffff)&&end>=20&&t.getUint32(end-20,true)===0x07064b50){
  const z=view(await bytesOf(blob,big(t,end-12),56));if(z.getUint32(0,true)!==0x06064b50)refuse(BAD);count=big(z,32);size=big(z,40);start=big(z,48);
 }
 if(count>limits.entries)refuse('This zip holds too many files.');if(size>limits.entries*400)refuse(BAD);
 const c=await bytesOf(blob,start,size),v=view(c),out=[];let at=0,all=0;
 for(let i=0;i<count;i++){
  if(at+46>c.length||v.getUint32(at,true)!==0x02014b50)refuse(BAD);
  const flag=v.getUint16(at+8,true),method=v.getUint16(at+10,true),nl=v.getUint16(at+28,true),xl=v.getUint16(at+30,true),next=at+46+nl+xl+v.getUint16(at+32,true);if(next>c.length)refuse(BAD);
  let packed=v.getUint32(at+20,true),full=v.getUint32(at+24,true),local=v.getUint32(at+42,true);
  for(let x=at+46+nl,stop=x+xl;x+4<=stop;){
   const id=v.getUint16(x,true),length=v.getUint16(x+2,true);let y=x+4;const last=Math.min(stop,y+length),take=()=>{if(y+8>last)refuse(BAD);const n=big(v,y);y+=8;return n;};
   if(id===1){if(full===0xffffffff)full=take();if(packed===0xffffffff)packed=take();if(local===0xffffffff)local=take();}
   x+=4+length;
  }
  const raw=nameOf(c.subarray(at+46,at+46+nl),flag).replaceAll('\\','/'),parts=raw.split('/').filter(p=>p&&p!=='.');at=next;
  if(raw.endsWith('/')||!parts.length)continue;
  if(parts.includes('..'))refuse(BAD);if(parts[0]==='__MACOSX'||parts.at(-1).startsWith('._'))continue;
  all+=full;if(all>limits.all)refuse('This zip is too large when it is opened.');
  out.push({path:parts.slice(0,-1),name:parts.at(-1),size:full,locked:!!(flag&1),read:()=>unpack(blob,{packed,full,local,method},limits)});
 }
 return out;
}
async function unpack(blob,{packed,full,local,method},limits){
 if(full>limits.one||full>1e6&&full>packed*limits.ratio)refuse('A file in this zip is too large.');
 const h=view(await bytesOf(blob,local,30));if(h.getUint32(0,true)!==0x04034b50)refuse(BAD);const at=local+30+h.getUint16(26,true)+h.getUint16(28,true);
 if(method===0){if(packed!==full)refuse(BAD);return bytesOf(blob,at,full);}
 if(method!==8||at+packed>blob.size)refuse('This kind of zip cannot be read.');
 const out=new Uint8Array(full),reader=blob.slice(at,at+packed).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;if(n+value.length>full)refuse(BAD);out.set(value,n);n+=value.length;}}catch(e){void reader.cancel().catch(()=>{});throw e instanceof TypeError?Error(BAD):e;}
 if(n!==full)refuse(BAD);return out;
}
