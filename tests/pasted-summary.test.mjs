import test from 'node:test';import assert from 'node:assert/strict';import {parseSummary,suspicion,filePasted,firstLines,transcriptToCopy,modelDoubts} from '../web/src/pasted-summary.js';
const transcript="We are going to launch the notebooks app today. The only big challenge is testing everything before launch. We need to catalog all bugs and fix them. We can find an iPad in another three days. Tom will email the customers.",t=l=>l.map(x=>x.text);
test('the copied text asks for our three headings and carries the timed words',()=>{const c=transcriptToCopy({title:'Launch',participants:'Tom',when:'Saturday',language:'en',lines:[{atMs:0,text:'Hello.'},{atMs:75000,text:'Bye.'}]});assert.match(c,/in English/);for(const h of ['Key points','Action items','Open questions'])assert.ok(c.includes('\n'+h));assert.match(c,/Meeting: Launch\nDate: Saturday\nParticipants: Tom\n\nTranscript:\n\[0:00\] Hello\.\n\[1:15\] Bye\./);});
test("Claude's usual answers land in the right lists",async()=>{
 const a=await filePasted("Here's the summary:\n\n## Key points\n- The app **launches today**.\n- An iPad is available in 3 days\n\n## Action items\n1. Catalog all bugs\n2. [ ] Email the customers — Tom\n- Fix:\n  - login crash\n  - sync error\n\n**Open questions**\n* Who tests on iPad?\n* Blocker: testing is not finished\n\nLet me know if you'd like changes!");
 assert.deepEqual(t(a.keyPoints),['The app launches today.','An iPad is available in 3 days']);assert.deepEqual(t(a.actions),['Catalog all bugs','Email the customers — Tom','Fix: login crash','Fix: sync error']);assert.deepEqual(t(a.questions),['Who tests on iPad?','Blocker: testing is not finished']);
 const b=await filePasted('Key points: launch is today\nNext steps:\n- Fix bugs\nBlockers\n- No iPad yet\nDecisions\n- Ship on the 12th\nOpen questions\nNone');assert.deepEqual([t(b.keyPoints),t(b.actions),t(b.questions)],[['launch is today','Ship on the 12th'],['Fix bugs'],['Blocker: No iPad yet']]);
 const c=await filePasted('### ✅ Action items\n| # | Task | Owner | Due |\n|---|------|:-----:|-----|\n| 1 | Email customers | Tom | Friday |\n| 2 | Fix bugs | — | TBD |');assert.deepEqual(t(c.actions),['Email customers (Tom, Friday)','Fix bugs']);});
test('text without headings is sorted, by the local model where it is there',async()=>{
 const text='The app launches today. Tom will email the customers. Who can lend an iPad? The team sounded upbeat about it all.';const plain=await filePasted(text);assert.deepEqual([t(plain.actions),t(plain.questions)],[['Tom will email the customers.'],['Who can lend an iPad?']]);assert.equal(plain.keyPoints.length,2);
 const asked=[],smart=await filePasted(text,{generate:async({prompt})=>{asked.push(prompt);return prompt.includes('upbeat')?'CHAT':'FACT';}});assert.deepEqual(t(smart.keyPoints),['The app launches today.']);assert.equal(asked.length,2);});
test('a wrong paste is noticed, and a right one is not',async()=>{
 const good='Key points\n- Launch of the notebooks app is today\n- Testing is the challenge\nAction items\n- Catalog and fix bugs';assert.equal(suspicion(good,{transcript}),null);
 for(const [text,why] of [['https://example.com/x',/short/],['Dear Anna, your parcel with the winter boots has been delivered to the neighbour at number twelve. Kind regards, the courier.',/not seem to be about/],['Key points\n- Rice needs twenty minutes\n- Add salt and butter at the end',/not seem to be about/],[transcriptToCopy({language:'en',lines:[{atMs:0,text:transcript}]}),/transcript you copied/],['x'.repeat(50000),/too long/]])assert.match(suspicion(text,{transcript})||'',why,text.slice(0,40));
 assert.deepEqual(firstLines('\n  Dear Anna,\n\nyour parcel '+'x'.repeat(200)+'\nthird'),['Dear Anna,','your parcel '+'x'.repeat(127)+'…']);assert.equal(await modelDoubts('a','b',async()=>'YES'),false);assert.equal(await modelDoubts('a','b',async()=>'NO'),true);});
test('a blocker without a heading is an open question, a task about one is not',async()=>{
 const r=await filePasted('The court is blocked until the file arrives. Fix the blocked drain before Monday. The hearing moves to next week.');
 assert.deepEqual(r.questions.map(i=>i.text),['The court is blocked until the file arrives.']);assert.deepEqual(r.actions.map(i=>i.text),['Fix the blocked drain before Monday.']);assert.deepEqual(r.keyPoints.map(i=>i.text),['The hearing moves to next week.']);
});
test('a title and the participants come along with a pasted summary, and are asked for only when missing',async()=>{
 const body='\n\n## Key points\n- The app launches today\n\n## Action items\n- Email the customers\n';
 for(const head of ['Title: Notebooks app launch\nParticipants: Tom, Asha and Lee','**Title:** Notebooks app launch\n**Participants:** Tom, Asha, Lee','## Title\nNotebooks app launch\n\n## Participants\n- Tom\n- Asha\n- Lee']){
  const r=await filePasted(head+body);assert.deepEqual(r.about,{title:'Notebooks app launch',participants:['Tom','Asha','Lee']},head);assert.deepEqual([t(r.keyPoints),t(r.actions)],[['The app launches today'],['Email the customers']],head);}
 assert.deepEqual((await filePasted('Participants: None'+body)).about,{title:'',participants:[]});
 const lines=[{atMs:0,text:'Hello.'}];assert.match(transcriptToCopy({language:'en',lines}),/Start with a line "Title:".*"Participants:"/);
 const named=transcriptToCopy({title:'Launch',language:'en',lines});assert.doesNotMatch(named,/"Title:"/);assert.match(named,/"Participants:"/);
 assert.doesNotMatch(transcriptToCopy({title:'Launch',participants:'Tom',language:'en',lines}),/Start with/);
});
