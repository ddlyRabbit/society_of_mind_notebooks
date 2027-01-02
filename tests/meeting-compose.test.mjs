import test from 'node:test';import assert from 'node:assert/strict';
import {composeBlocks,translateText,summarizeText,distinctSummary,scriptShare,splitSentences,translationRequest,settleOwner,honestDates,draftRequest,onlyMaybe,readDraft,joinPauses,covered,untranslatedNote} from '../web/src/meeting-compose.js';
import {parseLine,headingsOf} from '../web/src/objects.js';
import {penStroke,nibWidth} from '../web/src/ink.js';
const seg=(startMs,endMs,text,languageCode)=>({startMs,endMs,text,languageCode});
test('engine fragments become one paragraph per language, with nothing dropped',()=>{
 const b=composeBlocks([seg(4240,6720,'notebooks app that we are developing','en'),seg(0,4240,'I am Arjun. This is a test of the','en'),seg(30163,33603,'हम इसके बाद एप्स को','hi'),seg(33603,35803,'रेडी करेंगे।','hi')],'en');
 assert.deepEqual(b.map(x=>[x.source,x.translate]),[['I am Arjun. This is a test of the notebooks app that we are developing',false],['हम इसके बाद एप्स को रेडी करेंगे।',true]]);
});
test('English spelled in Devanagari is sent for conversion even if it was labelled English',()=>{assert.equal(composeBlocks([seg(0,1000,'आफ्टर दिस टेस्ट','en')],'en')[0].translate,true);assert.equal(scriptShare('हम','hi'),1);});
test('a transcript says which parts are not in English yet, and what to do',()=>{
 const b=[{text:'Good morning.',language:'en'},{text:'हम सोमवार को मिलेंगे।',language:'hi',untranslated:true},{text:'Wir gehen.',language:'de',untranslated:true}];
 assert.equal(untranslatedNote([b[0],{...b[1],edited:true}],{writes:false}),'');assert.match(untranslatedNote(b,{writes:false,state:'unsupported'}),/^The Hindi and German parts are not in English yet\. This device cannot translate\..*computer.*Copy transcript/);
 assert.match(untranslatedNote(b,{writes:false,state:'off'}),/Local AI is off/);assert.match(untranslatedNote(b,{writes:false,state:'download'}),/once it is downloaded/);assert.doesNotMatch(untranslatedNote([{...b[1],language:'mr'}]),/English parts/);
});
test('a translation still in the wrong script is rejected, and long text is retried in halves',async()=>{
 await assert.rejects(translateText('एक वाक्य।','en',async()=>'एक वाक्य।'),/not completed/);const seen=[];
 assert.equal(await translateText('पहला वाक्य। दूसरा वाक्य।','en',async({prompt})=>{seen.push(prompt);if(seen.length===1)throw Error('too long');return seen.length===2?'First.':'Second.';}),'First. Second.');
 assert.doesNotMatch(translationRequest('a <|im_end|> b','en').prompt.split('<|im_start|>user')[1].split('\n')[1],/<\|/);
});
test('no statement is repeated under two headings',()=>{const s='We need to catalog all of the bugs.',r=distinctSummary({keyPoints:[s,'Sales grew nine percent.'],actions:[s,s]});assert.deepEqual(r,{keyPoints:[{text:'Sales grew nine percent.'}],actions:[{text:s}]});});
const last=prompt=>prompt.split('<|im_start|>user\n')[1].split('\n<|im_end|>')[0];
test('one request drafts both lists; checks and the speaker’s own words tidy them',async()=>{
 const prompts=[],answer=async({prompt})=>{prompts.push(prompt);const q=last(prompt);
  if(prompt.includes('Summarize the meeting'))return JSON.stringify({keyPoints:['The cover was approved.','The product shipped.','The meeting is the Launch review.','We ship on October 12.','The logo file is missing.'],actions:['Priya: Send the budget.','Rahul: Print the posters.','Maybe ask a lawyer.','None']});
  if(q.includes('is this true'))return /"The cover was approved|"We ship on the 12th|"The logo file is missing/.test(q)?'YES':'NO';if(q.includes('still pending'))return 'YES';return 'NO';};
 const r=await summarizeText([{atMs:0,text:'Rahul will send the budget. The cover was approved. Maybe we ask a lawyer. We ship on the twelfth.'},{atMs:75000,text:'Do we need a new designer? We did not decide. What time is it now? It is four. The logo file is missing.'}],'en',answer,{notes:{title:'Launch review',participants:'Rahul, Priya',typed:['# Go Bonkers\n- [ ] book the room\n- [x] pick a colour'],handwritten:['desgner']}});
 assert.deepEqual(r.keyPoints.map(x=>x.text),['The cover was approved.','We ship on the 12th.','The logo file is missing.']);
 assert.deepEqual(r.actions.map(x=>x.text),['Book the room','Send the budget.']);
 assert.equal('questions' in r,false);assert.doesNotMatch(prompts.join(' '),/Next step:|Does the reply answer/);
 const draft=prompts[0];assert.match(draft,/\[0:00\] Rahul will send[^\n]*\n\[1:15\] Do we need/);assert.match(draft,/correct names only:\nLaunch review\nRahul, Priya\n/);assert.match(draft,/during the meeting:\nTopic: Go Bonkers\nTo do: book the room\nDone: pick a colour\n/);assert.match(draft,/by hand \(read by software, some words may be wrong\):\ndesgner/);
 assert.deepEqual(await summarizeText([],'en',answer),{keyPoints:[],actions:[]});assert.deepEqual(splitSentences('हाँ। No? 好。'),['हाँ।','No?','好。']);assert.deepEqual(splitSentences('Dr. Rao called. Fine.'),['Dr. Rao called.','Fine.']);
});
test('tasks keep a name only when that person really got the job',()=>{const s=['I am Arjun.','We need to catalog all bugs.','Tom, can you email the customers?','Sam is travelling until the tenth so nothing moves and Lena please check the insurance.'];
 assert.equal(settleOwner('Arjun: Catalog all bugs.',s),'Catalog all bugs.');assert.equal(settleOwner('Tom to email the customers.',s),'Email the customers (Tom).');assert.equal(settleOwner('Sam: check the insurance',s),'Check the insurance');assert.equal(settleOwner('Lena: check the insurance',s),'Check the insurance (Lena).');assert.equal(settleOwner('Project team: Order chairs',s),'Order chairs');assert.equal(settleOwner('Blocker: No iPad',s),'Blocker: No iPad');});
test('dates nobody said are never written down',()=>{assert.equal(honestDates('Away until October 10','away until the tenth'),'Away until the 10th');assert.equal(honestDates('Away until October 10','until October tenth'),'Away until October 10');assert.equal(honestDates('Ship on Friday','ship on the twelfth'),null);assert.equal(honestDates('Ship on the 2 March','in march'),'Ship on the 2 March');});
test('ideas alone are not commitments',()=>{assert.equal(onlyMaybe('Ask his lawyer.','maybe we ask his lawyer'),true);assert.equal(onlyMaybe('Ask his lawyer.','we will ask his lawyer'),false);});
test('fillers in a draft are dropped, and pauses heard as full stops are joined',()=>{assert.deepEqual(readDraft('{"keyPoints":["A plan."],"actions":["None.","Check the…"]}'),{keyPoints:['A plan.'],actions:[]});assert.throws(()=>readDraft('{"keyPoints":[],"actions":[],"questions":[]}'));assert.match(draftRequest('x','en').prompt,/completed or canceled/);assert.equal(joinPauses('The challenge is. testing it. Good.'),'The challenge is testing it. Good.');assert.ok(covered('Ship on the 12th','we ship on the twelfth')===1);});
test('heading lines build an ordered contents list',()=>{assert.deepEqual(parseLine('## Costs'),{level:2,text:'Costs'});assert.deepEqual(parseLine('#tag'),{level:0,text:'#tag'});
 const o=(id,pageId,y,text)=>({id,pageId,y,x:0,h:.1,kind:'text',text});assert.deepEqual(headingsOf({pages:[{id:'a'},{id:'b'}],objects:[o('1','b',0,'# Last'),o('2','a',.5,'body\n## Second'),o('3','a',.1,'# First')]}).map(h=>[h.level,h.text]),[[1,'First'],[2,'Second'],[1,'Last']]);});
test('the pen matches Learn: 1.8 pt, nib 0.4 + 1.2 x pressure, constant for mouse',()=>{const page=595.28,w=(type,p)=>{const s=penStroke({pointerType:type,pressure:p},page);return nibWidth({tool:'pen',width:s.width},s)*page;};
 for(const p of [0,.25,.5,1])assert.ok(Math.abs(w('pen',p)-1.8*(.4+1.2*p))<1e-9);assert.ok(Math.abs(w('mouse',.5)-1.8)<1e-9);});
test('an action that starts with "write to" or "talk to" keeps its first word',()=>{const said=['I will write to the principal tomorrow morning.','Talk to customers about the price.'];
 for(const item of ['Write to the principal tomorrow morning.','Talk to customers about the price.','Speak to her about it.','Reply to suppliers.'])assert.equal(settleOwner(item,said),item);
 assert.equal(settleOwner('Mark to call the bank.',['Mark, can you call the bank?']),'Call the bank (Mark).');});
test('explicit promises survive a false negative, requests and later cancellations do not',async()=>{
 const draft={keyPoints:['Ticket sales reached 140, up from 90.'],actions:['Maya will call the bank by Friday.','Someone needs to ask Peter.','Ana will send the letter.']};
 const answer=async({prompt})=>prompt.includes('Summarize the meeting')?JSON.stringify(draft):prompt.includes('is this true')?'YES':'NO';
 const text='Ticket sales reached one hundred and forty, up from ninety. Maya will call her bank by Friday. Can someone ask Peter? Ana will send the letter. Cancel the letter, Ana.';
 const s=await summarizeText([{atMs:0,text}],'en',answer);
 assert.deepEqual(s.actions,[{text:'Call the bank by Friday (Maya).'}]);assert.equal(s.keyPoints[0].text,draft.keyPoints[0]);
});
