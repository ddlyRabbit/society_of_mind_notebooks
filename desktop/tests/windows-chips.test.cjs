'use strict';
// A PC with Windows or Ubuntu may have two graphics chips from any makers, and one with Windows an NPU. Stand-ins for the
// engines on Linux: they list the chips, and answer for each as told. "each" is what both do and a Mac doesn't.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {LocalModels,MODELS}=require('../src/model-runtime.cjs'),linux={skip:process.platform!=='linux'};
const SHARED={index:0,name:'Intel(R) Arc(TM) 140V GPU',shared:true,free:8e9,total:16e9},CARD={index:1,name:'NVIDIA GeForce RTX 4060 Laptop GPU',shared:false,free:7e9,total:8e9},WORDS='The meeting is tomorrow.';
// What each way hears and in how many ms: {'gpu:0':[words,ms]}; null ends the engine, as a driver does.
const speech=(cards,ways,backend)=>`const cards=${JSON.stringify(cards)},ways=${JSON.stringify(ways)};if(process.argv[2]==='--cards'){console.log(JSON.stringify(cards));process.exit(0);}
if(process.argv[2]==='prepare'){if(!ways.npu)process.exit(8);require('fs').writeFileSync(process.argv[5]+'/encoder.onnx','made');process.exit(0);}
const told=process.argv[5]||'cpu',npu=process.argv[6],w=npu?ways.npu:ways[told];if(!w||npu&&(!require('fs').existsSync(npu+'/encoder.onnx')||require('fs').existsSync(__dirname+'/broken')))process.exit(7);const [words,ms]=w,backend=told==='cpu'?'native-cpu':'native-gpu';
let b=Buffer.alloc(0);process.stdin.on('data',x=>{b=Buffer.concat([b,x]);if(b.length<8||b.length<8+b.readUInt32LE(4))return;const probe=b.readUInt32LE(0)===1;b=Buffer.alloc(0);setTimeout(()=>{const t=Buffer.from(JSON.stringify(probe?{languageCode:'en',languageConfidence:.99,probeSamples:128000}:{backend,chip:(cards[told.split(':')[1]]||{}).name||'',silence:false,qualityAvailable:true,segments:[{text:words}]})),n=Buffer.alloc(4);n.writeUInt32LE(t.length);process.stdout.write(Buffer.concat([n,t]));},probe?ms:5);});`;
const text=(cards,ways)=>`const cards=${JSON.stringify(cards)},ways=${JSON.stringify(ways)};if(process.argv[2]==='--cards'){console.log(JSON.stringify(cards));process.exit(0);}
const told=process.argv.slice(3).find(a=>a.startsWith('gpu'))||'cpu',w=ways[told];if(!w)process.exit(7);let b=Buffer.alloc(0);process.stdin.on('data',x=>{b=Buffer.concat([b,x]);if(b.length<8||b.length<8+b.readUInt32LE(0)+b.readUInt32LE(4))return;b=Buffer.alloc(0);setTimeout(()=>{const t=Buffer.from(JSON.stringify(w[0]?{overview:['d1'],decisions:['d1'],actions:['a1'],questions:['q1']}:{overview:[],decisions:[],actions:[],questions:[]})),n=Buffer.alloc(4);n.writeUInt32LE(t.length);process.stdout.write(Buffer.concat([n,t]));},w[1]);});`;
async function pc({cards=[SHARED,CARD],ways={},writes={},arm=''},run,more={}){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'som-windows-'));let m;try{
  const put=(name,code)=>fs.writeFile(path.join(dir,name),'#!'+process.execPath+'\n'+code,{mode:0o700});
  await put('som-cpu-probe','console.log(JSON.stringify('+JSON.stringify(arm?{arm}:{avx2:true})+'))');for(const v of [arm||'avx2',...(cards?[arm?'opencl':'vulkan']:[])]){await put('som-desktop-speech-'+v,speech(cards||[],ways));await put('som-desktop-text-'+v,text(cards||[],writes));}
  for(const x of Object.values(MODELS))await fs.writeFile(path.join(dir,x.name),'x');
  m=new LocalModels({dir,binDir:dir,fixtures:path.resolve(__dirname,'../../android/app/src/main/speechNotices'),gemma:true,each:true,neural:false,quiet:50,...more});m.fingerprint=async()=>'stamp';m.ready=async()=>true;m.eyesHere=async()=>false;
  assert.equal(await m.capability(),true);const samples=[Buffer.alloc(120320),Buffer.alloc(512000)],hear=()=>m.speechRun(samples[0]);
  const check=async()=>{const heard=await hear(),at=performance.now();await m.speechRun(samples[1],true);await m.chooseChip(samples,heard,performance.now()-at,new AbortController().signal);return m.speechChip;};
  await run(m,check,hear,dir);
 }finally{m?.shutdown();await fs.rm(dir,{recursive:true,force:true});}
}
const cpu=[WORDS,500];
test('Ubuntu compares every chip as Windows does, and uses the newest engine that the processor manages',linux,async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'som-variants-'));try{
  const has=async(probe,variants)=>{for(const n of await fs.readdir(dir))await fs.rm(path.join(dir,n));const put=(n,t)=>fs.writeFile(path.join(dir,n),'#!'+process.execPath+'\n'+t,{mode:0o700});await put('som-cpu-probe','console.log(JSON.stringify('+JSON.stringify(probe)+'))');for(const v of variants)for(const e of ['speech','text'])await put('som-desktop-'+e+'-'+v,'');
   const m=new LocalModels({dir,binDir:dir,fixtures:dir,gemma:true});await m.capability();assert.equal(m.each,true);return path.basename(m.executable('speech'))+' '+path.basename(m.executable('text'));},all=['portable','avx2','avxvnni','avx512'],named=v=>'som-desktop-speech-'+v+' som-desktop-text-'+v;
  assert.equal(await has({avx2:true,avxvnni:true,avx512:true},all),named('avx512'));assert.equal(await has({avx2:true,avxvnni:true,avx512:false},all),named('avxvnni'));assert.equal(await has({avx2:true},all),named('avx2'));assert.equal(await has({avx2:false},all),named('portable'));
  assert.equal(await has({avx2:true,avx512:true},['portable','avx2']),named('avx2'),'an engine that is not here is not asked for');
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
test('the graphics chip of a Snapdragon PC runs Gemma but does not transcribe, even where it would be quicker',linux,async()=>{
 const ADRENO={index:0,name:'Qualcomm(R) Adreno(TM) X1-85 GPU',shared:true,free:8e9,total:16e9};
 await pc({arm:'i8mm',cards:[ADRENO],ways:{cpu,'gpu:0':[WORDS,20]}},async(m,check,hear)=>{assert.equal(m.speechGPU,null);assert.deepEqual(m.cards.speech,[]);assert.match(m.gpuPath,/som-desktop-text-opencl/);assert.equal(m.cards.text.length,1);assert.equal((await check()).use,false);assert.equal((await hear()).backend,'native-cpu');});
});
test('every graphics chip is tried for transcription, and the quickest that heard the same words is used',linux,async()=>{
 await pc({ways:{cpu,'gpu:0':[WORDS,150],'gpu:1':[WORDS,60],'gpu-fast:1':[WORDS,20]}},async(m,check,hear)=>{const c=await check();assert.deepEqual([c.use,c.card,c.fast,c.name],[true,1,true,CARD.name]);assert.equal((await hear()).backend,'native-gpu');assert.deepEqual(m.workers.get('speech').p.spawnargs.slice(4),['gpu-fast:1']);assert.equal((await m.readChip()).card,1);
  // Another card in the PC: what was found no longer counts.
  m.cards.speech=[CARD];assert.equal(await m.readChip(),null);});
 await pc({ways:{cpu,'gpu:0':[WORDS,150],'gpu:1':['Something else.',10],'gpu-fast:0':null}},async(m,check)=>{const c=await check();assert.deepEqual([c.use,c.card,c.fast],[true,0,false]);});
 await pc({ways:{cpu,'gpu:0':null,'gpu:1':null}},async(m,check,hear)=>{const c=await check();assert.equal(c.use,false);assert.equal((await hear()).backend,'native-cpu');});
 // No driver, or a PC without any: the engines list nothing.
 await pc({cards:[],ways:{cpu}},async(m,check,hear)=>{assert.equal(m.speechGPU,null);assert.equal((await check()).use,false);assert.equal((await hear()).backend,'native-cpu');assert.equal(m.speechOn().chip,'cpu');});
});
const RAW=JSON.stringify([{id:'d1',text:'We decided it.',source:'transcript'},{id:'a1',text:'Sam will call.',source:'transcript'},{id:'q1',text:'Open question: when?',source:'transcript'}]);
test('Gemma runs on a card that answers right, on a shared chip only where it is quicker than the processor',linux,async()=>{
 const choose=async(writes,want)=>pc({writes,ways:{cpu}},async(m,_check,_hear)=>{const r=await m.chooseText(RAW,new AbortController().signal);assert.deepEqual(r.decisions,['d1']);assert.deepEqual([m.textChip.use,m.textChip.use?m.textChip.card:undefined],want);assert.equal(await m.engine('text').then(w=>w.gpu),want[0]);assert.deepEqual(await m.readTextChip(),m.textChip);});
 await choose({cpu:[1,300],'gpu:0':[1,20],'gpu:1':[1,100]},[true,1]);
 await choose({cpu:[1,300],'gpu:0':[1,40],'gpu:1':null},[true,0]);
 await choose({cpu:[1,60],'gpu:0':[1,300],'gpu:1':[0,10]},[false,undefined]);
 await choose({cpu:[1,60],'gpu:0':null,'gpu:1':null},[false,undefined]);
});
const trial=async m=>{m.neural=m.npu=true;m.neuralAnyway=false;const free=os.freemem;os.freemem=()=>64e9;try{for(let i=0;i<400&&!m.speechChip.neural;i++){if(!m.trial)await m.tryNeural();await new Promise(r=>setTimeout(r,20));}}finally{os.freemem=free;}return m.speechChip.neural;};
test('the NPU is used where it is quicker, beside the graphics chip or the processor',linux,async()=>{
 await pc({ways:{cpu,'gpu:0':[WORDS,200],'gpu:1':null,npu:[WORDS,20]}},async(m,check,hear)=>{await check();const n=await trial(m);assert.equal(n.use,true);assert.equal((await hear()).backend,'native-gpu');assert.deepEqual(m.workers.get('speech').p.spawnargs.slice(4),['gpu:0',path.join(m.dir,'neural')]);assert.equal(m.speechOn().neural,'used');});
 await pc({cards:null,ways:{cpu,npu:[WORDS,20]}},async(m,check,hear,dir)=>{await check();const n=await trial(m);assert.equal(n.use,true);assert.equal((await hear()).backend,'native-cpu');assert.deepEqual(m.workers.get('speech').p.spawnargs.slice(4),['cpu',path.join(m.dir,'neural')]);assert.deepEqual([m.speechOn().chip,m.speechOn().neural],['cpu','used']);
  // It stops, after an update of its driver for example: the processor answers, and it will be made again, once.
  m.closeEngine('speech');await fs.writeFile(path.join(dir,'broken'),'');assert.equal((await hear()).backend,'native-cpu');assert.equal(m.workers.get('speech').neural,false);assert.equal(m.speechChip.neural,undefined);assert.equal(m.madeAgain,true);});
 for(const npu of [[WORDS,600],['Something else.',10]])await pc({cards:null,ways:{cpu,npu}},async(m,check,hear)=>{await check();assert.equal((await trial(m)).use,false);await hear();assert.equal(m.workers.get('speech').neural,false);});
 await pc({cards:null,ways:{cpu}},async(m,check)=>{await check();assert.equal((await trial(m)).none,true);assert.equal(m.speechOn().neural,'none');});
});
test('without Windows ML in the package the NPU is left alone, and a PC with no graphics chip may use the program on its processor',linux,async()=>{
 await pc({ways:{cpu,'gpu:0':[WORDS,20],'gpu:1':null}},async(m,check)=>{const c=await check();assert.equal(c.use,true);assert.equal(m.npu,false);assert.equal(m.neuralWays(),'');m.neuralSoon(1);assert.equal(m.neuralTimer,undefined);assert.equal(m.speechOn().neural,undefined);},{neural:true});
 await pc({cards:null,ways:{cpu}},async(m,check)=>{await check();assert.equal(m.neuralWays(),os.totalmem()>=12e9?'processor':'');assert.equal(m.speechOn().neural,undefined);m.speechChip.neural={use:true,on:'processor',ms:100,otherMs:300,makeMs:1,firstMs:1};assert.equal(m.speechOn().neural,'quicker');},{neural:true});
});
test('a copy from the Store keeps its models in the folder that Windows deletes with it',()=>{
 const {storeFolder}=require('../src/windows.cjs');assert.deepEqual(storeFolder('C:\\Program Files\\WindowsApps\\SocietyofMind.SoMNotebooks_1.0.7.0_x64__rg9tp3w77565y\\app\\Notebooks.exe'),['Packages','SocietyofMind.SoMNotebooks_rg9tp3w77565y','LocalCache']);
 assert.equal(storeFolder('C:\\Users\\Asha\\AppData\\Local\\Programs\\som-notebooks\\Notebooks.exe'),null);
});
