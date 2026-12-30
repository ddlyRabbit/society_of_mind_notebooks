import test from 'node:test';import assert from 'node:assert/strict';
import {hearEverything,unheard,longestPause,UNHEARD} from '../web/src/meeting-unheard.js';
// A made-up engine that does what the real one does: it writes a piece in the language most of it is in, and leaves the
// rest out, or spells it by sound. The sound holds, for every sample, which turn is being spoken: 0 is silence.
const R=16000,HI=['सूरत की फैक्ट्री सोमवार को बंद रहेगी और राजेश नया ट्रक खरीदेंगे','अनीता कल जयपुर जाएंगी और ग्राहक से मिलेंगी फिर वापस आएंगी','ब्रेक की जांच अभी बाकी है सुनील इसे शुक्रवार तक पूरा करेंगे'],EN=['The Pune warehouse opens on the ninth of March and Kavita orders chairs','Daniel found three cracks in the front axle and we test the brakes','The website had nine hundred visitors last week and Maria writes about it'];
function room(turns,{pause=.6,engine={}}={}){
 const all=[];let at=.3;for(const [language,seconds,text,extra] of turns){all.push({language,start:at,end:at+seconds,text,...extra});at+=seconds+(extra?.pause??pause);}
 const samples=new Float32Array(Math.min(30*R,Math.round(at*R)));all.forEach((t,i)=>samples.fill((i+1)/64,Math.round(t.start*R),Math.round(t.end*R)));const asked=[];
 const hear=async part=>{
  const from=(part.byteOffset-samples.byteOffset)/4/R,duration=part.length/R;asked.push([+from.toFixed(1),+(from+duration).toFixed(1)]);
  const voice=Array.from({length:Math.ceil(part.length/512)},(_,i)=>part[Math.min(part.length-1,i*512+256)]?.98:.02);
  const here=all.map(t=>({...t,start:Math.max(0,t.start-from),end:Math.min(duration,t.end-from)})).filter(t=>t.end-t.start>.3);if(!here.length)return {segments:[],voice,silence:true};
  const time={};for(const t of here)if(!t.noise)time[t.language]=(time[t.language]||0)+t.end-t.start;const sum=Object.values(time).reduce((a,b)=>a+b,0),[main,most]=Object.entries(time).sort((a,b)=>b[1]-a[1])[0]||['en',0];
  const languageConfidence=sum?(most===sum?.998:.6+.35*(2*most/sum-1)):.4;
  const segments=here.filter(t=>engine.spells||t.language===main).filter(t=>!t.noise||engine.noise).map(t=>({text:t.noise?'Thank you.':t.language===main?t.text:'SOUND '+t.text,start:t.start,end:t.end,languageCode:main,languageConfidence,tokenConfidence:t.noise?.3:engine.guess&&t.language!==main?.4:.95,noSpeech:.01}));
  return {segments,voice,silence:false,languageCode:main,languageConfidence:engine.certain?.995:languageConfidence,backend:'native-cpu'};
 };
 return {samples,hear,asked,all};
}
const said=r=>r.segments.map(s=>s.text);
test('A piece in one language is heard once',async()=>{
 for(const turns of [EN.map(t=>['en',6,t]),HI.map(t=>['hi',6,t])]){const x=room(turns),r=await hearEverything(x.samples,x.hear);assert.equal(x.asked.length,1);assert.equal(r.again,0);assert.deepEqual(said(r),turns.map(t=>t[2]));}
});
test('Two languages in either order: every sentence is there, in its own language and place',async()=>{
 for(const turns of [[['en',5,EN[0]],['hi',7,HI[0]]],[['hi',7,HI[0]],['en',5,EN[0]]],[['en',7,EN[0]],['hi',5,HI[0]],['en',7,EN[1]]],[['hi',6,HI[0]],['en',4,EN[0]],['hi',6,HI[1]],['en',4,EN[1]]],[['en',4,EN[0]],['hi',4,HI[0]],['en',4,EN[1]],['hi',4,HI[1]],['en',4,EN[2]],['hi',4,HI[2]]]])
  for(const engine of [{},{certain:true},{spells:true,guess:true}]){
   const x=room(turns,{engine}),r=await hearEverything(x.samples,x.hear);
   assert.deepEqual(said(r),turns.map(t=>t[2]),JSON.stringify([turns.map(t=>t[0]),engine]));assert.deepEqual(r.segments.map(s=>s.languageCode),turns.map(t=>t[0]));
   r.segments.forEach((s,i)=>assert.ok(Math.abs(s.start-x.all[i].start)<.4&&Math.abs(s.end-x.all[i].end)<.4));assert.ok(x.asked.length<=1+UNHEARD.again);
  }
});
test('Only the part without words is heard again when the rest is there',async()=>{
 const x=room([['en',9,EN[0]],['hi',3,HI[0]],['en',9,EN[1]]],{engine:{certain:true}}),r=await hearEverything(x.samples,x.hear);
 assert.deepEqual(said(r),[EN[0],HI[0],EN[1]]);assert.equal(x.asked.length,2);assert.ok(x.asked[1][1]-x.asked[1][0]<4);
});
test('Words spelled by sound in the wrong script are heard again in their own language',async()=>{
 const x=room([['hi',7,HI[0]],['en',5,EN[0]]],{engine:{spells:true}}),r=await hearEverything(x.samples,x.hear);assert.deepEqual(said(r),[HI[0],EN[0]]);
});
test('A cough or a slammed door adds no words, and what was heard stays',async()=>{
 const x=room([['en',7,EN[0]],['en',1.5,'',{noise:true}],['en',7,EN[1]]],{engine:{certain:true}}),r=await hearEverything(x.samples,x.hear);assert.deepEqual(said(r),[EN[0],EN[1]]);assert.equal(x.asked.length,2);
 const y=room([['en',7,EN[0]],['en',2.5,'',{noise:true}],['en',7,EN[1]]],{engine:{certain:true,noise:true}}),z=await hearEverything(y.samples,y.hear);assert.deepEqual(said(z),[EN[0],'Thank you.',EN[1]],'unsure words are kept when nothing better comes');
});
test('The same words are not written twice when only their times were off',async()=>{
 const x=room([['en',6,EN[0]],['en',6,EN[1]]]),hear=async p=>{const r=await x.hear(p);if(x.asked.length===1)r.segments[0].end-=2.5;return r;};
 const r=await hearEverything(x.samples,async p=>{const a=await hear(p);if(x.asked.length>1)a.segments=[{...a.segments[0],text:'and Kavita orders chairs'}];return a;});assert.deepEqual(said(r),[EN[0],EN[1]]);
});
test('Doubt about one language only does not cost the piece its context',async()=>{
 const x=room(EN.map(t=>['en',6,t])),r=await hearEverything(x.samples,async p=>{const a=await x.hear(p);return x.asked.length===1?{...a,languageConfidence:.95}:{...a,segments:a.segments.map(s=>({...s,text:'worse words, though as many of them as there were before'}))};});assert.deepEqual(said(r),EN);assert.equal(x.asked.length,3);
});
test('A few words that the engine takes for another language, unsure, do not break up a piece',async()=>{
 const x=room(EN.slice(0,2).map(t=>['en',4,t])),r=await hearEverything(x.samples,async p=>{const a=await x.hear(p);return x.asked.length===1?{...a,languageConfidence:.8}:x.asked.length===2?{...a,languageCode:'hi',languageConfidence:.6,segments:a.segments.map(s=>({...s,languageCode:'hi',text:'नॉट पार्टिकुलरली गुड फॉर द एंड ऑफ द ईयर'}))}:a;});
 assert.deepEqual(said(r),EN.slice(0,2));assert.deepEqual(r.segments.map(s=>s.languageCode),['en','en']);
});
test('A part that lost words when it was heard on its own is taken apart further, or keeps the words it had',async()=>{
 // Heard whole, all is there, spelled by sound. The first half on its own drops its first sentence and says its words last for all of it.
 for(const better of [true,false]){
  const turns=[['en',3,EN[0],{pause:.5}],['hi',6,HI[0]],['en',6,EN[1],{pause:.7}]],x=room(turns,{engine:{spells:true},pause:.9});let halves=0;
  const r=await hearEverything(x.samples,async p=>{const a=await x.hear(p),[from,to]=x.asked.at(-1);if(from===0&&to<12&&to>5)return {...a,languageConfidence:.99,segments:[{...a.segments.at(-1),start:0,end:p.length/R}]};
   if(!better&&from===0&&to<5){halves++;return {...a,segments:[]};}return a;});
  assert.deepEqual(said(r),better?[EN[0],HI[0],EN[1]]:[EN[0],'SOUND '+HI[0],EN[1]],String(better));if(!better)assert.ok(halves);
 }
});
test('One long line over both languages does not count against either of them',async()=>{
 for(const weak of [false,true]){
  const x=room([['en',9,EN[0]+' '+EN[1]],['hi',6,HI[0]]]),r=await hearEverything(x.samples,async p=>{const a=await x.hear(p),n=x.asked.length;if(n===1)return {...a,languageConfidence:.8,segments:[{...a.segments[0],start:0,end:p.length/R}]};return weak&&a.languageCode==='hi'?{...a,segments:a.segments.map(s=>({...s,tokenConfidence:.3}))}:a;});
  assert.deepEqual(said(r),weak?[EN[0]+' '+EN[1]]:[EN[0]+' '+EN[1],HI[0]],String(weak));
 }
});
test('It ends: never more than the limit, never an endless hunt, and a stop is a stop',async()=>{
 const deaf={samples:new Float32Array(30*R).fill(.1)};let n=0;const hear=async p=>{n++;return {segments:[],voice:Array.from({length:Math.ceil(p.length/512)},(_,i)=>i%40<8?.01:.99),silence:false,languageCode:'en',languageConfidence:.5};};
 const r=await hearEverything(deaf.samples,hear);assert.deepEqual(r.segments,[]);assert.ok(n<=1+UNHEARD.again,String(n));
 const x=room([['en',5,EN[0]],['hi',7,HI[0]]]);let k=0;await assert.rejects(hearEverything(x.samples,x.hear,{check:()=>{if(++k===2)throw Error('stopped');}}),/stopped/);assert.equal(x.asked.length,2);
 const y=room([['en',5,EN[0]],['hi',7,HI[0]]]),plain=await hearEverything(y.samples,async p=>({...await y.hear(p),voice:null}));assert.equal(y.asked.length,1);assert.equal(plain.segments.length,1);
});
test('Gaps and pauses are measured on the speech itself',()=>{
 const voice=Array.from({length:Math.ceil(20*R/512)},(_,i)=>{const t=i*.032;return t>1&&t<6||t>7&&t<12||t>12.5&&t<19?.99:.01;}),row=(start,end,text='a good number of words for the time that they take',tokenConfidence=.9)=>({start,end,text,tokenConfidence});
 assert.deepEqual(unheard(voice,[row(1,6),row(7,12),row(12.5,19)],20),[]);
 const [g,...rest]=unheard(voice,[row(1,6),row(12.5,19)],20);assert.equal(rest.length,0);assert.ok(g.start>6.6&&g.start<7.1&&g.end>11.9&&g.end<12.5&&Math.abs(g.speech-5)<.2);
 assert.equal(unheard(voice,[row(1,19,'Good morning.')],20).length,1,'two words cannot fill 17 seconds');assert.deepEqual(unheard(voice,[row(1,19,'今天我们讨论新的工厂和卡车的事情以及其他的问题')],20),[],'a sign can be a whole word');
 assert.equal(unheard(voice,[row(1,6),row(7,12,undefined,.4),row(12.5,19)],20).length,1);
 assert.ok(Math.abs(longestPause(voice,20)-6.5)<.1);assert.equal(longestPause(voice.map(()=>.9),20),null);
});
