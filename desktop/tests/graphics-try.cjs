'use strict';
// node tests/graphics-try.cjs <folder with the models>: one sound on the graphics engine, with everything it says.
const path=require('node:path'),fs=require('node:fs'),{spawn}=require('node:child_process'),{LocalModels,MODELS}=require('../src/model-runtime.cjs');
(async()=>{
 const dir=process.argv[2],binDir=path.resolve(__dirname,'../native-win/'+process.arch),m=new LocalModels({dir,binDir,fixtures:path.resolve(__dirname,'../../android/app/src/main/speechNotices'),admission:true});
 fs.mkdirSync(dir,{recursive:true});for(const k of ['speech','vad']){const f=path.join(dir,MODELS[k].name);if(!fs.existsSync(f))fs.writeFileSync(f,Buffer.from(await (await fetch(MODELS[k].url)).arrayBuffer()));}
 const exe=path.join(binDir,'som-desktop-speech-vulkan.exe'),w=spawn(exe,[path.join(dir,MODELS.speech.name),path.join(dir,MODELS.vad.name),'4','gpu'],{stdio:['pipe','pipe','inherit']}),from=Date.now(),said=(...a)=>console.log(((Date.now()-from)/1000).toFixed(0)+' s',...a);
 const ended=new Promise(r=>w.once('exit',(c,s)=>{said('ended',c,s);r(c);})),samples=await m.samples();
 for(const [i,x] of samples.entries()){const h=Buffer.alloc(8);h.writeUInt32LE(i,0);h.writeUInt32LE(x.length,4);const got=new Promise(r=>{let b=Buffer.alloc(0);const on=d=>{b=Buffer.concat([b,d]);if(b.length>=4&&b.length>=4+b.readUInt32LE()){w.stdout.off('data',on);r(b.subarray(4).toString('utf8'));}};w.stdout.on('data',on);});w.stdin.write(Buffer.concat([h,x]));const r=await Promise.race([got,ended.then(()=>null)]);if(r===null)process.exit(1);said(r.slice(0,500));}
 w.kill();process.exit(0);
})().catch(e=>{console.error(e);process.exit(1);});
