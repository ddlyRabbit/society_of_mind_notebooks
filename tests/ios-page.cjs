'use strict';
// The few page controls the shared journey uses, for the iPhone app in the Simulator.
// Questions go in as files that a test-only hook in the app picks up and answers
// (tests/ios-journey.sh adds it to a throwaway checkout; no released app has it).
const fs=require('node:fs'),path=require('node:path');
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),source=v=>v instanceof RegExp?{re:v.source,flags:v.flags}:{is:String(v)};
/** Runs in the app: find elements by the steps of a locator, then do one thing. */
function act({steps,action,value}){
 const norm=t=>String(t??'').replace(/\s+/g,' ').trim(),fits=(q,t,exact)=>'re' in q?new RegExp(q.re,q.flags).test(norm(t)):exact?norm(t)===norm(q.is):norm(t).toLowerCase().includes(norm(q.is).toLowerCase());
 const seen=e=>{if(!e?.isConnected)return false;const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';};
 const TAGS={button:'button,[role=button],input[type=button],input[type=submit]',heading:'h1,h2,h3,h4,h5,h6,[role=heading]'};
 let found=[document];
 for(const s of steps){
  if('at' in s){found=s.at<0?found.slice(-1):found.slice(s.at,s.at+1);continue;}
  found=[...new Set(found.flatMap(root=>[...root.querySelectorAll(s.css||TAGS[s.role]||'[role='+s.role+']')]))];
  if(s.role)found=found.filter(e=>seen(e)&&fits(s.name,e.getAttribute('aria-label')||e.textContent||e.value,s.exact));
  if(s.hasText)found=found.filter(e=>fits(s.hasText,e.textContent,false));
 }
 const e=found[0];if(action==='count')return found.length;if(action==='state')return {attached:Boolean(e),visible:seen(e)};if(action==='text')return e?e.textContent:null;
 if(!e)return {missing:true};
 if(action==='scroll'){e.scrollIntoView({block:'nearest'});return true;}
 if(action==='click'){if(!seen(e)||e.disabled)return {missing:true};e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,top=document.elementFromPoint(x,y);if(top&&!e.contains(top)&&!top.contains(e))return {missing:true,under:top.tagName+'#'+top.id};
  const o={bubbles:true,cancelable:true,composed:true,clientX:x,clientY:y,pointerId:1,pointerType:'touch',isPrimary:true,button:0};for(const t of ['pointerdown','pointerup'])e.dispatchEvent(new PointerEvent(t,o));e.focus?.();e.click();return true;}
 if(action==='fill'){e.focus();const set=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),'value')?.set;if(set)set.call(e,value);else e.textContent=value;e.dispatchEvent(new InputEvent('input',{bubbles:true,data:value}));return true;}
 if(action==='press'){for(const t of ['keydown','keyup'])e.dispatchEvent(new KeyboardEvent(t,{key:value,bubbles:true,cancelable:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true;}
 if(action==='files'){const raw=atob(value.data),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0)),d=new DataTransfer();d.items.add(new File([bytes],value.name,{type:value.type}));e.files=d.files;e.dispatchEvent(new Event('change',{bubbles:true}));return true;}
 throw Error('Unknown action '+action);
}
class Locator{
 constructor(page,steps){this.page=page;this.steps=steps;}
 add(s){return new Locator(this.page,[...this.steps,s]);}
 locator(css,{hasText}={}){return this.add({css,...(hasText?{hasText:source(hasText)}:{})});}
 getByRole(role,{name='',exact=false}={}){return this.add({role,name:source(name),exact});}
 first(){return this.add({at:0});} last(){return this.add({at:-1});} nth(at){return this.add({at});}
 run(action,value){return this.page.evaluate(act,{steps:this.steps,action,value});}
 async insist(action,value,timeout=this.page.timeout){const end=Date.now()+timeout;for(;;){const r=await this.run(action,value);if(!r?.missing)return r;if(Date.now()>end)throw Error('Timed out: '+action+' '+JSON.stringify(this.steps)+(r.under?' is under '+r.under:''));await sleep(150);}}
 async waitFor({state='visible',timeout=this.page.timeout}={}){const end=Date.now()+timeout;for(;;){const s=await this.run('state');if(state==='visible'?s.visible:state==='attached'?s.attached:state==='hidden'?!s.visible:!s.attached)return;if(Date.now()>end)throw Error('Timed out waiting for '+JSON.stringify(this.steps)+' to be '+state);await sleep(150);}}
 async isVisible(){return (await this.run('state')).visible;} count(){return this.run('count');} textContent(){return this.run('text');}
 click(o={}){return this.insist('click',undefined,o.timeout);} fill(v){return this.insist('fill',v);} press(k){return this.insist('press',k);} scrollIntoViewIfNeeded(){return this.insist('scroll');}
 setInputFiles(file){return this.insist('files',{name:path.basename(file),type:'audio/wav',data:fs.readFileSync(file).toString('base64')});}
}
/** ask({js,arg}) runs js as the body of an async function in the app and gives back its value. */
class Page{
 constructor(ask,picture){this.ask=ask;this.picture=picture;this.timeout=30000;}
 setDefaultTimeout(ms){this.timeout=ms;} on(){}
 evaluate(fn,arg){return this.ask({js:'return await ('+fn+')(arg);',arg:arg===undefined?null:arg});}
 locator(css,o){return new Locator(this,[]).locator(css,o);} getByRole(r,o){return new Locator(this,[]).getByRole(r,o);}
 waitForSelector(css,o){return this.locator(css).first().waitFor(o);} waitForTimeout(ms){return sleep(ms);}
 async waitForFunction(fn,arg,{timeout=this.timeout}={}){const end=Date.now()+timeout;for(;;){if(await this.evaluate(fn,arg))return;if(Date.now()>end)throw Error('Timed out: '+String(fn).slice(0,90));await sleep(200);}}
 screenshot({path:file}){return this.picture(file);}
 reload(){return this.ask({js:'setTimeout(()=>location.reload(),50);return true;',arg:null}).then(()=>sleep(2500));}
}
/** Questions and answers as files in a folder both sides can reach. */
function files(dir){
 let n=0;fs.rmSync(dir,{recursive:true,force:true});fs.mkdirSync(dir,{recursive:true});
 return async ({js,arg},timeout=7200000)=>{const id=++n,to=path.join(dir,'ask.json'),from=path.join(dir,'answer-'+id+'.json');fs.writeFileSync(to+'.tmp',JSON.stringify({id,js,arg:JSON.stringify(arg)}));fs.renameSync(to+'.tmp',to);
  for(const end=Date.now()+timeout;;){if(fs.existsSync(from)){const r=JSON.parse(fs.readFileSync(from,'utf8'));fs.rmSync(from);if(r.error)throw Error(r.error);return r.value===undefined||r.value===''?undefined:JSON.parse(r.value);}if(Date.now()>end)throw Error('The app did not answer');await sleep(40);}};
}
module.exports={Page,files};
