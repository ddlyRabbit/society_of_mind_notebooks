'use strict';
// The Mac layer without a Mac: what it presses exists, and it answers what it should.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {page,placed,menuTemplate,textMenu,Mac}=require('../src/mac.cjs'),html=fs.readFileSync(path.join(__dirname,'../../web/index.html'),'utf8'),view=fs.readFileSync(path.join(__dirname,'../../web/src/account-view.js'),'utf8');
const flat=items=>items.flatMap(i=>[i,...(Array.isArray(i.submenu)?flat(i.submenu):[])]);
test('every menu item presses something the page knows, and every button it presses exists',()=>{
 const code=page.toString(),pressed=[];for(const i of flat(menuTemplate({name:'Notebooks',run:n=>pressed.push(n),edit:n=>pressed.push(n),s:{notebook:true}})))i.click?.();
 assert.ok(pressed.length>25);for(const n of pressed)assert.ok(['undo','redo'].includes(n)||new RegExp('[{,\\s]'+n+':').test(code),n);
 const ids=[...code.matchAll(/press\('(\w+)'\)|tool\('\w+','(\w+)'\)|\$\('(\w+)'\)/g)].map(m=>m[1]||m[2]||m[3]);assert.ok(ids.length>25);for(const id of ids)assert.ok(html.includes('id="'+id+'"')||view.includes("id:'"+id+"'"),id);
});
test('no shortcut picks up a tool that has no button here',()=>{
 const css=fs.readFileSync(path.join(__dirname,'../../web/style.css'),'utf8'),hidden=[.../body:not\(\.android-notes\) :is\(([^)]*)\)\{display:none!important\}/.exec(css)[1].matchAll(/#(\w+)/g)].map(m=>m[1]);assert.ok(hidden.includes('pencil'));
 const pressed=[];for(const i of flat(menuTemplate({name:'Notebooks',run:n=>pressed.push(n),edit(){},s:{notebook:true}})))i.click?.();for(const id of hidden){assert.ok(!pressed.includes(id),id);assert.ok(!page.toString().includes("'"+id+"')"),id);}
});
test('no shortcut is given twice, and items wait for a notebook or a closed dialog',()=>{
 const all=s=>flat(menuTemplate({name:'Notebooks',run(){},edit(){},s})),keys=all({}).map(i=>i.accelerator).filter(Boolean);assert.equal(new Set(keys).size,keys.length);
 const on=(s,label)=>all(s).find(i=>i.label===label).enabled;assert.equal(on({},'Pen'),false);assert.equal(on({notebook:true},'Pen'),true);assert.equal(on({notebook:true,dialog:true},'Pen'),false);assert.equal(on({},'New Notebook'),true);assert.equal(on({dialog:true},'New Notebook'),false);
});
test('one menu is shown; the shortcuts of all the others work without being seen',()=>{
 const t=menuTemplate({name:'Notebooks',run(){},edit(){},s:{notebook:true}});assert.equal(t.length,1);const seen=t[0].submenu.filter(i=>i.visible!==false),hidden=t[0].submenu.filter(i=>i.visible===false);
 assert.deepEqual(seen.map(i=>i.role||i.label).filter(Boolean),['about','Settings…','services','hide','hideOthers','unhide','quit']);
 for(const i of hidden){assert.equal(i.acceleratorWorksWhenHidden,true);assert.ok(i.role||i.accelerator,i.label);}for(const r of ['cut','copy','paste','selectAll','close','minimize'])assert.ok(hidden.some(i=>i.role===r),r);assert.ok(hidden.some(i=>i.accelerator==='Control+Command+F'&&i.click&&!i.role),'our own full screen item');
});
test('the window opens where it was, unless that screen is gone',()=>{
 const screens=[{x:0,y:25,width:1440,height:875}],was={x:100,y:60,width:1000,height:700};assert.deepEqual(placed({...was,full:true},screens),was);
 for(const bad of [null,{},{...was,x:3000},{...was,y:-200},{...was,width:10},{...was,x:1.5}])assert.equal(placed(bad,screens),null);
});
test('text gets the system’s menu, and paper gets none',()=>{
 const flags={canCut:true,canCopy:true,canPaste:true};assert.equal(textMenu({isEditable:false,selectionText:' ',editFlags:flags}),null);
 const labels=p=>textMenu(p,{}).map(i=>i.label||i.role||i.type);assert.deepEqual(labels({isEditable:true,selectionText:'',misspelledWord:'teh',dictionarySuggestions:['the'],editFlags:flags}),['the','Learn Spelling','separator','cut','copy','paste']);
 assert.deepEqual(labels({isEditable:false,selectionText:'harbor',editFlags:flags}),['Look Up “harbor”','separator','copy']);
});
test('the Mac hears which version is out, and only opens the website for it',async()=>{
 const {SiteUpdates}=require('../src/updates.cjs'),opened=[],at=(list,version='1.0.7')=>new SiteUpdates({shell:{openExternal:async u=>opened.push(u)},version,list:async()=>list});
 assert.deepEqual(await at({mac:{version:'1.0.10'}}).check(),{status:'available',channel:'mac-direct',installedVersion:'1.0.7',version:'1.0.10'});for(const l of [{},{ubuntu:{version:'2.0.0'}},{mac:{version:'1.0.7'}},{mac:{version:'1.0.6'}}])assert.equal((await at(l).check()).status,'current');
 await assert.rejects(at({mac:{version:'https://x'}}).check());assert.equal((await at({}).open()).status,'storeOpened');assert.deepEqual(opened,['https://notebooks.societyofmind.co/download']);
});
test('a file address works once, sleep is held off only while there is work, and closing only hides until Quit',()=>{
 const held=[],electron={app:{on(){}},powerSaveBlocker:{start:()=>held.push(1),stop:()=>held.pop()}},m=new Mac({electron,dir:'/nowhere'}),id='00000000-0000-4000-8000-000000000000';
 m.opened.set(id,'/tmp/a.pdf');assert.equal(m.take('/opened/'+id),'/tmp/a.pdf');assert.equal(m.take('/opened/'+id),null);assert.equal(m.take('/index.html'),null);
 m.power();assert.equal(held.length,0);m.said={busy:true};m.power();m.power();assert.equal(held.length,1);m.said={};m.power();assert.equal(held.length,0);m.progress({loaded:1,total:10});assert.equal(held.length,1);m.progress({loaded:10,total:10});assert.equal(held.length,0);
 let hidden=0;m.win={isDestroyed:()=>false,setProgressBar(){},isFullScreen:()=>false,hide:()=>hidden++};assert.equal(m.hides(),true);assert.equal(hidden,1);assert.equal(m.free(),false);m.quitting=true;assert.equal(m.hides(),false);assert.equal(hidden,1);
 assert.equal(m.free(),false,'before the page has said anything');m.said={busy:true};assert.equal(m.free(),false);m.said={busy:false};assert.equal(m.free(),true);
});
test('Ubuntu says that a new version is out, unless its own updates bring it',async()=>{
 const {SiteUpdates}=require('../src/updates.cjs'),at=(version,source=false)=>new SiteUpdates({shell:{},version,app:'ubuntu',source,list:async()=>({ubuntu:{version:'1.0.10'}})}).check();
 assert.deepEqual(await at('1.0.9'),{status:'available',channel:'ubuntu-direct',installedVersion:'1.0.9',version:'1.0.10'});assert.equal((await at('1.0.10')).status,'current');assert.deepEqual(await at('1.0.9',true),{status:'store',channel:'ubuntu-source',installedVersion:'1.0.9'});
});
