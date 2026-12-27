import test from 'node:test';import assert from 'node:assert/strict';
import {continuousLayout,scrollAnchor,anchorPosition} from '../web/src/continuous-pages.js';import {occurrences,matchPieces} from '../web/src/find-bar.js';import {meetingNotes} from '../web/src/section-model.js';
const pages=[{id:'a'},{id:'b'}];
test('a block part-way down a page splits it on screen without losing any of it',()=>{
 const plain=continuousLayout(pages,new Map(),{width:600,gap:0}),l=continuousLayout(pages,new Map(),{width:600,gap:0,blocks:id=>id==='a'?[{y:.4,height:300},{y:0,height:50}]:[]});
 assert.deepEqual(l.rows.map(r=>[r.key,r.start,r.end,r.inset]),[['a',0,.4,50],['a@0.4',.4,1,300],['b',0,1,0]]);assert.ok(Math.abs(l.rows[0].h+l.rows[1].h-plain.rows[0].h)<1e-6);assert.ok(Math.abs(l.height-plain.height-350)<1e-6);assert.equal(l.rows[1].top,50+l.rows[0].h+300);
 const at=l.rows[1].top+40,anchor=scrollAnchor(l.rows,at);assert.ok(Math.abs(anchorPosition(l.rows,anchor)-at)<1e-6);
});
test('at the top of a notebook nothing is held still, so its name stays in view as it grows',()=>{
 const lay=height=>continuousLayout(pages,new Map(),{width:600,gap:0,blocks:id=>id==='a'?[{y:0,height}]:[]}).rows,none=lay(0),named=lay(94);
 assert.equal(scrollAnchor(none,0),null);assert.equal(scrollAnchor(named,0),null);
 assert.equal(anchorPosition(named,scrollAnchor(none,300)),394);
});
test('find ignores case, spacing and page fragments but not letters',()=>{
 assert.deepEqual(occurrences('The Budget, the budget','budget'),[[4,10],[16,22]]);assert.deepEqual(occurrences('two\n  words','two words'),[[0,11]]);assert.deepEqual(occurrences('abc','  '),[]);assert.equal(occurrences('ﬁnal','fin').length,1);
 const p=(text,x,y=0)=>({text,x,y,w:.1,h:.02}),gap=(a,b)=>b&&b.y===a.y&&b.x-(a.x+a.w)<.004?'':' ';
 assert.equal(matchPieces([p('regres',0),p('sion',.1)],'regression',gap)[0].length,2);assert.equal(matchPieces([p('red',0),p('car',.12)],'redcar',gap).length,0);assert.equal(matchPieces([p('end of',0,0),p('line',0,.05)],'of line',gap)[0].length,2);
 const [b]=matchPieces([p('abcd',0)],'cd')[0];assert.ok(Math.abs(b.x-.05)<1e-9&&Math.abs(b.w-.05)<1e-9);
});
test('a meeting owns the notes below it, down to the next meeting',()=>{
 const m=(id,page,position)=>({id,type:'meeting',pageIds:[page],records:position?{blockLayout:{position}}:{}}),doc=(...s)=>({type:'notebook',pages:['a','b','c','d'].map(id=>({id})),sections:[{id:'s',type:'handwritten',pageIds:['a','b'],records:{}},...s]});
 let one=m('m1','c'),two=m('m2','d'),d=doc(one,two);assert.deepEqual(meetingNotes(d,one),[{id:'c',from:0,to:1}]);assert.deepEqual(meetingNotes(d,two),[{id:'d',from:0,to:1}]);
 one=m('m1','c',{pageId:'a',y:.25});d=doc(one,two);assert.deepEqual(meetingNotes(d,one),[{id:'a',from:.25,to:1},{id:'b',from:0,to:1},{id:'c',from:0,to:1}]);
 two=m('m2','d',{pageId:'b',y:.5});d=doc(one,two);assert.deepEqual(meetingNotes(d,one),[{id:'a',from:.25,to:1},{id:'b',from:0,to:.5}]);
});
