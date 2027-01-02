import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decodeClip} from '../web/src/meeting-opus.js';

test('transcribe and play synced Chrome MP4 and Firefox WebM when native Opus is unavailable',async()=>{
 const fixtures=JSON.parse(readFileSync(new URL('./fixtures/web-meetings.json',import.meta.url)));
 const refused=Error('Decoding failed');
 const ctx={async decodeAudioData(){throw refused;},createBuffer(n,length,rate){
  const channels=Array(n);return {channels,length,rate,copyToChannel(a,i){channels[i]=a;}};
 }};
 const counts=[0,0];
 for(const {data} of fixtures){
  const b=new Uint8Array(Buffer.from(data,'base64'));
  if(b.length<8)continue;
  const kind=new DataView(b.buffer).getUint32(0)===0x1a45dfa3?1:String.fromCharCode(...b.subarray(4,8))==='ftyp'?0:-1;
  if(kind<0)continue;
  const {channels,length,rate}=await decodeClip(ctx,b);
  assert.ok(length>=rate*5&&length<=rate*16);assert.equal(rate,48000);
  for(const samples of channels){
   assert.equal(samples.length,length);assert.ok(samples.every(Number.isFinite));
   assert.ok(samples.some(s=>Math.abs(s)>.03));
  }
  counts[kind]++;
  await assert.rejects(decodeClip(ctx,b.subarray(0,81)),e=>e===refused);
 }
 assert.deepEqual(counts,[6,6]);
 assert.equal(await decodeClip({decodeAudioData:()=>42},new Uint8Array()),42);
});
