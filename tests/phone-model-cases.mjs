// Prints exactly what the app would ask Gemma on a phone, for phone-model-check.py.
import {readFileSync} from 'node:fs';
import {draftRequest,translationRequest,keyPointRequest} from '../web/src/meeting-compose.js';
import {chatParts,readingRequest,selectionRequest} from '../web/src/phone-gemma.js';
import {grammarRegex} from '../web/src/grammar-regex.js';
import {prepareRecognition} from '../web/src/handwriting.js';
const text=(name,r,expect)=>({name,...chatParts(r.prompt),regex:grammarRegex(r.grammar),expect});
const cafe='[0:00] Good morning everyone. This is the weekly meeting of the Harbor cafe. We decided to open the second shop on the fourth of May.\n[0:12] That is good news. Maya will call the bank about the loan by Friday.\n[0:20] Tom will send the new menu to the printer tomorrow.\n[0:27] The oven is still broken. Nobody has found a repair company for the oven yet.\n[0:35] Should we close on Mondays during the winter? We have not decided that yet.';
const choir='[0:00] Welcome to the choir committee. The concert moves from the tenth to the seventeenth of June because the hall is being painted.\n[0:14] Ticket sales are at one hundred and forty, up from ninety last month.\n[0:22] Ines will book the piano tuner this week. Karl has already sent the posters.\n[0:31] We still do not know who will drive the van. Can someone ask Peter?\n[0:40] The price of a ticket stays at twelve euros.';
const cases=[
 text('notes: cafe',draftRequest(cafe,'en',5),{all:['May','bank','Maya','menu','Tom','oven'],lines:3}),
 text('notes: choir',draftRequest(choir,'en',5),{all:['17|seventeen','140|one hundred','piano','Ines','van'],none:['Karl will']}),
 text('notes in German',draftRequest(choir,'de',5),{all:['Juni','140|hundertvierzig','Ines']}),
 text('key points: cafe',keyPointRequest(cafe,'en',3),{all:['May']}),
 text('Hindi to English',translationRequest('हम नया मेन्यू कल प्रिंटर को भेजेंगे। ओवन अभी भी खराब है।','en'),{all:['menu','printer','oven','tomorrow']}),
 text('English to Hindi',translationRequest('The oven is still broken. Tom will send the menu tomorrow.','hi'),{all:['ओवन','मेन']}),
 {name:'sources',...selectionRequest([{id:'s1',source:'transcript',text:'The group approved releasing the new editor.'},{id:'s2',source:'typed-note',text:'Aman will test the tablet by Friday.'},{id:'s3',source:'transcript',text:'Open question: which scanner format should we use?'},{id:'s4',source:'transcript',text:'The chairs are blue.'}]),expect:{all:['"decisions": ?\\["s1"','"actions": ?\\["s2"','"questions": ?\\["s3"']}},
];
const lines=JSON.parse(readFileSync(new URL('./fixtures/handwriting-lines.json',import.meta.url)));
for(const l of lines){const p=prepareRecognition(l.strokes.map(s=>({width:.0035,points:s.map(([x,y])=>({x,y}))})));cases.push({name:'handwriting: '+l.text,...readingRequest('en-US'),ink:{width:p.width,height:p.height,strokes:p.strokes.map(s=>({width:s.width,points:s.points.map(q=>[q.x,q.y])}))},expect:{text:l.text}});}
// A little house and a sum: neither is writing, so neither may become words.
const house=[[[.2,.5],[.2,.3],[.35,.2],[.5,.3],[.5,.5],[.2,.5]],[[.3,.5],[.3,.4],[.38,.4],[.38,.5]]];
{const p=prepareRecognition(house.map(s=>({width:.0035,points:s.map(([x,y])=>({x,y}))})));cases.push({name:'a drawing',...readingRequest('en-US'),ink:{width:p.width,height:p.height,strokes:p.strokes.map(s=>({width:s.width,points:s.points.map(q=>[q.x,q.y])}))},expect:{text:'NONE'}});}
console.log(JSON.stringify(cases));
