// When does sound really begin after a recorder is started? node trial/start.mjs firefox|chromium
import http from 'node:http';import * as pw from 'playwright';
const E=process.argv[2],s=http.createServer((q,r)=>{r.setHeader('content-type','text/html');r.end('<!doctype html><title>t</title>');});await new Promise(r=>s.listen(8123,'127.0.0.1',r));
const prefs={'media.navigator.streams.fake':true,'media.navigator.permission.disabled':true,'media.autoplay.default':0,'media.autoplay.blocking_policy':0};
for(const how of ['now','now','wait','warm','context-first'])for(const again of [1]){
 const b=await pw[E].launch(E==='firefox'?{firefoxUserPrefs:prefs}:{args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required']}),c=await b.newContext(),p=await c.newPage();await p.goto('http://127.0.0.1:8123/');await p.waitForTimeout(1500);
 const out=await p.evaluate(async how=>{
  const t0=performance.now(),at=()=>Math.round(performance.now()-t0),log={how},mimeType=['audio/webm;codecs=opus'].find(x=>MediaRecorder.isTypeSupported(x));
  let warm;if(how==='warm'){warm=new AudioContext();const o=warm.createOscillator(),g=warm.createGain();g.gain.value=0;o.connect(g).connect(warm.destination);o.start();await new Promise(r=>setTimeout(r,3000));log.warmState=warm.state+' '+warm.currentTime;}
  const p0=at();let ctx;if(how==='context-first'){ctx=new AudioContext();}
  const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,sampleRate:{ideal:16000}},video:false});log.got=at()-p0;
  if(how==='wait'||how==='context-first'){ctx??=new AudioContext();const src=ctx.createMediaStreamSource(stream),an=ctx.createAnalyser();src.connect(an);const x=new Float32Array(an.fftSize);while(true){an.getFloatTimeDomainData(x);if(ctx.currentTime>0&&x.some(v=>v!==0))break;await new Promise(r=>setTimeout(r,10));if(at()>12000)break;}log.flowing=at()-p0;log.ctx=ctx.currentTime;}
  const run=async(name,ms)=>{const parts=[],rec=new MediaRecorder(stream,{mimeType,audioBitsPerSecond:48000});const a=at();let started=0,first=0;rec.onstart=()=>started=at()-a;rec.ondataavailable=e=>{first||=at()-a;parts.push(e.data);};rec.start(1000);await new Promise(r=>setTimeout(r,ms));const stopped=at()-a;await new Promise(r=>{rec.onstop=r;rec.stop();});const x=new AudioContext(),d=await x.decodeAudioData(await new Blob(parts).arrayBuffer());const ch=d.getChannelData(0);let i=0;while(i<ch.length&&Math.abs(ch[i])<1e-4)i++;log[name]={event:started,firstData:first,ran:stopped,sound:Math.round(d.duration*1000),lost:Math.round(stopped-d.duration*1000),silentStart:Math.round(i/d.sampleRate*1000)};};
  await run('one',6000);await run('two',4000);return log;
 },how);console.log(E,JSON.stringify(out));await b.close();}
s.close();
