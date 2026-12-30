// A long typed note keeps every word where it can be seen: on as many pages as it needs, or higher up on a PDF page.
import test from 'node:test';import assert from 'node:assert/strict';
import {ObjectEditor,createTextObject,textLayout,splitOverflow} from '../web/src/objects.js';
const measureText=t=>({width:t.length*5}),ctx={measureText,save(){},restore(){}},W=600,H=848;
function desk({type='notebook',pages=1,objects=[],used=[]}={}){
 let n=0;const doc={id:'d',type,pages:Array.from({length:pages},(_,i)=>({id:'p'+(i+1)})),objects:objects.map(o=>({...o}))},said=[],undo=[],copy=()=>structuredClone(doc);
 const library={get:async()=>copy(),addObject:async(d,pageId,o)=>{assert.ok(o.text.length<=16000);assert.ok(o.y+o.h<=1.000001);doc.objects.push({...o,id:'n'+(++n),pageId});return copy();},
  updateObject:async(d,id,patch)=>{assert.ok((patch.text||'').length<=16000);Object.assign(doc.objects.find(o=>o.id===id),patch);return copy();},removeObject:async(d,id)=>{doc.objects=doc.objects.filter(o=>o.id!==id);return copy();}};
 const nextPage=async(id,clear)=>{const i=doc.pages.findIndex(p=>p.id===id);if(doc.type!=='notebook')return null;const next=doc.pages[i+1]?.id;if(next&&!(clear&&(used.includes(next)||doc.objects.some(o=>o.pageId===next))))return next;const made='made'+(++n);doc.pages.splice(i+1,0,{id:made});return made;};
 const editor=Object.assign(Object.create(ObjectEditor.prototype),{library,nextPage,canvas:{width:W,height:H,getContext:()=>ctx},pageId:'p1',toast:t=>said.push(t),together:run=>run(),history:{record:(d,page,before,after)=>undo.push({page,before,after})}});
 const close=async(o,words,original=null)=>{doc.objects=doc.objects.filter(x=>x.id!==o.id);// As the open box was saved.
  const text=words.slice(0,16000),kept={...o,text,h:Math.min(1-o.y,textLayout(ctx,{...o,text},W,H).requiredHeight+.004)};doc.objects.push(kept);return editor.flow({doc:'d',page:o.pageId,original},{...kept},words);};
 // What the painter draws of each page, from top to bottom.
 const seen=()=>doc.pages.map(p=>doc.objects.filter(o=>o.pageId===p.id).sort((a,b)=>a.y-b.y).flatMap(o=>textLayout(ctx,o,W,H).rows.filter(r=>r.top+r.size<=o.h*H+1).map(r=>r.text)));
 return {doc,close,seen,said,undo};
}
const lines=(n,from=1)=>Array.from({length:n},(_,i)=>'line '+(from+i)),box=(y,extra={})=>({...createTextObject('',{fontSize:.0165,...extra}),id:'o',pageId:'p1',x:.06,y,w:.55,h:.06});
test('a note goes on over as many pages as it needs, and every line is drawn',async()=>{
 for(const [n,y] of [[10,.1],[90,.3],[150,.3],[400,.9]]){const d=desk(),all=lines(n);await d.close(box(y),all.join('\n'));assert.deepEqual(d.seen().flat(),all,n+' lines');assert.deepEqual(d.said,[]);assert.equal(d.undo.length,d.doc.objects.length);}
 const d=desk();await d.close(box(.3),lines(150).join('\n'));assert.equal(d.doc.pages.length,3);
});
test('more words than one note holds go on as well, whole words and all',async()=>{
 const d=desk(),all=lines(900).map(l=>l+' with some more words on it');await d.close(box(.05,{w:.9}),all.join('\n'));assert.deepEqual(d.doc.pages.flatMap(p=>d.doc.objects.filter(o=>o.pageId===p.id)).map(o=>o.text).join('\n').split('\n'),all);
 const one=desk(),words=Array.from({length:6000},(_,i)=>'w'+i);await one.close(box(.05),words.join(' '));assert.deepEqual(one.seen().flat().join(' ').split(' '),words);
});
test('a long table loses no row',async()=>{
 const d=desk(),all=Array.from({length:120},(_,i)=>'r'+i+'\tx');await d.close(box(.4,{table:{widths:[.5,.5]}}),all.join('\n'));assert.deepEqual(d.doc.pages.flatMap(p=>d.doc.objects.filter(o=>o.pageId===p.id)).flatMap(o=>o.text.split('\n')),all);assert.ok(d.doc.pages.length>=3);assert.deepEqual(d.seen().flat().filter(t=>t!=='x'),all.map(r=>r.split('\t')[0]));
});
test('a page in use is not written over, and a note that already went on is carried along',async()=>{
 const used=desk({pages:2,used:['p2']});await used.close(box(.5),lines(60).join('\n'));assert.deepEqual(used.doc.pages.map(p=>p.id)[2],'p2');assert.equal(used.doc.objects.some(o=>o.pageId==='p2'),false);assert.deepEqual(used.seen().flat(),lines(60));
 const more=desk({pages:2,objects:[{...box(.004),id:'second',pageId:'p2',text:lines(60,101).join('\n'),h:.99}]});await more.close(box(.004),lines(100).join('\n'));assert.deepEqual(more.seen().flat(),[...lines(100),...lines(60,101)]);assert.deepEqual(more.undo.filter(u=>u.page==='p2').map(u=>u.before.id),['second']);
});
test('on a PDF page the note moves up as far as it must; what cannot be shown is kept and said',async()=>{
 const low=desk({type:'pdf'});await low.close(box(.9),lines(20).join('\n'));assert.deepEqual(low.seen().flat(),lines(20));assert.deepEqual(low.said,[]);assert.ok(low.doc.objects[0].y>.5&&low.doc.objects[0].y<.9);
 const fits=desk({type:'pdf'});await fits.close(box(.2),lines(20).join('\n'));assert.equal(fits.doc.objects[0].y,.2);
 const long=desk({type:'pdf'});await long.close(box(.5),lines(90).join('\n'));assert.equal(long.doc.objects[0].text,lines(90).join('\n'));assert.equal(long.doc.objects[0].y,0);assert.match(long.said[0],/longer than the page/);
 const huge=desk({type:'pdf'});await huge.close(box(.5),'word '.repeat(5000));assert.match(huge.said[0],/16,000/);
});
test('empty lines at the end make no page',async()=>{const d=desk();await d.close(box(.9),'one'+'\n'.repeat(30));assert.equal(d.doc.pages.length,1);});
import {createPdfExport} from '../web/src/pdf-export-core.js';import {PDFDocument,PDFName,PDFRawStream,decodePDFRawStream} from '../web/vendor/pdf-lib.mjs';
test('an editable PDF shows the last words too where its own font is wider than the one on the page',async()=>{
 // Consolas, the typewriter font on Windows, is .55 of its size wide; Courier is .6.
 const narrow={measureText(t){return {width:t.length*.55*parseFloat(/([\d.]+)px/.exec(this.font)[1])};}},text=Array.from({length:90},(_,i)=>'word'+i).join(' '),o={...box(.1,{fontFamily:'mono'}),text};o.h=textLayout(narrow,o,595.28,841.89).requiredHeight+.004;
 const out=await createPdfExport({type:'notebook',pageSpecs:[{width:595.28,height:841.89}],selection:[1],mode:'editable'});await out.addPage({index:0,texts:[o]});const made=await out.finish(),pdf=await PDFDocument.load(made.bytes||made),N=PDFName.of;
 const a=pdf.getPages()[0].node.Annots().lookup(0),stream=pdf.context.lookup(a.lookup(N('AP')).get(N('N'))),ops=Buffer.from(stream instanceof PDFRawStream?decodePDFRawStream(stream).decode():stream.getContents()).toString('latin1');
 assert.equal([...ops.matchAll(/<([0-9A-F]*)> Tj/gi)].map(m=>Buffer.from(m[1],'hex').toString('latin1')).join(' '),text);
});
