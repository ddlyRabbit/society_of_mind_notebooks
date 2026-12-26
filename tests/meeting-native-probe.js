// Test-only probe for an expendable native Android WebView/iOS WKWebView.
// The runner must grant microphone (and Android notifications) only on its
// disposable simulator. Nothing here is packaged in a release.
(async function(){
 const wait=async(fn,what,max=20000)=>{const at=Date.now();while(Date.now()-at<max){const x=await fn();if(x)return x;await new Promise(r=>setTimeout(r,150));}throw Error('Native meeting timeout: '+what);};
 const native=globalThis.Capacitor?.Plugins?.MeetingNative;if(!native||!globalThis.Capacitor?.isNativePlatform())throw Error('Actual native MeetingNative bridge missing');
 const stage=globalThis.__meetingNativeStage;
 if(stage==='speech'){
  const api=globalThis.Capacitor?.Plugins?.MeetingInferenceNative;if(!api)throw Error('Actual native speech engine missing');
  const caps=await api.probe();if(caps.speechAvailable!==true||caps.metalCapable!==false||!caps.packs?.includes('native-whisper-base-q5_1'))throw Error('Actual simulator native CPU engine capability not established');
  let denied=false;try{await api.installModel({pack:'native-whisper-base-q5_1',requestId:crypto.randomUUID(),consent:false});}catch{denied=true;}if(!denied)throw Error('Model downloaded without explicit consent');
  denied=false;try{await api.transcribePCM({pack:'native-whisper-base-q5_1',requestId:crypto.randomUUID(),pcmBase64:'bad',language:'auto'});}catch{denied=true;}if(!denied)throw Error('Malformed native PCM accepted');
  const {NativeSpeech}=await import('./src/meeting-native-inference.js'),r=new NativeSpeech();try{
   await r.install('native-whisper-base-q5_1');const clip=await fetch('./meeting-ci-speech.wav',{credentials:'omit'});if(!clip.ok)throw Error('Synthetic smoke fixture missing');const bytes=await clip.arrayBuffer();
   const output=await r.transcribe('native-whisper-base-q5_1',new Uint8Array(bytes));if(output.backend!=='native-cpu'||!output.segments?.some(s=>/robot|safe|notes/i.test(s.text)))throw Error('Actual native simulator speech inference did not recognize the synthetic fixture');
   const summary=await api.summaryStatus({requestId:crypto.randomUUID()});if(summary.modelId!=='qwen3.5-2b'||summary.installed===true&&summary.verified!==true)throw Error('Unverified alternate generative model enabled');
   return {ok:true,backend:output.backend,segments:output.segments.length,modelInstalled:true,explicitConsent:true,qwenFallback:true};
  }finally{r.stop();}
 }

 if(stage==='qwen'){
  const api=globalThis.Capacitor?.Plugins?.MeetingInferenceNative;if(!api)throw Error('Actual native Qwen bridge missing');
  const cap=await api.summaryCapability();if(cap.compiled!==true||cap.available!==true||cap.modelId!=='qwen3.5-2b'||cap.bytes!==1396198496)throw Error('Native Qwen capability missing');
  let denied=false;try{await api.installSummary({requestId:crypto.randomUUID(),consent:false});}catch{denied=true;}if(!denied)throw Error('Qwen installation allowed without explicit consent');
  const {AppleQwenSummary}=await import('./src/meeting-native-inference.js');const q=new AppleQwenSummary();try{
   const ready=await q.install();if(!ready.verified||!ready.installed)throw Error('Native Qwen grounded self-test not verified');
   const evidence=[{id:'d1',text:'The team approved the blue cover for release.',source:'transcript'},{id:'a1',text:'Aman will test the camera tomorrow.',source:'typed-note'},{id:'q1',text:'Open question: what is the budget?',source:'transcript'}];
   const result=await q.selectSources(evidence);if(result.modelId!=='qwen3.5-2b'||result.verified!==true||!result.selection.decisions.includes('d1')||!result.selection.actions.includes('a1')||!result.selection.questions.includes('q1'))throw Error('Actual native Qwen model did not return grounded categories');
   return {ok:true,modelId:result.modelId,backend:result.backend,verified:true,categories:Object.keys(result.selection).length};
  }finally{q.stop()}
 }

 const scope='a'.repeat(64),other='b'.repeat(64),key='som-meeting-native-test-id';
 let id=sessionStorage.getItem(key),args={scope,id};
 if(stage==='start'){
  id=crypto.randomUUID();args={scope,id};sessionStorage.setItem(key,id);
  let denied=false;try{await native.start({...args,consent:false});}catch{denied=true;}if(!denied)throw Error('Native recording started without explicit consent');
  await native.start({...args,consent:true});const status=await wait(async()=>{const x=await native.status(args);return x.state==='recording'?x:null;},'real recording');
  return {ok:true,state:status.state,id,platform:Capacitor.getPlatform()};
 }
 if(!id)throw Error('No native recording probe session');
 if(stage==='background'){
  const status=await wait(async()=>{const x=await native.status(args);return x.state==='recording'&&x.chunks?.length?x:null;},'durable clip after background',30000);
  const raw=await native.readChunk({...args,index:0});const bytes=Uint8Array.from(atob(raw.base64),x=>x.charCodeAt(0));if(bytes.length!==status.chunks[0].size||String.fromCharCode(...bytes.subarray(4,8))!=='ftyp')throw Error('Native background clip is not a finalized independent MP4');
  const hidden=await native.status({scope:other,id});if(hidden.state!=='missing')throw Error('Another recording scope obtained native metadata');
  deniedRead: {let rejected=false;try{await native.readChunk({scope:other,id,index:0});}catch{rejected=true;}if(!rejected)throw Error('Different account scope read native audio');}
  return {ok:true,state:status.state,chunkCount:status.chunks.length,firstSize:bytes.length,firstDuration:status.chunks[0].durationMs};
 }
 if(stage==='pause'){await native.pause(args);const x=await wait(async()=>{const s=await native.status(args);return s.state==='paused'?s:null;},'pause');return {ok:true,state:x.state,chunks:x.chunks.length};}
 if(stage==='resume'){await native.resume(args);const x=await wait(async()=>{const s=await native.status(args);return s.state==='recording'?s:null;},'resume');return {ok:true,state:x.state};}
 if(stage==='stop'){
  await native.stop(args);const x=await wait(async()=>{const s=await native.status(args);return s.state==='stopped'?s:null;},'stop');
  if(x.chunks.length<2)throw Error('Native pause/resume did not preserve independent clips');let size=0;for(const c of x.chunks){const raw=await native.readChunk({...args,index:c.index});if(atob(raw.base64).length!==c.size)throw Error('Finalized audio size mismatch');size+=c.size;}
  return {ok:true,state:x.state,count:x.chunks.length,size};
 }
 if(stage==='purge'){
  await native.purge({...args,confirmed:true});const x=await native.status(args);if(x.state!=='deleted'||x.chunks.length)throw Error('Audio-only native deletion incomplete');let denied=false;try{await native.readChunk({...args,index:0});}catch{denied=true;}if(!denied)throw Error('Deleted native audio still readable');sessionStorage.removeItem(key);return {ok:true,state:x.state};
 }
 throw Error('Unknown native meeting probe stage');
})()
