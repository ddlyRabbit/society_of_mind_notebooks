import test from 'node:test';import assert from 'node:assert/strict';
import {planSpace,planNext} from '../web/src/page-space.js';import {rowShare} from '../web/src/paper.js';import {caretScroll} from '../web/src/keep-caret.js';import {pastedPoints} from '../web/src/meeting-editor.js';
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
