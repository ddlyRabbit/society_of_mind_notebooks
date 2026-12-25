import {GGMLModelStore} from './meeting-ggml-opfs.js';
import {NEMOTRON,NEMOTRON_BROWSER_ENABLED,NEMOTRON_ASSETS,NEMOTRON_RUNTIME_ID} from './meeting-diarization-model.js';
import {openNemotron,verifyNemotronRuntime} from './meeting-diarization-ort.js';
import {getDiarSelftest,runDiarSelftest} from './meeting-diarization-selftest.js';
const controller=new AbortController();const store=new GGMLModelStore({signal:controller.signal,assets:NEMOTRON_ASSETS,runtimeId:NEMOTRON_RUNTIME_ID,cacheDir:'som-meeting-nemotron-fp32-v1'});
let model=null,stream=null,frames=[],busy=false;
function send(job,result,transfer=[]){self.postMessage({job,result},transfer);}
function statusRow(s){return {modelId:NEMOTRON.id,bytes:NEMOTRON.bytes,installed:s.installed===true,verified:s.verified===true,runtimeVerified:s.runtimeVerified===true};}
self.onmessage=async event=>{const {job,kind,pcm}=event.data||{};if(kind==='cancel'){controller.abort();return;}if(busy){self.postMessage({job,error:'Local speaker engine busy'});return;}busy=true;try{
 if(!NEMOTRON_BROWSER_ENABLED)throw Error('Local speaker helper is not enabled');
 if(kind==='status'){const {files,...s}=await store.status();if(s.verified)await verifyNemotronRuntime({signal:controller.signal});send(job,statusRow(s));}
 else if(kind==='install'){const work=()=>store.install({progress:p=>self.postMessage({job,progress:p}),selftest:async files=>{const m=await openNemotron({files,signal:controller.signal});try{return await runDiarSelftest(m,await getDiarSelftest(controller.signal));}finally{await m.close();}}});if(!navigator.locks)throw Error('Safe local speaker installation unavailable');const result=await navigator.locks.request('som-nemotron-fp32-install',{mode:'exclusive',signal:controller.signal},work);send(job,statusRow(result));}
 else if(kind==='start'){if(stream)throw Error('Speaker stream active');if(!model){const s=await store.status();if(!s.verified)throw Error('Local speaker model not verified');model=await openNemotron({files:s.files,signal:controller.signal});}frames=[];stream=model.stream(f=>frames.push(f));send(job,{ok:true});}
 else if(kind==='push'||kind==='finish'){if(!stream)throw Error('No active speaker stream');frames=[];if(kind==='push'){if(!(pcm instanceof Float32Array)||pcm.length>300*16000)throw Error('Invalid speaker audio block');await stream.push(pcm);}else{await stream.finish();stream.stop();stream=null;}const out=frames;frames=[];send(job,{frames:out},out.map(f=>f.logits.buffer));}
 else if(kind==='reset'){stream?.stop();stream=null;frames=[];send(job,{ok:true});}
 else throw Error('Unknown local speaker operation');
 }catch(e){stream?.stop();stream=null;frames=[];self.postMessage({job,error:String(e.message||e).slice(0,180)});}finally{busy=false;}};
