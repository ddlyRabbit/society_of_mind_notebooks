import test from 'node:test';import assert from 'node:assert/strict';
import {DriveNews,OFTEN,APART,AWAY,SELDOM} from '../web/src/drive-news.js';
function rig(){let t=1e6,answer=false,asked=0;const news=new DriveNews({now:()=>t,ask:async()=>{asked++;if(answer==='broken')throw Error('offline');return answer;}});
 const tick=(account='a')=>{t+=OFTEN;return news.due(account,{ticking:true});};return {news,tick,wait:ms=>{t+=ms;},say:v=>{answer=v;},asked:()=>{const n=asked;asked=0;return n;}};}
test('nothing new: one small question every half minute and no look',async()=>{const r=rig();r.news.look();for(let i=0;i<5;i++)assert.equal(await r.tick(),false);assert.equal(r.asked(),5);});
test('news is looked at, by the clock never more often than once a minute, and at once for someone who comes back',async()=>{
 const r=rig();r.news.look();r.say(true);assert.equal(await r.tick(),false,'just looked');assert.equal(await r.news.due('a'),true);assert.equal(await r.tick(),true);r.news.look();r.wait(APART);assert.equal(await r.news.due('a',{ticking:true}),true);
 r.say('broken');assert.equal(await r.news.due('a',{ticking:true}),true,'the whole look says what is wrong');r.asked();assert.equal(await r.news.due(null,{ticking:true}),true);assert.equal(r.asked(),0,'nobody to ask');
});
test('nobody there: every five minutes, until someone touches the window or something arrives',async()=>{
 const r=rig();r.news.look();while(!r.news.away)await r.tick();r.asked();for(let i=0;i<20;i++)await r.tick();assert.equal(r.asked(),2,'ten minutes');assert.equal(r.news.touch(),true,'back');assert.equal(r.news.touch(),false);await r.tick();assert.equal(r.asked(),1);
 r.wait(AWAY);assert.equal(r.news.away,true);r.news.came();assert.equal(r.news.away,false,'whoever watches it arrive wants the next bit too');assert.ok(SELDOM>AWAY);
});
