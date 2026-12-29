import test from 'node:test';
import assert from 'node:assert/strict';
import {installPencilAdapter} from '../web/src/native-pencil-adapter.js';
import {pencilPoint} from '../web/src/ink.js';
test('an Apple Pencil keeps its lean, and its next points are only looked at',()=>{
 let receive;const got=[],canvas={getBoundingClientRect:()=>({left:0,top:0,width:100,height:200})},note=k=>e=>{got.push([k,e]);};
 installPencilAdapter(canvas,{key:()=>'a',active:()=>true,begin:note('begin'),move:note('move'),finish:note('finish'),host:{register:(c,f)=>{receive=f;return ()=>{};},isCaptureEnabled:()=>true}});
 const s=(x,time,altitude=.5)=>({x,y:.5,pressure:.4,time,altitude,azimuth:1}),base={regionId:'r',epoch:1,pointerId:-1001};
 receive({...base,phase:'begin',samples:[s(.1,1)]});receive({...base,phase:'move',samples:[s(.2,2),s(.3,3)],predicted:[s(.4,4),s(9,5)]});receive({...base,phase:'end',samples:[s(.31,6)]});
 assert.deepEqual(got.map(g=>g[0]),['begin','move','finish']);const move=got[1][1];
 assert.deepEqual(move.getCoalescedEvents().map(e=>Math.round(e.clientX)),[20,30]);assert.deepEqual(move.getPredictedEvents().map(e=>Math.round(e.clientX)),[40]);
 assert.ok(pencilPoint(move).tilt>60);assert.ok(pencilPoint({...move,altitudeAngle:1.5}).tilt<10);
});
