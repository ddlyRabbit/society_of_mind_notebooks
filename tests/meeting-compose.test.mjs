import test from 'node:test';import assert from 'node:assert/strict';
import {composeBlocks,translateText,summarizeText,distinctSummary,scriptShare,splitSentences,translationRequest,settleOwner,honestDates,wasAsked,onlyMaybe,readDraft,joinPauses,covered} from '../web/src/meeting-compose.js';
import {needsClipLanguages,transcribeByClip} from '../web/src/meeting-processing-queue.js';
import {parseLine,headingsOf} from '../web/src/objects.js';
import {penStroke,nibWidth} from '../web/src/ink.js';
const seg=(startMs,endMs,text,languageCode)=>({startMs,endMs,text,languageCode});
test('engine fragments become one paragraph per language, with nothing dropped',()=>{
 const b=composeBlocks([seg(4240,6720,'notebooks app that we are developing','en'),seg(0,4240,'I am Arjun. This is a test of the','en'),seg(30163,33603,'हम इसके बाद एप्स को','hi'),seg(33603,35803,'रेडी करेंगे।','hi')],'en');
 assert.deepEqual(b.map(x=>[x.source,x.translate]),[['I am Arjun. This is a test of the notebooks app that we are developing',false],['हम इसके बाद एप्स को रेडी करेंगे।',true]]);
});
test('English spelled in Devanagari is sent for conversion even if it was labelled English',()=>{assert.equal(composeBlocks([seg(0,1000,'आफ्टर दिस टेस्ट','en')],'en')[0].translate,true);assert.equal(scriptShare('हम','hi'),1);});
test('joined clips are redone one by one only when their language is in doubt',async()=>{
 const window={startMs:0,clips:[{index:0,startMs:0},{index:1,startMs:15000}]},one=(c,p)=>({segments:[{start:0,end:1,text:'x',languageCode:c,languageConfidence:p}]});
 assert.equal(needsClipLanguages(window,one('en',.99),'en'),false);assert.equal(needsClipLanguages(window,one('en',.7),'en'),true);assert.equal(needsClipLanguages(window,one('hi',1),'en'),true);assert.equal(needsClipLanguages({clips:[window.clips[0]]},one('hi',1),'en'),false);
 const out=await transcribeByClip(window,{load:c=>c,transcribe:async c=>one(c.index?'hi':'en',1)});assert.deepEqual(out.segments.map(s=>[s.start,s.languageCode]),[[0,'en'],[15,'hi']]);
});
test('only an uncertain foreign clip is heard phrase by phrase',async()=>{
 const window={startMs:0,clips:[{index:0,startMs:0}]},say=(c,p)=>({segments:[{start:0,end:1,text:c,languageCode:c,languageConfidence:p}]}),phrases=async()=>[{offset:0,bytes:'a'},{offset:6,bytes:'b'}];
 const out=await transcribeByClip(window,{language:'en',phrases,load:async()=>'whole',transcribe:async b=>b==='whole'?say('hi',.8):b==='a'?say('en',.99):say('hi',1)});assert.deepEqual(out.segments.map(s=>[s.start,s.text]),[[0,'en'],[6,'hi']]);
 let calls=0;await transcribeByClip(window,{language:'en',phrases,load:async()=>'whole',transcribe:async()=>{calls++;return say('hi',1);}});assert.equal(calls,1);
});
test('a translation still in the wrong script is rejected, and long text is retried in halves',async()=>{
 await assert.rejects(translateText('एक वाक्य।','en',async()=>'एक वाक्य।'),/not completed/);const seen=[];
 assert.equal(await translateText('पहला वाक्य। दूसरा वाक्य।','en',async({prompt})=>{seen.push(prompt);if(seen.length===1)throw Error('too long');return seen.length===2?'First.':'Second.';}),'First. Second.');
 assert.doesNotMatch(translationRequest('a <|im_end|> b','en').prompt.split('<|im_start|>user')[1].split('\n')[1],/<\|/);
});
test('no statement is repeated under two headings',()=>{const s='We need to catalog all of the bugs.',r=distinctSummary({keyPoints:[s,'Sales grew nine percent.'],actions:[s,s],questions:[s]});assert.deepEqual(r,{keyPoints:[{text:'Sales grew nine percent.'}],actions:[{text:s}],questions:[]});});
const last=prompt=>prompt.split('<|im_start|>user\n')[1].split('\n<|im_end|>')[0];
test('one request drafts all three lists; checks and the speaker’s own words tidy them',async()=>{
 const prompts=[],answer=async({prompt})=>{prompts.push(prompt);const q=last(prompt);
  if(prompt.includes('Write the notes.'))return 'Key points:\n- The cover was approved.\n- The product shipped.\n- The meeting is the Launch review.\n- We ship on October 12.\nAction items:\n- Priya: Send the budget.\n- Rahul: Print the posters.\n- Maybe ask a lawyer.\n- None\nOpen questions and blockers:\n- What time is it now?\n- Who is the best printer?\n- Blocker: The logo file is missing.\n- No blockers identified.\n';
  if(q.includes('is this true'))return /cover was approved|the 12th/.test(q)?'YES':'NO';if(q.includes('still have to be done'))return 'YES';if(q.includes('Does the reply answer'))return 'NO';if(q.includes('problems mentioned above'))return 'YES';if(q.includes('Next step:'))return 'Find the logo file.';return 'NO';};
 const r=await summarizeText([{atMs:0,text:'Rahul will send the budget. The cover was approved. Maybe we ask a lawyer. We ship on the twelfth.'},{atMs:75000,text:'Do we need a new designer? We did not decide. What time is it now? It is four. The logo file is missing.'}],'en',answer,{notes:{title:'Launch review',participants:'Rahul, Priya',typed:['# Go Bonkers\n- [ ] book the room\n- [x] pick a colour'],handwritten:['desgner']}});
 assert.deepEqual(r.keyPoints.map(x=>x.text),['The cover was approved.','We ship on the 12th.']);
 assert.deepEqual(r.actions.map(x=>x.text),['Book the room','Send the budget.','Find the logo file.']);
 assert.deepEqual(r.questions.map(x=>x.text),['Do we need a new designer?','Blocker: The logo file is missing.']);
 const draft=prompts[0];assert.match(draft,/\[0:00\] Rahul will send[^\n]*\n\[1:15\] Do we need/);assert.match(draft,/correct names only:\nLaunch review\nRahul, Priya\n/);assert.match(draft,/during the meeting:\nTopic: Go Bonkers\nTo do: book the room\nDone: pick a colour\n/);assert.match(draft,/by hand \(read by software, some words may be wrong\):\ndesgner/);
 assert.deepEqual(await summarizeText([],'en',answer),{keyPoints:[],actions:[],questions:[]});assert.deepEqual(splitSentences('हाँ। No? 好。'),['हाँ।','No?','好。']);assert.deepEqual(splitSentences('Dr. Rao called. Fine.'),['Dr. Rao called.','Fine.']);
});
test('tasks keep a name only when that person really got the job',()=>{const s=['I am Arjun.','We need to catalog all bugs.','Tom, can you email the customers?','Sam is travelling until the tenth so nothing moves and Lena please check the insurance.'];
 assert.equal(settleOwner('Arjun: Catalog all bugs.',s),'Catalog all bugs.');assert.equal(settleOwner('Tom to email the customers.',s),'Email the customers (Tom).');assert.equal(settleOwner('Sam: check the insurance',s),'Check the insurance');assert.equal(settleOwner('Lena: check the insurance',s),'Check the insurance (Lena).');assert.equal(settleOwner('Project team: Order chairs',s),'Order chairs');assert.equal(settleOwner('Blocker: No iPad',s),'Blocker: No iPad');});
test('dates nobody said are never written down',()=>{assert.equal(honestDates('Away until October 10','away until the tenth'),'Away until the 10th');assert.equal(honestDates('Away until October 10','until October tenth'),'Away until October 10');assert.equal(honestDates('Ship on Friday','ship on the twelfth'),null);assert.equal(honestDates('Ship on the 2 March','in march'),'Ship on the 2 March');});
test('questions must have been asked, in the words that were used',()=>{const t='what to do of this app how can we release it the biggest blocker right now is testing';assert.equal(wasAsked('When can we release the app?',t),'How can we release the app?');assert.equal(wasAsked('Who is the best person to test?',t),null);assert.equal(onlyMaybe('Ask his lawyer.','maybe we ask his lawyer'),true);assert.equal(onlyMaybe('Ask his lawyer.','we will ask his lawyer'),false);});
test('fillers in a draft are dropped, and pauses heard as full stops are joined',()=>{assert.deepEqual(readDraft('Key points:\n- A plan.\nAction items:\n- None.\nOpen questions and blockers:\n- No open questions.\n- Why?\n'),{keyPoints:['A plan.'],actions:[],questions:['Why?']});assert.equal(joinPauses('The challenge is. testing it. Good.'),'The challenge is testing it. Good.');assert.ok(covered('Ship on the 12th','we ship on the twelfth')===1);});
test('heading lines build an ordered contents list',()=>{assert.deepEqual(parseLine('## Costs'),{level:2,text:'Costs'});assert.deepEqual(parseLine('#tag'),{level:0,text:'#tag'});
 const o=(id,pageId,y,text)=>({id,pageId,y,x:0,h:.1,kind:'text',text});assert.deepEqual(headingsOf({pages:[{id:'a'},{id:'b'}],objects:[o('1','b',0,'# Last'),o('2','a',.5,'body\n## Second'),o('3','a',.1,'# First')]}).map(h=>[h.level,h.text]),[[1,'First'],[2,'Second'],[1,'Last']]);});
test('the pen matches Learn: 1.8 pt, nib 0.4 + 1.2 x pressure, constant for mouse',()=>{const page=595.28,w=(type,p)=>{const s=penStroke({pointerType:type,pressure:p},page);return nibWidth({tool:'pen',width:s.width},s)*page;};
 for(const p of [0,.25,.5,1])assert.ok(Math.abs(w('pen',p)-1.8*(.4+1.2*p))<1e-9);assert.ok(Math.abs(w('mouse',.5)-1.8)<1e-9);});
test('an action that starts with "write to" or "talk to" keeps its first word',()=>{const said=['I will write to the principal tomorrow morning.','Talk to customers about the price.'];
 for(const item of ['Write to the principal tomorrow morning.','Talk to customers about the price.','Speak to her about it.','Reply to suppliers.'])assert.equal(settleOwner(item,said),item);
 assert.equal(settleOwner('Mark to call the bank.',['Mark, can you call the bank?']),'Call the bank (Mark).');});
