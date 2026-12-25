import fs from 'node:fs';import path from 'node:path';import{createHash}from'node:crypto';
import {diarFeatures} from '../web/src/meeting-diarization-engine.js';import{decodePCM16}from'../web/src/meeting-ggml-selftest.js';
const out=process.argv[2];if(!out)throw Error('Explicit output directory required');
const md=x=>createHash('sha256').update(x).digest('hex');
const pcm=fs.readFileSync(new URL('../native/browser-speech/selftest-en.pcm',import.meta.url));
if(pcm.length!==87984||md(pcm)!=='c523907714d73fc771b3cd5a56f2154d7ee25ba20a781a92825e44e9745a9ae7')throw Error('Independent synthetic speech integrity failed');
for(const [name,x,expected] of [['quiet',new Float32Array(16000),'0d862eeab187d458a4ec43c3964c0a30780b948f465aed05d4b7fa2131652d97'],['speech',decodePCM16(new Uint8Array(pcm)),'616cf22f14e9c55813bcfb4a70656716d62b84cd7dee0990de328b1e49224d0b']]){
 const valid=Math.floor(x.length/160),frames=valid+1,features=diarFeatures({sample:i=>i<0||i>=x.length?undefined:x[i],startFrame:0,frames,validFrames:valid});const b=Buffer.alloc(features.length*4);for(let i=0;i<features.length;i++)b.writeFloatLE(features[i],i*4);
 if(md(b)!==expected)throw Error('Exact shared native speaker selftest feature integrity failed');fs.writeFileSync(path.join(out,'diar-'+name+'-selftest.f32'),b);
}
