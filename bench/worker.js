const post=(k,v)=>postMessage({k,v}),t=()=>performance.now();
async function pcm(url){const v=new DataView(await (await fetch(url)).arrayBuffer()),x=new Float32Array(v.byteLength/2);for(let i=0;i<x.length;i++)x[i]=v.getInt16(i*2,true)/32768;return x;}
async function toOPFS(name,url){ // same path the app would use, with the older Safari way as a fallback
 const d=await (await navigator.storage.getDirectory()).getDirectoryHandle('bench',{create:true}),h=await d.getFileHandle(name,{create:true}),r=(await fetch(url)).body.getReader();let how;
 if(h.createWritable){how='createWritable';const w=await h.createWritable();for(;;){const x=await r.read();if(x.done)break;await w.write(x.value);}await w.close();}
 else{how='syncAccessHandle';const a=await h.createSyncAccessHandle();let n=0;for(;;){const x=await r.read();if(x.done)break;a.write(x.value,{at:n});n+=x.value.length;}a.flush();a.close();}
 return [await h.getFile(),how];}
onmessage=async({data:{engine,threads,clips}})=>{try{
 post('caps',{isolated:self.crossOriginIsolated,cores:navigator.hardwareConcurrency,mem:navigator.deviceMemory,jspi:typeof WebAssembly.promising,gpu:!!navigator.gpu});
 if(engine==='gpu'||engine==='asyncify'){let a=null;const tries=[];for(const o of [{powerPreference:'high-performance'},undefined,{powerPreference:'low-power'},{featureLevel:'compatibility'}]){try{a=await navigator.gpu?.requestAdapter(o);tries.push(!!a);}catch(e){tries.push(String(e));}if(a)break;}post('tries',tries);if(!a)throw Error('no WebGPU adapter');post('adapter',{vendor:a.info?.vendor,arch:a.info?.architecture,desc:a.info?.description,fallback:a.info?.isFallbackAdapter,f16:a.features.has('shader-f16'),maxBuf:a.limits.maxBufferSize,maxBind:a.limits.maxStorageBufferBindingSize});}
 let s=t(),files=[],how;try{for(const n of ['thewhisper.ggml','silero.bin']){const [f,h]=await toOPFS(n,'/models/'+n);files.push(f);how=h;}}
 catch(e){post('opfsError',String(e));how='memory blob';files=[];for(const n of ['thewhisper.ggml','silero.bin'])files.push(new File([await (await fetch('/models/'+n)).blob()],n));}
 post('store',{how,ms:Math.round(t()-s)});
 const stem={single:'som-selected-speech',threads:'som-threads',gpu:'som-selected-webgpu',asyncify:'som-asyncify'}[engine],js='/out/'+stem+'.mjs';
 const make=(await import(js)).default,m=await make({poolSize:threads+3,noInitialRun:true,print:()=>{},printErr:x=>post('err',String(x).slice(0,300)),locateFile:n=>'/out/'+n,mainScriptUrlOrBlob:js});
 m.FS.mkdir('/models');m.FS.mount(m.FS.filesystems.WORKERFS,{files},'/models');
 const wait=async ok=>{if(!ok)throw Error('did not start');while(m._som_state()!==2)await new Promise(r=>setTimeout(r,10));return m.UTF8ToString(m._som_result());};
 const call=async(name,types,args)=>engine==='asyncify'?await m.ccall(name,'number',types,args,{async:true}):await m['_'+name](...args);
 s=t();if(engine==='threads'){const r=await wait(m._som_start_init(threads));if(r!=='{}')throw Error(r);}else if(await call('som_init',[],[])!==1)throw Error('engine did not start');
 post('init',Math.round(t()-s));
 for(const [name,from,secs] of clips){const all=await pcm('/audio/talk.pcm'),x=all.slice(from*16000,(from+secs)*16000),p=m._malloc(x.length*4);m.HEAPF32.set(x,p>>>2);s=t();
  const j=engine==='threads'?await wait(m._som_start_transcribe(p,x.length)):m.UTF8ToString(await call('som_transcribe',['number','number'],[p,x.length]));const ms=Math.round(t()-s),r=JSON.parse(j);
  post('clip',{name,audio:x.length/16000,ms,rtf:+(ms/1000/(x.length/16000)).toFixed(3),heapMB:Math.round(m.HEAPU8.byteLength/1048576),text:r.error||r.segments.map(q=>q.text).join(' ').slice(0,700),lang:r.languageCode});m._free(p);}
 post('done',true);
 }catch(e){post('fail',String(e)+' '+String(e.stack||'').slice(0,900));}};
