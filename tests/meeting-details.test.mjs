import test from 'node:test';
import assert from 'node:assert/strict';
import {composeBlocks} from '../web/src/meeting-compose.js';
import {meetingInfo} from '../web/src/meeting-header.js';
import {suggestions,retainEdits,speakerOf,labelledText} from '../web/src/meeting-details.js';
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
