import {test} from 'node:test';
import assert from 'node:assert/strict';
import {materialize,encodeOps,decodeOps,sha256} from '../web/src/ink.js';
const point={x:0.12345678912345678,y:0.5678945612345678,pressure:0.37192345675};
const add=(id,time=1)=>({id,doc:'doc',page:0,time,kind:'add',stroke:{id,tool:'pen',color:'#123456',width:0.003125,points:[point]}});
const erase=(id,targets,time=2)=>({id,doc:'doc',page:0,time,kind:'erase',targets});
test('erase wins regardless of order and retries do not duplicate',()=>{
 const a=add('a'),b=add('b'),e=erase('e',['a']);
 assert.deepEqual(materialize([e,b,a,a,e]),[b.stroke]);
 assert.deepEqual(materialize([a,e,b]),[b.stroke]);
});
test('deterministic order; conflicting immutable ID rejected',()=>{
 assert.deepEqual(materialize([add('b'),add('a')]).map(s=>s.id),['a','b']);
 assert.throws(()=>materialize([add('a'),add('a',2)]),/Conflicting/);
});
test('lossless float64 binary roundtrip, optional compression',async()=>{
 const a=add('a');a.stroke.points=Array.from({length:300},(_,i)=>({x:i/301,y:point.y,pressure:point.pressure}));
 const ops=[a,erase('e',['a']),add('b')];
 const raw=await encodeOps(ops,{compress:false}),compressed=await encodeOps(ops);
 assert.ok(compressed.length<raw.length/2);assert.deepEqual(await decodeOps(raw),ops);assert.deepEqual(await decodeOps(compressed),ops);
 assert.deepEqual(await encodeOps(ops),compressed);
});
test('reject malformed, oversized and truncated archives',async()=>{
 const raw=await encodeOps([add('a')],{compress:false});await assert.rejects(()=>decodeOps(raw.slice(0,-1)),/Truncated/);const wrong=raw.slice();wrong[0]=0;await assert.rejects(()=>decodeOps(wrong),/invalid/);
 const invalid=add('a');invalid.stroke.points[0]={...point,x:NaN};await assert.rejects(()=>encodeOps([invalid]),/Invalid stroke point/);
});
test('SHA256 identifies exact bytes',async()=>{
 assert.equal(await sha256(new TextEncoder().encode('abc')),'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
test('gzip interoperates with older iOS/Android WebViews without CompressionStream',async()=>{
 const a=add('old-ios');a.stroke.points=Array.from({length:300},()=>point);const ops=[a];const standard=await encodeOps(ops);
 const c=globalThis.CompressionStream,d=globalThis.DecompressionStream;
 try{globalThis.CompressionStream=undefined;globalThis.DecompressionStream=undefined;assert.deepEqual(await decodeOps(standard),ops);const fallback=await encodeOps(ops);assert.equal(fallback[5],1);globalThis.DecompressionStream=d;assert.deepEqual(await decodeOps(fallback),ops);}finally{globalThis.CompressionStream=c;globalThis.DecompressionStream=d;}
});
test('old WebView gzip decoder rejects damaged integrity trailer',async()=>{
 const a=add('gz');a.stroke.points=Array.from({length:300},()=>point);const compressed=await encodeOps([a]);const previous=globalThis.DecompressionStream;
 try{globalThis.DecompressionStream=undefined;await assert.rejects(()=>decodeOps(compressed.slice(0,-1)));const bad=compressed.slice();bad[bad.length-5]^=1;await assert.rejects(()=>decodeOps(bad));}finally{globalThis.DecompressionStream=previous;}
});
