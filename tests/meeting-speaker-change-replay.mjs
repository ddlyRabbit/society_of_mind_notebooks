// Opt-in actual measured native/browser research evidence replay. No audio
// generation or model inference here, no evidence/reference files in git.
import fs from 'node:fs';import assert from 'node:assert/strict';import test from 'node:test';import {createHash} from 'node:crypto';
import {chooseSpeakerChanges,applySpeakerChanges} from '../web/src/meeting-speaker-change.js';
const dir=process.env.SOM_SPEAKER_CHANGE_EVIDENCE;
test('measured exact speaker-change evidence replay',{skip:!dir?'Optional public/synthetic audio evidence not staged':false},async()=>{
const read=n=>JSON.parse(fs.readFileSync(dir+'/'+n,'utf8')),jsonl=n=>fs.readFileSync(dir+'/'+n,'utf8').trim().split('\n').map(JSON.parse),vad=read('actual-vad.json'),plan=read('speaker-split-plan.json'),proof=JSON.parse(fs.readFileSync(dir+'/worker-proof.log','utf8').split('\n').find(s=>s.startsWith('RESULT_JSON ')).slice(12)),raw=fs.readFileSync(dir+'/bilingual-turns.pcm'),samples=Float32Array.from(new Int16Array(raw.buffer,raw.byteOffset,raw.byteLength/2),v=>v/32768);
const hash=x=>createHash('sha256').update(Buffer.from(Int16Array.from(x,v=>v*32768).buffer)).digest('hex');assert.equal(hash(samples),read('manifest.json').sha256);
function convert(x){return {qualityAvailable:true,silence:false,languageCode:x.lang,languageConfidence:x.languagePosterior,meanTokenPosterior:x.meanTokenP,noSpeechProbability:x.weightedNoSpeechProb,repeatedTrigramRatio:x.repeatedTrigramRatio,tokenCount:x.tokenCount,segments:x.segments};}
const whole=convert(jsonl('actual-selected-asr.jsonl')[1].attempts[0]),sides=jsonl('speaker-split-actual-asr.jsonl').slice(1).map(x=>convert(x.attempts[0]));
const selected=chooseSpeakerChanges({probabilities:vad.probabilities,intervals:proof.intervals,sampleCount:samples.length});assert.deepEqual(selected.cuts,plan.cuts.map(x=>Math.round(x*16000)));let i=0;
const out=await applySpeakerChanges({samples,probabilities:vad.probabilities,whole,intervals:proof.intervals,decode:async pcm=>{assert.equal(hash(pcm),plan.parts[i].sha256);return sides[i++];},qualityAvailable:true});
assert.equal(out.accepted,true,JSON.stringify(out));assert.equal(i,3);assert.equal(out.segments.length,5);assert.deepEqual(out.segments.map(x=>x.languageCode),['en','hi','en','en','en']);
console.log(JSON.stringify({accepted:out.accepted,cuts:out.cuts,segmentCount:out.segments.length}));
const natural=dir.replace(/nemotron-bilingual\/?$/,'nemotron-natural-heldout'),np=JSON.parse(fs.readFileSync(natural+'/actual-vad.json')),ni=JSON.parse(fs.readFileSync(natural+'/actual-diar.json')).intervals.map(([a,b,k])=>({startMs:a*1000,endMs:b*1000,slot:Number(k)}));assert.equal(chooseSpeakerChanges({probabilities:np.probabilities,intervals:ni,sampleCount:24*16000}),null);console.log('Natural overlapping heldout: identical whole fallback');

});
