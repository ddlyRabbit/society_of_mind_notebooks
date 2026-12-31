// The same typed note, table cell or caption is changed on two devices while neither sees the other. Both versions stay, on
// both devices alike. A device with an older app writes no `was` and reads the last write: with it all is as it was before.
import test from 'node:test';
import assert from 'node:assert/strict';
import {reduceEvents} from '../web/src/library.js';
import {objectChange,cleanObject,cleanObjectPatch} from '../web/src/object-model.js';
const DOC='note',PAGE='p1',look={color:'#000000',fontSize:.02,fontFamily:'sans',bold:false,italic:false,align:'left'},cells=rows=>rows.map(r=>r.join('\t')).join('\n');
const note=(text,more={})=>({id:'o1',pageId:PAGE,kind:'text',x:.1,y:.1,w:.6,h:.05,text,...look,...more});
/** A device as the app is: its own events, its own clock, and what it saw when it wrote. old: an app from before. */
class Device{
 constructor(name,first,{old=false}={}){this.name=name;this.old=old;this.n=0;this.clock=2;this.events=[{id:'c1',docId:DOC,kind:'create',clock:1,payload:{type:'notebook',title:'Trip',pages:[{id:PAGE,template:'ruled'}]}},{id:'c2',docId:DOC,kind:'object-add',clock:2,payload:{object:cleanObject(first)}}];}
 get object(){return reduceEvents(this.events).objects[0];}
 write(patch,at=0){this.clock=Math.max(at,this.clock+1);const {x,y,w,h}=this.object,{was,...plain}=objectChange(this.object,cleanObjectPatch('h' in patch?{x,y,w,h,...patch}:patch));this.events.push({id:this.name+(++this.n),docId:DOC,kind:'object-patch',clock:this.clock,payload:this.old?plain:{...plain,...(was?{was}:{})}});return this;}
 type(text,at){return this.write({text,h:.05},at);}
 meet(other){const all=new Map([...this.events,...other.events].map(e=>[e.id,JSON.parse(JSON.stringify(e))])),clock=Math.max(this.clock,other.clock);for(const d of [this,other]){d.events=[...all.values()].sort(()=>Math.random()-.5);d.clock=clock;}assert.deepEqual(this.object,other.object,'both devices hold the same');return this.object;}
}
const two=(first,more)=>[new Device('a',first,more?.a),new Device('b',first,more?.b)];
test('different words of one note: both changes stand',()=>{for(const first of [0,1]){const [a,b]=two(note('Pack the tent and the stove'));a.type('Pack the big tent and the stove',10+first);b.type('Pack the tent and the gas stove',11-first);assert.equal(a.meet(b).text,'Pack the big tent and the gas stove');}});
test('the same words changed in two ways: both versions stand there',()=>{for(const first of [0,1]){const [a,b]=two(note('Meet at noon'));a.type('Meet at four',10+first);b.type('Meet at seven',11-first);const {text}=a.meet(b);assert.ok(text.includes('four')&&text.includes('seven'),text);}});
test('typed word by word on both sides, in any order: nothing is lost or doubled',()=>{
 for(let round=0;round<60;round++){
  const [a,b]=two(note('Shopping')),x=['Shopping eg','Shopping eggs and','Shopping eggs and bread'],y=['Fri','Friday','Friday Shopping'];let at=10;const rest=[x.map(t=>[a,t]),y.map((t,i)=>[b,i<2?t+' Shopping':t])];
  while(rest[0].length+rest[1].length){const k=!rest[1].length||rest[0].length&&Math.random()<.5?0:1,[d,t]=rest[k].shift();d.type(t,at++);if(Math.random()<.2){const {text}=a.meet(b);assert.ok(text.includes('Shopping'));break;}}
  if(!rest[0].length&&!rest[1].length)assert.equal(a.meet(b).text,'Friday Shopping eggs and bread');
 }
});
test('two lines added at the end of the same list',()=>{const [a,b]=two(note('- [ ] milk\n- [ ] bread'));a.type('- [ ] milk\n- [ ] bread\n- [ ] eggs');b.type('- [x] milk\n- [ ] bread');assert.equal(a.meet(b).text,'- [x] milk\n- [ ] bread\n- [ ] eggs');});
test('it goes on from what both have, and a seen change is only a change',()=>{
 const [a,b]=two(note('one two three'));a.type('one two three four');b.type('zero one two three');a.meet(b);a.type('zero one three four');assert.equal(a.meet(b).text,'zero one three four');b.type('');assert.equal(a.meet(b).text,'');
});
test('cells of one table, and its caption',()=>{
 const t=note(cells([['Day','Who'],['Mon','Asha'],['Tue','Tom']]),{table:{widths:[.5,.5]},caption:'Shifts'}),[a,b]=two(t);
 a.write({text:cells([['Day','Who'],['Mon','Mira'],['Tue','Tom']]),h:.1});b.write({text:cells([['Day','Who'],['Mon','Asha'],['Tue','Tom Lee'],['Wed','Jo']]),h:.1,caption:'Shifts in May'});a.write({caption:'New shifts'});
 const o=a.meet(b);assert.equal(o.text,cells([['Day','Who'],['Mon','Mira'],['Tue','Tom Lee'],['Wed','Jo']]));assert.equal(o.caption,'New shifts in May');assert.deepEqual(o.table,t.table);
 const [c,d]=two(t);c.write({text:cells([['Day','Who'],['Mon','Mira'],['Tue','Tom']])});d.write({text:cells([['Day','Who'],['Mon','Zoe'],['Tue','Tom']])});const who=c.meet(d).text;assert.ok(who.includes('Mira')&&who.includes('Zoe'),who);
});
test('another number of columns meanwhile: as before, the last write stands',()=>{const [a,b]=two(note(cells([['A','B']]),{table:{widths:[.5,.5]}}));a.write({text:cells([['A','B','C']]),table:{widths:[.3,.3,.4]}},10);b.write({text:cells([['A','B2']])},11);const o=a.meet(b);assert.equal(o.text,cells([['A','B2']]));});
test('a picture’s caption',()=>{const [a,b]=two({id:'o1',pageId:PAGE,kind:'image',x:.1,y:.1,w:.3,h:.3,assetHash:'a'.repeat(64),mime:'image/png',assetSize:100,pixelWidth:10,pixelHeight:10,name:'x.png',caption:'The lake'});a.write({caption:'The blue lake'});b.write({caption:'The lake at dawn'});b.write({x:.2,y:.1,w:.3,h:.3});const o=a.meet(b);assert.equal(o.caption,'The blue lake at dawn');assert.equal(o.x,.2);});
test('only the look or the place changed on the other side: the words stay',()=>{const [a,b]=two(note('Buy milk'));a.type('Buy milk and tea',10);b.write({text:'Buy milk',bold:true,x:.2,y:.3,w:.6,h:.05},11);const o=a.meet(b);assert.equal(o.text,'Buy milk and tea');assert.equal(o.bold,true);assert.equal(o.y,.3);});
test('what is put together has room to be seen, and stays on the page',()=>{const [a,b]=two(note('a',{y:.8,h:.05}));a.write({text:'a\nb\nc',h:.15},10);b.write({text:'z\na',h:.1},11);const o=a.meet(b);assert.equal(o.text,'z\na\nb\nc');assert.ok(o.h>=.2,String(o.h));assert.ok(o.y+o.h<=1);});
test('too long to be put together: the last write stands and the notebook still opens',()=>{const [a,b]=two(note('x'));a.type(('a'.repeat(99)+' ').repeat(90),10);b.type(('b'.repeat(99)+' ').repeat(90),11);assert.equal(a.meet(b).text[0],'b');});
test('with an older app on the other device all is as it was: the last write stands on each',()=>{
 for(const [when,want] of [[9,'Meet at four'],[12,'Meet at seven']]){const [a,b]=two(note('Meet at noon'),{b:{old:true}});a.type('Meet at four',10);b.type('Meet at seven',when);
  // The older app has the last write; so has the new one when the older app wrote last. When the new one wrote last, it keeps both.
  const seen=a.meet(b).text;if(when===12)assert.equal(seen,want);else assert.ok(seen.includes('four')&&seen.includes('seven'));}
});
test('events from before have no `was` and give what they always gave',()=>{const [a,b]=two(note('one'),{a:{old:true},b:{old:true}});a.type('two',10);b.type('three',11);assert.equal(a.meet(b).text,'three');});
test('letters made of two halves are never cut',()=>{const [a,b]=two(note('go 😀 now'));a.type('go 😁 now');b.type('go 😀 now please');for(const e of [...a.events,...b.events])assert.ok(JSON.stringify(e).isWellFormed()&&!/\\ud[89a-f]/i.test(JSON.stringify(e)));assert.equal(a.meet(b).text,'go 😁 now please');});
test('a damaged note of what was there changes nothing',()=>{for(const was of [1,'x',{text:5},{text:[9e9,0,'']},{text:[0,0]},{text:[-1,0,'a']},{caption:{}}]){const [a]=two(note('one'));a.type('two');a.events.at(-1).payload.was=was;assert.equal(a.object.text,'two');}});
test('no word of either side is ever lost, however the changes fall',()=>{
 let seed=11,made=0;const n=k=>(seed=(seed*1103515245+12345)%2147483648)%k;
 for(let i=0;i<400;i++){const base=Array.from({length:n(8)+1},()=>'abcdefg'[n(7)]),[a,b]=two(note(base.join(' '))),own=[];let at=10;
  for(const d of [a,b])for(let k=0,w=[...base];k<=n(3);k++){w.splice(n(w.length+1),0,'w'+made++);d.type(w.join(' '),at+n(6));own.push(w);at+=n(2)-1;}
  const have=a.meet(b).text.split(/\s+/);for(const w of own.flat())if(w[0]==='w'&&w.length>1)assert.ok(have.includes(w),JSON.stringify([base,own,have]));}
});
test('a long note changed on both sides many times stays quick',()=>{const long=Array.from({length:2000},(_,i)=>'word'+i%50).join(' '),[a,b]=two(note(long));for(let i=0;i<30;i++){a.type('A'+'a'.repeat(i)+' '+long,10+2*i);b.type(long+' B'+'b'.repeat(i),11+2*i);}a.meet(b);const t=performance.now();a.object;assert.ok(performance.now()-t<1500);});
