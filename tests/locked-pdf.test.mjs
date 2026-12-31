import test from 'node:test';import assert from 'node:assert/strict';
import {createPdfExport,LOCKED_PDF} from '../web/src/pdf-export-core.js';
import {PDFDocument} from '../web/vendor/pdf-lib.mjs';
test('a PDF whose maker allows no changes says so in plain words, any other goes on as before',async()=>{
 const doc=await PDFDocument.create();doc.addPage([300,300]);const plain=Buffer.from(await doc.save({useObjectStreams:false})),locked=Buffer.from(plain.toString('latin1').replace(/trailer\s*<</,m=>m+' /Encrypt << /Filter /Standard /V 1 /R 2 /P -4 /O ('+'x'.repeat(32)+') /U ('+'y'.repeat(32)+') >> '),'latin1');
 await assert.rejects(createPdfExport({type:'pdf',bytes:new Uint8Array(locked),pageSpecs:[{}]}),{message:LOCKED_PDF});
 const s=await createPdfExport({type:'pdf',bytes:new Uint8Array(plain),pageSpecs:[{}]});await s.addPage({index:0});assert.ok((await s.finish()).length>200);
 await assert.rejects(createPdfExport({type:'pdf',bytes:new Uint8Array(plain.subarray(0,60)),pageSpecs:[{}]}),e=>e.message!==LOCKED_PDF);
});
