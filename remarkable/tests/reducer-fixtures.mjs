import {reduceEvents} from '../../web/src/library.js';
import {reduceFolders} from '../../web/src/folder-model.js';
import {writeFile,readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const evt=(docId,id,clock,kind,payload)=>({docId,id,clock,kind,payload});
const p=id=>({id,template:'ruled'});
const sec=(op,id,extra)=>({sectionV1:{v:1,op,id,...extra}});
const meeting=[
 evt('meeting-doc','m1',1,'create',{type:'notebook',title:'Planning 📝',pages:[p('p1')]}),
 evt('meeting-doc','m2',2,'patch',sec('create','meeting-1',{title:'Client',type:'meeting',pageId:'p1',afterId:null})),
 evt('meeting-doc','m3',3,'patch',sec('record','meeting-1',{collection:'meetingTranscriptBlocks',recordId:'b1',value:{recordingId:'rec-1',startMs:0,text:'Hello नमस्ते'}})),
 evt('meeting-doc','m4',4,'patch',sec('record','meeting-1',{collection:'meetingSummaries',recordId:'rec-1',value:{recordingId:'rec-1',schema:2,keyPoints:[{text:'Reviewed scope'}],actions:[],questions:[]}})),
 evt('meeting-doc','m5',5,'patch',{folderV1:{v:1,id:'f1'}}),
 evt('meeting-doc','m6',6,'object-add',{object:{id:'o1',pageId:'p1',kind:'text',x:.1,y:.1,w:.8,h:.2,text:'Typed note',color:'#000000',fontSize:.02,fontFamily:'system',bold:false,italic:false,align:'left'}})
];
const actualFont=(await import('../../web/src/fonts.js')).FONTS;meeting[5].payload.object.fontFamily=Object.keys(actualFont)[0];
const locked=[evt('locked','l1',1,'create',{type:'notebook',title:'Private',pages:[p('lpage')]}),evt('locked','l2',2,'patch',{lock:{action:'lock'}})];
const trashed=[evt('trash','t1',1,'create',{type:'notebook',title:'Trashed',pages:[p('tpage')]}),evt('trash','t2',2,'patch',{trash:{scope:'document',action:'trash'}})];
const course=[evt('course-test','c1',1,'create',{type:'notebook',title:'Course',course:{courseId:'c1',courseTitle:'Course'},pages:[]}),evt('course-test','c2',2,'course-template',{pages:[{id:'section-d1',template:'ruled',context:{courseId:'c1',courseTitle:'Course',dayId:'d1',dayTitle:'Day 1',sourceUrl:'https://learn.societyofmind.co/c++/?course=c1&item=x'}}]})];
const folders=[{v:1,id:'fe1',folderId:'f1',clock:1,op:'create',name:'Client'},{v:1,id:'fe2',folderId:'f1',clock:2,op:'lock',lock:{salt:'a'.repeat(32),hash:'b'.repeat(64),rounds:600000}}];
const groups={meeting,locked,trashed,course,folders};
const expected=Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,k==='folders'?reduceFolders(v):reduceEvents(v)]));
if(process.argv[2]==='generate')await writeFile(process.argv[3],JSON.stringify(groups));
else {const result=JSON.parse(await readFile(process.argv[3],'utf8'));assert.deepEqual(result,expected);console.log('Production shared reducers match native Qt data for meeting, typed note, lock, trash, course link and folder lock.');}
