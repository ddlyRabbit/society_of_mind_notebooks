// Research-only local fixture transport. Production worker never accepts an
// arbitrary model path or test URL; exact pinned bytes and actual selftest.
import {GGMLModelStore} from '../web/src/meeting-ggml-opfs.js';
import {NEMOTRON_ASSETS,NEMOTRON_RUNTIME_ID} from '../web/src/meeting-diarization-model.js';
import {openNemotron} from '../web/src/meeting-diarization-ort.js';
import {runDiarSelftest,getDiarSelftest} from '../web/src/meeting-diarization-selftest.js';
const assets=NEMOTRON_ASSETS.map(a=>({...a,url:new URL('/model/'+a.name,location.href).href}));
async function localFetch(url,options){const a=assets.find(x=>x.url===url),offset=Number(options.headers?.Range?.match(/^bytes=(\d+)-$/)?.[1]||0);let at=offset;const stream=new ReadableStream({async pull(controller){if(at>=a.bytes){controller.close();return;}const end=Math.min(a.bytes-1,at+4*1024*1024-1),r=await fetch(url,{headers:{Range:'bytes='+at+'-'+end}});if(r.status!==206)throw Error('Fixture range unavailable');const b=new Uint8Array(await r.arrayBuffer());controller.enqueue(b);at=end+1;}});return new Response(stream,{status:offset?206:200,headers:{'Content-Length':String(a.bytes-offset),...(offset?{'Content-Range':'bytes '+offset+'-'+(a.bytes-1)+'/'+a.bytes}:{})}});}
self.onmessage=async()=>{const store=new GGMLModelStore({assets,runtimeId:NEMOTRON_RUNTIME_ID,cacheDir:'som-diar-research-test',fetchAsset:localFetch});let data={};
 try{const status=await store.install({progress(){},selftest:async files=>{const m=await openNemotron({files});try{const b=await(await fetch('/fixture/bilingual-turns')).arrayBuffer(),x=Float32Array.from(new Int16Array(b),n=>n/32768),t=performance.now();data.intervals=await m.run(x);data.elapsedMs=performance.now()-t;data.selftest=await runDiarSelftest(m,await getDiarSelftest());return data.selftest;}finally{await m.close();}}});data.receipt={installed:status.installed,verified:status.verified};}
 catch(e){data.error=String(e.message||e);const s=await store.status().catch(()=>({}));data.receipt={installed:s.installed===true,verified:s.verified===true};}
 self.postMessage(data);
};
