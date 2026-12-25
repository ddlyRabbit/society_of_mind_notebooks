// Opt-in policy replay against independently executed exact TheWhisper native
// posterior/quality outputs and exact Silero frame probabilities. This does
// not claim a fresh model inference; verify callback PCM matches the original
// recorded analysis window byte-for-byte, then replay only measured metadata.
import {readFileSync} from 'node:fs';import {join,basename} from 'node:path';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';import {applySustainedSwitch} from '../web/src/meeting-sustained-switch.js';
import test from 'node:test';
const dir=process.env.SOM_SWITCH_EVIDENCE;
test('measured sustained-switch exact PCM evidence replay',{skip:!dir?'Optional public/synthetic evidence not staged':false},async()=>{
const jsonl=name=>readFileSync(join(dir,name),'utf8').trim().split('\n').map(x=>JSON.parse(x));const plans=JSON.parse(readFileSync(join(dir,'plan.json'),'utf8')).fixtures;
const frames=jsonl('detect.jsonl'),probes=jsonl('probes.jsonl'),whole=jsonl('canonical-baseline.jsonl').filter(x=>x.path),sides=jsonl('canonical-side-qualified.jsonl').filter(x=>x.path);const digest=b=>createHash('sha256').update(b).digest('hex');
function clip(path){const b=readFileSync(join(dir,basename(path))),v=new Int16Array(b.buffer,b.byteOffset,b.byteLength/2);return Float32Array.from(v,x=>x/32768);}
function hash(samples){const x=Int16Array.from(samples,v=>v*32768);return digest(Buffer.from(x.buffer));}
function row(value){const a=value.attempts[value.chosen];return {segments:a.segments,languageCode:a.lang,languageConfidence:a.languagePosterior,meanTokenPosterior:a.meanTokenP,noSpeechProbability:a.weightedNoSpeechProb};}
const out=[];
for(let i=0;i<plans.length;i++){const p=plans[i],samples=clip(p.path),f=frames[i],w=whole.find(x=>basename(x.path)===basename(p.path));assert.ok(w);const knownProbes=new Map(probes.filter(x=>basename(x.path).startsWith(p.name+'-')).map(x=>[hash(clip(x.path)),x]));const knownSides=new Map(sides.filter(x=>basename(x.path).startsWith(p.name+'-')).map(x=>[hash(clip(x.path)),x]));let missing=0,probeCount=0,decodeCount=0;
 const r=await applySustainedSwitch({samples,probabilities:f.probabilities,whole:row(w),qualityAvailable:true,probe:s=>{probeCount++;const x=knownProbes.get(hash(s));if(!x){missing++;throw Error('Probe differs from independently measured PCM');}return {languageCode:x.lang,languageConfidence:x.posterior};},decode:s=>{decodeCount++;const x=knownSides.get(hash(s));if(!x){missing++;throw Error('Side differs from independently measured PCM');}return row(x);}});
 out.push({case:p.name,accepted:r.accepted,reason:r.reason,probeCount,decodeCount,exactMeasuredPCM:missing===0,...(r.diagnostics?{coverage:r.diagnostics.mergedCoverage}:{})});assert.equal(missing,0,p.name);assert.equal(r.accepted,p.name==='en-hi',p.name);
}
console.log(JSON.stringify(out,null,2));console.log('PASS replay of measured exact PCM, posterior and quality; no synthetic confidence or reference-language hints');

});
