import {test} from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {InkStore,INK_TOOLS,encodeOps,decodeOps,materialize,nibWidth} from '../web/src/ink.js';
import {erasePath,selectLasso,selectionBounds,transformSelection,shapePoints} from '../web/src/ink-tools.js';
const point=(x,y,pressure=.5)=>({x,y,pressure});
const stroke=(id,points,tool='pen')=>({id,points,tool,color:'#112233',width:.002});
test('all new nibs roundtrip binary archive and preserve old pen',async()=>{
 const ops=INK_TOOLS.map((tool,i)=>({doc:'new-nibs',page:'p',id:tool,time:i,kind:'add',stroke:stroke(tool,[point(.1,.2,.2),point(.2,.4,.8)],tool)}));
 assert.deepEqual(await decodeOps(await encodeOps(ops)),ops);assert.deepEqual(materialize(ops).map(s=>s.tool),INK_TOOLS);
 const low=point(0,0,.1),high=point(0,0,.9);
 const range=tool=>nibWidth(stroke('test',[low],tool),high)-nibWidth(stroke('test',[low],tool),low);
 assert.ok(range('fountain')>range('ballpoint'));assert.ok(range('pencil')>0);assert.equal(range('marker'),0);
});
test('partial eraser splits sparse crossing segments and interpolates pressure precisely',()=>{
 const s=stroke('line',[point(.1,.5,.1),point(.9,.5,.9)]);
 const [change]=erasePath([s],[point(.5,.2),point(.5,.8)],10,{width:1000,height:1000});
 assert.equal(change.id,'line');assert.equal(change.fragments.length,2);
 const left=change.fragments[0].points,right=change.fragments[1].points;
 assert.equal(left[0].x,.1);assert.equal(right.at(-1).x,.9);
 assert.ok(left.at(-1).x<.49&&left.at(-1).x>.48);assert.ok(right[0].x>.51&&right[0].x<.52);
 assert.ok(Math.abs(left.at(-1).pressure-left.at(-1).x)<1e-12);
 assert.equal(erasePath([s],[point(.5,.2)],10,{width:1000,height:1000}).length,0);
});
test('partial eraser merges overlapping caps, handles full deletion and lines outside bounds',()=>{
 const s=stroke('line',[point(.1,.5),point(.3,.5),point(.5,.5),point(.7,.5),point(.9,.5)]);
 const [change]=erasePath([s],[point(.3,.5),point(.4,.5),point(.3,.5),point(.6,.5)],10,{width:1000,height:1000});
 assert.equal(change.fragments.length,2);assert.ok(change.fragments[0].points.at(-1).x<.3);assert.ok(change.fragments[1].points[0].x>.6);
 assert.deepEqual(erasePath([s],[point(.1,.5),point(.9,.5)],10,{width:1000,height:1000}),[{id:s.id,fragments:[]}]);
 const dot=stroke('dot',[point(.5,.5)]);assert.deepEqual(erasePath([dot],[point(.5,.5)],5,{width:1000,height:2000}),[{id:dot.id,fragments:[]}]);
 assert.deepEqual(erasePath([dot],[point(.5,.505)],3,{width:1000,height:2000}),[]);
});
test('lasso detects enclosed strokes, edge crossings, and excludes disjoint strokes',()=>{
 const polygon=[point(.3,.3),point(.7,.3),point(.7,.7),point(.3,.7)];
 const strokes=[stroke('cross',[point(.1,.5),point(.9,.5)]),stroke('inside',[point(.4,.5)]),stroke('outside',[point(.1,.1),point(.2,.6)]),stroke('boundary',[point(.4,.3),point(.6,.3)])];
 assert.deepEqual(selectLasso(strokes,polygon),['cross','inside','boundary']);
 assert.deepEqual(selectLasso(strokes,[]),[]);
});
test('selection transform clamps entire group, preserving proportions',()=>{
 const strokes=[stroke('a',[point(.2,.1)]),stroke('b',[point(.6,.5)])];const ids=['a','b'];
 assert.deepEqual(selectionBounds(strokes,ids),{xmin:.2,ymin:.1,xmax:.6,ymax:.5});
 const moved=transformSelection(strokes,ids,{dx:.7,dy:.9}).map(c=>c.fragments[0]);
 assert.equal(moved[1].points[0].x,1);assert.equal(moved[1].points[0].y,1);
 assert.ok(Math.abs(moved[0].points[0].x-.6)<1e-9);assert.ok(Math.abs(moved[0].points[0].y-.6)<1e-9);
 const resized=transformSelection(strokes,ids,{scale:2}).map(c=>c.fragments[0]);assert.ok(Math.abs(resized[1].points[0].x-resized[0].points[0].x-.8)<1e-10);
 assert.ok(resized.every(s=>s.points.every(p=>p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1)));
});
test('shape helper returns normalized deterministic geometry',()=>{
 const a=point(.2,.3),b=point(.7,.8),size={width:600,height:840};
 assert.deepEqual(shapePoints('line',a,b,size),[a,b]);const r=shapePoints('rectangle',a,b,size);assert.deepEqual(r[0],r.at(-1));assert.equal(r.length,5);
 const e=shapePoints('ellipse',a,b,size);assert.equal(e.length,65);assert.ok(Math.abs(e[0].x-e.at(-1).x)<1e-9);assert.ok(e.every(p=>p.x>=.2-1e-9&&p.x<=.7+1e-9&&p.y>=.3-1e-9&&p.y<=.8+1e-9));
 assert.ok(shapePoints('arrow',a,b,size).every(p=>p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1));
});
test('atomic replacement and persistent multi-gesture undo/redo remap fresh operation IDs',async()=>{
 let store=await InkStore.open();const doc='history-'+crypto.randomUUID(),page='p';const original=await store.addStroke(doc,page,stroke('x',[point(.1,.5),point(.9,.5)],'fountain'));
 let current=await store.getPage(doc,page);await store.replaceStrokes(doc,page,erasePath(current,[point(.5,.5)],10,{width:1000,height:1000}));
 current=await store.getPage(doc,page);assert.equal(current.length,2);assert.ok(current.every(s=>s.id!==original.id&&s.tool==='fountain'));
 assert.equal(await store.undo(doc,page),true);current=await store.getPage(doc,page);assert.equal(current.length,1);assert.notEqual(current[0].id,original.id);
 assert.equal(await store.undo(doc,page),true);assert.equal((await store.getPage(doc,page)).length,0);assert.equal(await store.undo(doc,page),false);
 store.close();store=await InkStore.open();assert.equal(await store.redo(doc,page),true);assert.equal((await store.getPage(doc,page)).length,1);assert.equal(await store.redo(doc,page),true);assert.equal((await store.getPage(doc,page)).length,2);
 assert.equal(await store.undo(doc,page),true);assert.equal((await store.getPage(doc,page)).length,1);
 await store.addStroke(doc,page,stroke('y',[point(.1,.2)],'pencil'));assert.equal(await store.redo(doc,page),false);
 const ops=await store.getOperations(doc,page);assert.deepEqual(materialize(await decodeOps(await encodeOps(ops))),await store.getPage(doc,page));store.close();
});
test('stale replacement against deleted stroke cannot recreate it; invalid transaction atomic',async()=>{
 const store=await InkStore.open(),doc='atomic-'+crypto.randomUUID(),page='p';
 const a=await store.addStroke(doc,page,stroke('a',[point(.1,.2)])),b=await store.addStroke(doc,page,stroke('b',[point(.3,.4)]));
 const bad={...b,points:[point(NaN,.4)]};const before=await store.getOperations(doc,page);
 await assert.rejects(()=>store.replaceStrokes(doc,page,[{id:a.id,fragments:[]},{id:b.id,fragments:[bad]}]),/Invalid stroke point/);
 assert.deepEqual(await store.getOperations(doc,page),before);
 await store.erase(doc,page,[a.id]);assert.deepEqual(await store.replaceStrokes(doc,page,[{id:a.id,fragments:[a]}]),[]);
 assert.equal((await store.getPage(doc,page)).length,1);store.close();
});
