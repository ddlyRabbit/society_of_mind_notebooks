// Host fixture for cross-language tests; imports the production WINK encoder,
// rather than a second implementation of the web protocol.
import {writeFile,readFile} from 'node:fs/promises';
import {encodeOps,decodeOps,materialize,penStroke} from '../../web/src/ink.js';
import assert from 'node:assert/strict';
const original=[
 {id:'fixture-s',doc:'fixture-d',page:'fixture-p',time:1000,kind:'add',stroke:{id:'fixture-s',tool:'pen',color:'#202020',width:penStroke({},595.28).width,points:Array.from({length:150},(_,i)=>({x:i/151,y:Math.sin(i)**2,pressure:.4+i/600}))}},
 {id:'fixture-e',doc:'fixture-d',page:'fixture-p',time:999,kind:'erase',targets:['fixture-s']}
];
if(process.argv[2]==='generate'){
 const bytes=await encodeOps(original);
 assert.equal(bytes[5],1,'Fixture must exercise gzip');
 await writeFile(process.argv[3],bytes);
}else if(process.argv[2]==='verify'){
 const bytes=await readFile(process.argv[3]);const decoded=await decodeOps(bytes);
 assert.deepEqual(decoded,original);
 assert.deepEqual(materialize(decoded),[]);
 console.log('Production JS → native codec → production JS exact WINK round trip passed.');
}else throw Error('generate|verify path');
