// The terms and the privacy policy: two boxes, both empty, once per version. Each yes is
// kept on this device. When Google Drive is connected it is kept there as well, in the same
// files as the web app, so that one yes counts on every device.
export const TERMS='2026-12-27',PRIVACY='2026-12-27';
const SITE='https://notebooks.societyofmind.co/',KEY='som-agreed-v1';
export const DOCUMENTS=Object.freeze({
 terms:Object.freeze({version:TERMS,url:SITE+'terms',say:'I’m 18 or over and agree to the ',link:'terms'}),
 privacy:Object.freeze({version:PRIVACY,url:SITE+'privacy-policy',say:'I agree to the ',link:'privacy policy'})});
const NAMES=Object.keys(DOCUMENTS),fileOf=(name,version=DOCUMENTS[name].version)=>'accepted/'+name+'-'+version+'.json';
export function createAgreement({storage=globalThis.localStorage,now=()=>new Date(),documents=DOCUMENTS}={}){
 const file=name=>fileOf(name,documents[name].version);
 const read=()=>{try{const v=JSON.parse(storage.getItem(KEY)||'{}');return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch{return {};}},write=v=>{try{storage.setItem(KEY,JSON.stringify(v));}catch{/* asked again next time */}};
 const yes=name=>{const v=read()[name];return v?.version===documents[name].version&&typeof v.accepted==='string'?v:null;};
 const missing=()=>NAMES.filter(name=>!yes(name));
 const accept=(names,accepted=now().toISOString())=>{const all=read();for(const name of names)all[name]={version:documents[name].version,accepted};write(all);};
 /** What the connected Drive already holds. Two devices may have said yes at the same moment, which is a yes too. */
 const inDrive=async cloud=>{const found=[];for(const name of NAMES)try{if((await cloud.listPrivate('google',file(name))).some(f=>f.path===file(name)))found.push(name);}catch(e){if(!String(e?.message).startsWith('Conflicting immutable cloud files'))throw e;found.push(name);}return found;};
 /** Drive and this device learn from each other. */
 async function share(cloud){
  const there=await inDrive(cloud);accept(there.filter(name=>!yes(name)));
  for(const name of NAMES){const y=yes(name);if(y&&!there.includes(name))await cloud.uploadPrivate('google',file(name),new TextEncoder().encode(JSON.stringify({document:name,version:y.version,accepted:y.accepted})));}
 }
 /** Everything that says yes goes; notes stay. */
 async function withdraw(cloud=null){if(cloud)await cloud.deletePrivateAgreements('google');try{storage.removeItem(KEY);}catch{write({});}}
 return {missing,accept,share,withdraw,given:()=>missing().length<NAMES.length};
}
/** Shows a box for each text that is left and goes on by itself when all are ticked. It cannot be closed unanswered. */
export function askAgreement(names,{open,documents=DOCUMENTS,note=''}){return new Promise(done=>{
 const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;},box=make('dialog','','ask-dialog agreement'),title=make('h2',names.length===2?'Before you start':'This text has changed'),ticks=[];title.id='agreementTitle';box.setAttribute('aria-labelledby',title.id);
 box.append(title);if(note)box.append(make('p',note));
 for(const name of names){const d=documents[name],label=make('label','','agreement-tick'),tick=make('input'),line=make('span',d.say),link=make('a',d.link);tick.type='checkbox';tick.name=name;link.href=d.url;link.target='_blank';link.rel='noopener noreferrer';link.onclick=e=>{if(open){e.preventDefault();void open(d.url);}};line.append(link);label.append(tick,line);box.append(label);ticks.push(tick);}
 let answered=false;const stay=()=>{if(!answered&&box.isConnected&&!box.open)box.showModal();};
 box.addEventListener('cancel',e=>e.preventDefault());box.addEventListener('close',stay);
 for(const t of ticks)t.onchange=()=>{if(!answered&&ticks.every(x=>x.checked)){answered=true;box.close();box.remove();done();}};
 document.body.append(box);box.showModal();
});}
