import test from 'node:test';import assert from 'node:assert/strict';
import {createAgreement,DOCUMENTS,TERMS,PRIVACY} from '../web/src/agreement.js';
const store=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),m};};
// The private folder of cloud.js: one path holds one content, and two contents are an error.
function drive(files=[]){return {files,failing:false,
 async listPrivate(_p,prefix){if(this.failing)throw Error('Cloud request failed (500)');const out=new Map();for(const f of files.filter(f=>f.path.startsWith(prefix))){if(out.has(f.path)&&out.get(f.path).body!==f.body)throw Error('Conflicting immutable cloud files: '+f.path);out.set(f.path,f);}return [...out.values()];},
 async uploadPrivate(_p,path,bytes){const body=new TextDecoder().decode(bytes),old=files.find(f=>f.path===path);if(old&&old.body!==body)throw Error('Immutable cloud path already contains different bytes: '+path);if(!old)files.push({path,body});},
 async deletePrivateAgreements(){for(let i=files.length-1;i>=0;i--)if(files[i].path.startsWith('accepted/'))files.splice(i,1);}};}
const make=(storage,at='2026-12-27T10:00:00.000Z',documents=DOCUMENTS)=>createAgreement({storage,now:()=>new Date(at),documents});
test('two texts, each once per version, kept on this device',()=>{
 const s=store(),a=make(s);assert.deepEqual(a.missing(),['terms','privacy']);assert.equal(a.given(),false);a.accept(['terms']);assert.deepEqual(a.missing(),['privacy']);a.accept(['privacy']);assert.deepEqual(make(s).missing(),[]);
 const next=make(s,undefined,{...DOCUMENTS,privacy:{...DOCUMENTS.privacy,version:'2027-02-01'}});assert.deepEqual(next.missing(),['privacy'],'only the text that changed comes back');
 for(const bad of ['{','[]','null','{"terms":true}','{"terms":{"version":"'+TERMS+'"}}']){const b=store();b.setItem('som-agreed-v1',bad);assert.deepEqual(make(b).missing(),['terms','privacy']);}
});
test('one yes counts on every device, in the files the web app uses',async()=>{
 const d=drive(),first=make(store());first.accept(['terms','privacy']);await first.share(d);
 assert.deepEqual(d.files.map(f=>f.path).sort(),['accepted/privacy-'+PRIVACY+'.json','accepted/terms-'+TERMS+'.json']);assert.deepEqual(JSON.parse(d.files.find(f=>/terms/.test(f.path)).body),{document:'terms',version:TERMS,accepted:'2026-12-27T10:00:00.000Z'});
 const second=make(store(),'2026-12-28T10:00:00.000Z');await second.share(d);assert.deepEqual(second.missing(),[]);assert.equal(d.files.length,2);
 // A device that asked again before it was connected keeps its own date and does not disturb the first.
 const third=make(store(),'2026-12-29T10:00:00.000Z');third.accept(['terms','privacy']);await third.share(d);assert.equal(d.files.length,2);
});
test('two devices that agree at the same moment both count',async()=>{
 const d=drive([{path:'accepted/terms-'+TERMS+'.json',body:'a'},{path:'accepted/terms-'+TERMS+'.json',body:'b'}]),a=make(store());await a.share(d);assert.deepEqual(a.missing(),['privacy']);assert.equal(d.files.length,2);
 d.failing=true;await assert.rejects(make(store()).share(d),/500/,'a Drive that does not answer is no yes');
});
test('withdrawing removes every record and is not done halfway',async()=>{
 const s=store(),a=make(s),d=drive([{path:'m/doc/note.json',body:'my note'}]);a.accept(['terms','privacy']);await a.share(d);
 const broken={...d,deletePrivateAgreements:async()=>{throw Error('offline');}};await assert.rejects(a.withdraw(broken),/offline/);assert.deepEqual(a.missing(),[],'still agreed, so that it can be tried again');
 await a.withdraw(d);assert.deepEqual(a.missing(),['terms','privacy']);assert.deepEqual(d.files.map(f=>f.path),['m/doc/note.json']);
});
