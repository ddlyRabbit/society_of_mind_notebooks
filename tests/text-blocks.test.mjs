import test from 'node:test';import assert from 'node:assert/strict';
import {parseLine,formatLine,numberLines,toggleTodo,readCells,writeCells,cleanTable,changeColumns,outlineNumbers,copyCells,pasteCells} from '../web/src/text-blocks.js';
import {textLayout,phoneTextLayout,splitOverflow,createTextObject,headingsOf} from '../web/src/objects.js';import {cleanObject,cleanObjectPatch} from '../web/src/object-model.js';import {isEditableText} from '../web/src/pdf-export-core.js';
const ctx={measureText:t=>({width:t.length*10})};
test('every kind of line survives a round trip, and ordinary text is left alone',()=>{
 for(const line of ['- milk','  - nested','1. one','      12. deep','- [ ] call','- [x] done','# Head','## Sub','### Small','plain','-dash','1.5 litres','a - b',''])assert.equal(formatLine(parseLine(line)),line);
 assert.deepEqual(parseLine('- [X] paid'),{level:0,text:'paid',depth:0,list:'todo',done:true});for(const line of ['-dash','1.5 litres','a - b'])assert.equal(parseLine(line).list,undefined);
});
test('numbers follow their run, restart after other text and continue around nested items',()=>{const n=t=>numberLines(t.split('\n').map(parseLine)).filter(l=>l.list==='number').map(l=>l.n);
 assert.deepEqual(n('1. a\n1. b\n9. c'),[1,2,3]);assert.deepEqual(n('5. a\n1. b'),[5,6]);assert.deepEqual(n('1. a\ntext\n1. b'),[1,1]);assert.deepEqual(n('1. a\n  1. x\n  1. y\n1. b\n  1. z'),[1,1,2,2,1]);assert.deepEqual(n('1. a\n  - x\n1. b'),[1,2]);});
test('ticking a to-do changes only that line',()=>{assert.equal(toggleTodo('- [ ] a\n- [ ] b\nc',1),'- [ ] a\n- [x] b\nc');assert.equal(toggleTodo('- [x] a',0),'- [ ] a');assert.equal(toggleTodo('a',0),'a');});
test('list text is indented, wraps under itself and marks only its first row',()=>{const o={...createTextObject('- aaaa bbbb cccc\nplain'),w:.2,fontSize:.02},{rows}=textLayout(ctx,o,500,500);assert.ok(rows[0].x>rows.at(-1).x);assert.equal(rows[1].x,rows[0].x);assert.ok(rows[0].mark&&!rows[1].mark);});
test('tables keep their cells, line breaks and shape through storage',()=>{
 const rows=[['Item','Cost'],['Pens\nblue','12'],['','']],text=writeCells(rows);assert.deepEqual(readCells(text,2),rows);assert.deepEqual(readCells('a',3),[['a','','']]);
 const o={...createTextObject(text,{table:{widths:[.6,.4]}}),id:'t',pageId:'p'};assert.deepEqual(cleanObject(o).table,{widths:[.6,.4]});assert.deepEqual(cleanObjectPatch({table:{widths:[1]}}),{table:{widths:[1]}});
 for(const w of [[],[.5,.4],[NaN,1],Array(13).fill(1/13)])assert.throws(()=>cleanTable({widths:w}));for(const w of [changeColumns([.5,.3,.2],1,true),changeColumns([.5,.3,.2],0,false)])cleanTable({widths:w});
 const l=textLayout(ctx,o,500,500);assert.equal(l.grid.tops.length,4);assert.ok(l.grid.tops[2]-l.grid.tops[1]>l.grid.tops[1]);assert.equal(isEditableText(o),false);assert.deepEqual(headingsOf({pages:[{id:'p'}],objects:[{...o,text:'# no\t'}]}),[]);
});
test('long lists and tables continue on the next page without losing a line',()=>{
 for(const extra of [{},{table:{widths:[.5,.5]}}]){const lines=Array.from({length:60},(_,i)=>extra.table?i+'\tx':'- item '+i),o={...createTextObject(lines.join('\n'),extra),y:.5,fontSize:.02},s=splitOverflow(ctx,o,500,500);assert.ok(s.first&&s.rest);assert.deepEqual([...s.first.split('\n'),...s.rest.split('\n')],lines);assert.ok(textLayout(ctx,{...o,text:s.first},500,500).requiredHeight<=.5+.002);assert.equal(splitOverflow(ctx,{...o,text:s.first},500,500),null);}
});
test('contents numbers follow the outline and close up skipped levels',()=>{assert.deepEqual(outlineNumbers([1,2,2,3,1,3,2]),['1','1.1','1.2','1.2.1','2','2.1','2.2']);assert.deepEqual(outlineNumbers([2,3,1,2]),['1','1.1','2','2.1']);});
test('cells survive copy and paste through a spreadsheet, and captions are checked',()=>{const rows=[['a "q"','two\nlines'],['tab\tin','<b>&']];assert.deepEqual(pasteCells(copyCells(rows).text),rows);assert.deepEqual(pasteCells('1\t2\r\n3\t4\r\n'),[['1','2'],['3','4']]);assert.ok(copyCells(rows).html.includes('&lt;b&gt;&amp;')&&copyCells(rows).html.includes('two<br>lines'));
 const o={...createTextObject('a\tb',{table:{widths:[.5,.5]}}),id:'t',pageId:'p'};assert.equal(cleanObject({...o,caption:'Costs'}).caption,'Costs');assert.equal('caption' in cleanObject({...o,caption:''}),false);assert.throws(()=>cleanObject({...o,caption:'a\nb'}));assert.throws(()=>cleanObjectPatch({caption:'x'.repeat(301)}));});
import {parseInline,writeInline,stripInline,plainInlineText} from '../web/src/text-blocks.js';import {FONTS,DEFAULT_FONT,isFont} from '../web/src/fonts.js';import {findPlacement,rowWidth} from '../web/src/objects.js';import fs from 'node:fs';
test('bold and underline survive storage, and typed asterisks stay asterisks',()=>{
 const runs=(...r)=>r.map(([text,bold=false,underline=false])=>({text,bold,underline}));
 for(const r of [runs(['plain']),runs(['a '],['b',true],[' c']),runs(['x',true],['y',true,true],['z',false,true]),runs(['2 ** 3 <u> 4']),runs(['a ** b',true])])assert.deepEqual(parseInline(writeInline(r)),r);
 assert.deepEqual(parseInline('5 ** 2'),runs(['5 ** 2']));assert.equal(stripInline('**Total**: <u>40</u>\nplain'),'Total: 40\nplain');assert.equal(stripInline(plainInlineText('a ** b')),'a ** b');
 assert.deepEqual(headingsOf({pages:[{id:'p'}],objects:[{...createTextObject('# The **plan**'),id:'o',pageId:'p'}]}).map(h=>h.text),['The plan']);});
test('styled words wrap like plain ones and keep their style on every row',()=>{
 const o={...createTextObject('aaaa **bbbb cccc** <u>dddd</u> eeee'),w:.24,fontSize:.02},l=textLayout(ctx,o,500,500),plain=textLayout(ctx,{...o,text:'aaaa bbbb cccc dddd eeee'},500,500);assert.deepEqual(l.rows.map(r=>r.text),plain.rows.map(r=>r.text));assert.deepEqual(l.rows.flatMap(r=>(r.runs||[]).filter(x=>x.bold).map(x=>x.text.trim())).join(' '),'bbbb cccc');
 const row=l.rows.find(r=>r.runs);assert.equal(rowWidth({...ctx},row),row.text.length*10);const long={...o,y:.5,text:Array.from({length:60},()=>'**bold words here**').join('\n')},s=splitOverflow(ctx,long,500,500);assert.equal([...s.first.split('\n'),...s.rest.split('\n')].join('\n'),long.text);});
test('fourteen fonts, Calibri first, and every shipped file is present with its licence',()=>{assert.equal(Object.keys(FONTS).length,14);assert.equal(DEFAULT_FONT,'calibri');assert.equal(createTextObject('a').fontFamily,'calibri');assert.equal(isFont('comic'),false);assert.equal(isFont('__proto__'),false);
 for(const f of Object.values(FONTS))for(const [file] of f.files||[]){assert.ok(fs.statSync(new URL('../web/fonts/'+file,import.meta.url)).size>50000,file);}assert.equal(fs.readdirSync(new URL('../web/fonts/',import.meta.url)).filter(n=>/OFL|LICENSE/.test(n)).length,11);});
test('a new item lands nearest the middle of the screen, clear of what is there',()=>{assert.equal(findPlacement([],.5,.1,{near:.45}).y,.45);const y=findPlacement([{x:0,y:.4,w:1,h:.2}],.5,.1,{near:.45}).y;assert.ok(y+.1<=.4||y>=.6);assert.ok(Math.abs(y-.45)<.25);assert.equal(findPlacement([{x:0,y:0,w:1,h:1}],.5,.1,{near:.4}),null);});

test('phone text grows only inside the original rectangle and never moves checkboxes',()=>{
 const note=Object.freeze(createTextObject('Earlier notes',{w:.85,h:.25,fontSize:.016}));
 const layout=o=>phoneTextLayout(ctx,o,780,1103,390);
 assert.equal(layout(note).size,32);
 assert.equal(layout({...note,h:.03}).size,780*.016);
 assert.equal(layout({...note,text:'- [ ] Recheck'}).size,780*.016);
 assert.equal(textLayout(ctx,note,780,1103).size,780*.016);
});

import {headingColor} from '../web/src/objects.js';
test('headings are blue, dark to light, and everything else keeps the colour of its box',()=>{
 const sum=c=>[1,3,5].reduce((n,i)=>n+parseInt(c.slice(i,i+2),16),0);for(const color of ['#000000','#ffffff']){const c=[1,2,3].map(l=>headingColor(l,color));assert.ok(sum(c[0])<sum(c[1])&&sum(c[1])<sum(c[2]));for(const x of c)assert.ok(parseInt(x.slice(5),16)>parseInt(x.slice(1,3),16));}
 assert.equal(headingColor(0,'#c03030'),'#c03030');assert.ok(sum(headingColor(1,'#ffffff'))>sum(headingColor(1,'#000000')),'light enough on dark paper');
});
import {parseLine as P,formatLine as F,numberLines as N} from '../web/src/text-blocks.js';
test('a line can be a heading and a bulleted or numbered one at once',()=>{
 for(const l of ['- # One','1. ## Two','    12. ### Three','- plain','3. plain','# One','- [ ] # not a heading','  - [x] done'])assert.equal(F(P(l)),l);
 assert.deepEqual(P('1. ## Two'),{level:2,text:'Two',depth:0,list:'number',n:1});assert.equal(P('- [ ] # no').level,0);assert.equal(P('- #tag').level,0);assert.equal(F({level:1,list:'todo',text:'x'}),'# x');
 const n=t=>N(t.split('\n').map(P)).map(l=>l.n||0);assert.deepEqual(n('1. # A\ntext\n1. x\n2. y\n1. ## a\n1. ## b\n1. # B\n1. ## c\ntext\n1. ## d'),[1,0,1,2,1,2,2,1,0,2]);assert.deepEqual(n('1. a\n1. b\ntext\n1. c'),[1,2,0,1]);
});
