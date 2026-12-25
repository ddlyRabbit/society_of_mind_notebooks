import 'fake-indexeddb/auto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Library,sha256,preparePdfOriginal} from '../web/src/library.js';
import {VerifiedPdfByteSource} from '../web/src/pdf-byte-source.js';
import {createPdfExport,pageSelection} from '../web/src/pdf-export-core.js';
import {PDFDocument,PDFName} from '../web/vendor/pdf-lib.mjs';
const bytes=async()=>{const pdf=await PDFDocument.create();for(let i=0;i<3;i++)pdf.addPage([595,842]);return pdf.save();};
test('verified local PDF range source upgrades legacy cache and rejects corrupt chunks',async()=>{
 const lib=await new Library({name:'legacy-pdf-cache'}).open(),input=await bytes(),doc=await lib.importPdf('PDF range test',input);
 try{
  await lib._run(['bytes'],'readwrite',async t=>{const s=t.objectStore('bytes');s.delete(doc.id+':part:0');s.put({id:doc.id,bytes:input});});
  const source=await lib.pdfByteSource(doc.id);assert.deepEqual(await source.read(0,Math.min(50,input.length)),input.slice(0,50));assert.equal(await sha256(await lib.bytes(doc.id)),doc.contentHash);source.close();
  await lib._run(['bytes'],'readwrite',async t=>{const s=t.objectStore('bytes');const row=await new Promise((res,rej)=>{const q=s.get(doc.id+':part:0');q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});row.bytes[24]^=1;s.put(row);});
  const corrupted=await lib.pdfByteSource(doc.id);await assert.rejects(corrupted.read(0,20),/integrity verification/);corrupted.close();await assert.rejects(lib.bytes(doc.id),/integrity verification/);
 }finally{lib.db.close();}
});
test('bounded chunk LRU and concurrent coalescing; cancellation cannot produce data',async()=>{
 const input=new Uint8Array(7*524288);for(let n=0;n<input.length;n+=524288)input[n]=n/524288;input.set(new TextEncoder().encode('%PDF-1.7'),0);
 const descriptor=await preparePdfOriginal(input),controller=new AbortController();let active=0,peak=0,reads=0;
 const source=new VerifiedPdfByteSource(descriptor,{sha256,signal:controller.signal,readChunk:async i=>{active++;peak=Math.max(peak,active);reads++;await new Promise(r=>setTimeout(r,5));active--;return input.slice(i*descriptor.chunkSize,(i+1)*descriptor.chunkSize);}});
 const requests=[...Array(7)].map((_,i)=>source.read(i*descriptor.chunkSize,i*descriptor.chunkSize+10));await Promise.all(requests);assert.ok(peak<=2);assert.ok(source.snapshot().cachedBytes<=3*descriptor.chunkSize);assert.equal(reads,7);
 const pending=source.read(0,1000);controller.abort();await assert.rejects(pending,{name:'AbortError'});assert.equal(source.snapshot().cachedBytes,0);
});
test('page selections reject empty invalid, oversized and duplicate input; sort selected pages',()=>{
 for(const x of ['', '0', '3-1','4','1,,2','1.5',[0],[],[1,2,3,4]])assert.throws(()=>pageSelection(3,x));
 assert.deepEqual(pageSelection(5,'5, 1, 3-4, 3'),[1,3,4,5]);assert.deepEqual(pageSelection(3,'all'),[1,2,3]);
});
test('malformed original and mismatch fail closed; editable/flat preserve actual selected PDF pages',async()=>{
 const original=await bytes();await assert.rejects(createPdfExport({type:'pdf',bytes:new TextEncoder().encode('%PDF-1.7 broken'),pageSpecs:[{}]}));await assert.rejects(createPdfExport({type:'pdf',bytes:original,pageSpecs:[{}]}),/page count changed/);
 const source=await PDFDocument.load(original);source.catalog.set(PDFName.of('OpenAction'),source.context.obj({S:'JavaScript',JS:'unsafe'}));const unsafe=await source.save();
 const exporter=await createPdfExport({type:'pdf',bytes:unsafe,pageSpecs:[{},{},{}],selection:[3,1],mode:'editable'});
 assert.deepEqual(exporter.selected,[1,3]);await assert.rejects(exporter.addPage({index:1}),/page order changed/);
 const stroke={id:'pen',tool:'pen',color:'#445566',width:.01,points:[{x:.1,y:.2,pressure:.3},{x:.3,y:.4,pressure:.8}]};
 await exporter.addPage({index:0,strokes:[stroke]});await exporter.addPage({index:1,strokes:[]});const out=await PDFDocument.load(await exporter.finish());assert.equal(out.getPageCount(),2);assert.equal(out.getPage(0).node.Annots().size(),1);assert.equal(out.catalog.has(PDFName.of('OpenAction')),false);
});
