import test from 'node:test';import assert from 'node:assert/strict';
import {createAgreement,TEXTS,fileOf} from '../web/src/agreement.js';
function setup({saved=[],yes=true}={}){const files=new Map(saved.map(p=>[p,'{}'])),asked=[],m=new Map(),store={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};
 const cloud={listPrivate:async()=>[...files.keys()].map(path=>({path})),uploadPrivate:async(_,p,b)=>{files.set(p,new TextDecoder().decode(b));},deleteAgreement:async()=>files.clear()};
 return {files,asked,a:createAgreement({cloud,store,now:()=>'2026-12-27T00:00:00Z',ask:async open=>{asked.push(open.map(o=>o.doc));return yes&&{news:false};}})};}
test('both boxes once per account, kept in the person’s own Drive',async()=>{
 const s=setup();assert.equal(await s.a.ensure('one'),true);assert.equal(await s.a.ensure('one'),true);assert.deepEqual(s.asked,[['terms','privacy']]);
 assert.deepEqual(JSON.parse(s.files.get(fileOf('terms'))),{document:'terms',version:TEXTS.terms.version,accepted:'2026-12-27T00:00:00Z'});assert.ok(s.files.has(fileOf('privacy')));
});
test('a yes from another device counts, and a new version asks for that text alone',async()=>{
 const both=setup({saved:[fileOf('terms'),fileOf('privacy')]});assert.equal(await both.a.ensure('one'),true);assert.deepEqual(both.asked,[]);
 const older=setup({saved:['accepted/terms-2020-01-01.json',fileOf('privacy')]});await older.a.ensure('one');assert.deepEqual(older.asked,[['terms']]);
});
test('no is no, and a withdrawn yes is asked for again',async()=>{
 const no=setup({yes:false});assert.equal(await no.a.ensure('one'),false);assert.equal(no.files.size,0);
 const s=setup();await s.a.ensure('one');await s.a.withdraw('one');assert.equal(s.files.size,0);await s.a.ensure('one');assert.equal(s.asked.length,2);
});
