// Two devices change the same meeting while neither can reach the other. When they meet, both hold the same, with both changes in it.
import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {Library} from '../web/src/library.js';
import * as model from '../web/src/section-model.js';
const ID='talk',points=(...list)=>list.map(text=>({text})),texts=list=>list.map(p=>p.text),authority={binding:null,lockTokens:[]};
const summary={recordingId:ID,schema:3,language:'en',generatedAt:1,keyPoints:points('The hotel is booked','Ramp tests are done'),actions:points('Test on gravel'),questions:[]};
let made=0;
async function twoDevices(){
 const name='offline-'+(++made),a=await new Library({name:name+'-a'}).open(),b=await new Library({name:name+'-b'}).open(),doc=await a.createNotebook('Talks');
 const full=await a.createSection(doc.id,{title:'Meeting',type:'meeting',afterPageId:doc.pages[0].id,replacePlaceholder:false},authority),section=full.sections.find(s=>s.type==='meeting').id;
 const records=async l=>(await l.get(doc.id)).sections.find(s=>s.id===section).records,put=async(l,collection,id,change)=>{const old=(await records(l))[collection]?.[id]??null;return l.putSectionRecord(doc.id,section,collection,id,change(structuredClone(old)),authority,old);};
 const meet=async()=>{const [ea,eb]=[await a.events(doc.id),await b.events(doc.id)];await a.mergeEvents(eb);await b.mergeEvents(ea);const [ra,rb]=[await records(a),await records(b)];assert.deepEqual(ra,rb,'both devices hold the same');return ra;};
 await put(a,'meetingSummary',ID,()=>summary);await put(a,'meetingText','line',()=>({recordingId:ID,index:0,startMs:0,endMs:900,text:'The robbot walks on friday',language:'en'}));await put(a,'meetingInfo','header',()=>({title:'Weekly',manual:{title:true}}));
 await meet();return {a,b,put,meet};
}
const edit=(key,change)=>old=>({...old,[key]:change(old[key]),edited:true,editedParts:[...new Set([...(old.editedParts||[]),key])]});
test('different lists of one summary: both edits stay',async()=>{
 const {a,b,put,meet}=await twoDevices();await put(a,'meetingSummary',ID,edit('keyPoints',l=>[...l,...points('Mira joins')]));await put(b,'meetingSummary',ID,edit('actions',l=>[...l,...points('Order tyres')]));
 const s=(await meet()).meetingSummary[ID];assert.deepEqual([texts(s.keyPoints),texts(s.actions)],[['The hotel is booked','Ramp tests are done','Mira joins'],['Test on gravel','Order tyres']]);assert.deepEqual([...s.editedParts].sort(),['actions','keyPoints']);
});
test('different points of one list, saved letter by letter and out of turn: both stay, once each',async()=>{
 const {a,b,put,meet}=await twoDevices();
 for(const w of ['The hotel is booked t','The hotel is booked till','The hotel is booked till Friday']){await put(a,'meetingSummary',ID,edit('keyPoints',l=>[{text:w},...l.slice(1)]));}
 for(const w of ['Ramp tests are done an','Ramp tests are done and','Ramp tests are done and passed'])await put(b,'meetingSummary',ID,edit('keyPoints',l=>[l[0],{text:w}]));
 await put(a,'meetingSummary',ID,edit('questions',()=>points('Who drives?')));
 let s=(await meet()).meetingSummary[ID];assert.deepEqual(texts(s.keyPoints),['The hotel is booked till Friday','Ramp tests are done and passed']);assert.deepEqual(texts(s.questions),['Who drives?']);
 // And on from there.
 await put(b,'meetingSummary',ID,edit('keyPoints',l=>l.slice(1)));await put(a,'meetingSummary',ID,edit('keyPoints',l=>[...l,...points('New')]));s=(await meet()).meetingSummary[ID];assert.deepEqual(texts(s.keyPoints),['Ramp tests are done and passed','New']);
});
test('the same point changed in two ways: both versions stand there',async()=>{
 const {a,b,put,meet}=await twoDevices();await put(a,'meetingSummary',ID,edit('actions',()=>points('Test on sand')));await put(b,'meetingSummary',ID,edit('actions',()=>points('Test on ice')));
 const words=texts((await meet()).meetingSummary[ID].actions).join(' ');assert.ok(words.includes('sand')&&words.includes('ice'),words);
});
test('a line of the transcript, the title and the participants',async()=>{
 const {a,b,put,meet}=await twoDevices();await put(a,'meetingText','line',o=>({...o,text:'The robot walks on friday',edited:true}));await put(b,'meetingText','line',o=>({...o,text:'The robbot walks on Monday',edited:true}));
 await put(a,'meetingInfo','header',o=>({...o,title:'Weekly robotics'}));await put(b,'meetingInfo','header',o=>({...o,participants:'Asha',manual:{...o.manual,participants:true}}));
 const r=await meet();assert.equal(r.meetingText.line.text,'The robot walks on Monday');assert.deepEqual(r.meetingInfo.header,{title:'Weekly robotics',participants:'Asha',manual:{title:true,participants:true}});
});
test('a summary written anew on one device keeps the list that was edited on the other',async()=>{
 for(const first of ['edit','anew']){
  const {a,b,put,meet}=await twoDevices(),change=()=>put(a,'meetingSummary',ID,edit('actions',l=>[...l,...points('Order tyres')])),anew=()=>put(b,'meetingSummary',ID,()=>({...summary,generatedAt:2,keyPoints:points('A shorter one'),actions:points('Something else')}));
  if(first==='edit'){await change();await anew();}else{await anew();await change();}
  const s=(await meet()).meetingSummary[ID];assert.deepEqual([texts(s.keyPoints),texts(s.actions),s.generatedAt],[['A shorter one'],['Test on gravel','Order tyres'],2],first+' first');
 }
});
test('a write by an older app stands as before, and what a machine keeps is never mixed',async()=>{
 assert.equal(model.changedFrom({a:1},{a:1}),null);assert.deepEqual(model.changedFrom({a:1},{a:2,b:3}),{a:1,b:null});
 assert.deepEqual(model.putTogether({text:'We met at the hotel on friday',speakerId:'x'},{text:'We met at the hotl on Monday',speakerId:'y'},{text:'We met at the hotl on friday',speakerId:null}),{text:'We met at the hotel on Monday',speakerId:'y'},'names of things are taken whole');
 const {a,b,put,meet}=await twoDevices(),state=s=>({recordingId:ID,state:s,elapsedMs:1});await put(a,'meetingSessions',ID,()=>state('stopped'));await meet();
 const doc=(await a.list())[0],last=(await a.events(doc.id)).at(-1);assert.ok(!last.payload.sectionV1?.was);
 await put(a,'meetingSummary',ID,edit('keyPoints',()=>points('Mine')));const mine=(await a.events(doc.id)).sort((x,y)=>x.clock-y.clock).at(-1);assert.ok(mine.payload.sectionV1.was);
 const {was,...op}=mine.payload.sectionV1;await b.mergeEvents([{...mine,id:'older-app',clock:mine.clock+1,payload:{sectionV1:{...op,value:{...op.value,keyPoints:points('Theirs')}}}}]);assert.deepEqual(texts((await meet()).meetingSummary[ID].keyPoints),['Theirs']);
});
test('one typed note changed on both devices: both hold both changes, and an app from before still reads it',async()=>{
 const a=await new Library({name:'offline-typed-a'}).open(),b=await new Library({name:'offline-typed-b'}).open(),doc=await a.createNotebook('Trip'),look={color:'#000000',fontSize:.02,fontFamily:'sans',bold:false,italic:false,align:'left'};
 const added=await a.addObject(doc.id,doc.pages[0].id,{kind:'text',x:.1,y:.1,w:.6,h:.05,text:'Meet at the pier',...look}),id=added.objects[0].id,text=async l=>(await l.get(doc.id)).objects[0].text;
 const meet=async()=>{const [ea,eb]=[await a.events(doc.id),await b.events(doc.id)];await a.mergeEvents(eb);await b.mergeEvents(ea);assert.equal(await text(a),await text(b));return text(a);};
 await meet();await a.updateObject(doc.id,id,{text:'Meet at the pier at noon',x:.1,y:.1,w:.6,h:.05});await b.updateObject(doc.id,id,{text:'Meet Asha at the pier',x:.1,y:.1,w:.6,h:.05});assert.equal(await meet(),'Meet Asha at the pier at noon');
 for(const e of await a.events(doc.id))if(e.kind==='object-patch'){assert.deepEqual(Object.keys(e.payload),['id','patch','was']);assert.equal(typeof e.payload.patch.text,'string','the whole text, as an older app expects it');}
});
