// Explicit desktop browser display chooser; the video track is retained only
// because some browsers require it to sustain shared audio. It is never passed
// to a recorder, rendered, encoded, persisted or transmitted by this app.
const nativeBridge=()=>globalThis.Capacitor?.isNativePlatform?.()?globalThis.Capacitor?.Plugins?.MeetingNative:null;
const fail=()=>new DOMException('Recording source selection cancelled','AbortError');
const stopStream=stream=>{for(const track of stream?.getTracks?.()||[])try{track.stop();}catch{}};
const micOptions={audio:{channelCount:1,echoCancellation:true,noiseSuppression:true},video:false};
export async function onlineCaptureCapability({media=navigator.mediaDevices}={}){
 if(globalThis.somDesktop?.native)return {supported:false,reason:'Direct same-device online audio capture is not verified in this desktop build. Use your microphone or import an authorized recording.'};
 const native=nativeBridge();if(native){if(!native.onlineCapability||!native.selectOnlineSource)return {supported:false,reason:'Direct online meeting audio capture is unavailable on this device. Record microphone audio only or import a permitted recording.'};try{return await native.onlineCapability();}catch{return {supported:false,reason:'Online source capability unavailable.'};}}
 const mobile=navigator.userAgentData?.mobile===true||/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||navigator.maxTouchPoints>1&&/Macintosh/.test(navigator.userAgent);
 return !mobile&&navigator.userAgentData&&typeof media?.getDisplayMedia==='function'?{supported:true,native:false,reason:'Choose a tab/window with audio sharing enabled. System audio support depends on browser and OS.'}:{supported:false,reason:'Online capture requires a supporting desktop browser. Record the microphone or import a permitted recording.'};
}
export async function selectOnlineRecording({signal,microphone:includeMicrophone=true,media=navigator.mediaDevices,Stream=globalThis.MediaStream,Audio=globalThis.AudioContext||globalThis.webkitAudioContext}={}){
 if(signal?.aborted)throw fail();const native=nativeBridge();if(native){if(!native.selectOnlineSource)throw Error('Online source unavailable');const chosen=await native.selectOnlineSource();if(signal?.aborted)throw fail();if(!chosen?.sourceToken)throw Error('No online source selected');return {native:true,sourceToken:chosen.sourceToken,microphoneEnabled:includeMicrophone!==false,displayName:chosen.displayName||'Selected app',stop(){}};}
 if(typeof media?.getDisplayMedia!=='function'||typeof media?.getUserMedia!=='function'||!Stream)throw Error('Online capture unavailable in this browser');let display,microphone,context,stopped=false;
 try{
  // Must be the first asynchronous browser operation from the trusted Record click.
  display=await media.getDisplayMedia({video:true,audio:true});if(signal?.aborted)throw fail();const audio=display.getAudioTracks();if(!audio.length||audio.every(t=>t.readyState!=='live'))throw Error('No shared audio track. Retry and select Share audio in the browser chooser.');
  microphone=await media.getUserMedia(micOptions);if(signal?.aborted)throw fail();const mic=microphone.getAudioTracks();if(!mic.length||mic.every(t=>t.readyState!=='live'))throw Error('Microphone unavailable. Online recording was not started.');
  const remote=new Stream(audio),micStream=new Stream(mic);let levels=()=>({remote:null,microphone:null});
  if(Audio)try{context=new Audio();const source=[remote,micStream].map(stream=>{const input=context.createMediaStreamSource(stream),analyser=context.createAnalyser();analyser.fftSize=512;input.connect(analyser);return {analyser,buffer:new Float32Array(analyser.fftSize)};});void context.resume().catch(()=>{});const rms=x=>{x.analyser.getFloatTimeDomainData(x.buffer);return Math.sqrt(x.buffer.reduce((n,v)=>n+v*v,0)/x.buffer.length);};levels=()=>context.state==='running'?{remote:rms(source[0]),microphone:rms(source[1])}:{remote:null,microphone:null};}catch{/* optional meters only, no source playback */}
  function stop(){if(stopped)return;stopped=true;stopStream(display);stopStream(microphone);if(context)void context.close().catch(()=>{});}
  if(signal?.aborted){stop();throw fail();}return {native:false,remote,microphone:micStream,display,levels,stop};
 }catch(error){stopStream(display);stopStream(microphone);if(context)void context.close().catch(()=>{});throw error;}
}
