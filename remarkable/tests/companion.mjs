// Exercise the same persisted records as the mobile, desktop and browser clients.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { pack, unpack } from '../../web/src/notebook-files.js';
import { encodeOps } from '../../web/src/ink.js';
import { sha256, reduceEvents } from '../../web/src/library.js';
import { labelledText, suggestedFields } from '../../web/src/meeting-details.js';

const paper = {width:419.53,height:595.28,spacing:15,margin:23,color:'#fff1dc'};
const records = new Map();
function add(kind, payload) {
    const clock = records.size + 1, id = 'e' + clock;
    records.set('m/team/'+id+'.json', Buffer.from(JSON.stringify({docId:'team',id,clock,kind,payload})));
}
function save(collection, recordId, value) {
    add('patch', {sectionV1:{v:1,id:'meeting',op:'record',collection,recordId,value}});
}
add('create', {type:'notebook',title:'Review',pages:[{id:'p1',template:'blank'},{id:'p2',template:'blank'}]});
add('patch', {notebookPaper:{template:'ruled',paper}});
add('patch', {sectionV1:{v:1,id:'meeting',op:'create',title:'Meeting',type:'meeting',pageId:'p1',afterId:null}});
save('meetingSessions','rec',{state:'stopped',startedAt:1000,elapsedMs:4100});
save('meetingText','line',{recordingId:'rec',speakerId:'a',startMs:1000,endMs:2000,text:'Ready'});
save('meetingSpeakers','a',{speakerId:'a',speakerName:'Speaker 1'});
save('meetingSummary','rec',{recordingId:'rec',schema:2,generatedAt:5000,suggestions:{title:'Design review',participants:['Lee']},keyPoints:[{text:'Approved'}]});
save('meetingSpeakers','a',{speakerId:'a',speakerName:'Maya'});
const file = process.argv[3];
if (process.argv[2]==='large') {
    // Real compressed WINK data, heavy enough to exceed the Drive threshold.
    let seed=123;
    const sample=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const points=Array.from({length:90000},()=>({x:sample(),y:sample(),pressure:sample()}));
    const bytes=await encodeOps([{doc:'team',page:'p1',kind:'add',id:'s',time:100,
        stroke:{id:'s',tool:'pen',color:'#112233',width:.003,points}}]);
    records.set('i/team/p1/'+(await sha256(bytes)).slice(0,32)+'.bin',bytes);
    const data=await pack(records);
    assert.ok(data.length>1024*1024);
    await writeFile(file,data);
} else if (process.argv[2]==='generate') {
    await writeFile(file,await pack(records));
} else {
    const back = await unpack(await readFile(file),'team');
    for (const [path,bytes] of records) assert.deepEqual(Buffer.from(back.get(path)), bytes);
    const doc = reduceEvents([...back.values()].map(bytes=>JSON.parse(Buffer.from(bytes).toString())));
    assert.equal(doc.pages.length,3);
    for (const pg of doc.pages) {
        assert.equal(pg.template,'grid');
        assert.deepEqual(pg.paper,paper);
    }
    const data = doc.sections.find(s=>s.id==='meeting').records;
    assert.equal(labelledText(data.meetingText.line,data),'Maya: Ready');
    assert.deepEqual(suggestedFields(data),{title:'Design review',participants:'Lee, Maya'});
    console.log('Companion → tablet → companion paper, meeting names and untouched source records passed.');
}
