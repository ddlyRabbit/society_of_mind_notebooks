// Build-time exact official MIT packages. Keep model weights out of app builds.
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,rmSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';import {tmpdir} from 'node:os';import {join} from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
const root=fileURLToPath(new URL('../',import.meta.url)),dst=join(root,'web/vendor/meeting-qwen');
const hash=(b,algo='sha256',fmt='hex')=>createHash(algo).update(b).digest(fmt);
const packages=[
 {name:'@wllama/wllama',file:'wllama-wllama-4.1.0.tgz',integrity:'xth8DsL5/pxqZXf48TiY7Y+kRz/mmpxe8DMwuxeid8Mbzj5NoymuLVk4NpAlHxg2R8eD3bcFJv/IIVqGlF8HxQ==',files:[
 ['package/esm/index.js','index.js','39fe66c525981b00933f01f2d974cca051fd408cac27cf00720f8daf0421ac39'],
 ['package/esm/wasm/wllama.wasm','wllama.wasm','4479bbad00e1d88b434c846313ceac3e47b4fb96107e691546e78ea3d99f62f5']]},
 {name:'@wllama/wllama-compat',file:'wllama-wllama-compat-4.1.0.tgz',integrity:'GeFY0QcMf96UJowP1vXGGT5Les1ImEKfZLTvu8lqB5BXjckXxW1F4DmuG4iV7tERR+UZ257cHqCjnt13wvGIAw==',files:[
 ['package/wasm/wllama.wasm','wllama-compat.wasm','2e2607e958db4acb1938fdda61bced292eefbde8d79bb6e3293db2392be8cd3d']]}
];
const notices={'WLLAMA-NOTICE.txt':'da8ea7485c4a3032e54b3df208e66afcf3fbfe2d61187cd1e012d58ace70f1ab','WLLAMA-LLAMA-CPP-LICENSE.txt':'94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d','QWEN35-MODEL-LICENSE.txt':'bbedc3fda3305820b977265f01b8619d87570a6739de3a5582c3464840f1e57a'};
for(const [name,digest] of Object.entries(notices)){const path=join(root,'web/meeting-runtime-notices',name);if(!existsSync(path)||hash(readFileSync(path))!==digest)throw Error('Required local-Qwen notice missing or changed: '+name);}
if(packages.flatMap(p=>p.files).every(([,name,digest])=>existsSync(join(dst,name))&&hash(readFileSync(join(dst,name)))===digest)){console.log('Verified Qwen local runtime and notices');process.exit(0);}
const tmp=mkdtempSync(join(tmpdir(),'som-qwen-runtime-'));
try{mkdirSync(dst,{recursive:true});for(const p of packages){
 const out=execFileSync(process.platform==='win32'?'npm.cmd':'npm',['pack',p.name+'@4.1.0','--ignore-scripts','--silent','--pack-destination',tmp],{encoding:'utf8',cwd:root,timeout:180000});
 const name=out.trim().split(/\r?\n/).at(-1);if(name!==p.file)throw Error('Unexpected pinned local Qwen runtime package name');
 const tarball=join(tmp,name);if(hash(readFileSync(tarball),'sha512','base64')!==p.integrity)throw Error('Pinned local Qwen runtime package integrity mismatch');
 for(const [path,dest,digest] of p.files){const b=execFileSync('tar',['-xOf',tarball,path],{maxBuffer:32*1024*1024});if(hash(b)!==digest)throw Error('Unexpected local Qwen runtime bytes: '+dest);writeFileSync(join(dst,dest),b);}
}console.log('Verified local Qwen runtime staged (no model weights)');}finally{rmSync(tmp,{recursive:true,force:true});}
