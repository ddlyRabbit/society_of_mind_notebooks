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
 const {nibWidth}=await import('../web/src/ink.js');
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
});

test('a pencil line has no steps in its shade, light paper grain, and looks the same however it was sampled',async()=>{
 const {PencilLine,paperTooth}=await import('../web/src/graphite.js');
 const draw=(points,width=.0032,page=[1600,1600])=>{const line=new PencilLine({width,color:'#000000'},...page);line.add(points);const [x0,y0,x1,y1]=line.box,a=new Uint8Array((x1-x0)*(y1-y0));line.opacity(line.box,(i,v)=>{a[i]=v;});return {at:(x,y)=>x<x0||y<y0||x>=x1||y>=y1?0:a[(y-y0)*(x1-x0)+x-x0],line};},flat=(pressure,tilt,n=200)=>Array.from({length:n},(_,i)=>({x:.1+.8*i/(n-1),y:.5,pressure,tilt}));
 // Across the line, averaged along it, so that the grain does not count.
 const across=d=>Array.from({length:80},(_,i)=>{let sum=0;for(let x=400;x<1200;x++)sum+=d.at(x,760+i);return sum/800;});
 for(const [pressure,tilt] of [[.2,95],[.5,95],[.9,95],[.5,60]]){
  const line=draw(flat(pressure,tilt)),shade=across(line),most=Math.max(...shade),at=shade.indexOf(most),steps=shade.slice(1).map((v,i)=>Math.abs(v-shade[i]));
  assert.ok(most>60&&Math.max(...steps)<most*.3,'no step: '+steps.map(Math.round));assert.ok(new Set(shade.filter(v=>v>1).map(Math.round)).size>=8,'many shades, not three');for(let i=at+1;i<80;i++)assert.ok(shade[i]<=shade[i-1]+2,'darkest in the middle');
  const row=Array.from({length:800},(_,x)=>line.at(400+x,800)),mean=row.reduce((a,b)=>a+b)/800,spread=Math.sqrt(row.reduce((a,b)=>a+(b-mean)**2,0)/800);assert.ok(spread>4&&spread<mean*.3,'some grain, not blotches: '+spread+' of '+mean);
 }
 const light=across(draw(flat(.2,10))),hard=across(draw(flat(.9,10)));assert.ok(Math.max(...hard)>1.4*Math.max(...light)&&hard.filter(v=>v>10).length>light.filter(v=>v>10).length,'press harder: darker and wider');
 // Slow or fast, drawn at once or bit by bit: the same line.
 const few=across(draw(flat(.6,80,20))),many=across(draw(flat(.6,80,5000)));assert.ok(few.every((v,i)=>Math.abs(v-many[i])<4));
 const points=flat(.7,70,120),whole=draw(points).line,bits=new PencilLine({width:.0032,color:'#000000'},1600,1600),growing=[];for(const p of points){growing.push(p);bits.add(growing,40);}const seen=l=>{const out=[];l.opacity(whole.box,(i,v)=>{out[i]=v;});return out;};assert.deepEqual(seen(bits),seen(whole));
 // The grain lies on the page: a second line over the first meets the same paper.
 const tooth=paperTooth();assert.equal(tooth.length,65536);assert.deepEqual([0,64,128,255].map(v=>tooth.filter(x=>x===v).length),[256,256,256,256]);
});

test('shaded Pencil exports both as editable ink and a flattened PDF',async()=>{
 const {createPdfExport}=await import('../web/src/pdf-export-core.js');
 const {PDFDocument,PDFName}=await import('../web/vendor/pdf-lib.mjs');
 const s={...add('lead').stroke,tool:'pencil',points:[{x:.1,y:.3,pressure:.1,tilt:0},{x:.9,y:.3,pressure:1,tilt:95}]};
 for(const mode of ['flattened','editable']){
  const pdf=await createPdfExport({type:'notebook',pageSpecs:[{width:600,height:800}],mode});
  await pdf.addPage({index:0,strokes:[s]});
  const out=await PDFDocument.load(await pdf.finish());
  assert.equal(out.getPage(0).node.Annots()?.size()??0,mode==='editable'?1:0);
  // The line is a small picture with its own softness, and nothing of it is a page-sized one.
  const pictures=out.context.enumerateIndirectObjects().map(([,o])=>o.dict).filter(d=>d?.get(PDFName.of('Subtype'))?.toString()==='/Image');assert.equal(pictures.length,2);const [mask,line]=pictures.sort((a,b)=>Number(b.has(PDFName.of('SMask')))-Number(a.has(PDFName.of('SMask')))).reverse(),of=k=>line.get(PDFName.of(k)).asNumber();
  assert.ok(line.has(PDFName.of('SMask'))&&mask.get(PDFName.of('ColorSpace')).toString()==='/DeviceGray');assert.ok(of('Width')>1300&&of('Width')<1500&&of('Height')<60,of('Width')+' × '+of('Height'));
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
