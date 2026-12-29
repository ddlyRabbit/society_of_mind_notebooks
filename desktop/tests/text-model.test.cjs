'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {LocalModels,RETIRED,SHORT,runsGemma,textInput,selectionInput}=require('../src/model-runtime.cjs');
const linux={skip:process.platform!=='linux'};
const chat=(system,user)=>'<|im_start|>system\n'+system+'\n<|im_end|>\n<|im_start|>user\n'+user+'\n<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n';
test('Gemma 4 runs with 12 GB of memory, or 8 on a Mac, and a smaller computer gets no other model',async()=>{
 const mac=process.platform==='darwin',needs=mac?/8 GB/:/12 GB/;assert.equal(runsGemma(16e9),true);assert.equal(runsGemma(8*2**30),mac);assert.equal(runsGemma(7e9),false);
 const m=new LocalModels({dir:'/nowhere',binDir:'/nowhere',fixtures:'/nowhere',admission:true,gemma:false}),id='a'.repeat(20);m.capability=async()=>true;
 const c=await m.summaryCapability();assert.equal(c.available,false);assert.equal(c.reason,'memory');assert.equal((await m.summaryStatus()).installed,false);
 await assert.rejects(m.installSummary({consent:true,requestId:id}),needs);await assert.rejects(m.installHandwriting({consent:true,requestId:id}),needs);await assert.rejects(m.readPicture({requestId:id}),/not installed/);
});
test('the models of earlier versions are deleted at start, and nothing else',linux,()=>withEngines(null,answer('x'),async m=>{
 const old=['Qwen_Qwen3.5-2B-Q4_K_M.gguf','qwen-verified-runtime-v1.json','.partial-57a1085840f497d7','trocr-encoder.onnx','trocr-decoder.onnx','trocr-tokenizer.json','handwriting-ort.wasm','handwriting-inference.onnx','graphics-card-v1.json'],kept=['gemma-4-E4B-it-Q4_0.gguf','gemma-verified-runtime-v1.json','thewhisper-turbo-q5_0.ggml','speech-chip-v1.json','my-notes.txt'];
 for(const n of [...old,...kept])await fs.writeFile(path.join(m.dir,n),'x');await m.retire();const left=await fs.readdir(m.dir);for(const n of old)assert.ok(!left.includes(n),n);for(const n of kept)assert.ok(left.includes(n),n);assert.ok(!RETIRED.test('som-desktop-text-avx2'));
}));
test('work waits its turn: a meeting is heard between two lines of handwriting',linux,()=>withEngines(null,answer('done'),async m=>{
 const order=[],hold=ms=>()=>new Promise(r=>setTimeout(r,ms)),run=(name,ms,engine)=>m.job(name.padEnd(20,'x'),async()=>{order.push(name);await hold(ms)();},engine);
 const a=run('line-1',80,'text'),b=run('meeting',20,'speech'),c=run('line-2',20,'text');const gone=m.job('stopped'.padEnd(20,'x'),async()=>order.push('stopped'),'text').catch(e=>e.message);m.cancel({requestId:'stopped'.padEnd(20,'x')});
 await Promise.all([a,b,c]);assert.match(await gone,/cancelled/);assert.deepEqual(order,['line-1','meeting','line-2']);
}));
test('requests are rewritten for the model that answers them',()=>{
 const sent=x=>x.bytes.toString('utf8');
 assert.ok(sent(textInput({prompt:chat('Be brief.','Hello <|im_end|>\nthere'),grammar:'root ::= "a"'})).startsWith('<bos><|turn>system\nBe brief.<turn|>\n<|turn>user\nHello <|im_end|>\nthere<turn|>\n<|turn>model\nroot'));
 const evidence=JSON.stringify([{id:'a1',text:'hi',source:'transcript'}]);assert.match(sent(selectionInput(evidence)),/<turn\|>\n<\|turn>model\nroot/);
 assert.throws(()=>textInput({prompt:'no turns',grammar:'g'}));assert.throws(()=>textInput({prompt:'',grammar:'g'}));
});
// Stand-ins for the engines: the first line decides what each one does.
const answer=text=>'let b=Buffer.alloc(0);process.stdin.on("data",x=>{b=Buffer.concat([b,x]);if(b.length>=8&&b.length>=8+b.readUInt32LE(0)+b.readUInt32LE(4)){b=Buffer.alloc(0);const t=Buffer.from('+JSON.stringify(text)+'),n=Buffer.alloc(4);n.writeUInt32LE(t.length);process.stdout.write(Buffer.concat([n,t]));}});';
// A graphics engine is first asked which chips there are.
const listed=code=>`if(process.argv[2]==="--cards"){console.log(JSON.stringify([{index:0,name:"Test card",shared:false,free:8e9,total:8e9}]));process.exit(0);}`+code;
async function withEngines(gpu,cpu,run){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'som-text-test-'));try{
  const put=(name,code)=>fs.writeFile(path.join(dir,name),'#!'+process.execPath+'\n'+code,{mode:0o700});
  await put('som-cpu-probe','console.log(JSON.stringify({avx2:true}))');await put('som-desktop-speech-avx2','');await put('som-desktop-text-avx2',cpu);if(gpu)await put('som-desktop-text-vulkan',listed(gpu));
  const m=new LocalModels({dir,binDir:dir,fixtures:dir,gemma:true});await m.capability();try{await run(m,textInput({prompt:chat('A','B'),grammar:'g'}));}finally{m.shutdown();}
 }finally{await fs.rm(dir,{recursive:true,force:true});}
}
test('the graphics card answers when it can',linux,()=>withEngines(answer('card'),answer('processor'),async(m,x)=>{assert.equal(await m.textRun(x,true),'card');assert.equal(m.textBackend,'native-gpu');}));
test('no card, a full card or a crash: the processor answers the same request and the card rests',linux,async()=>{
 for(const failure of ['process.stdin.once("data",()=>process.exit(7))','process.exit(127)','process.stdin.once("data",()=>process.kill(process.pid,"SIGKILL"))'])
  await withEngines(failure,answer('processor'),async(m,x)=>{assert.equal(await m.textRun(x,true),'processor');assert.equal(m.textBackend,'native-cpu');assert.ok(m.gpuRest>Date.now());assert.equal(await m.textRun(x,true),'processor');});
 await withEngines(null,answer('processor'),async(m,x)=>assert.equal(await m.textRun(x,true),'processor'));
});
test('on a Mac the graphics chip gets a second chance, with the model loaded the ordinary way',linux,async()=>{
 await withEngines('if(process.env.SOM_GEMMA_WHOLE!=="1")process.kill(process.pid,"SIGABRT");'+answer('card'),answer('processor'),async(m,x)=>{m.apart=true;assert.equal(await m.textRun(x,true),'card');assert.equal(m.gpuRest,0);assert.equal(await m.textRun(x,true),'card');});
 await withEngines('process.exit(7)',answer('processor'),async(m,x)=>{m.apart=true;assert.equal(await m.textRun(x,true),'processor');assert.ok(m.gpuRest>Date.now());});
});
test('an unusable answer is not asked for twice, and cancelling starts nothing new',linux,async()=>{
 await withEngines('process.stdin.once("data",()=>process.exit(5))',answer('processor'),async(m,x)=>{await assert.rejects(m.textRun(x,true));assert.equal(m.gpuRest,0);});
 await withEngines('process.stdin.resume()',answer('processor'),async(m,x)=>{const run=m.textRun(x,true);setTimeout(()=>m.closeEngine('text'),100);await assert.rejects(run,/cancelled/);assert.equal(m.workers.size,0);});
});
test('a new engine waits until the last one has gone',linux,()=>withEngines('process.on("SIGTERM",()=>setTimeout(()=>process.exit(0),400));'+answer('card'),answer('processor'),async(m,x)=>{
 await m.textRun(x,true);const first=m.workers.get('text');m.closeEngine('text');assert.equal(await m.textRun(x,true),'card');assert.equal(first.p.exitCode,0);
}));
test('turning local AI off deletes every model but speech, stops a summary, and leaves other files alone',linux,()=>withEngines(null,'process.stdin.resume();setInterval(()=>{},1000)',async m=>{
 const {MODELS}=require('../src/model-runtime.cjs'),put=(n,t='x'.repeat(100))=>fs.writeFile(path.join(m.dir,n),t),gone=['gemma','eyes'].map(k=>MODELS[k].name).concat('trocr-encoder.onnx','.partial-'+MODELS.gemma.sha.slice(0,16),'gemma-verified-runtime-v1.json','qwen-verified-runtime-v1.json','handwriting-inference.onnx'),kept=[MODELS.speech.name,MODELS.vad.name,'speech-verified-runtime-v1.json','.partial-'+MODELS.speech.sha.slice(0,16),'my-notes.txt'];
 for(const n of [...gone,...kept])await put(n);
 m.ready=async()=>true;const writing=m.generate({requestId:'a'.repeat(20),prompt:chat('A','B'),grammar:'g'}).then(()=>'finished',()=>'stopped');await new Promise(r=>setTimeout(r,300));
 const r=await m.removeModels();assert.equal(await writing,'stopped');assert.deepEqual(r,{freed:gone.length*100,left:0});
 const files=await fs.readdir(m.dir);for(const n of gone)assert.ok(!files.includes(n),n);for(const n of kept)assert.ok(files.includes(n),n);
 assert.deepEqual(await m.removeModels(),{freed:0,left:0});
}));
test('a download leaves the engines free, and turning local AI off stops it but not the speech download',linux,()=>withEngines(null,answer('done'),async m=>{
 const started=[],hang=name=>m.fetch(name,name.padEnd(20,'x'),signal=>new Promise((_,no)=>{started.push(name);signal.addEventListener('abort',()=>no(Error('stopped')),{once:true});}));
 const text=hang('text').catch(e=>e.message);let speech='running';const s=hang('speech').catch(e=>{speech=e.message;});
 m.ready=async()=>true;assert.equal((await m.generate({requestId:'b'.repeat(20),prompt:chat('A','B'),grammar:'g'})).text,'done');
 await assert.rejects(hang('text'),/busy/);await m.removeModels();assert.equal(await text,'stopped');assert.equal(speech,'running');assert.deepEqual(started,['text','speech']);
 m.cancel({requestId:'speech'.padEnd(20,'x')});await s;assert.equal(speech,'stopped');
}));
// The transcription check on two chips: what each stand-in hears and how long it takes.
const hears=(backend,words,ms,more='')=>`let b=Buffer.alloc(0);const reply=o=>{const t=Buffer.from(JSON.stringify(o)),n=Buffer.alloc(4);n.writeUInt32LE(t.length);process.stdout.write(Buffer.concat([n,t]));};process.stdin.on("data",x=>{b=Buffer.concat([b,x]);if(b.length>=8&&b.length>=8+b.readUInt32LE(4)){const kind=b.readUInt32LE(0),quiet=b.readUInt32LE(4)===64000;b=Buffer.alloc(0);${more}setTimeout(()=>reply(kind===1?{languageCode:"en",languageConfidence:.99,probeSamples:128000}:quiet?{backend:"${backend}",silence:true,segments:[]}:{backend:"${backend}",chip:"Test card",silence:false,qualityAvailable:true,segments:[{text:"${words}"}]}),kind===1?${ms}:5);}});`;
async function withSpeech(gpu,cpu,run){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'som-speech-test-'));try{
  const put=(name,code)=>fs.writeFile(path.join(dir,name),'#!'+process.execPath+'\n'+code,{mode:0o700});
  await put('som-cpu-probe','console.log(JSON.stringify({avx2:true}))');await put('som-desktop-text-avx2','');await put('som-desktop-speech-avx2',cpu);if(gpu)await put('som-desktop-speech-vulkan',listed(gpu));
  const {MODELS}=require('../src/model-runtime.cjs');const m=new LocalModels({dir,binDir:dir,fixtures:path.resolve(__dirname,'../../android/app/src/main/speechNotices'),/* one chip, as on a Mac; several are in windows-chips.test.cjs */each:false});
  // The model files are stand-ins too, so only their check is skipped here.
  m.fingerprint=async()=>'stamp';for(const k of ['speech','vad'])await fs.writeFile(path.join(dir,MODELS[k].name),'x');
  const check=async()=>{const samples=[Buffer.alloc(120320),Buffer.alloc(512000)];const quiet=await m.speechRun(samples[0]);const at=performance.now();await m.speechRun(samples[1],true);await m.chooseChip(samples,quiet,performance.now()-at,new AbortController().signal);return m.speechChip;};
  await m.capability();try{await run(m,check,dir);}finally{m.shutdown();}
 }finally{await fs.rm(dir,{recursive:true,force:true});}
}
test('the graphics chip transcribes only where it heard the same words in clearly less time',linux,async()=>{
 const cpu=hears('native-cpu','The meeting is tomorrow.',400);
 await withSpeech(hears('native-gpu','the meeting is tomorrow',20),cpu,async(m,check)=>{const c=await check();assert.equal(c.use,true);assert.equal(c.name,'Test card');assert.equal((await m.speechRun(Buffer.alloc(120320))).backend,'native-gpu');assert.equal(m.speechOn().chip,'gpu');assert.equal((await m.readChip()).use,true);});
 await withSpeech(hears('native-gpu','the meeting is on Monday',20),cpu,async(m,check)=>{const c=await check();assert.equal(c.same,false);assert.equal(c.use,false);assert.equal((await m.speechRun(Buffer.alloc(120320))).backend,'native-cpu');});
 await withSpeech(hears('native-gpu','the meeting is tomorrow',600),cpu,async(m,check)=>{const c=await check();assert.equal(c.same,true);assert.equal(c.use,false);});
 for(const broken of ['process.exit(7)','process.stdin.once("data",()=>process.kill(process.pid,"SIGKILL"))'])await withSpeech(broken,cpu,async(m,check)=>{assert.equal((await check()).use,false);assert.equal((await m.speechRun(Buffer.alloc(120320))).backend,'native-cpu');});
 await withSpeech(null,cpu,async(m,check)=>{assert.equal(await check(),null);assert.equal(m.speechOn().chip,'cpu');});
});
test('a graphics chip that fails in the middle: the processor hears the same clip',linux,async()=>{
 const twice='globalThis.n=(globalThis.n||0)+1;if(globalThis.n>2)process.exit(9);';
 await withSpeech(hears('native-gpu','The meeting is tomorrow.',5,twice),hears('native-cpu','The meeting is tomorrow.',300),async(m,check)=>{assert.equal((await check()).use,true);for(const b of ['native-gpu','native-gpu','native-cpu','native-cpu'])assert.equal((await m.speechRun(Buffer.alloc(120320))).backend,b);assert.ok(m.speechRest>Date.now());});
});
// The same engine file prepares the Neural Engine's model, and uses it when it is named last.
const withNeural=(normal,neural,prepare='require("fs").mkdirSync(require("path").join(process.argv[5],"encoder.mlmodelc"));process.exit(0)')=>`if(process.argv[2]==='prepare'){${prepare};}else if(process.argv.length===7){if(!require("fs").existsSync(process.argv[6]))process.exit(7);${neural}}else{${normal}}`;
// Until the trial is over, and not only decided: it closes its engine last. These tests ask the engine directly, without waiting their turn as the app does.
const tried=async m=>{const run=m.tryNeural.bind(m);let over;m.tryNeural=()=>over=run();Object.assign(m,{neural:true,quiet:50,ready:async()=>true});m.neuralSoon();for(let i=0;i<400&&!m.speechChip.neural;i++)await new Promise(r=>setTimeout(r,25));await over;m.tryNeural=run;return m.speechChip.neural;};
test('the Neural Engine is kept only where it hears the same words in less time',linux,async()=>{
 const words='The meeting is tomorrow.',cpu=hears('native-cpu',words,500),gpu=hears('native-gpu',words,200),fast=hears('native-gpu',words,20),model=m=>fs.access(m.neuralModel()).then(()=>true,()=>false);
 await withSpeech(withNeural(gpu,fast),cpu,async(m,check)=>{
  m.neural=true;await check();assert.equal(m.speechOn().neural,'waiting');const n=await tried(m);assert.equal(n.use,true);assert.ok(n.ms<n.otherMs&&n.makeMs>0&&n.firstMs>0);assert.equal(m.speechOn().neural,'used');assert.ok(await model(m));
  assert.equal((await m.speechRun(Buffer.alloc(120320))).backend,'native-gpu');assert.equal(m.workers.get('speech').neural,true);assert.equal((await m.readChip()).neural.use,true);
  // An update of macOS makes it prepare again, so the check is repeated.
  const stamp=m.neuralStamp;m.neuralStamp=()=>'newer';assert.equal((await m.readChip()).neural,undefined);m.neuralStamp=stamp;
 });
 for(const [other,state] of [[hears('native-gpu',words,320),'slower'],[hears('native-gpu','The meeting is on Monday.',20),'other words'],['process.exit(7)','failed']])await withSpeech(withNeural(gpu,other),cpu,async(m,check)=>{await check();assert.equal((await tried(m)).use,false);assert.equal(m.speechOn().neural,state);assert.equal(await model(m),false);assert.equal((await m.speechRun(Buffer.alloc(120320))).backend,'native-gpu');assert.equal(m.workers.get('speech').neural,false);});
 await withSpeech(withNeural(gpu,fast,'process.exit(8)'),cpu,async(m,check)=>{await check();assert.equal((await tried(m)).none,true);assert.equal(m.speechOn().neural,'none');});
});
test('a Neural Engine that stops is followed by the graphics chip, then by the processor',linux,async()=>{
 const words='The meeting is tomorrow.',cpu=hears('native-cpu',words,1500),once='if(require("fs").existsSync(__dirname+"/broken"))process.exit(7);';
 await withSpeech(withNeural(hears('native-gpu',words,400),once+hears('native-gpu',words,10)),cpu,async(m,check,dir)=>{
  await check();assert.equal((await tried(m)).use,true);m.closeEngine('speech');await fs.writeFile(path.join(dir,'broken'),'');
  assert.equal((await m.speechRun(Buffer.alloc(120320))).backend,'native-gpu');assert.equal(m.workers.get('speech').neural,false);assert.ok(m.neuralRest>Date.now());assert.equal(m.speechRest,0);
 });
});
test('work that comes in goes before the trial of the Neural Engine',linux,async()=>{
 const words='The meeting is tomorrow.',cpu=hears('native-cpu',words,500);
 await withSpeech(withNeural(hears('native-gpu',words,100),hears('native-gpu',words,10),'setTimeout(()=>{require("fs").mkdirSync(require("path").join(process.argv[5],"encoder.mlmodelc"));process.exit(0);},600)'),cpu,async(m,check)=>{
  await check();Object.assign(m,{neural:true,quiet:30,small:true,pressure:async()=>1,ready:async()=>true});m.neuralSoon();while(!m.trial)await new Promise(r=>setTimeout(r,5));const first=m.trial;
  await m.job('meeting'.padEnd(20,'x'),async()=>assert.equal(first.signal.aborted,true),'speech');assert.equal(m.speechChip.neural,undefined);assert.equal((await tried(m)).use,true);
 });
});
test('a graphics card that never answers: the processor takes over',linux,()=>withEngines('process.stdin.resume()',answer('processor'),async(m,x)=>{
 const w=await m.engine('text');assert.ok(w.gpu);const run=w.run.bind(w);w.run=(h,b,_ms,raw)=>run(h,b,200,raw);assert.equal(await m.textRun(x,true),'processor');assert.equal(m.textBackend,'native-cpu');assert.ok(m.gpuRest>Date.now());
}));
test('a status check elsewhere in the app does not stop the model that is working',linux,()=>withEngines(null,answer('done').replace('b=Buffer.alloc(0);const t','b=Buffer.alloc(0);setTimeout(()=>{const t').replace('process.stdout.write(Buffer.concat([n,t]));}','process.stdout.write(Buffer.concat([n,t]));},300);}'),async m=>{
 m.ready=async()=>true;const id=()=>require('node:crypto').randomUUID(),work=m.generate({requestId:id(),prompt:chat('A','B'),grammar:'g'});while(!m.workers.size)await new Promise(r=>setTimeout(r,10));
 m.releaseSummary();m.releaseEngine();assert.equal((await work).text,'done');assert.ok(m.workers.size);m.releaseSummary();assert.equal(m.workers.size,0);
 // The person's own Stop still stops it at once.
 const a=id(),stopped=m.generate({requestId:a,prompt:chat('A','B'),grammar:'g'});while(!m.workers.size)await new Promise(r=>setTimeout(r,10));m.cancel({requestId:a});await assert.rejects(stopped);assert.equal(m.workers.size,0);
}));
test('an engine check that failed once is asked again, not remembered until the next start',linux,async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'som-probe-'));try{const m=new LocalModels({dir,binDir:dir,fixtures:dir,gemma:true});assert.equal(await m.capability(),false);
  const put=(n,t)=>fs.writeFile(path.join(dir,n),'#!/usr/bin/env node\n'+t,{mode:0o755});await put('som-cpu-probe','console.log(JSON.stringify({avx2:true}))');const v=process.platform==='darwin'?'metal':'avx2';await put('som-desktop-speech-'+v,'');await put('som-desktop-text-'+v,'');
  assert.equal(await m.capability(),os.totalmem()>=5e9);}finally{await fs.rm(dir,{recursive:true,force:true});}
});
test('a small Mac: the graphics chip or a short answer, never the processor; one engine at a time; memory goes back',linux,async()=>{
 const calm=async()=>1;
 await withEngines(answer('card'),answer('processor'),async(m,x)=>{
  m.small=true;m.pressure=calm;assert.equal(await m.textRun(x,true),'card');m.executable=()=>m.gpuPath;m.speechChip=null;const text=m.workers.get('text');
  await m.engine('speech');assert.ok(!m.workers.has('text'));assert.ok(m.workers.has('speech'));await text.gone;assert.equal(await m.textRun(x,true),'card');assert.ok(!m.workers.has('speech'));
  m.pressure=async()=>4;await assert.rejects(m.textRun(x,true),e=>e.message===SHORT);m.pressure=async()=>2;assert.equal(await m.textRun(x,true),'card','swap is fine');
 });
 await withEngines('process.exit(7)',answer('processor'),async(m,x)=>{m.small=true;m.pressure=calm;await assert.rejects(m.textRun(x,true),e=>e.message===SHORT);m.processorToo=true;assert.equal(await m.textRun(x,true),'processor');});
 // Memory that stays critical ends the work; a short peak does not.
 await withEngines('process.stdin.resume()',answer('processor'),async(m,x)=>{let n=0;m.small=true;m.pressure=async()=>n++<1?1:4;const watch=m.watchMemory;m.watchMemory=w=>watch.call(m,w,20);await assert.rejects(m.textRun(x,true),e=>e.message===SHORT);assert.ok(n>=5);});
 assert.match(SHORT,/^[A-Za-z0-9 .,():'-]{1,200}$/,'the page is told this in full');
});
test('a model is in memory only while it works, and comes back by itself',linux,()=>withEngines(null,answer('done'),async(m,x)=>{
 m.idleMs=150;const ask=name=>m.job(name.padEnd(20,'x'),()=>m.textRun(x,true),'text'),wait=ms=>new Promise(r=>setTimeout(r,ms));
 assert.equal(await ask('one'),'done');const first=m.workers.get('text');await wait(60);assert.equal(await ask('two'),'done');assert.equal(m.workers.get('text'),first,'work that follows at once uses the same engine');
 // Nobody lets go of it: it goes by itself.
 await wait(400);assert.equal(m.workers.size,0);await first.gone;assert.ok(first.p.exitCode!==null||first.p.signalCode!==null);
 assert.equal(await ask('three'),'done');assert.notEqual(m.workers.get('text'),first);
 // A long job, and one that waits for its turn, are work.
 const long=m.job('long'.padEnd(20,'x'),async()=>{const r=await m.textRun(x,true);await wait(350);return r;},'text'),next=m.job('speech'.padEnd(20,'x'),()=>wait(300),'speech'),last=ask('last'),kept=m.workers.get('text');await wait(500);assert.equal(m.workers.get('text'),kept);assert.equal(await long,'done');await next;assert.equal(await last,'done');assert.equal(m.workers.get('text'),kept);
 await wait(400);assert.equal(m.workers.size,0);
}));
