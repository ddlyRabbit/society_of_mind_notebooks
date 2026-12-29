'use strict';
// node tests/graphics.cjs <meeting.wav>. Downloads the real transcription model and hears
// the same recording on the processor and on a graphics device.
const assert=require('node:assert/strict'),path=require('node:path'),os=require('node:os'),fs=require('node:fs'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const {LocalModels,PACK}=require('../src/model-runtime.cjs');
(async()=>{
 const dir=process.env.MODELS||fs.mkdtempSync(path.join(os.tmpdir(),'som-graphics-')),id=()=>crypto.randomUUID();
 const m=new LocalModels({dir,binDir:path.resolve(__dirname,process.platform==='win32'?'../native-win/'+process.arch:'../native-bin'),fixtures:path.resolve(__dirname,'../../android/app/src/main/speechNotices'),admission:true});
 assert.ok(await m.capability());assert.ok(m.speechGPU,'the graphics engine is in the package');console.log('graphics chips here',m.cards);
 console.log(await m.installModel({pack:PACK,consent:true,requestId:id()}));console.log('the check found',m.speechChip);
 if(!m.speechChip.same){// What the engine itself says about it.
  const w=require('node:child_process').spawn(m.speechGPU,[path.join(dir,'thewhisper-turbo-q5_0.ggml'),path.join(dir,'ggml-silero-v6.2.0.bin'),'4',m.way(m.speechChip).replace('cpu','gpu')],{stdio:['pipe','pipe','inherit']}),x=(await m.samples())[0],h=Buffer.alloc(8);h.writeUInt32LE(x.length,4);const at=Date.now();w.stdin.write(Buffer.concat([h,x]));w.stdout.once('data',b=>{console.log('it answered after',Date.now()-at,'ms',b.subarray(4).toString('utf8').slice(0,600));w.kill();});console.log('it ended with',...await new Promise(r=>w.once('exit',(...a)=>r(a))),'after',Date.now()-at,'ms');}
 assert.equal(m.speechChip.same,true,'the graphics device heard other words in the check');
 const raw=execFileSync('ffmpeg',['-v','error','-i',process.argv[2],'-t','12','-ac','1','-ar','16000','-f','f32le','-'],{maxBuffer:1<<26}),pcm=raw.subarray(0,Math.min(raw.length,480000*4)-(raw.length%4)).toString('base64');
 const heard={};for(const use of [false,true]){m.speechChip={...m.speechChip,use};m.closeEngine('speech');const at=Date.now(),r=await m.transcribePCM({pack:PACK,pcmBase64:pcm,requestId:id()});heard[use]=r.segments.map(s=>s.text).join(' ').trim();console.log(r.backend,r.chip||'',Math.round((Date.now()-at)/1000)+' s',heard[use]);assert.equal(r.backend,use?'native-gpu':'native-cpu');}
 const words=t=>t.toLowerCase().replace(/[^\p{L}\p{N} ]/gu,'').split(/\s+/),a=words(heard.false),b=words(heard.true),same=a.filter((w,i)=>b[i]===w).length;console.log(same,'of',a.length,'words in the same place');assert.ok(same>=a.length*.9);
 m.shutdown();console.log('PASS the graphics engine hears what the processor hears');process.exit(0);
})().catch(e=>{console.error(e);process.exit(1);});
