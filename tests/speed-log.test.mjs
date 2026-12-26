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
 assert.equal(chipOf('native-metal-selected'),'gpu');assert.equal(chipOf('native-silence-check'),'');
});
