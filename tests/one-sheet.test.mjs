// A notebook is one sheet: what a page cuts is put together again exactly as it was, also in notebooks from before.
import test from 'node:test';import assert from 'node:assert/strict';
import {createTextObject,fillPage,joinText,goesOn,textLayout,onSheet,noteChain} from '../web/src/objects.js';
import {openPlan,closePlan,emptyAround,wayPlan} from '../web/src/page-space.js';import {EditOrder} from '../web/src/edit-order.js';
const ctx={measureText:t=>({width:t.length*5}),save(){},restore(){}},W=600,H=848,box={...createTextObject('',{fontSize:.0165}),id:'a',pageId:'p',x:.06,y:.3,w:.55,h:.7};
const cutUp=text=>{const parts=[];let words=text,y=.3;for(let i=0;i<60;i++){const {first,rest}=fillPage(ctx,{...box,y},words,W,H);parts.push({...box,y,text:first,h:1-y});if(!rest)break;words=rest;y=.004;}return parts;},together=parts=>parts.slice(1).reduce((a,b)=>({...b,text:joinText(ctx,a,b,W,H)}),parts[0]).text;
test('a long note is the same after pages cut it, to the letter',()=>{
 const words=(n,w='word')=>Array.from({length:n},(_,i)=>w+i).join(' '),long='https://example.org/'+'abcdefghij'.repeat(30);
 for(const text of [words(3000),Array.from({length:200},(_,i)=>'Line '+i).join('\n'),Array.from({length:150},(_,i)=>i%3?'lower case words that fill a row right up to the end of it nearly':'').join('\n'),
  Array.from({length:120},(_,i)=>'- item '+i+' '+words(i%20)).join('\n'),Array.from({length:80},(_,i)=>long+i).join('\n'),'# Title\n'+words(900,'**bold**x'),'1. one\n'+words(2500)]){
  const parts=cutUp(text);assert.ok(parts.length>1);assert.equal(together(parts),text);for(let i=1;i<parts.length;i++)assert.ok(goesOn(parts[i-1],parts[i]));
 }
});
test('boxes that an earlier version cut are one note as well',()=>{
 const a={...box,y:.004,h:.99,text:'x\nlower case words that fill the row right up to the very own en'},b={...box,pageId:'q',y:.004,h:.2};
 assert.equal(joinText(ctx,a,{...b,text:'dings of it'},W,H),a.text+' dings of it');assert.equal(joinText(ctx,a,{...b,text:'Another line'},W,H),a.text+'\nAnother line');
 assert.ok(!goesOn(a,{...b,x:.2}));assert.ok(!goesOn(a,{...b,y:.2}));assert.ok(!goesOn({...a,h:.3},b));assert.ok(!goesOn(a,{...b,fontSize:.03}));
 assert.equal(textLayout(ctx,{...box,text:'word '},W,H).rows.length,1);
});
test('on the screen the rows of a note stand evenly over the edge, and not where a meeting stands between',()=>{
 const text=Array.from({length:130},(_,i)=>'Line '+i).join('\n'),parts=cutUp(text).map((p,i)=>({...p,id:'o'+i,pageId:'p'+i})),doc={type:'notebook',pages:parts.map(p=>({id:p.pageId})),objects:[...parts,{...box,id:'x',pageId:'p1',x:.7,w:.2,y:.5,h:.1,text:'beside'}]};
 assert.ok(parts.length>2);assert.deepEqual(noteChain(doc,parts[1]).map(o=>o.id),parts.map(o=>o.id));const tops=[];
 parts.forEach((p,i)=>{const o=onSheet(ctx,doc,p.pageId,W,H).out.get(p.id)||p;for(const r of textLayout(ctx,o,W,H).rows)tops.push(i*H+o.y*H+r.top);});
 for(let i=2;i<tops.length;i++)assert.ok(Math.abs(tops[i]-tops[i-1]-(tops[1]-tops[0]))<.2,'row '+i);const v=onSheet(ctx,doc,'p0',W,H);assert.equal(v.peeks[0].id,'o1');assert.ok(v.peeks[0].y>.9);
 assert.equal(onSheet(ctx,doc,'p0',W,H,()=>false).peeks.length,0);assert.equal(onSheet(ctx,doc,'p1',W,H,()=>false).out.get('o1').y,.004);assert.equal(onSheet(ctx,{...doc,type:'pdf'},'p1',W,H).out.size,0);
});
const row=1/68,thing=(top,bottom)=>({top,bottom,at:(top+bottom)/2}),sheet=(...things)=>({things,size:[595,842],held:false}),where=(pages,plan)=>{const all=plan.jobs.flatMap(j=>j.things.map(t=>({t,to:j.to,y:t.top+j.by,end:t.bottom+j.by})));return t=>all.find(a=>a.t===t);};
test('opening space never leaves an empty page: later pages make way, as far as they must',()=>{
 const pages=[sheet(thing(.1,.2),thing(.9,.95)),sheet(thing(.02,.5),thing(.55,.97)),sheet(thing(.02,.1)),sheet(thing(.5,.6))],p=openPlan(pages,.5,8*row,row),at=where(pages,p);
 assert.equal(p.add,null);assert.equal(at(pages[0].things[1]).to,1);assert.equal(at(pages[1].things[0]).to,1);assert.equal(at(pages[1].things[1]).to,2);assert.equal(at(pages[2].things[0]).to,2);assert.equal(at(pages[3].things[0]),undefined,'empty space takes it up');
 for(const j of p.jobs)for(const t of j.things)assert.ok(t.top+j.by>=0&&t.bottom+j.by<=1);
 // A note stays where it is and goes on over the edge; what follows makes way.
 const note={...thing(.6,1),note:'n',tall:.7,line:row},rest={...thing(.004,.3),rest:'n'},q=[sheet(thing(.1,.2),note),sheet(rest,thing(.35,.5))],o=openPlan(q,.5,8*row,row);assert.equal(where(q,o)(note).to,0);assert.ok(Math.abs(where(q,o)(note).y-.6-8*row)<1e-9);assert.ok(where(q,o)(q[1].things[1]).y>.3+8*row-.02);assert.equal(where(q,o)(rest),undefined);
 assert.deepEqual(wayPlan([sheet(thing(.5,.6))],.3,row).jobs,[]);assert.equal(wayPlan([sheet(thing(.1,.6))],.3,row).jobs.length,1);
 const last=openPlan([sheet(thing(.9,.95))],.5,8*row,row);assert.equal(last.add,0);assert.equal(last.jobs[0].to,'new');
});
test('closing space works over empty pages and from the page before, and what follows closely comes along',()=>{
 const pages=[sheet(thing(.1,.3)),sheet(),sheet(thing(.4,.5),thing(.9,.99)),sheet(thing(.02,.1)),sheet(thing(.9,.95))],e=emptyAround(pages,1.5,row);assert.equal(e.from,2);assert.equal(e.rows,Math.floor((2.4-.3-.6*row)/row+1e-6));
 const c=closePlan(pages,1.5,Math.round(1.6/row)*row,row),at=where(pages,c);assert.equal(at(pages[2].things[0]).to,0);assert.ok(at(pages[2].things[0]).y>.75);assert.equal(at(pages[2].things[1]).to,1);assert.equal(at(pages[3].things[0]).to,1);assert.equal(at(pages[4].things[0]),undefined);assert.deepEqual(c.removes,[2,3]);
 // Open and close again: everything is back.
 const two=[sheet(thing(.1,.2),thing(.5,.55))],o=openPlan(two,.3,10*row,row),moved=[sheet(two[0].things[0],thing(.5+10*row,.55+10*row))],back=closePlan(moved,.3,10*row,row);assert.ok(Math.abs(o.jobs[0].by+back.jobs[0].by)<1e-9);
});
test('undo is for the notebook, not for the page that is in sight',async()=>{
 const ink={addStroke:async()=>({id:1}),addStrokes:async(d,p,s)=>s,erase:async(d,p,i)=>i,replaceStrokes:async()=>[]},e=new EditOrder({ink,history:{_state:()=>({past:[]}),record(){}}}),seen=[],go=redo=>e.step(redo,['d','d:f'],async(k,page)=>{seen.push(page);});
 await ink.addStroke('d:f','one');await ink.addStroke('d:f','two');await ink.addStroke('other','x');await go(false);await go(false);assert.deepEqual(seen.splice(0),['two','one']);assert.equal(await go(false),false);await go(true);assert.deepEqual(seen.splice(0),['one']);
 await ink.addStroke('other','x');assert.equal(e.future.length,1,'another notebook keeps its own');await ink.addStroke('d:f','one');assert.equal(await go(true),false);assert.ok(e.knows('d')&&!e.knows('z'));
});
