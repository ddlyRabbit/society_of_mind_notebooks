import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const at=n=>new URL('../android/app/src/main/speechNotices/speech-encoder.'+n,import.meta.url);
test('the chip’s program has a place for every weight of the encoder, and none of them inside',()=>{
 const head=readFileSync(at('head')),[first,...lines]=readFileSync(at('map'),'utf8').trim().split('\n'),[whole,count]=first.split(' ').map(Number);
 assert.equal(head.toString('latin1',4,8),'TFL3');assert.equal(lines.length,count);const rows=lines.map(l=>l.split(' ')).map(([a,kind,name])=>({at:+a,kind,name}));
 const size=({kind,name})=>{const row=/mlp\.0/.test(name)?5120:1280,column=/mlp\.2\.weight/.test(name)?5120:1280;if(kind==='int8')return row*column;if(kind==='scale')return 4*row;if(kind==='turned')return 4*3*1280*(/conv1/.test(name)?128:1280);return 4*(name==='encoder.positional_embedding'?1500*1280:row);};
 let end=0;for(const r of rows){assert.ok(r.at>=end,r.name+' overlaps');end=r.at+size(r);if(r.kind!=='scale')assert.equal(r.at%4,0);if(end<=head.length)assert.ok(head.subarray(r.at,end).every(b=>b===0),r.name+' is in the app');else assert.ok(r.at>=head.length,r.name);}
 assert.ok(end<=whole&&whole-end<64);
 for(let i=0;i<32;i++)for(const n of ['attn.query','attn.key','attn.value','attn.out','mlp.0','mlp.2'])for(const kind of ['int8','scale'])assert.equal(rows.filter(r=>r.kind===kind&&r.name===`encoder.blocks.${i}.${n}.weight`).length,1);
 assert.equal(rows.filter(r=>r.kind==='float').length,32*(5+4)+2+2+1);
});
