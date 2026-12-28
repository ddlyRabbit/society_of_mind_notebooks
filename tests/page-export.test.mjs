// A notebook's PDF looks like the notebook: the name at the start, a meeting where it stands in its page, the page cut
// there and going on below. What is empty at the end is left out.
import test from 'node:test';import assert from 'node:assert/strict';
import {PDFDocument} from '../web/vendor/pdf-lib.mjs';
import {layOut,composeNotebook,blocksOf,structuredSectionLines} from '../web/src/section-export.js';
import {WIDE,wrap,blockContent,blockRows} from '../web/src/page-blocks.js';
const H=842,W=595,row=(h,more={})=>({h,panels:[{id:'c'}],...more}),card=(n,h=40)=>[{h:20,space:true},...Array.from({length:n},()=>row(h)),{h:20,space:true}],k=W/WIDE,page=(pieces,number=0)=>({number,width:W,height:H,pieces});
test('a page without a card is copied as it is',()=>assert.deepEqual(layOut([page([{from:0,to:1}],3)]),[{copy:3}]));
test('a short card stands between the two halves of its page, on one sheet',()=>{
 const [s,...more]=layOut([page([{from:0,to:.4},{rows:card(3)},{from:.4,to:1}])]);assert.equal(more.length,0);assert.deepEqual(s.cuts.map(c=>[c.from,c.to]),[[0,.4],[.4,1]]);
 const tall=160*k;assert.equal(s.cuts[0].at,0);assert.ok(Math.abs(s.rows[0].at-H*.4)<.01);assert.ok(Math.abs(s.cuts[1].at-(H*.4+tall))<.01);assert.ok(Math.abs(s.h-(H+tall))<.01,'nothing is squeezed: the sheet is as tall as what stands on it');
});
test('a long card goes on over sheets of the usual height, and the paper below it follows where it ends',()=>{
 const sheets=layOut([page([{from:0,to:.5},{rows:card(90)},{from:.5,to:1}])]);assert.ok(sheets.length>=4);for(const s of sheets.slice(0,-1))assert.equal(s.h,H);
 assert.deepEqual(sheets[0].cuts.map(c=>c.to),[.5]);const last=sheets.at(-1);assert.deepEqual(last.cuts.map(c=>c.from),[.5]);assert.ok(last.cuts[0].at>=last.rows.at(-1).at,'below the last line');assert.ok(last.h<=H*1.5+.01);
 assert.equal(sheets.flatMap(s=>s.rows).filter(r=>r.row.panels).length,90,'every line once');for(const s of sheets)for(const {row,at} of s.rows)assert.ok(at+row.h*k<=s.h+.01);
});
test('a heading is never the last thing on a sheet, and a card with no room for its head starts on the next',()=>{
 const rows=[{h:20,space:true},...Array.from({length:60},(_,i)=>row(40,{keep:i%6===0}))],sheets=layOut([page([{rows}])]);for(const s of sheets.slice(0,-1))assert.ok(!s.rows.at(-1).row.keep);
 const low=layOut([page([{from:0,to:.9},{rows:card(4)},{from:.9,to:1}])]);assert.equal(low.length,2);assert.ok(Math.abs(low[0].h-H*.9)<.01,'no blank rest');assert.deepEqual(low[1].cuts.map(c=>c.from),[.9]);
});
test('no box leaves only its foot on the next sheet, wherever the card begins',()=>{
 const pen={width:(s,size)=>s.length*size*.5},s=section('s','meeting','p1',meeting(.2,'p1',9));for(let y=0;y<1;y+=.013)for(const sheet of layOut([page([...(y?[{from:0,to:y}]:[]),{rows:blockRows(pen,s,0)},{from:y,to:1}])])){
  const boxes=new Map();for(const {row} of sheet.rows)for(const p of row.panels||[])boxes.set(p.id,(boxes.get(p.id)||false)||!!row.draw);for(const [id,words] of boxes)assert.ok(words,id+' without words on a sheet, card at '+y);}
});
const section=(id,type,pageId,records)=>({id,type,title:type==='meeting'?'Meeting · Sunday':'List',pageIds:[pageId],records});
const meeting=(y,pageId,words=2)=>({blockLayout:{position:{pageId,y}},meetingInfo:{header:{title:'Harbour plan',participants:'Mira, Sam'}},meetingSessions:{r:{recordingId:'r',state:'stopped',startedAt:1700000000000,elapsedMs:61000}},meetingSummary:{r:{recordingId:'r',schema:3,generatedAt:1,keyPoints:[{text:'The pier is safe.'}],actions:[{text:'Order ropes.'}],questions:[]}},meetingText:Object.fromEntries(Array.from({length:words},(_,i)=>['r-'+i,{recordingId:'r',index:i,startMs:i*5000,text:'Words number '+i+'.',speakerLabel:i%2?'Sam':'Mira'}]))});
const blank=async n=>{const pdf=await PDFDocument.create();for(let i=0;i<n;i++)pdf.addPage([W,H]).drawRectangle({x:0,y:0,width:W,height:H});return pdf.save();},notebook=(pages,sections)=>({id:'n',type:'notebook',title:'Field notes',pages:Array.from({length:pages},(_,i)=>({id:'p'+(i+1)})),objects:[],sections});
const sizes=async b=>(await PDFDocument.load(b)).getPages().map(p=>Math.round(p.getHeight()));
test('the whole notebook, one page, or one without a meeting',async()=>{
 const doc=notebook(3,[section('s','meeting','p3',meeting(.4,'p2'))]);assert.deepEqual([...blocksOf(doc).keys()],['p2'],'where it was put, not the page it was made with');
 const all=await sizes(await composeNotebook(await blank(2),doc,[1,2],{whole:true,contents:[{number:'1',level:1,text:'Harbour plan',when:'Sunday'}],lowest:[.5,.3]}));assert.equal(all.length,2);assert.ok(all[0]>H,'the name stands above the first page');assert.ok(all[1]<H*1.2);
 // The same with writing below the meeting: that half of the page is there too.
 const below=await sizes(await composeNotebook(await blank(2),doc,[1,2],{whole:true,lowest:[.5,.9]}));assert.ok(below[1]>all[1]+H*.5||below.length===3);
 assert.deepEqual(await sizes(await composeNotebook(await blank(1),doc,[1],{whole:false})),[H+Math.round((30+50+22)*k)]);
 const plain=await blank(1);assert.equal(await composeNotebook(plain,doc,[3],{whole:false}),plain,'a later page without a meeting stays the very same');const pdf={...doc,type:'pdf'};assert.equal(await composeNotebook(plain,pdf,[1]),plain);
});
test('a meeting below the last page comes last, and only with the whole notebook',async()=>{
 const doc=notebook(2,[section('s','meeting','p2',meeting(0,'@end',120))]);const all=await sizes(await composeNotebook(await blank(2),doc,[1,2],{lowest:[1,1]}));assert.ok(all.length>=5);assert.equal((await sizes(await composeNotebook(await blank(1),doc,[2],{whole:false}))).length,1);
});
test('what a card says: date, length, every line in order, lists and times; nothing internal',()=>{
 const c=blockContent(section('s','meeting','p1',meeting(.2,'p1',3)));assert.equal(c.title,'Harbour plan');assert.match(c.when,/2023.* · 1:01$/);assert.deepEqual(c.words.map(w=>[w.at,w.who]),[[0,'Mira'],[5000,'Sam'],[10000,'Mira']]);
 const lines=structuredSectionLines(section('t','tasks','p1',{tasks:{a:{title:'Buy rope',complete:true,order:2},b:{title:'Call Mira',assignee:'Sam',dueDate:'2026-12-30',order:1}},timeEntries:{x:{title:'Painting',elapsedMs:5400000,status:'stopped',createdAt:1}}}));assert.deepEqual(lines,['Tasks','[ ] Call Mira · Sam · 2026-12-30','[x] Buy rope','Time entries','1:30:00 Painting','Total: 1:30:00']);
});
test('lines break at words, and a word that is too long breaks inside',()=>{assert.deepEqual(wrap('one two three\n\nx',s=>s.length<=7),['one two','three','','x']);assert.deepEqual(wrap('abcdefghij',s=>s.length<=4),['abcd','efgh','ij']);});
