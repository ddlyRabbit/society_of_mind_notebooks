import http from 'node:http';import {firefox} from 'playwright';
const s=http.createServer((q,r)=>{r.setHeader('content-type','text/html');r.end('<!doctype html><title>t</title>');});await new Promise(r=>s.listen(8123,'127.0.0.1',r));
for(const how of ['new','reuse','reuse-sound','overlap','new','reuse','reuse-sound']){
 const b=await firefox.launch({firefoxUserPrefs:{'media.navigator.permission.disabled':true,'media.autoplay.default':0,'media.autoplay.blocking_policy':0}}),p=await (await b.newContext()).newPage();await p.goto('http://127.0.0.1:8123/');await p.waitForTimeout(800);
 const out=await p.evaluate(async how=>{
  const log={how},t0=performance.now(),at=()=>Math.round(performance.now()-t0),z=n=>new Promise(r=>setTimeout(r,n)),mic=()=>navigator.mediaDevices.getUserMedia({audio:{channelCount:1,sampleRate:{ideal:16000}},video:false});let ctx,an,src;
  const hook=async(stream,reuse)=>{const old=ctx;if(!reuse||!ctx){if(how!=='overlap')void old?.close();ctx=new AudioContext();an=ctx.createAnalyser();}src?.disconnect();src=ctx.createMediaStreamSource(stream);src.connect(an);void ctx.resume();const a=at(),x=new Float32Array(1024);
   while(at()-a<2500){an.getFloatTimeDomainData(x);if(ctx.state==='running'&&ctx.currentTime>0&&(how!=='reuse-sound'||x.some(v=>v)))break;await z(20);}if(how==='overlap')void old?.close();return at()-a;};
  const rec=async(stream,ms)=>{const parts=[],r=new MediaRecorder(stream,{mimeType:'audio/webm;codecs=opus',audioBitsPerSecond:48000}),a=at();r.ondataavailable=e=>parts.push(e.data);r.start(1000);await z(ms);const ran=at()-a;await new Promise(k=>{r.onstop=k;r.stop();});const x=new OfflineAudioContext(1,1,48000),d=await x.decodeAudioData(await new Blob(parts).arrayBuffer());return Math.round(ran-d.duration*1000);};
  for(const n of [1,2,3]){const a=at(),st=await mic(),got=at()-a,w=await hook(st,how.startsWith('reuse'));log['r'+n]={got,waited:w,lost:await rec(st,5000)};st.getTracks().forEach(t=>t.stop());await z(3000);}
  return log;},how).catch(e=>String(e));console.log('RESULT',JSON.stringify(out));await b.close();}
s.close();
