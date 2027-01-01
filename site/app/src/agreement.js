// The first time someone signs in: two boxes, the terms and the privacy policy, once per
// account and version. Each yes is kept in the person's own Drive, as the web app does it,
// so it counts on every device. A new version of one text brings back that one box.
// The versions must match site-src/community/settings.js on branch website.
export const TEXTS=Object.freeze({terms:{version:'2027-01-02',url:'https://notebooks.societyofmind.co/terms'},privacy:{version:'2027-01-02',url:'https://notebooks.societyofmind.co/privacy-policy'}});
const KEY='som-agreed',DOCS=Object.keys(TEXTS),recordOf=/^accepted\/(terms|privacy)-/;
export const fileOf=doc=>'accepted/'+doc+'-'+TEXTS[doc].version+'.json';
export function createAgreement({cloud,ask,said=()=>{},store=globalThis.localStorage,now=()=>new Date().toISOString()}){
 const read=()=>{try{const v=JSON.parse(store.getItem(KEY)||'{}');return v&&typeof v==='object'?v:{};}catch{return {};}},write=v=>{try{store.setItem(KEY,JSON.stringify(v));}catch{/* Drive has it too */}};
 const keep=(account,doc)=>{const all=read();write({...all,[account]:{...all[account],[doc]:TEXTS[doc].version}});};
 /** True once this account has said yes to both; asks only for what is missing. */
 async function ensure(account){
  let open=DOCS.filter(d=>read()[account]?.[d]!==TEXTS[d].version);if(!open.length)return true;
  const saved=(await cloud.listPrivate('google','accepted/').catch(()=>null))?.map(f=>f.path);open=open.filter(d=>{if(!saved?.includes(fileOf(d)))return true;keep(account,d);return false;});if(!open.length)return true;
  const yes=await ask(open.map(d=>({doc:d,url:TEXTS[d].url})),{before:saved?.some(isRecord)===true});if(!yes)return false;const accepted=now();await said(account,yes);
  for(const d of open){keep(account,d);await cloud.uploadPrivate('google',fileOf(d),new TextEncoder().encode(JSON.stringify({document:d,version:TEXTS[d].version,accepted}))).catch(()=>{});}
  return true;
 }
 /** Takes the yes back: its records go, in Drive and here. Notes stay where they are. */
 async function withdraw(account){await cloud.deleteAgreement('google');const all=read();delete all[account];write(all);}
 /** Has this account said yes to both on this device? */
 const has=account=>DOCS.every(d=>read()[account]?.[d]===TEXTS[d].version);
 /** The yes was taken back on another device. */
 const forget=account=>{const all=read();delete all[account];write(all);};
 return {ensure,withdraw,has,forget,versions:()=>Object.fromEntries(DOCS.map(d=>[d,TEXTS[d].version]))};
}
export const isRecord=path=>recordOf.test(path);
/** Two empty boxes; when both are ticked it goes on by itself. Above them one that nobody has to tick: product news. */
export function askForAgreement({el,modal,close,dialog,openLink},open,{before=false}={}){
 return new Promise(done=>{
  let answered=false;const finish=v=>{if(answered)return;answered=true;done(v);},extra=el('div',undefined,{class:'agreement-news',...(open.some(o=>o.doc==='privacy')?{}:{hidden:''})}),body=el('div',undefined,{class:'agreement'}),news=el('input',undefined,{type:'checkbox',name:'news'}),wish=el('label');
  wish.append(news,el('span','Email me product news (optional)'));extra.append(wish);
  const ticks=open.map(({doc,url})=>{
   const label=el('label'),box=el('input',undefined,{type:'checkbox',name:doc}),link=el('a',doc==='terms'?'terms':'privacy policy',{href:url});link.onclick=e=>{e.preventDefault();openLink(url);};
   const words=el('span',doc==='terms'?'I’m 18 or over and agree to the ':'I agree to the ');words.append(link);if(doc==='privacy')words.append('. We keep your Google name and email.');label.append(box,words);body.append(label);return box;});
  for(const t of ticks)t.onchange=()=>{if(ticks.every(x=>x.checked)){finish({news:news.checked});close();}};
  modal(before?'Our terms have changed':'One thing before you start',extra,body);dialog.addEventListener('close',()=>finish(false),{once:true});
 });
}
