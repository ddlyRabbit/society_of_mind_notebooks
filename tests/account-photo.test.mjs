import test from 'node:test';import assert from 'node:assert/strict';
import {photoAddress,createAccountPhoto} from '../web/src/account-photo.js';import {hasAccountView,initialOf} from '../web/src/account-view.js';
const store=()=>{const m=new Map();return {m,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};},PIC='data:image/jpeg;base64,AAAA',LINK='https://lh3.googleusercontent.com/a/abc=s64';
test('only Google’s picture host, only over https, and only a small square',()=>{
 assert.equal(photoAddress(LINK),'https://lh3.googleusercontent.com/a/abc=s96-c');assert.equal(photoAddress('https://lh3.googleusercontent.com/a-/x_y-z'),'https://lh3.googleusercontent.com/a-/x_y-z=s96-c');
 for(const bad of ['http://lh3.googleusercontent.com/a/b','https://lh3.googleusercontent.com.evil.example/a','https://evil.example/a/b=s64','https://u:p@lh3.googleusercontent.com/a','https://lh3.googleusercontent.com:444/a','https://lh3.googleusercontent.com/a?x=1','https://lh3.googleusercontent.com/','javascript:1','',null,undefined,'x'.repeat(3000)])assert.equal(photoAddress(bad),null,String(bad));
});
test('kept for one account, asked for once a day, gone after signing out or a switch',async()=>{
 const s=store();let at=1e9,asked=0,shown=[];const make=()=>createAccountPhoto({store:s,now:()=>at,online:()=>true,link:async()=>{asked++;return LINK;},picture:async()=>PIC,changed:v=>shown.push(v)});let photo=make();
 assert.equal(photo.of('one'),'');await photo.look();assert.deepEqual([asked,shown],[1,[PIC]]);assert.equal(photo.of('one'),PIC);await photo.look();assert.equal(asked,1);
 photo=make();assert.equal(photo.of('one'),PIC);await photo.look();assert.equal(asked,1,'a restart within a day asks for nothing');at+=2*86400000;await photo.look();assert.equal(asked,2);
 assert.equal(photo.of('two'),'');assert.equal(s.m.size,0,'someone else’s photo is removed');await photo.look();assert.equal(photo.of(null),'');assert.equal(s.m.size,0,'and so is it after signing out');
});
test('a late answer never shows on another account, and a failure keeps what was there',async()=>{
 const s=store();let give,at=1e9;const photo=createAccountPhoto({store:s,now:()=>at,online:()=>true,link:id=>id==='one'?new Promise(r=>give=r):Promise.reject(Error('offline')),picture:async()=>PIC,changed:()=>assert.fail('shown')});
 photo.of('one');const late=photo.look();photo.of('two');give(LINK);await late;assert.equal(s.m.size,0);
 s.setItem('som-account-photo',JSON.stringify({id:'two',at:0,picture:PIC}));await photo.look();assert.equal(photo.of('two'),PIC);
 s.setItem('som-account-photo',JSON.stringify({id:'two',at:0,picture:'https://evil.example/x'}));assert.equal(photo.of('two'),'','only a picture of our own is ever shown');
});
test('no photo at Google, or no connection',async()=>{
 const s=store();let asked=0,online=false;const photo=createAccountPhoto({store:s,now:()=>1e9,online:()=>online,link:async()=>{asked++;return '';},picture:async()=>assert.fail('asked')});photo.of('one');await photo.look();assert.equal(asked,0);online=true;await photo.look();await photo.look();assert.equal(asked,1);assert.equal(photo.of('one'),'');
});
test('the web and computers have the button; phones, tablets and the course editor do not',()=>{
 const on=p=>hasAccountView({cap:p&&{getPlatform:()=>p}});assert.deepEqual(['linux','macos','windows','electron',undefined,'web'].map(on),[true,true,true,true,true,true]);assert.deepEqual(['android','ios'].map(on),[false,false]);assert.equal(hasAccountView({embedded:true,cap:undefined}),false);
 assert.deepEqual(['asha rao','  Émile','(ravi)','अभिनव','','…'].map(initialOf),['A','É','R','अ','','']);
});
