import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeText,mergeRows} from '../web/src/keep-both.js';
const said=(...x)=>mergeText(...x);
test('one side changed: that side stands',()=>{
 assert.deepEqual(said('see you at for','see you at four','see you at for'),{text:'see you at four',both:false});
 assert.deepEqual(said('see you at for','see you at for','see you at 4'),{text:'see you at 4',both:false});
 assert.deepEqual(said('a','b','b'),{text:'b',both:false});
});
test('different words changed: both changes stand, once each',()=>{
 assert.deepEqual(said('we ship the robbot on friday','we ship the robot on friday','we ship the robbot on Monday'),{text:'we ship the robot on Monday',both:false});
 assert.deepEqual(said('one two three four five','two three four five','one two three four'),{text:'two three four',both:false});
});
test('the same words changed: both stand there and it is said',()=>{
 assert.deepEqual(said('see you at for then','see you at four then','see you at 4 then'),{text:'see you at four 4 then',both:true});
 assert.deepEqual(said('Asha, Ravi','Asha, Ravi, Mira','Asha, Ravi, Tom'),{text:'Asha, Ravi, Mira Tom',both:true});
 assert.deepEqual(said('Done','Done today','Done by Mira'),{text:'Done today by Mira',both:true});
 assert.deepEqual(said('we see the shop','they find the market','you want the mall'),{text:'they find the market you want the mall',both:true});
});
test('the longer of two alike changes stands',()=>{assert.deepEqual(said('Done','Done today','Done today by Mira'),{text:'Done today by Mira',both:false});});
test('line breaks and lists keep their shape',()=>{
 assert.equal(said('- milk\n- bred\n\nend','- milk\n- bread\n\nend','- milk\n- bred\n- eggs\n\nend').text,'- milk\n- bread\n- eggs\n\nend');
 assert.equal(said('a\nb','a\nb','a\n\nb').text,'a\n\nb');assert.equal(said('a\nb','A\nb','a\n\nb').text,'A\n\nb');
});
test('writing without spaces is compared letter by letter',()=>{assert.deepEqual(said('明日会議です','明日会議でした','明後日会議です').both,false);assert.equal(said('明日会議です','明日会議でした','明後日会議です').text,'明後日会議でした');});
test('no word of either side is ever lost',()=>{
 let seed=7;const n=k=>(seed=(seed*1103515245+12345)%2147483648)%k,pool='a b c d e f g'.split(' ');let made=0;
 const change=words=>{const out=[...words];for(let i=0;i<1+n(3);i++){const at=n(out.length+1);if(n(3)===0)out.splice(at,1);else out.splice(at,n(2),'w'+made++);}return out;};
 for(let i=0;i<4000;i++){const base=Array.from({length:n(9)},()=>pool[n(7)]),theirs=change(base),mine=change(base),{text}=mergeText(base.join(' '),theirs.join(' '),mine.join(' ')),words=text.split(/\s+/);
  for(const w of [...theirs,...mine])if(/^w/.test(w))assert.ok(words.includes(w),[base,theirs,mine,text].join(' | '));}
});
test('a long text is quick',()=>{const long=Array.from({length:3000},(_,i)=>'word'+i%50).join(' '),t=performance.now();mergeText('x '+long+' y','X '+long+' Y','z '+long+' q');assert.ok(performance.now()-t<3000);});
test('rows keep what else they carry',()=>{const r=(text,owner)=>({text,...(owner?{owner}:{})}),key=x=>x.text;
 assert.deepEqual(mergeRows([r('A','Mira'),r('B')],[r('A','Mira'),r('B2')],[r('A','Mira'),r('B'),r('C')],{key}),{rows:[r('A','Mira'),r('B2'),r('C')],both:false});
 assert.deepEqual(mergeRows([r('A'),r('B')],[r('A2'),r('B')],[r('A'),r('B'),r('C')],{key}),{rows:[r('A2'),r('B'),r('C')],both:false});});
test('a box that was open while it became newer: only what was changed in it is put onto the newer one',async()=>{
 const {ObjectEditor}=await import('../web/src/objects.js'),put=(e,mine,now)=>ObjectEditor.prototype.overNewer(e,mine,now),look={color:'#000000',fontSize:.02,fontFamily:'sans',align:'left',bold:false,italic:false,x:.1,y:.1,w:.5};
 const was={text:'Buy bred',...look};
 assert.deepEqual(put({was,stored:was},{...was,text:'Buy bred and milk'},{...was,text:'Buy bread',color:'#cc0000',x:.2,h:.1}).out,{...was,text:'Buy bread and milk',color:'#cc0000',x:.2});
 assert.deepEqual(put({was,stored:was},{...was,x:.3,bold:true},{...was,x:.2,y:.4}).out,{...was,x:.3,bold:true},'moved here: it stays where it was put');
 // Saved once with newer words added; what is typed next is added to those.
 const more={...was,text:'Buy bread'};assert.equal(put({was,stored:more,ahead:['text']},{...was,text:'Buy bred today'},more).out.text,'Buy bread today');
 const cells=rows=>rows.map(r=>r.join('\t')).join('\n'),grid=(rows,widths=[.5,.5],caption='')=>({...look,text:cells(rows),table:{widths},caption}),t=grid([['Day','Who'],['Mon','Asha']]);
 assert.deepEqual(put({was:t,stored:t},grid([['Day','Who'],['Mon','Asha'],['Tue','Tom']]),grid([['Day','Who'],['Mon','Mira']],[.4,.6],'Shifts')),{out:grid([['Day','Who'],['Mon','Mira'],['Tue','Tom']],[.4,.6],'Shifts'),both:false});
 assert.deepEqual(put({was:t,stored:t},{...t,caption:'Mine'},grid([['Day','Who','Where']],[.3,.3,.4])).out,grid([['Day','Who','Where']],[.3,.3,.4],'Mine'));
});
