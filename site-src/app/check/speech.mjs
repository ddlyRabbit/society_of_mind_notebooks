// The real speech engine inside the real web app, in Chrome on a machine with a
// graphics chip: download, stop halfway, carry on, transcribe, reload, transcribe.
import {chromium} from 'playwright';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {start,G} from './rig.mjs';
const OUT=process.env.OUT,U='https://notebooks.societyofmind.co/app/';fs.mkdirSync(OUT,{recursive:true});let bad=0;const lines=[],log=m=>{lines.push(m);console.log(m);fs.writeFileSync(OUT+'/speech.txt',lines.join('\n')+'\n');},ok=(t,m)=>{if(!t)bad++;log((t?'pass ':'FAIL ')+m);};
const stop=await start({cert:process.env.CERT,key:process.env.KEY}),c=await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(),'p')),{channel:'chrome',headless:false,ignoreHTTPSErrors:true,viewport:{width:1280,height:800}}),p=await c.newPage();p.setDefaultTimeout(30000);p.on('console',m=>{if(m.type()==='error')log('info console '+m.text().slice(0,300));});
const enter=async()=>{await p.waitForFunction(()=>!document.querySelector('#doorGo').disabled);await p.locator('#doorGo').click();await p.locator('#door').waitFor({state:'detached'});};
const wav=fs.readFileSync(process.env.WAV).toString('base64');
try{await p.goto(U);await enter();
 log('info fit '+JSON.stringify(await p.evaluate(async()=>(await import('./src/web-speech-fit.js')).webSpeechFit())));
 const sel=await p.evaluate(async()=>{const s=await (await import('./src/meeting-speech-selector.js')).meetingSpeechSelector();return {available:s.available,preferred:s.preferred,reason:s.reason};});ok(sel.available,'the app offers transcription here '+JSON.stringify(sel));
 const half=await p.evaluate(async()=>{const s=await (await import('./src/meeting-speech-selector.js')).meetingSpeechSelector(),a=new AbortController(),x=s.create(s.preferred,{signal:a.signal});let last=0;try{await x.install(s.preferred,q=>{last=q.loaded;if(q.loaded>150e6)a.abort();});}catch(e){return [last,String(e)];}});log('info stopped at '+half);
 await p.waitForTimeout(1500);await p.reload();await enter();
 let t=Date.now();const inst=await p.evaluate(async()=>{const s=await (await import('./src/meeting-speech-selector.js')).meetingSpeechSelector(),x=s.create(s.preferred,{});let first=null;try{const r=await x.install(s.preferred,q=>{first??=q.loaded;});return {first,r};}catch(e){return {first,error:String(e)};}finally{x.stop();}});ok(inst.r?.verified,'downloaded and tested itself in '+Math.round((Date.now()-t)/1000)+' s, carrying on from '+Math.round((inst.first||0)/1e6)+' MB '+(inst.error||''));
 const go=()=>p.evaluate(async w=>{const b=Uint8Array.from(atob(w),x=>x.charCodeAt(0)),s=await (await import('./src/meeting-speech-selector.js')).meetingSpeechSelector(),x=s.create(s.preferred,{});try{const st=await x.status(s.preferred),t=performance.now(),r=await x.transcribe(s.preferred,b),a=performance.now()-t,t2=performance.now();await x.transcribe(s.preferred,b);return {st:st.verified,first:Math.round(a),again:Math.round(performance.now()-t2),text:r.segments.map(q=>q.text).join(' ')};}catch(e){return {error:String(e)};}finally{x.stop();}},wav);
 let r=await go();ok(/star party/i.test(r.text||'')&&/telescope/i.test(r.text),'transcribes: '+JSON.stringify(r).slice(0,900));
 await p.reload();await enter();const n=G.calls.length;r=await go();ok(r.st===true&&/star party/i.test(r.text||''),'still there after a reload: '+JSON.stringify(r).slice(0,200));
 ok(!G.odd.length,'nothing unexpected asked of the stand-in '+G.odd.slice(0,3));
}catch(e){ok(false,'stopped '+e.message.slice(0,500));}
await p.screenshot({path:OUT+'/speech.png'}).catch(()=>{});await c.close();stop();log(bad+' failures');process.exit(bad?1:0);
