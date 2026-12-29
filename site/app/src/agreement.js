// The first time someone signs in: two boxes, the terms and the privacy policy, once per
// account and version. Each yes is kept in the person's own Drive, as the web app does it,
// so it counts on every device. A new version of one text brings back that one box.
// The versions must match site-src/community/settings.js on branch website.
export const TEXTS=Object.freeze({terms:{version:'2026-12-29',url:'https://notebooks.societyofmind.co/terms'},privacy:{version:'2026-12-29',url:'https://notebooks.societyofmind.co/privacy-policy'}});
import {firstYes} from './places.js';
const KEY='som-agreed',DOCS=Object.keys(TEXTS),recordOf=/^accepted\/(terms|privacy)-/;
export const fileOf=doc=>'accepted/'+doc+'-'+TEXTS[doc].version+'.json';
export function createAgreement({cloud,ask,joined=()=>{},store=globalThis.localStorage,now=()=>new Date().toISOString()}){
 const read=()=>{try{const v=JSON.parse(store.getItem(KEY)||'{}');return v&&typeof v==='object'?v:{};}catch{return {};}},write=v=>{try{store.setItem(KEY,JSON.stringify(v));}catch{/* Drive has it too */}};
 const keep=(account,doc)=>{const all=read();write({...all,[account]:{...all[account],[doc]:TEXTS[doc].version}});};
 /** True once this account has said yes to both; asks only for what is missing. */
 async function ensure(account){
  let open=DOCS.filter(d=>read()[account]?.[d]!==TEXTS[d].version);if(!open.length)return true;
  const saved=(await cloud.listPrivate('google','accepted/').catch(()=>null))?.map(f=>f.path),first=saved&&firstYes(saved);open=open.filter(d=>{if(!saved?.includes(fileOf(d)))return true;keep(account,d);return false;});if(!open.length)return true;
  if(!await ask(open.map(d=>({doc:d,url:TEXTS[d].url}))))return false;const accepted=now();if(first&&open.includes('terms'))void joined();
  for(const d of open){keep(account,d);await cloud.uploadPrivate('google',fileOf(d),new TextEncoder().encode(JSON.stringify({document:d,version:TEXTS[d].version,accepted}))).catch(()=>{});}
  return true;
 }
 /** Takes the yes back: its records go, in Drive and here. Notes stay where they are. */
 async function withdraw(account){await cloud.deleteAgreement('google');const all=read();delete all[account];write(all);}
 return {ensure,withdraw};
}
export const isRecord=path=>recordOf.test(path);
/** Two empty boxes; when all are ticked it goes on by itself. */
export function askForAgreement({el,modal,close,dialog,openLink},open){
 return new Promise(done=>{
  let answered=false;const finish=v=>{if(answered)return;answered=true;done(v);},body=el('div',undefined,{class:'agreement'}),ticks=open.map(({doc,url})=>{
   const label=el('label'),box=el('input',undefined,{type:'checkbox',name:doc}),link=el('a',doc==='terms'?'terms':'privacy policy',{href:url});link.onclick=e=>{e.preventDefault();openLink(url);};
   const words=el('span',doc==='terms'?'I’m 18 or over and agree to the ':'I agree to the ');words.append(link);label.append(box,words);body.append(label);return box;});
  for(const t of ticks)t.onchange=()=>{if(ticks.every(x=>x.checked)){finish(true);close();}};
  modal('One thing before you start',body);dialog.addEventListener('close',()=>finish(false),{once:true});
 });
}
