
(()=>{
 const disk=k=>localStorage.getItem('disk.'+k)==='1',put=(k,v)=>v?localStorage.setItem('disk.'+k,'1'):localStorage.removeItem('disk.'+k),log=s=>{const a=JSON.parse(localStorage.getItem('calls')||'[]');a.push(s);localStorage.setItem('calls',JSON.stringify(a));};
 const flag=(k,d)=>localStorage.getItem('phone.'+k)??d,heard={},listen=(name)=>async(e,f)=>{(heard[name]??=new Set()).add(f);return {remove:async()=>{heard[name].delete(f);}};},tell=(name,d)=>{for(const f of heard[name]||[])f(d);};
 const S={pack:'native-thewhisper-turbo-q5_0',bytes:574925960,modelBytes:574040862,sha256:'fee6d43e3197c50f5561dd01fac580cf4636f22da77139cdfdc3abffa27d89d3',vadBytes:885098,vadVersion:'6.2.0',vadModelSHA256:'2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987'};
 const speech=()=>({...S,installed:disk('speech'),verified:disk('speech'),runtimeVerified:disk('speech'),vadVerified:disk('speech'),sustainedSwitchVerified:disk('speech')});
 const G={modelId:'gemma-4-e4b',bytes:3659530240},gemma=()=>({...G,installed:disk('gemma'),verified:disk('gemma'),backend:disk('gemma')?'gpu':null}),sleep=ms=>new Promise(r=>setTimeout(r,ms));
 let stopped=false;
 async function run(name,event,session,total,stop){for(let i=1;i<=20;i++){if(stop())throw Error('Cancelled');if(flag('net','wifi')==='none')throw Error('The download stopped. Check the connection and try again; it continues where it stopped.');tell(event,{session,loaded:Math.round(total*i/20),total});await sleep(Number(flag('step','25')));}put(name,true);}
 globalThis.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'android',Plugins:{
  WorkspaceNative:{addListener:async()=>({remove:async()=>{}}),secureGet:async()=>({value:null}),getSecret:async()=>({value:null}),setSecret:async()=>({ok:true}),deleteSecret:async()=>({ok:true}),takeIncomingShare:async()=>({})},
  AndroidSpeechNative:{probe:async()=>flag('ram','12')<6?{available:false}:{...speech(),available:true,runtimeCandidate:true,backend:'native-cpu',npu:false,gpuVerified:false,packs:[{id:S.pack,bytes:S.bytes,modelBytes:S.modelBytes,sha256:S.sha256}]},status:async()=>{log('speech status');await sleep(Number(flag('check','0')));return speech();},
   install:async a=>{log('speech download');await run('speech','speech',a.session,S.bytes,()=>false);return speech();},close:async()=>({}),transcribe:async()=>{throw Error('not in this test');},addListener:listen('speech')},
  GemmaNative:{probe:async()=>({...G,available:flag('ram','12')>=12,reason:flag('ram','12')>=12?null:'memory'}),status:async()=>gemma(),keepAwake:async()=>({}),network:async()=>({online:flag('net','wifi')!=='none',metered:flag('net','wifi')==='mobile'}),
   install:async a=>{stopped=false;log('gemma download');await run('gemma','gemma',a.session,G.bytes,()=>stopped);return gemma();},generate:async()=>{throw Error('not in this test');},close:async()=>{stopped=true;return {};},
   remove:async()=>{log('gemma remove');stopped=true;await sleep(60);const had=disk('gemma');if(flag('stuck','')!=='1')put('gemma',false);return {freed:had&&!disk('gemma')?G.bytes:0,left:disk('gemma')?G.bytes:0};},addListener:listen('gemma')}
 }};
})();

for(const k of ['speech','gemma'])localStorage.setItem('disk.'+k,'1');