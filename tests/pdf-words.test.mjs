// The words typed on a page can be found and copied in the exported PDF, in any script, and nothing of them is to be seen.
import test from 'node:test';import assert from 'node:assert/strict';import {inflateSync} from 'node:zlib';
import {PDFDocument,PDFName,PDFDict,PDFArray,degrees} from '../web/vendor/pdf-lib.mjs';
import {createPdfExport} from '../web/src/pdf-export-core.js';
import {composeNotebook,cutPages} from '../web/src/section-export.js';
import {objectWords} from '../web/src/objects.js';
const spec={width:595,height:842},line=(text,y,x=.1)=>({text,x,y,width:text.length*.012,size:.018});
/** Reads the hidden words back as another program would: the codes through the font's own table. */
function read(pdf,i){
 const page=pdf.getPage(i),c=pdf.context,fonts=page.node.Resources().lookupMaybe(PDFName.of('Font'),PDFDict),out=[];const body=s=>{const raw=s.getContents();return Buffer.from(s.dict.get(PDFName.of('Filter'))?inflateSync(raw):raw).toString('latin1');};
 const table=new Map();for(const [name,ref] of fonts?.entries()||[]){const f=c.lookup(ref);if(f.get(PDFName.of('Subtype')).asString()!=='/Type3')continue;const map=new Map();for(const m of body(c.lookup(f.get(PDFName.of('ToUnicode')))).matchAll(/^<(..)> <([0-9A-F]{4,})>$/gm))map.set(m[1],m[2].match(/.{4}/g).map(h=>String.fromCharCode(parseInt(h,16))).join(''));table.set(name.asString(),map);}
 let streams=page.node.Contents();streams=streams instanceof PDFArray?streams.asArray().map(r=>c.lookup(r)):[streams];
 for(const s of streams){if(!s?.getContents)continue;let font=null,at=null;for(const m of body(s).matchAll(/(\/SomWords[^\s]*) [\d.]+ Tf|([-\d. ]+) Tm|<([0-9A-F]*)> Tj/g)){if(m[1])font=table.get(m[1]);else if(m[2])at=m[2].trim().split(' ').map(Number);else if(font)out.push([m[3].match(/../g).map(h=>font.get(h)).join(''),...at.slice(4)]);}}
 return out;
}
test('every script, in the place where it stands',async()=>{
 const words=[line('Harbour plan',.1),line('नमस्ते दुनिया',.2),line('日本語 and Ünïcode',.3),line('go 😀 now',.4)],s=await createPdfExport({type:'notebook',pageSpecs:[spec,spec]});await s.addPage({index:0,words});await s.addPage({index:1});
 const pdf=await PDFDocument.load(await s.finish()),got=read(pdf,0);assert.deepEqual(got.map(g=>g[0]),words.map(w=>w.text));assert.deepEqual(got[0].slice(1),[59.5,757.8]);assert.deepEqual(read(pdf,1),[]);
});
test('more letters than one font holds',async()=>{const text=Array.from({length:600},(_,i)=>String.fromCharCode(0x4e00+i)).join(''),s=await createPdfExport({type:'notebook',pageSpecs:[spec]});await s.addPage({index:0,words:[line(text,.5)]});assert.equal(read(await PDFDocument.load(await s.finish()),0).map(g=>g[0]).join(''),text);});
test('on a page that lies on its side the words lie with it',async()=>{const src=await PDFDocument.create();src.addPage([600,400]).setRotation(degrees(90));const s=await createPdfExport({type:'pdf',bytes:await src.save(),pageSpecs:[{}]});await s.addPage({index:0,words:[{text:'side',x:.25,y:.5,width:.1,size:.02}]});const [[text,x,y]]=read(await PDFDocument.load(await s.finish()),0);assert.equal(text,'side');assert.deepEqual([x,y],[300,100]);});
const doc=(extra={})=>({id:'d',type:'notebook',title:'Trip',pages:[{id:'a'},{id:'b'}],objects:[],sections:[],study:{references:[]},...extra});
test('where a page is cut each word is there once, on the piece it stands on; a page that is only copied keeps its own',async()=>{
 const d=doc();assert.deepEqual(cutPages(d,[1,2]),[true,false]);assert.deepEqual(cutPages(d,[2]),[false]);assert.deepEqual(cutPages({...d,type:'pdf'},[1]),[false]);
 const s=await createPdfExport({type:'notebook',pageSpecs:[spec,spec]});const strokes=[{id:'s',tool:'pen',color:'#000000',width:.002,points:[{x:.1,y:.1,pressure:.5},{x:.2,y:.1,pressure:.5}]}];await s.addPage({index:0,strokes});await s.addPage({index:1,strokes,words:[line('second page',.5)]});
 const pdf=await PDFDocument.load(await composeNotebook(await s.finish(),d,[1,2],{hidden:[[line('first page',.5)]]}));assert.deepEqual(read(pdf,0).map(g=>g[0]),['first page']);assert.deepEqual(read(pdf,1).map(g=>g[0]),['second page']);
 const [[,,y]]=read(pdf,0);assert.ok(Math.abs(y-842*.5)<1,'below the name the paper is where it was: '+y);
});
test('what is on the page is what is found: lists, headings, tables, bold words and captions, left, middle and right',()=>{
 const ctx={font:'',measureText:t=>({width:[...t].length*10})},look={color:'#000000',fontSize:.02,fontFamily:'sans',bold:false,italic:false},o=(text,more={})=>({id:'o',kind:'text',x:.1,y:.1,w:.6,h:.3,text,align:'left',...look,...more}),said=x=>objectWords(ctx,x,1000,1400).map(w=>w.text.trim());
 assert.deepEqual(said(o('# Head line\n- **big** rope\nend')),['Head','line','big','rope','end']);assert.deepEqual(said(o('A b\tC',{table:{widths:[.5,.5]},caption:'Two cells'})),['A','b','C','Two cells']);
 const [l]=objectWords(ctx,o('one'),1000,1400),[m]=objectWords(ctx,o('one',{align:'center'}),1000,1400),[r]=objectWords(ctx,o('one',{align:'right'}),1000,1400);assert.ok(l.x<m.x&&m.x<r.x);assert.ok(Math.abs(m.x+m.width/2-.4)<1e-9);assert.ok(Math.abs(r.x+r.width-.7)<.01);
 assert.deepEqual(objectWords(ctx,{...o('typed over ink'),cleanup:{version:1,lines:[]}},1000,1400),[]);assert.deepEqual(objectWords(ctx,o(Array(60).fill('x').join('\n'),{h:.1}),1000,1400).length<60,true,'what is cut off is not there either');
});
