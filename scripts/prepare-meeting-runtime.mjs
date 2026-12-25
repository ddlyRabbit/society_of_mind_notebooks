// Build-time only. Pinned official Apache-2.0 npm package, no executable CDN
// imports at app runtime, no user audio or credentials involved. Model weights
// are NOT bundled; users opt in to downloading independently verified packs.
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,rmSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const root=fileURLToPath(new URL('../',import.meta.url)),dst=join(root,'web/vendor/meeting-asr');
const version='3.7.2',integrity='6SOxo6XziupnQ5Vs5vbbs74CNB6ViHLHGQJjY6zj88JeiDtJ2d/ADKxaay688Sf2KcjtdF3dyBL11C5pJS2NxQ==';
const fileHashes={
 'transformers.min.js':'489ae9fa3deae4eed28f83b9f94a32342c63cffdabd56ad990f76d28c858a1c2',
 'ort-wasm-simd-threaded.jsep.mjs':'08fb86ec433c78bfb032c5d84a68b8e8e5a8d81268fa39e24314179a5767a5b9',
 'ort-wasm-simd-threaded.jsep.wasm':'c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39'
};
const digest=(b,algo='sha256',fmt='hex')=>createHash(algo).update(b).digest(fmt);
const notices={
 'JINJA-LICENSE.txt':'d6e7b19451c1b3d1d66353bb4b1274138953b3bfd9ae60c56e77b1f548796982',
 'ONNX-RUNTIME-LICENSE.txt':'2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c',
 'ONNX-RUNTIME-THIRD-PARTY-NOTICES.txt':'e9e90971a8e75a9a8ac0c6412e29c1202d079998389915aa485f46c816c3b4cc',
 'OPENAI-WHISPER-LICENSE.txt':'b5d65a59060e68c4ff940e1eddfa6f94b2d68fdf58ed7f4dd57721c997e35e9d',
 'TRANSFORMERS-LICENSE.txt':'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
};
for(const [name,hash] of Object.entries(notices)){const p=join(root,'web/meeting-runtime-notices',name);if(!existsSync(p)||digest(readFileSync(p))!==hash)throw Error('Missing or altered speech runtime notice: '+name);}
if(Object.entries(fileHashes).every(([name,hash])=>existsSync(join(dst,name))&&digest(readFileSync(join(dst,name)))===hash)){
 writeFileSync(join(dst,'TRANSFORMERS-LICENSE.txt'),readFileSync(join(root,'web/meeting-runtime-notices/TRANSFORMERS-LICENSE.txt')));console.log('Meeting local speech runtime and required notices verified');process.exit(0);
}
const tmp=mkdtempSync(join(tmpdir(),'som-meeting-runtime-'));
try{
 const out=execFileSync(process.platform==='win32'?'npm.cmd':'npm',['pack','@huggingface/transformers@'+version,'--ignore-scripts','--silent','--pack-destination',tmp],{encoding:'utf8',cwd:root,timeout:180000});
 const filename=out.trim().split(/\r?\n/).at(-1);
 if(filename!=='huggingface-transformers-'+version+'.tgz')throw Error('Unexpected pinned speech package filename');
 const tarball=join(tmp,filename);if(digest(readFileSync(tarball),'sha512','base64')!==integrity)throw Error('Pinned speech package integrity mismatch');
 mkdirSync(dst,{recursive:true});
 for(const [name,hash] of Object.entries(fileHashes)){const bytes=execFileSync('tar',['-xOf',tarball,'package/dist/'+name],{maxBuffer:32*1024*1024});if(digest(bytes)!==hash)throw Error('Unexpected runtime bytes: '+name);writeFileSync(join(dst,name),bytes);}
 const license=execFileSync('tar',['-xOf',tarball,'package/LICENSE']);if(digest(license)!=='cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30')throw Error('Runtime license differs from pinned source');writeFileSync(join(dst,'TRANSFORMERS-LICENSE.txt'),license);
 console.log('Verified local speech runtime staged (no model weights)');
}finally{rmSync(tmp,{recursive:true,force:true});}
