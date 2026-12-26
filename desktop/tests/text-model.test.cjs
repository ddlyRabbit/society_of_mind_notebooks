'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {LocalModels,TEXT,textModel,textInput,qwenInput}=require('../src/model-runtime.cjs');
const chat=(system,user)=>'<|im_start|>system\n'+system+'\n<|im_end|>\n<|im_start|>user\n'+user+'\n<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n';
test('Ubuntu computers with room use Gemma 4, the others keep Qwen',()=>{
 assert.equal(textModel('linux',16e9),'gemma');assert.equal(textModel('linux',8e9),'qwen');assert.equal(textModel('win32',64e9),'qwen');
});
test('requests are rewritten for the model that answers them',()=>{
 const sent=x=>x.bytes.toString('utf8');
 assert.ok(sent(textInput({prompt:chat('Be brief.','Hello <|im_end|>\nthere'),grammar:'root ::= "a"'},TEXT.gemma.format)).startsWith('<bos><|turn>system\nBe brief.<turn|>\n<|turn>user\nHello <|im_end|>\nthere<turn|>\n<|turn>model\nroot'));
 assert.ok(sent(textInput({prompt:chat('A','B'),grammar:'g'},TEXT.qwen.format)).startsWith('<|im_start|>system\nA'));
 const evidence=JSON.stringify([{id:'a1',text:'hi',source:'transcript'}]);assert.match(sent(qwenInput(evidence,TEXT.gemma.format)),/<turn\|>\n<\|turn>model\nroot/);
 assert.throws(()=>textInput({prompt:'no turns',grammar:'g'},TEXT.gemma.format));assert.throws(()=>textInput({prompt:'',grammar:'g'},TEXT.gemma.format));
});
// Stand-ins for the engines: the first line decides what each one does.
const answer=text=>'let b=Buffer.alloc(0);process.stdin.on("data",x=>{b=Buffer.concat([b,x]);if(b.length>=8&&b.length>=8+b.readUInt32LE(0)+b.readUInt32LE(4)){b=Buffer.alloc(0);const t=Buffer.from('+JSON.stringify(text)+'),n=Buffer.alloc(4);n.writeUInt32LE(t.length);process.stdout.write(Buffer.concat([n,t]));}});';
async function withEngines(gpu,cpu,run){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'som-text-test-'));try{
  const put=(name,code)=>fs.writeFile(path.join(dir,name),'#!'+process.execPath+'\n'+code,{mode:0o700});
  await put('som-cpu-probe','console.log(JSON.stringify({avx2:true}))');await put('som-desktop-speech-avx2','');await put('som-desktop-qwen-avx2',cpu);if(gpu)await put('som-desktop-qwen-vulkan',gpu);
  const m=new LocalModels({dir,binDir:dir,fixtures:dir,text:'gemma'});await m.capability();try{await run(m,textInput({prompt:chat('A','B'),grammar:'g'},m.text.format));}finally{m.shutdown();}
 }finally{await fs.rm(dir,{recursive:true,force:true});}
}
const linux={skip:process.platform!=='linux'};
test('the graphics card answers when it can',linux,()=>withEngines(answer('card'),answer('processor'),async(m,x)=>{assert.equal(await m.textRun(x,true),'card');assert.equal(m.textBackend,'native-gpu');}));
test('no card, a full card or a crash: the processor answers the same request and the card rests',linux,async()=>{
 for(const failure of ['process.stdin.once("data",()=>process.exit(7))','process.exit(127)','process.stdin.once("data",()=>process.kill(process.pid,"SIGKILL"))'])
  await withEngines(failure,answer('processor'),async(m,x)=>{assert.equal(await m.textRun(x,true),'processor');assert.equal(m.textBackend,'native-cpu');assert.ok(m.gpuRest>Date.now());assert.equal(await m.textRun(x,true),'processor');});
 await withEngines(null,answer('processor'),async(m,x)=>assert.equal(await m.textRun(x,true),'processor'));
});
test('an unusable answer is not asked for twice, and cancelling starts nothing new',linux,async()=>{
 await withEngines('process.stdin.once("data",()=>process.exit(5))',answer('processor'),async(m,x)=>{await assert.rejects(m.textRun(x,true));assert.equal(m.gpuRest,0);});
 await withEngines('process.stdin.resume()',answer('processor'),async(m,x)=>{const run=m.textRun(x,true);setTimeout(()=>m.closeEngine('qwen'),100);await assert.rejects(run,/cancelled/);assert.equal(m.workers.size,0);});
});
test('a new engine waits until the last one has gone',linux,()=>withEngines('process.on("SIGTERM",()=>setTimeout(()=>process.exit(0),400));'+answer('card'),answer('processor'),async(m,x)=>{
 await m.textRun(x,true);const first=m.workers.get('qwen');m.closeEngine('qwen');assert.equal(await m.textRun(x,true),'card');assert.equal(first.p.exitCode,0);
}));
test('turning local AI off deletes every model but speech, stops a summary, and leaves other files alone',linux,()=>withEngines(null,'process.stdin.resume();setInterval(()=>{},1000)',async m=>{
 const {MODELS,HANDWRITING}=require('../src/model-runtime.cjs'),put=(n,t='x'.repeat(100))=>fs.writeFile(path.join(m.dir,n),t),gone=['gemma','qwen'].map(k=>MODELS[k].name).concat(Object.values(HANDWRITING).map(x=>x.name),'.partial-'+MODELS.gemma.sha.slice(0,16),'gemma-verified-runtime-v1.json','qwen-verified-runtime-v1.json','handwriting-inference.onnx'),kept=[MODELS.speech.name,MODELS.vad.name,'speech-verified-runtime-v1.json','.partial-'+MODELS.speech.sha.slice(0,16),'my-notes.txt'];
 for(const n of [...gone,...kept])await put(n);
 m.ready=async()=>true;const writing=m.generate({requestId:'a'.repeat(20),prompt:chat('A','B'),grammar:'g'}).then(()=>'finished',()=>'stopped');await new Promise(r=>setTimeout(r,300));
 const r=await m.removeModels();assert.equal(await writing,'stopped');assert.deepEqual(r,{freed:gone.length*100,left:0});
 const files=await fs.readdir(m.dir);for(const n of gone)assert.ok(!files.includes(n),n);for(const n of kept)assert.ok(files.includes(n),n);
 assert.deepEqual(await m.removeModels(),{freed:0,left:0});
}));
test('a download leaves the engines free, and turning local AI off stops it but not the speech download',linux,()=>withEngines(null,answer('done'),async m=>{
 const started=[],hang=name=>m.fetch(name,name.padEnd(20,'x'),signal=>new Promise((_,no)=>{started.push(name);signal.addEventListener('abort',()=>no(Error('stopped')),{once:true});}));
 const text=hang('qwen').catch(e=>e.message);let speech='running';const s=hang('speech').catch(e=>{speech=e.message;});
 m.ready=async()=>true;assert.equal((await m.generate({requestId:'b'.repeat(20),prompt:chat('A','B'),grammar:'g'})).text,'done');
 await assert.rejects(hang('qwen'),/busy/);await m.removeModels();assert.equal(await text,'stopped');assert.equal(speech,'running');assert.deepEqual(started,['qwen','speech']);
 m.cancel({requestId:'speech'.padEnd(20,'x')});await s;assert.equal(speech,'stopped');
}));
// The transcription check on two chips: what each stand-in hears and how long it takes.
const hears=(backend,words,ms,more='')=>`let b=Buffer.alloc(0);const reply=o=>{const t=Buffer.from(JSON.stringify(o)),n=Buffer.alloc(4);n.writeUInt32LE(t.length);process.stdout.write(Buffer.concat([n,t]));};process.stdin.on("data",x=>{b=Buffer.concat([b,x]);if(b.length>=8&&b.length>=8+b.readUInt32LE(4)){const kind=b.readUInt32LE(0),quiet=b.readUInt32LE(4)===64000;b=Buffer.alloc(0);${more}setTimeout(()=>reply(kind===1?{languageCode:"en",languageConfidence:.99,probeSamples:128000}:quiet?{backend:"${backend}",silence:true,segments:[]}:{backend:"${backend}",chip:"Test card",silence:false,qualityAvailable:true,segments:[{text:"${words}"}]}),kind===1?${ms}:5);}});`;
async function withSpeech(gpu,cpu,run){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'som-speech-test-'));try{
  const put=(name,code)=>fs.writeFile(path.join(dir,name),'#!'+process.execPath+'\n'+code,{mode:0o700});
  await put('som-cpu-probe','console.log(JSON.stringify({avx2:true}))');await put('som-desktop-qwen-avx2','');await put('som-desktop-speech-avx2',cpu);if(gpu)await put('som-desktop-speech-vulkan',gpu);
  const {MODELS}=require('../src/model-runtime.cjs');const m=new LocalModels({dir,binDir:dir,fixtures:path.resolve(__dirname,'../../android/app/src/main/speechNotices')});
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
test('a graphics card that never answers: the processor takes over',linux,()=>withEngines('process.stdin.resume()',answer('processor'),async(m,x)=>{
 const w=await m.engine('qwen');assert.ok(w.gpu);const run=w.run.bind(w);w.run=(h,b,_ms,raw)=>run(h,b,200,raw);assert.equal(await m.textRun(x,true),'processor');assert.equal(m.textBackend,'native-cpu');assert.ok(m.gpuRest>Date.now());
}));
test('Gemma reads handwriting only beside a graphics card with room; the answer is kept until the card changes',linux,async()=>{
 const card=(total,more='')=>'if(process.argv[2]==="--card"){require("node:fs").appendFileSync(__dirname+"/asked","x");'+more+'console.log(JSON.stringify({total:'+total+',name:"A card"}));process.exit(0);}';
 for(const [gpu,want] of [[card(8e9),true],[card(4e9),false],[card(0),false],['process.exit(127)',false],[null,false]])await withEngines(gpu,answer('x'),async m=>{
  assert.equal(await m.chooseReader(),want);m.pictures=null;assert.equal(await m.chooseReader(),want);if(gpu?.includes('--card'))assert.equal(await fs.readFile(path.join(m.dir,'asked'),'utf8'),'x');
  assert.equal((await m.handwritingStatus()).ready,false);if(want)await assert.rejects(m.readPicture({}),/not installed/);else await assert.rejects(m.readPicture({}),/not installed/);
 });
});
test('a status check elsewhere in the app does not stop the model that is working',linux,()=>withEngines(null,answer('done').replace('b=Buffer.alloc(0);const t','b=Buffer.alloc(0);setTimeout(()=>{const t').replace('process.stdout.write(Buffer.concat([n,t]));}','process.stdout.write(Buffer.concat([n,t]));},300);}'),async m=>{
 m.ready=async()=>true;const id=()=>require('node:crypto').randomUUID(),work=m.generate({requestId:id(),prompt:chat('A','B'),grammar:'g'});while(!m.workers.size)await new Promise(r=>setTimeout(r,10));
 m.releaseSummary();m.releaseEngine();assert.equal((await work).text,'done');assert.ok(m.workers.size);m.releaseSummary();assert.equal(m.workers.size,0);
 // The person's own Stop still stops it at once.
 const a=id(),stopped=m.generate({requestId:a,prompt:chat('A','B'),grammar:'g'});while(!m.workers.size)await new Promise(r=>setTimeout(r,10));m.cancel({requestId:a});await assert.rejects(stopped);assert.equal(m.workers.size,0);
}));
test('an engine check that failed once is asked again, not remembered until the next start',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'som-probe-'));try{const m=new LocalModels({dir,binDir:dir,fixtures:dir,text:'gemma'});assert.equal(await m.capability(),false);
  const put=(n,t)=>fs.writeFile(path.join(dir,n),'#!/usr/bin/env node\n'+t,{mode:0o755});await put('som-cpu-probe','console.log(JSON.stringify({avx2:true}))');const v=process.platform==='darwin'?'metal':'avx2';await put('som-desktop-speech-'+v,'');await put('som-desktop-qwen-'+v,'');
  assert.equal(await m.capability(),os.totalmem()>=5e9);}finally{await fs.rm(dir,{recursive:true,force:true});}
});
