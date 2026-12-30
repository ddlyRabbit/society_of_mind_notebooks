// What does opening the sound output do to a recording that runs? node trial/start.mjs firefox|chromium fake|real
import http from 'node:http';import * as pw from 'playwright';
const E=process.argv[2],real=process.argv[3]==='real',s=http.createServer((q,r)=>{r.setHeader('content-type','text/html');r.end('<!doctype html><title>t</title>');});await new Promise(r=>s.listen(8123,'127.0.0.1',r));
const prefs={'media.navigator.streams.fake':!real,'media.navigator.permission.disabled':true,'media.autoplay.default':0,'media.autoplay.blocking_policy':0};
for(const how of ['none','level-after','level-after','level-before','level-before'])for(const decode of ['online','offline']){
 const b=await pw[E].launch(E==='firefox'?{firefoxUserPrefs:prefs}:{args:['--use-fake-ui-for-media-stream',...(real?[]:['--use-fake-device-for-media-stream']),'--autoplay-policy=no-user-gesture-required']}),c=await b.newContext(),p=await c.newPage();await p.goto('http://127.0.0.1:8123/');await p.waitForTimeout(1200);
 const out=await p.evaluate(async({how,decode})=>{
  const log={how,decode},mimeType='audio/webm;codecs=opus',t0=performance.now(),at=()=>Math.round(performance.now()-t0);let ctx;
  const open=async stream=>{ctx=new AudioContext();const an=ctx.createAnalyser();ctx.createMediaStreamSource(stream).connect(an);void ctx.resume();};
  const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,sampleRate:{ideal:16000}},video:false});log.label=stream.getAudioTracks()[0].label;log.got=at();
  if(how==='level-before'){await open(stream);const a=at();while(!(ctx.state==='running'&&ctx.currentTime>0)&&at()-a<2500)await new Promise(r=>setTimeout(r,20));log.waited=at()-a;}
  const one=async(name,ms,mid)=>{const parts=[],rec=new MediaRecorder(stream,{mimeType,audioBitsPerSecond:48000}),a=at();rec.ondataavailable=e=>parts.push(e.data);rec.start(1000);if(mid)setTimeout(mid,300);await new Promise(r=>setTimeout(r,ms));const ran=at()-a;await new Promise(r=>{rec.onstop=r;rec.stop();});const x=decode==='online'?new AudioContext():new OfflineAudioContext(1,1,48000),d=await x.decodeAudioData(await new Blob(parts).arrayBuffer());void x.close?.();log[name]=Math.round(ran-d.duration*1000);};
  await one('lost1',5000,how==='level-after'?()=>open(stream):null);await one('lost2',3000);await one('lost3',3000);return log;
 },{how,decode}).catch(e=>({how,decode,error:String(e).slice(0,200)}));console.log('RESULT',E,real?'real':'fake',JSON.stringify(out));await b.close();}
s.close();
