import test from 'node:test';import assert from 'node:assert/strict';import {splitSpeechUtterances,mergeUtteranceSegments,chooseWhisperLanguage} from '../web/src/meeting-language.js';
test('silence boundaries preserve canonical offsets for language-switched utterances',()=>{
 const samples=new Float32Array(16000*6);for(let i=0;i<16000*2;i++)samples[i]=.12*Math.sin(i*.2);for(let i=16000*3;i<16000*5;i++)samples[i]=.10*Math.sin(i*.27);
 const utterances=splitSpeechUtterances(samples);assert.equal(utterances.length,2);assert.equal(utterances[0].offsetSamples,0);assert.ok(utterances[1].offsetSamples>=16000*2.8&&utterances[1].offsetSamples<16000*3);
 const a=mergeUtteranceSegments([],[{start:.1,end:1.9,text:'Hello world'}],0,2.12);const b=mergeUtteranceSegments(a,[{start:.2,end:1.9,text:'नमस्ते दुनिया'}],utterances[1].offsetSamples/16000,2.3);assert.equal(b.length,2);assert.ok(b[1].start>3);assert.equal(b[1].text,'नमस्ते दुनिया');
});
test('forced boundary keeps overlap and marks unresolved distinct overlapping text',()=>{
 const s=new Float32Array(16000*26).fill(.1),clips=splitSpeechUtterances(s);assert.ok(clips.length>=3);assert.ok(clips.every(c=>c.samples.length<=16000*12));assert.ok(clips[1].offsetSamples<clips[0].samples.length);
 let x=mergeUtteranceSegments([],[{start:10,end:11,text:'repeated'}]);x=mergeUtteranceSegments(x,[{start:0,end:1,text:'repeated'}],10.5,2);assert.equal(x.length,1);
 x=mergeUtteranceSegments(x,[{start:0,end:.9,text:'別の発言'}],10.5,2);assert.equal(x.length,2);assert.ok(x.every(v=>v.overlapUncertain));
 x=mergeUtteranceSegments(x,[{start:0,end:1,text:'repeated'}],14,2);assert.equal(x.length,3);
});
test('very quiet clips never silently disappear',()=>{const s=new Float32Array(16000);assert.equal(splitSpeechUtterances(s).length,1);assert.equal(splitSpeechUtterances(s)[0].samples.length,s.length)});

test('explicit Whisper decoder token scoring never defaults to English',()=>{const scores=new Float32Array([-1,1,5,2]);const detect=chooseWhisperLanguage(scores,{'<|en|>':1,'<|hi|>':2,'<|es|>':3});assert.equal(detect.code,'hi');assert.ok(detect.confidence>.9);assert.equal(detect.uncertain,false);assert.throws(()=>chooseWhisperLanguage(scores,{'<|unsupported|>':8}),/no supported language/);const weak=chooseWhisperLanguage(new Float32Array([1,1,1]),{'<|en|>':0,'<|hi|>':1,'<|es|>':2});assert.equal(weak.uncertain,true)});
