import test from 'node:test';import assert from 'node:assert/strict';
import {openPlan,closePlan,emptyAround,lineAt} from '../web/src/page-space.js';import {StrokeSizes,sizeFactor} from '../web/src/stroke-size.js';import {rowShare} from '../web/src/paper.js';import {caretScroll} from '../web/src/keep-caret.js';import {pastedPoints} from '../web/src/meeting-editor.js';
const row=1/68,at=(top,bottom)=>({top,bottom});
test('a row is a share of the page as drawn',()=>{assert.equal(rowShare({}),1/68);assert.equal(rowShare({paper:{width:612,height:792,spacing:12}}),1/66);});
test('the cursor is brought above the keyboard and otherwise left alone',()=>{assert.equal(caretScroll(at(500,520),50,400),120);assert.equal(caretScroll(at(20,40),50,400),-30);assert.equal(caretScroll(at(100,120),50,400),0);});
test('pasted lines become points without their marks',()=>assert.deepEqual(pastedPoints('- One\n\n2. Two\r\n• [ ] Three\n*bold* stays'),['One','Two','Three','*bold* stays']));
const thing=(top,bottom,at=(top+bottom)/2)=>({top,bottom,at}),sheet=(...things)=>({things,size:[595,842],held:false});
test('the whole gesture: how far it closes, what moves where, and which page goes',()=>{
 const pages=[sheet(thing(.1,.2),thing(.5,.55)),sheet()];
 assert.equal(lineAt(pages[0].things,.12),.1);assert.equal(lineAt(pages[0].things,.19),.2);assert.equal(lineAt(pages[0].things,.3),.3);
 const e=emptyAround(pages,.3,row);assert.equal(e.rows,Math.floor((.5-.2-row*.6)/row+1e-6));assert.equal(e.from,0);
 const c=closePlan(pages,.3,4*row,row);assert.deepEqual(c.jobs.map(j=>[j.from,j.to,j.things.length]),[[0,0,1]]);assert.ok(Math.abs(c.jobs[0].by+4*row)<1e-9);assert.deepEqual(c.removes,[]);
 // Nothing below anywhere: room is one more page, closing takes an empty one away.
 assert.deepEqual(openPlan(pages,.8,5*row,row),{at:0,jobs:[],add:0,news:1,fixed:false});assert.equal(closePlan(pages,.8,5*row,row).removes[0],1);
 assert.equal(emptyAround([sheet(thing(.1,.2))],.8,row).rows,0,'one page alone stays');assert.equal(emptyAround([sheet(),{...sheet(),held:true}],.8,row).rows,0,'the page of a meeting is not empty');
 // What no longer fits goes to the next page, whose own things make way first.
 const full=[sheet(thing(.1,.2),thing(.9,.95)),sheet(thing(.02,.1))],o=openPlan(full,.5,6*row,row);assert.deepEqual(o.jobs.map(j=>[j.from,j.to]),[[1,1],[0,1]]);assert.equal(o.add,null);
 const wide=[sheet(thing(.9,.95)),{things:[thing(.1,.2)],size:[842,595],held:false}];assert.equal(openPlan(wide,.5,6*row,row).add,0,'a page of another size is not mixed with this one');
 // The last page stays, ready to write on.
 const two=[sheet(thing(.1,.2)),sheet(thing(.02,.05))];assert.deepEqual(closePlan(two,.5,30*row,row,true).removes,[]);assert.deepEqual(closePlan(two,.5,30*row,row,false).removes,[1]);
 assert.equal(openPlan([sheet({...thing(.5,.6),fixed:true})],.2,row,row).fixed,true);
});
test('each tool keeps its own width on this device, and damaged settings are the usual ones',()=>{
 const kept=new Map(),store={getItem:k=>kept.get(k)??null,setItem:(k,v)=>kept.set(k,v)},s=new StrokeSizes(store);assert.deepEqual(s.steps,{pen:3,pencil:3,highlighter:3});assert.equal(sizeFactor(3),1);assert.equal(sizeFactor(5),2);assert.equal(sizeFactor(1),.5);
 s.set('pen',6);s.set('highlighter',99);s.set('eraser',1);const later=new StrokeSizes(store);assert.deepEqual(later.steps,{pen:6,pencil:3,highlighter:7});assert.equal(later.factor('eraser'),1);
 for(const bad of ['{','null','[]','{"pen":"x","pencil":-4,"highlighter":2.5}']){kept.set('som-stroke-size-v1',bad);assert.deepEqual(new StrokeSizes(store).steps,{pen:3,pencil:3,highlighter:3});}
});
