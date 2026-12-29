import test from 'node:test';import assert from 'node:assert/strict';
import {logWork,speedLines,noteSpeechChip,chipOf} from '../web/src/speed-log.js';
const shelf=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};};
test('says which chip did each job and how long it took',()=>{
 const s=shelf();assert.deepEqual(speedLines(s),[]);
 logWork('transcript',{ms:6200,backend:'native-gpu',amount:48},s);logWork('summary',{ms:366000,backend:'native-cpu'},s);logWork('handwriting',{ms:900,backend:'phone-gpu',amount:1},s);logWork('other',{ms:5,backend:'x'},s);
 assert.deepEqual(speedLines(s),['Last transcript: 48 seconds of sound in 6 seconds, on the graphics chip.','Last summary: 6 minutes, on the processor.','Last handwriting: 1 piece in 1 second, on the graphics chip.']);
 noteSpeechChip({chip:'gpu',chipName:'A card',cpuMs:9000,gpuMs:500});assert.match(speedLines(s).at(-1),/graphics chip \(A card\): 18 times as fast/);
 noteSpeechChip({chip:'cpu',cpuMs:900,gpuMs:1500});assert.match(speedLines(s).at(-1),/uses the processor/);
 noteSpeechChip({chip:'cpu',cpuMs:900,gpuMs:0,chipWhy:'ended'});assert.match(speedLines(s).at(-1),/driver stopped/);
 const mac={chip:'gpu',chipName:'Apple M1',cpuMs:9000,gpuMs:2000};noteSpeechChip({...mac,neural:'waiting'});assert.deepEqual(speedLines(s).slice(-3),['Transcription uses the graphics chip (Apple M1): 4.5 times as fast as the processor when it was tried here.','The same 8 seconds of sound: processor 9.0 s, graphics chip 2.0 s.','The Neural Engine is tried when the Mac has nothing else to do.']);
 noteSpeechChip({...mac,neural:'used',neuralMs:1000,otherMs:1900,neuralFirstMs:200000});assert.deepEqual(speedLines(s).slice(-2),['The same 8 seconds of sound: processor 9.0 s, graphics chip 2.0 s, with the Neural Engine 1.0 s.','Transcription uses the Neural Engine and the graphics chip: 1.0 s where the graphics chip alone took 1.9 s. Getting it ready took 3 minutes, once.']);
 noteSpeechChip({...mac,neural:'slower',neuralMs:2500,otherMs:1900});assert.match(speedLines(s).at(-1),/tried and is not used: 2\.5 s where 1\.9 s/);
 noteSpeechChip({chip:'gpu',chipName:'A card',cpuMs:9000,gpuMs:500});assert.match(speedLines(s).at(-1),/graphics chip \(A card\): 18/);
 globalThis.Capacitor={getPlatform:()=>'windows'};noteSpeechChip({chip:'cpu',cpuMs:9000,gpuMs:0,neural:'used',neuralMs:900,otherMs:9000,neuralFirstMs:120000});assert.deepEqual(speedLines(s).slice(-2),['The same 8 seconds of sound: processor 9.0 s, with the NPU 0.9 s.','Transcription uses the NPU and the processor: 0.9 s where the processor alone took 9.0 s. Getting it ready took 2 minutes, once.']);noteSpeechChip({chip:'cpu',cpuMs:9000,gpuMs:0,neural:'quicker',neuralMs:3000,otherMs:9000});assert.deepEqual(speedLines(s).slice(-2),['The same 8 seconds of sound: processor 9.0 s.','Transcription uses a quicker program for this processor: 3.0 s where 9.0 s was possible without it.']);delete globalThis.Capacitor;
 assert.equal(chipOf('native-metal-selected'),'gpu');assert.equal(chipOf('native-silence-check'),'');
});
