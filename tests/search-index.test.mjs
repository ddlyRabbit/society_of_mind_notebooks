import test from 'node:test';
import assert from 'node:assert/strict';
import {matchRow,toSearchRow,pdfEntries,normalizeEntries,SEARCH_MAX_TEXT,SEARCH_MAX_RUNS,safeRect} from '../web/src/search-index.js';
test('word and phrase matches preserve source snippets and normalized anchors',()=>{
 const row=toSearchRow({scope:'A',docId:'doc',pageId:'p2',kind:'pdf',revision:'hash',entries:[{text:'State',rect:{x:.1,y:.2,w:.1,h:.03}},{text:'estimation',rect:{x:.22,y:.2,w:.2,h:.03}}]});
 const hit=matchRow(row,'STATE estimation');assert.equal(hit.snippet,'State estimation');assert.equal(hit.boxes.length,2);assert.equal(hit.pageId,'p2');assert.equal(matchRow(row,'unknown'),null);
});
test('bounded index, no fabricated out-of-page geometry',()=>{
 const entries=normalizeEntries(Array.from({length:SEARCH_MAX_RUNS+5},()=>({text:'x'.repeat(1000),rect:{x:-1,y:.5,w:2,h:.2}})));
 assert.ok(entries.reduce((n,e)=>n+e.text.length,0)<=SEARCH_MAX_TEXT);assert.ok(entries.length<=SEARCH_MAX_RUNS);assert.deepEqual(entries[0].rect,{x:0,y:.5,w:1,h:.19999999999999996});assert.equal(safeRect({x:2,y:2,w:1,h:1}),null);
});
test('PDF rotated viewport produces bounded page anchors',()=>{
 const e=pdfEntries({items:[{str:'robot',transform:[10,0,0,10,10,20],width:25,height:10}]},{width:100,height:100,convertToViewportPoint:(x,y)=>[y,x]});
 assert.equal(e[0].text,'robot');assert.ok(['x','y','w','h'].every((k,i)=>Math.abs(e[0].rect[k]-[.2,.1,.1,.25][i])<1e-12));
});
