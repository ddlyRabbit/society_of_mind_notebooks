import test from 'node:test';import assert from 'node:assert/strict';
import {planSpace,planNext,planClose,openPlan,closePlan,emptyAround,lineAt} from '../web/src/page-space.js';import {StrokeSizes,sizeFactor} from '../web/src/stroke-size.js';import {rowShare} from '../web/src/paper.js';import {caretScroll} from '../web/src/keep-caret.js';import {pastedPoints} from '../web/src/meeting-editor.js';
const row=1/68,at=(top,bottom)=>({top,bottom});
test('space moves what is below and sends on only what no longer fits, on the same rows',()=>{
 const items=[at(.2,.25),at(.5,.55),at(.54,.7),at(.9,.95)],p=planSpace(items,10*row,row);
 assert.deepEqual(p.stay,items.slice(0,3));assert.deepEqual(p.over,[items[3]]);
 const rows=(p.shift-10*row+1)/row;assert.ok(Math.abs(rows-Math.round(rows))<1e-6,'whole rows');assert.ok(.9+p.shift>=.012&&p.bottom<.2);
 assert.deepEqual(planSpace(items,2*row,row).over,[]);
 // Things that overlap are never parted.
 assert.deepEqual(planSpace(items,.42,row).over,items.slice(1));
 // Even a full page fits on the next one.
 const full=planSpace([at(0,1)],row,row);assert.ok(full.shift>=0-1e-9&&full.bottom<=1+1e-9);
});
test('the next page makes way, and a page goes between when it cannot',()=>{
 assert.equal(planNext([],.3,row),0);assert.equal(planNext([at(.4,.5)],.3,row),0);
 const d=planNext([at(.1,.5)],.3,row);assert.ok(.1+d>=.3&&Math.abs(d/row-Math.round(d/row))<1e-6);assert.equal(planNext([at(.1,.95)],.3,row),null);
});
test('a row is a share of the page as drawn',()=>{assert.equal(rowShare({}),1/68);assert.equal(rowShare({paper:{width:612,height:792,spacing:12}}),1/66);});
test('the cursor is brought above the keyboard and otherwise left alone',()=>{assert.equal(caretScroll(at(500,520),50,400),120);assert.equal(caretScroll(at(20,40),50,400),-30);assert.equal(caretScroll(at(100,120),50,400),0);});
test('pasted lines become points without their marks',()=>assert.deepEqual(pastedPoints('- One\n\n2. Two\r\n• [ ] Three\n*bold* stays'),['One','Two','Three','*bold* stays']));
const thing=(top,bottom,at=(top+bottom)/2)=>({top,bottom,at}),sheet=(...things)=>({things,size:[595,842],held:false});
test('closing takes up only what is empty, over the edge of a page too, and cuts nothing in two',()=>{
 const up=planClose([at(.1,.2),at(.5,.6)],5*row,row);assert.deepEqual(up.over,[]);assert.equal(up.stay.length,2);assert.ok(Math.abs(up.shift-5*row)<1e-9);
 // At most to the head of its page, on whole rows.
 const head=planClose([at(.05,.1)],10*row,row);assert.ok(Math.abs(head.shift/row-Math.round(head.shift/row))<1e-9&&.05-head.shift>=-1e-9);
 // The page before has room from .7 on: the first things go there, the rest follows on its own page.
 const over=planClose([at(.02,.06),at(.3,.4)],.2,row,.7);assert.equal(over.over.length,1);assert.ok(Math.abs(over.back-.8)<1e-9);assert.equal(over.stay.length,1);
 // What would be cut by the edge stays whole on its page.
 assert.deepEqual(planClose([at(.1,.4)],.2,row,.5).over,[]);
});
test('the whole gesture: how far it closes, what moves where, and which page goes',()=>{
 const pages=[sheet(thing(.1,.2),thing(.5,.55)),sheet()];
 assert.equal(lineAt(pages[0].things,.12),.1);assert.equal(lineAt(pages[0].things,.19),.2);assert.equal(lineAt(pages[0].things,.3),.3);
 const e=emptyAround(pages,.3,row);assert.equal(e.rows,Math.floor((.5-.2-row*.6)/row+1e-6));assert.equal(e.from,0);
 const c=closePlan(pages,.3,4*row,row);assert.deepEqual(c.jobs.map(j=>[j.from,j.to,j.things.length]),[[0,0,1]]);assert.ok(Math.abs(c.jobs[0].by+4*row)<1e-9);assert.equal(c.remove,null);
 // Nothing below anywhere: room is one more page, closing takes an empty one away.
 assert.deepEqual(openPlan(pages,.8,5*row,row),{at:0,jobs:[],add:0,fixed:false});assert.equal(closePlan(pages,.8,5*row,row).remove,1);
 assert.equal(emptyAround([sheet(thing(.1,.2))],.8,row).rows,0,'one page alone stays');assert.equal(emptyAround([sheet(),{...sheet(),held:true}],.8,row).rows,0,'the page of a meeting is not empty');
 // What no longer fits goes to the next page, whose own things make way first.
 const full=[sheet(thing(.1,.2),thing(.9,.95)),sheet(thing(.02,.1))],o=openPlan(full,.5,6*row,row);assert.deepEqual(o.jobs.map(j=>[j.from,j.to]),[[1,1],[0,1]]);assert.equal(o.add,null);
 const wide=[sheet(thing(.9,.95)),{things:[thing(.1,.2)],size:[842,595],held:false}];assert.equal(openPlan(wide,.5,6*row,row).add,0,'a page of another size is not mixed with this one');
 // The last page stays, ready to write on.
 const two=[sheet(thing(.1,.2)),sheet(thing(.02,.05))];assert.equal(closePlan(two,.5,30*row,row,true).remove,null);assert.equal(closePlan(two,.5,30*row,row,false).remove,1);
 assert.equal(openPlan([sheet({...thing(.5,.6),fixed:true})],.2,row,row).fixed,true);
});
test('each tool keeps its own width on this device, and damaged settings are the usual ones',()=>{
 const kept=new Map(),store={getItem:k=>kept.get(k)??null,setItem:(k,v)=>kept.set(k,v)},s=new StrokeSizes(store);assert.deepEqual(s.steps,{pen:3,pencil:3,highlighter:3});assert.equal(sizeFactor(3),1);assert.equal(sizeFactor(5),2);assert.equal(sizeFactor(1),.5);
 s.set('pen',6);s.set('highlighter',99);s.set('eraser',1);const later=new StrokeSizes(store);assert.deepEqual(later.steps,{pen:6,pencil:3,highlighter:7});assert.equal(later.factor('eraser'),1);
 for(const bad of ['{','null','[]','{"pen":"x","pencil":-4,"highlighter":2.5}']){kept.set('som-stroke-size-v1',bad);assert.deepEqual(new StrokeSizes(store).steps,{pen:3,pencil:3,highlighter:3});}
});
