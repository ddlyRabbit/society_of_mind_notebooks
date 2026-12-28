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

test('tilted Pencil survives sync and partial erasure, with immutable angles',async()=>{
 const {erasePath}=await import('../web/src/ink-tools.js');
 const {nibWidth,renderInk}=await import('../web/src/ink.js');
 const op=add('shade'),s=op.stroke;
 s.tool='pencil';
 s.points=[{x:.1,y:.3,pressure:.5,tilt:0},{x:.9,y:.3,pressure:.5,tilt:100}];
 assert.deepEqual(await decodeOps(await encodeOps([op])),[op]);
 assert.ok(nibWidth(s,s.points[1])>4*nibWidth(s,s.points[0]));
 assert.ok(nibWidth(s,{...s.points[1],pressure:.1})<nibWidth(s,s.points[1]));
 const other=structuredClone(op);other.stroke.points[0].tilt=20;
 assert.throws(()=>materialize([op,other]),/Conflicting/);
 other.stroke.points[0].tilt=101;
 await assert.rejects(encodeOps([other]),/tilt/);
 delete other.stroke.points[0].tilt;
 await assert.rejects(encodeOps([other]),/tilt/);
 const [cut]=erasePath([s],[{x:.5,y:.3}],10,{width:1000,height:1000});
 assert.equal(cut.fragments.length,2);
 const left=cut.fragments[0].points.at(-1),right=cut.fragments[1].points[0];
 assert.ok(left.tilt>0&&left.tilt<50&&right.tilt>50&&right.tilt<100);
 let fills=[];
 const ctx={save(){},restore(){},beginPath(){},moveTo(){},lineTo(){},closePath(){},fill(){fills.push(this.globalAlpha);}};
 renderInk(ctx,[s],1000,1000);
 assert.deepEqual(fills,[.32,.32,.32]);
});

test('shaded Pencil exports both as editable ink and a flattened PDF',async()=>{
 const {createPdfExport}=await import('../web/src/pdf-export-core.js');
 const {PDFDocument}=await import('../web/vendor/pdf-lib.mjs');
 const s={...add('lead').stroke,tool:'pencil',points:[{x:.1,y:.3,pressure:.1,tilt:0},{x:.9,y:.3,pressure:1,tilt:95}]};
 for(const mode of ['flattened','editable']){
  const pdf=await createPdfExport({type:'notebook',pageSpecs:[{width:600,height:800}],mode});
  await pdf.addPage({index:0,strokes:[s]});
  const out=await PDFDocument.load(await pdf.finish());
  assert.equal(out.getPage(0).node.Annots()?.size()??0,mode==='editable'?1:0);
 }
});

test('a copy without tilt from an earlier version is the same stroke, and the shading wins',async()=>{
 const op=add('lean');op.stroke.tool='pencil';op.stroke.points=[{x:.1,y:.3,pressure:.5,tilt:10},{x:.9,y:.3,pressure:.5,tilt:90}];
 const flat=structuredClone(op);for(const p of flat.stroke.points)delete p.tilt;
 for(const ops of [[flat,op],[op,flat]])assert.deepEqual(materialize(ops),[op.stroke]);
 const other=structuredClone(flat);other.stroke.points[0].x=.2;assert.throws(()=>materialize([op,other]),/Conflicting/);
 await import('fake-indexeddb/auto');const {InkStore}=await import('../web/src/ink.js'),store=await InkStore.open();await store.mergeRemote(op.doc,op.page,[flat]);await store.mergeRemote(op.doc,op.page,[op]);await store.mergeRemote(op.doc,op.page,[flat]);assert.deepEqual((await store.getPage(op.doc,op.page))[0].points.map(p=>p.tilt),[10,90]);store.close();
});

test('a pen leaning either way gives the same tilt, a writing hand stays upright, and no angle means upright',async()=>{
 const {penLean,pencilPoint}=await import('../web/src/ink.js'),d=Math.PI/180;
 assert.equal(penLean({}),0);assert.equal(penLean({tiltX:0,tiltY:0,altitudeAngle:Math.PI/2}),0);assert.equal(penLean({tiltX:35}),30);assert.equal(penLean({tiltX:62}),95);assert.equal(penLean({tiltY:-62}),95);assert.equal(penLean({altitudeAngle:28*d}),95);assert.equal(penLean({tiltX:90,tiltY:90}),100);
 assert.deepEqual(pencilPoint({pointerType:'touch',pressure:1,tiltX:60}),{pressure:.5,tilt:0});assert.deepEqual(pencilPoint({pointerType:'pen',pressure:.4,tiltX:35}),{pressure:.4,tilt:30});
});
