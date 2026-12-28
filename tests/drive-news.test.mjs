import test from 'node:test';import assert from 'node:assert/strict';
import {DriveNews,OFTEN,APART,ANYWAY} from '../web/src/drive-news.js';
function rig(){let t=1e6,at=1,calls=[],broken=false;const news=new DriveNews({now:()=>t,ask:async(mark,account)=>{calls.push([mark,account]);if(broken)throw Error('offline');return mark?{news:at>Number(mark),mark:String(at)}:{news:true,mark:String(at)};}});
 return {news,calls,wait:ms=>{t+=ms;},change:()=>{at++;},fail:v=>{broken=v;},look:async(account='a',good=true)=>{const done=await news.before(account);done(good);}};}
test('nothing new: one small question, no whole look, until half an hour is over',async()=>{
 const r=rig();assert.equal(await r.news.due('a',{ticking:true}),true,'nothing known yet');await r.look();let looks=0;
 for(let ms=OFTEN;ms<ANYWAY;ms+=OFTEN){r.wait(OFTEN);if(await r.news.due('a',{ticking:true}))looks++;}assert.equal(looks,0);assert.equal(r.calls.length,1+ANYWAY/OFTEN-1);
 r.wait(OFTEN);const n=r.calls.length;assert.equal(await r.news.due('a',{ticking:true}),true,'a whole look all the same, now and then');assert.equal(r.calls.length,n);
});
test('something new is looked at, and never more often than once a minute by the clock',async()=>{
 const r=rig();await r.look();r.wait(OFTEN);r.change();assert.equal(await r.news.due('a',{ticking:true}),false,'just looked');assert.equal(await r.news.due('a'),true,'but at once for someone who comes back');
 r.wait(OFTEN);assert.equal(await r.news.due('a',{ticking:true}),true,'the news is not forgotten');await r.look();r.wait(APART);assert.equal(await r.news.due('a',{ticking:true}),false);
});
test('what arrives during a look counts as new afterwards',async()=>{const r=rig();const done=await r.news.before('a');r.change();done(true);r.wait(APART);assert.equal(await r.news.due('a',{ticking:true}),true);});
test('a failed look, another account, a folder beside Drive and no connection fall back to whole looks',async()=>{
 const r=rig();await r.look('a',false);r.wait(APART);assert.equal(await r.news.due('a',{ticking:true}),true);
 await r.look('a');r.wait(APART);assert.equal(await r.news.due('b',{ticking:true}),true);assert.equal(await r.news.due(null,{ticking:true}),true);
 r.fail(true);assert.equal(await r.news.due('a',{ticking:true}),true,'the whole look says what is wrong');const n=r.calls.length;await r.look(null);assert.equal(r.calls.length,n,'nobody to ask');
 // Only the newest look counts.
 r.fail(false);const old=await r.news.before('a');r.wait(5);const fresh=await r.news.before('a');fresh(true);old(false);r.wait(OFTEN);assert.equal(await r.news.due('a',{ticking:true}),false);
});
