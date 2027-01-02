// Some WebKit versions cannot decode Chrome's fragmented MP4/Opus or
// Firefox's WebM recordings. Handle only the MediaRecorder layouts used by
// Notebooks, with one audio track. Do not rewrite the file kept in Drive.
const check=ok=>{if(!ok)throw Error('Unsupported Opus recording');};
const type=(bytes,i)=>String.fromCharCode(...bytes.subarray(i,i+4));
function* boxes(b,v,start,end){
 for(let p=start;p<end;){
  check(p+8<=end);
  const size=v.getUint32(p);
  check(size>=8&&p+size<=end);
  yield {name:type(b,p+4),start:p+8,end:p+size};
  p+=size;
 }
}
function mp4(b,v,emit){
 let info,fragment;
 for(const box of boxes(b,v,0,b.length)){
  const {start,end,name}=box;
  if(name==='moov'){
   // OpusSpecificBox, version 0, channel mapping family 0.
   for(let i=start+4;i+15<=end;i++)if(b[i]===100&&type(b,i)==='dOps'&&v.getUint32(i-4)===19){
    check(!info&&b[i+4]===0&&b[i+14]===0);
    info={channels:b[i+5],preSkip:v.getUint16(i+6)};
   }
  }else if(name==='moof'){
   check(info&&!fragment);
   for(const track of boxes(b,v,start,end))if(track.name==='traf'){
    for(const trun of boxes(b,v,track.start,track.end))if(trun.name==='trun'){
     // data offset followed by one (duration, size) pair per packet.
     const p=trun.start,n=v.getUint32(p+4);
     check(!fragment&&(v.getUint32(p)&0xffffff)===0x301&&p+12+n*8===trun.end);
     fragment={at:start-8+v.getInt32(p+8),p,n};
    }
   }
  }else if(name==='mdat'){
   check(fragment?.at===start);
   let at=start;
   for(let i=0;i<fragment.n;i++){
    const size=v.getUint32(fragment.p+16+i*8);
    check(at+size<=end);emit(b.subarray(at,at+size));at+=size;
   }
   check(at===end);fragment=null;
  }
 }
 check(!fragment);return info;
}
function webm(b,v,emit){
 // Variable-width EBML sizes. Unknown sizes are used for live segments
 // and clusters. Flatten those two containers while walking the stream.
 let info,track,p=0;
 const read=(id,end)=>{
  check(p<end&&b[p]);
  const width=Math.clz32(b[p])-23;
  check(p+width<=end&&(!id||width<=4));
  let value=b[p++]&(id?255:255>>width),unknown=value===(255>>width);
  for(let i=1;i<width;i++){unknown=unknown&&b[p]===255;value=value*256+b[p++];}
  return !id&&unknown?-1:value;
 };
 function scan(end,depth){
  check(depth<5);
  while(p<end){
   const id=read(true,end),size=read(false,end);
   if(id===0x18538067||id===0x1f43b675)continue;
   const next=p+size;check(size>=0&&next<=end);
   if(id===0x1654ae6b||id===0xae)scan(next,depth+1);
   else if(id===0xd7){check(size===1&&!track);track=b[p];}
   else if(id===0x63a2){
    check(size===19&&type(b,p)==='Opus'&&type(b,p+4)==='Head'&&b[p+18]===0);
    info={channels:b[p+9],preSkip:v.getUint16(p+10,true)};
   }else if(id===0xa3){
    check(info&&read(false,next)===track&&p+3<next&&!(b[p+2]&6));
    emit(b.subarray(p+3,next));
   }
   p=next;
  }
 }
 scan(b.length,0);return info;
}
export async function opusSamples(bytes){
 check(bytes.length<=32*1024*1024);
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),packets=[];
 const parse=type(bytes,4)==='ftyp'?mp4:v.getUint32(0)===0x1a45dfa3?webm:null;
 check(parse);
 const info=parse(bytes,v,p=>{check(p.length>0&&p.length<=4096&&packets.length<120400);packets.push(p);});
 check((info?.channels===1||info?.channels===2)&&packets.length);
 const {OpusDecoder}=await import('./opus-decoder.js');
 const decoder=new OpusDecoder({...info,sampleRate:48000});
 await decoder.ready;
 try{
  let length=0;
  const parts=[];
  for(const packet of packets){
   const frame=decoder.decodeFrame(packet);
   length+=frame.samplesDecoded;
   check(!frame.errors.length&&length<=301*48000);
   parts.push(frame.channelData);
  }
  check(length>0);
  return Array.from({length:info.channels},(_,i)=>{
   const samples=new Float32Array(length);let at=0;
   for(const part of parts){samples.set(part[i],at);at+=part[i].length;}
   return samples;
  });
 }finally{decoder.free();}
}
export async function decodeClip(ctx,bytes){
 try{return await ctx.decodeAudioData(bytes.slice().buffer);}
 catch(error){
  try{
   const samples=await opusSamples(bytes),buffer=ctx.createBuffer(samples.length,samples[0].length,48000);
   samples.forEach((channel,i)=>buffer.copyToChannel(channel,i));
   return buffer;
  }catch{throw error;}
 }
}
