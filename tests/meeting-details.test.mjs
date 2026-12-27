import test from 'node:test';
import assert from 'node:assert/strict';
import {composeBlocks,aboutMeeting} from '../web/src/meeting-compose.js';
import {meetingInfo} from '../web/src/meeting-header.js';
import {suggestions,betterSuggestions,joinNames,retainEdits,speakerOf,labelledText} from '../web/src/meeting-details.js';
import {structuredSectionLines} from '../web/src/section-export.js';
import {rosterRecord,assignmentFor} from '../web/src/meeting-speakers.js';

test('automatic heading and participants respect handwriting, typed values and deliberate clearing',()=>{
 const rows=[{text:'Hi, my name is Mira. I spoke to Alex.'},{text:"I'm Sam from design."}];
 const hint=suggestions({keyPoints:[{text:'We reviewed actuator sizing. Check on Friday.'}]},rows);
 assert.deepEqual(hint,{title:'Actuator sizing',participants:['Mira','Sam']});
 const records={meetingSummary:{item:{schema:3,suggestions:hint}}};
 assert.deepEqual(meetingInfo(records),{title:'Actuator sizing',participants:'Mira, Sam'});
 records.meetingInfo={header:{title:'Workshop',ink:{participants:['123']}}};
 assert.deepEqual(meetingInfo(records),{title:'Workshop',participants:''});
 records.meetingInfo.header={read:{participants:'Tara'},manual:{title:true}};
 assert.deepEqual(meetingInfo(records),{title:'',participants:'Tara'});
});
test('speaker switches split paragraphs, rename applies across a recording and one override survives',()=>{
 const rows=['Speaker 1','Speaker 2','Speaker 1'].map((speaker,i)=>({text:'Hello',startMs:i*1000,endMs:(i+1)*1000,speaker,speakerSuggested:true}));
 const blocks=composeBlocks(rows,'en').map(b=>({...b,recordingId:'first',text:b.source}));
 assert.equal(blocks.length,3);
 const records={meetingSpeakers:{a:{...rosterRecord('a','Nia'),alias:speakerOf(blocks[0],{}).alias},b:rosterRecord('b','Max')}};
 assert.equal(labelledText(blocks[2],records),'Nia: Hello');
 assert.equal(speakerOf({...blocks[0],recordingId:'later'},records).name,'Speaker 1');
 const other=assignmentFor(blocks[2],'b',records);
 records.meetingSpeakers.a.speakerName='Mira';
 assert.equal(labelledText(other,records),'Max: Hello');
 assert.equal(labelledText(blocks[0],records),'Mira: Hello');
 records.meetingTranscript={s1:{...rows[0],recordingId:'first'}};
 const old={recordingId:'first',text:'Edited',startMs:0,endMs:1000};
 assert.equal(labelledText(old,records),'Mira: Edited');
 assert.equal(labelledText({...old,speakerEdited:true},records),'Edited');
});
test('resumed notes preserve curated lists and export the updated combined meeting once',()=>{
 const prior={schema:3,generatedAt:1,keyPoints:[{text:'Keep this'}],actions:[{text:'Old task'}],edited:true,editedParts:['keyPoints']};
 const next=retainEdits({schema:3,generatedAt:2,keyPoints:[{text:'Overwrite'}],actions:[{text:'New task'}]},prior);
 const lines=structuredSectionLines({type:'meeting',records:{meetingSummary:{first:prior,next},meetingText:{a:{recordingId:'first',text:'Testing',startMs:0,speakerLabel:'Sam'}}}});
 assert.equal(lines.filter(s=>s.includes('Keep this')).length,1);
 assert.ok(lines.some(s=>s.includes('New task'))&&lines.some(s=>s.includes('Sam: Testing')));
 assert.ok(!lines.some(s=>/Overwrite|Old task/.test(s)));
});
test('the model gives a title and the names of those present, and only names that were said',async()=>{
 const parts=[{atMs:0,text:'Hi Priya. The spring catalogue has a blue cover.'},{atMs:9000,text:'Rahul, can you send the budget to Lena?'}],asked=[];
 const say=(answer,there=/Priya|Rahul/)=>async({prompt})=>{const about=/^Is (.+) one of the people speaking/m.exec(prompt);if(!about)return answer;asked.push(about[1]);return there.test(about[1])?'YES':'NO';};
 assert.deepEqual(await aboutMeeting(parts,'en',say('Title: "Spring catalogue and budget"\nParticipants: Priya, Rahul, Lena, Olga, None')),{title:'Spring catalogue and budget',participants:['Priya','Rahul']});
 assert.deepEqual(asked,['Priya','Rahul','Lena']);
 // A subject nobody spoke of, and no names at all.
 assert.deepEqual(await aboutMeeting(parts,'en',say('Title: Quarterly football tournament\nParticipants: None')),{title:'',participants:[]});
 assert.deepEqual(await aboutMeeting([],'en',()=>{throw Error('nothing to ask');}),{title:'',participants:[]});
 assert.deepEqual(joinNames(['Mira','Sam'],['mira shah','Lee']),['mira shah','Sam','Lee']);
 assert.deepEqual(betterSuggestions(null,{title:'Plain',participants:['Sam']}),{title:'Plain',participants:['Sam']});
 assert.deepEqual(betterSuggestions({title:'Better',participants:['Lee']},{title:'Plain',participants:['Sam']}),{title:'Better',participants:['Sam','Lee']});
});
