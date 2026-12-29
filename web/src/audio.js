// Explicit, local microphone capture. No recording data is sent to any server.
// A voice note is as long as someone talks. Only the size of one file in Drive ends it, after half a day or so.
export const MAX_AUDIO_BYTES=200*1024*1024;
// Apps from before that know voice notes of up to ten minutes. They are told ten, and the real length beside it.
export const SHORT_AUDIO_MS=10*60*1000,MAX_AUDIO_MS=48*60*60*1000;
export const AUDIO_TYPES=['audio/mp4','audio/webm','audio/ogg','audio/wav'];
const mimeBase=s=>String(s||'').split(';')[0].toLowerCase();
const ascii=(b,pos,n)=>String.fromCharCode(...b.subarray(pos,pos+n));
export function isAudioBytes(bytes,mime){
 if(!(bytes instanceof Uint8Array))bytes=new Uint8Array(bytes);
 if(bytes.length<16||bytes.length>MAX_AUDIO_BYTES)return false;
 if(mime==='audio/mp4')return ascii(bytes,4,4)==='ftyp';
 if(mime==='audio/webm')return bytes[0]===0x1a&&bytes[1]===0x45&&bytes[2]===0xdf&&bytes[3]===0xa3;
 if(mime==='audio/ogg')return ascii(bytes,0,4)==='OggS';
 if(mime==='audio/wav')return ascii(bytes,0,4)==='RIFF'&&ascii(bytes,8,4)==='WAVE';
 return false;
}
export function pcmWav(samples,sampleRate=16000){
 if(!(samples instanceof Float32Array)||!Number.isInteger(sampleRate)||sampleRate<8000||sampleRate>48000||samples.length<1||samples.length*2+44>MAX_AUDIO_BYTES)throw Error('Recording exceeds safe audio size');
 const out=new Uint8Array(44+samples.length*2),d=new DataView(out.buffer);
 function asciiAt(s,i){for(let j=0;j<s.length;j++)out[i+j]=s.charCodeAt(j);}
 asciiAt('RIFF',0);d.setUint32(4,out.length-8,true);asciiAt('WAVE',8);asciiAt('fmt ',12);d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);d.setUint32(24,sampleRate,true);d.setUint32(28,sampleRate*2,true);d.setUint16(32,2,true);d.setUint16(34,16,true);asciiAt('data',36);d.setUint32(40,samples.length*2,true);
 for(let i=0;i<samples.length;i++){const v=Math.max(-1,Math.min(1,samples[i]||0));d.setInt16(44+2*i,Math.round(v<0?v*32768:v*32767),true);}return out;
}
export async function finalizeRecording(chunks,mime,durationMs){
 const type=mimeBase(mime),raw=new Uint8Array(await new Blob(chunks,{type}).arrayBuffer());
 if(!isAudioBytes(raw,type))throw Error('Recording produced an unsupported or empty audio file');
 // Prefer universally playable MP4/AAC. Where the browser only records
 // WebM/Opus or Ogg, transcode the bounded mono clip to standard PCM WAV locally.
 // This avoids a WebM playback dependency on older iPhones.
 // An hour of plain sound would be over 100 MB, so a long one stays as it was recorded.
 if(type==='audio/mp4'||type==='audio/wav'||durationMs>SHORT_AUDIO_MS)return {bytes:raw,mime:type,durationMs};
 const Ctx=globalThis.AudioContext||globalThis.webkitAudioContext,Offline=globalThis.OfflineAudioContext||globalThis.webkitOfflineAudioContext;
 if(!Ctx||!Offline)throw Error('This device cannot prepare a cross-platform recording');
 const ctx=new Ctx({sampleRate:16000});
 try{
  const decoded=await ctx.decodeAudioData(raw.buffer.slice(0));if(!decoded.duration||decoded.duration>SHORT_AUDIO_MS/1000+60)throw Error('Recording exceeds the time limit');
  const offline=new Offline(1,Math.max(1,Math.ceil(decoded.duration*16000)),16000),source=offline.createBufferSource();source.buffer=decoded;source.connect(offline.destination);source.start(0);
  const mono=await offline.startRendering();return {bytes:pcmWav(mono.getChannelData(0),16000),mime:'audio/wav',durationMs:Math.round(decoded.duration*1000)};
 }finally{await ctx.close().catch(()=>{});}
}
export function recorderOptions(Recorder=globalThis.MediaRecorder){
 if(!Recorder)throw Error('Microphone recording is unavailable on this device');
 const mimeType=['audio/mp4;codecs=mp4a.40.2','audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus'].find(x=>Recorder.isTypeSupported?.(x));
 // Opus keeps a voice clear in half of what AAC needs: about 14 MB an hour.
 return mimeType?{mimeType,audioBitsPerSecond:/mp4a/.test(mimeType)?64000:32000}:{audioBitsPerSecond:32000};
}
