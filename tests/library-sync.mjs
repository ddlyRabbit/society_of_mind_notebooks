import test from 'node:test';
import assert from 'node:assert/strict';
import {reduceEvents,validatePdf,fetchPdfUrl,sha256} from '../web/src/library.js';
const make=(id,clock,kind,payload)=>({id,clock,kind,payload,docId:'doc'});
const create=make('c',1,'create',{type:'notebook',title:'Notes',pages:[{id:'first',template:'ruled'}]});
test('page event order converges; reorder and deletion use stable IDs',()=>{
 const events=[create,make('a',2,'page-add',{page:{id:'second',template:'dot'},afterId:'first'}),make('b',3,'page-add',{page:{id:'third',template:'grid'},afterId:'second'}),make('m',4,'page-move',{id:'third',index:0}),make('d',5,'page-delete',{id:'second'}),make('z',6,'page-move',{id:'second',index:0})];
 assert.deepEqual(reduceEvents(events),reduceEvents([...events].reverse()));
 assert.deepEqual(reduceEvents(events).pages.map(p=>p.id),['third','first']);
});
test('document tombstone wins over later patches',()=>{
 assert.equal(reduceEvents([create,make('d',2,'remove',{}),make('u',3,'patch',{title:'renamed'})]).deleted,true);
});
test('invalid remote page IDs and PDF manifests are not accepted',()=>{
 assert.throws(()=>reduceEvents([make('c',1,'create',{type:'notebook',pages:[{id:'../x'}]})]),/Invalid page/);
 assert.throws(()=>reduceEvents([make('c',1,'create',{type:'pdf',size:2,contentHash:'bad'})]),/Invalid PDF/);
});
test('PDF bytes validation and content identity',async()=>{
 const pdf=new TextEncoder().encode('%PDF-1.7\n%%EOF');
 assert.equal(validatePdf(pdf).length,pdf.length);
 assert.throws(()=>validatePdf(new Uint8Array([3,2,1])),/not a PDF/);
 assert.throws(()=>validatePdf(pdf,3),/limit/);
 assert.notEqual(await sha256(pdf),await sha256(new Uint8Array([...pdf,1])));
});
test('private and non-HTTP URLs prevented before a fetch',async()=>{
 for(const url of ['http://127.0.0.1/file.pdf','https://localhost/a','https://10.1.1.2/a','http://[::1]/','file:///tmp/a','https://example.com:443@evil.example/q','https://host.local/pdf'])await assert.rejects(fetchPdfUrl(url),/private|public HTTP/i);
});
test('native chunk transfer supports 151 MiB without whole-file base64 bridge data',async()=>{
 const {readTransfer,writeTransfer,TRANSFER_CHUNK}=await import('../web/src/library.js');
 const size=151*1024*1024+13,chunk64=Buffer.alloc(TRANSFER_CHUNK,123).toString('base64');
 let reads=0,released=0,writes=0,written=0;
 const bridge={readChunk:async({offset,length})=>{reads++;assert.ok(length<=TRANSFER_CHUNK);return {base64:length===TRANSFER_CHUNK?chunk64:Buffer.alloc(length,123).toString('base64'),end:offset+length===size};},releaseTransfer:async()=>{released++;},
 createTransfer:async({size:declared})=>{assert.equal(declared,size);return {token:'out'};},writeChunk:async({offset,base64})=>{writes++;assert.equal(offset,written);const chunk=Buffer.from(base64,'base64');assert.ok(chunk.length<=TRANSFER_CHUNK);written+=chunk.length;return {size:written};}};
 const bytes=await readTransfer(bridge,{token:'in',size});assert.equal(bytes.length,size);assert.equal(bytes[0],123);assert.equal(bytes.at(-1),123);assert.equal(reads,152);assert.equal(released,1);
 assert.equal(await writeTransfer(bridge,'large.pdf',bytes),'out');assert.equal(writes,152);assert.equal(written,size);assert.equal(released,1); // caller releases output after commit/share
});
test('failed native chunk transfer releases temporary file token',async()=>{
 const {readTransfer,writeTransfer}=await import('../web/src/library.js');let releases=0;
 const bridge={readChunk:async()=>({base64:'AA==',end:true}),releaseTransfer:async()=>{releases++;},createTransfer:async()=>({token:'out'}),writeChunk:async()=>{throw Error('write interrupted');}};
 await assert.rejects(readTransfer(bridge,{token:'in',size:10}),/ended early/);
 await assert.rejects(writeTransfer(bridge,'x.pdf',new Uint8Array(10)),/interrupted/);
 assert.equal(releases,2);
});
