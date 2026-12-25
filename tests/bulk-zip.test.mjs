import test from 'node:test';
import assert from 'node:assert/strict';
import {BulkZipWriter,estimateBulkBackup,planBackupPaths,MIB,ENTRY_CHUNK} from '../web/src/bulk-zip.js';
import {createHash} from 'node:crypto';
const sum=b=>createHash('sha256').update(b).digest('hex');
test('stable collision-proof safe folder and document paths',()=>{
 const docs=[{id:'1',type:'notebook',title:'../CON',folderKey:'1',folderName:'Unfiled'},{id:'2',type:'pdf',title:'a.pdf',folderKey:'2',folderName:'Research'},{id:'3',type:'notebook',title:'A',folderKey:'2',folderName:'Research'},{id:'4',type:'pdf',title:'b',folderKey:'3',folderName:'research'},{id:'5',type:'notebook',title:'../',folderName:''}];
 const result=planBackupPaths(docs);assert.deepEqual(result,planBackupPaths([...docs].reverse()));assert.equal(new Set(result.map(x=>x.path.toLowerCase())).size,5);assert.ok(result.some(x=>x.folder==='Unfiled (2)'));assert.ok(result.every(x=>!x.path.includes('..')&&!x.path.includes('\\')));
});
test('real streamed ZIP bounded chunks and exact hashes',async()=>{
 const chunks=[];let auth=0;
 const zip=new BulkZipWriter({write:async b=>{assert.ok(b.length<=ENTRY_CHUNK);chunks.push(b)}},{authorize:async()=>auth++});
 const data=new Uint8Array(3*MIB+7).fill(19),e=await zip.add('Folder/Sample.somnb',data);assert.equal(e.sha256,sum(data));assert.equal(e.size,data.length);await zip.add('manifest.json','{}');const final=await zip.finish(),actual=Buffer.concat(chunks.map(Buffer.from));assert.equal(final.sha256,sum(actual));assert.equal(final.size,actual.length);assert.equal(actual.readUInt32LE(0),0x04034b50);assert.equal(actual.readUInt32LE(actual.length-22),0x06054b50);assert.ok(auth>10);
});
test('bounded cancellation, authority revocation, disk full and path traversal',async()=>{
 for(const scenario of ['abort','revoke','full','limit','path']){
  let chunks=0;const control=new AbortController(),zip=new BulkZipWriter({write:async()=>{chunks++;if(chunks===3){if(scenario==='abort')control.abort();if(scenario==='full')throw Error('Disk full');}}},{signal:control.signal,maxBytes:scenario==='limit'?1024:8*MIB,authorize:async()=>{if(scenario==='revoke'&&chunks>=3)throw Error('Account changed')}});
  await assert.rejects(zip.add(scenario==='path'?'../unsafe':'Folder/safe.pdf',new Uint8Array(2*MIB)));
  if(scenario==='path')assert.equal(chunks,0);
 }
});
test('conservative estimates from known originals and assets, rejects unknown or over-limit',()=>{
 const docs=[{type:'pdf',size:20*MIB,pages:[{}],objects:[]},{type:'notebook',pages:[{}],objects:[{assetHash:'x',assetSize:3*MIB},{assetHash:'x',assetSize:3*MIB}]}];
 const e=estimateBulkBackup(docs);assert.equal(e.originalBytes,20*MIB);assert.equal(e.knownMediaBytes,3*MIB);assert.ok(e.freeSpace>2*e.zipCeiling&&e.zipCeiling>e.planningEstimate&&e.planningEstimate>e.knownSourceFloor);assert.throws(()=>estimateBulkBackup([{type:'pdf',size:null}]));assert.throws(()=>estimateBulkBackup([{type:'notebook',objects:[{assetHash:'x',assetSize:201*MIB}]}]));
});
