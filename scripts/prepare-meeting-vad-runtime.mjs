// Build-time only. Public exact Silero MIT helper and same ONNX Runtime npm
// version used by Transformers.js. No model bytes are committed; no user audio
// or credentials are used at any step. No separate end-user model download.
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,rmSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const root=fileURLToPath(new URL('../',import.meta.url)),dst=join(root,'web/vendor/meeting-asr');
const version='1.22.0-dev.20250409-89f8206ba4',tarHash='d2e4bbe8e3e01f485608fac52a52fc918555edc90ceedff7e877db828170e8d7740995556d00b83e4ad1f26057f0bb4d50564edb921006a5761f1da1a371656d';
const raw='ort.webgpu.min.mjs',rawHash='0e8b345c2fa92adac1a309e0d01fb8ba3aaf1e42140734bbed6f4ffad0bfcfd6';
const model='silero_vad_16k_op15.onnx',modelHash='7ed98ddbad84ccac4cd0aeb3099049280713df825c610a8ed34543318f1b2c49';
const licenseHash='2e63e9a38b6e8fc0c7bc37ce174caca1862870856c6daf5697cfb785e925520b',wheelHash='8a31f1e58e73cdc20820d842f757e678e0ae1b0ee1cb7b8aa50f20f8fd7f7638';
const wheelUrl='https://files.pythonhosted.org/packages/9e/76/12cbd574562511a8914731436b6c584112186bb6bf149e9f952af4940146/silero_vad-6.2.0-py3-none-any.whl';
const digest=(b,algo='sha256')=>createHash(algo).update(b).digest('hex'),valid=(p,h)=>existsSync(p)&&digest(readFileSync(p))===h;
if(!valid(join(root,'web/meeting-runtime-notices/SILERO-VAD-LICENSE.txt'),licenseHash))throw Error('Missing exact Silero VAD MIT notice');
if(valid(join(dst,raw),rawHash)&&valid(join(dst,model),modelHash)){console.log('Pinned local VAD runtime and model verified');}
else{
 const tmp=mkdtempSync(join(tmpdir(),'som-meeting-vad-'));try{
  mkdirSync(dst,{recursive:true});
  if(!valid(join(dst,raw),rawHash)){const name=execFileSync(process.platform==='win32'?'npm.cmd':'npm',['pack','onnxruntime-web@'+version,'--ignore-scripts','--silent','--pack-destination',tmp],{encoding:'utf8',cwd:root,timeout:180000}).trim().split(/\r?\n/).at(-1);if(name!=='onnxruntime-web-'+version+'.tgz')throw Error('Unexpected ORT runtime package');const tar=join(tmp,name);if(digest(readFileSync(tar),'sha512')!==tarHash)throw Error('Pinned ORT package integrity mismatch');const bytes=execFileSync('tar',['-xOf',tar,'package/dist/'+raw],{maxBuffer:4*1024*1024});if(digest(bytes)!==rawHash)throw Error('Pinned ORT JS integrity mismatch');writeFileSync(join(dst,raw),bytes);}
  if(!valid(join(dst,model),modelHash)){const response=await fetch(wheelUrl,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(120000)});if(!response.ok)throw Error('Public Silero release unavailable');const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length!==6118499||digest(bytes)!==wheelHash)throw Error('Pinned Silero wheel integrity mismatch');const wheel=join(tmp,'silero-v6.2.0.whl');writeFileSync(wheel,bytes);const data=execFileSync('unzip',['-p',wheel,'silero_vad/data/'+model],{maxBuffer:4*1024*1024});const notice=execFileSync('unzip',['-p',wheel,'silero_vad-6.2.0.dist-info/licenses/LICENSE']);if(data.length!==1289603||digest(data)!==modelHash||digest(notice)!==licenseHash)throw Error('Silero model or notice integrity mismatch');writeFileSync(join(dst,model),data);}
  console.log('Pinned local VAD runtime and model staged');
 }finally{rmSync(tmp,{recursive:true,force:true});}
}

// Synthetic local speaker self-test, shared existing reproducible eSpeak fixture.
if(!valid(join(root,'web/meeting-runtime-notices/NEMOTRON-OPENMDW-1.1-LICENSE.txt'),'2ab44b68365473c112f5092211a38f231cb23e50de68b75a13369adbd76a74df'))throw Error('Missing exact Nemotron source license');
const speakerFixture=readFileSync(join(root,'native/browser-speech/selftest-en.pcm'));if(speakerFixture.length!==87984||digest(speakerFixture)!=='c523907714d73fc771b3cd5a56f2154d7ee25ba20a781a92825e44e9745a9ae7')throw Error('Pinned speaker selftest fixture mismatch');mkdirSync(dst,{recursive:true});writeFileSync(join(dst,'diar-selftest-en.pcm'),speakerFixture);
