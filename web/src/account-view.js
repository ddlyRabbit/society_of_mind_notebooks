// One button at the top of the drawer for the account and everything else that is not a notebook.
// Pressing it puts those options where the notebooks were; closing it brings the notebooks back.
// Android, iPhone and iPad keep their drawer as it is: this is the one place that decides.
export const hasAccountView=({embedded=false,cap=globalThis.Capacitor}={})=>!embedded&&!['android','ios'].includes(cap?.getPlatform?.());
/** The first letter of a name, in any script. */
export const initialOf=name=>{const c=[...String(name||'').trim()].find(x=>/[\p{L}\p{N}]/u.test(x));return c?c.toLocaleUpperCase():'';};
const SVG='http://www.w3.org/2000/svg';
function person(){const s=document.createElementNS(SVG,'svg');for(const [k,v] of Object.entries({class:'ui-icon',viewBox:'0 0 24 24','aria-hidden':'true',focusable:'false'}))s.setAttribute(k,v);const c=document.createElementNS(SVG,'circle');for(const [k,v] of [['cx',12],['cy',8.5],['r',4]])c.setAttribute(k,v);const p=document.createElementNS(SVG,'path');p.setAttribute('d','M4.500 20.500c.7-3.900 3.600-6 7.500-6s6.800 2.100 7.500 6');s.append(c,p);return s;}
/** The round picture of whoever is signed in: their photo, else the first letter of their name, else a figure. */
export function drawFace(node,who,el){
 const letter=initialOf(who.name),plain=()=>node.replaceChildren(...(letter?[letter]:[person()]));node.classList.toggle('plain',!letter&&!who.photo);
 if(!who.photo){plain();return;}
 const img=el('img',undefined,{alt:'',draggable:'false'});img.onerror=plain;img.src=who.photo;node.replaceChildren(img);
}
export function createAccountView({library,el,icon,closed=()=>{}}){
 const $=id=>document.getElementById(id),head=library.querySelector('.asidehead');
 const face=()=>el('span',undefined,{class:'account-face','aria-hidden':'true'}),small=face(),large=face();
 const entry=el('button',undefined,{id:'accountButton',type:'button',class:'icon','aria-expanded':'false','aria-controls':'accountView'}),mark=el('span',undefined,{class:'account-mark','aria-hidden':'true'});mark.hidden=true;entry.append(small,mark);
 const shut=el('button',undefined,{id:'accountClose',type:'button',class:'icon','aria-label':'Close account',title:'Close'}),name=el('h1','Account',{id:'accountName'}),top=el('div',undefined,{class:'account-head'}),view=el('section',undefined,{id:'accountView','aria-labelledby':'accountName'});
 shut.append(icon('close'));top.append(large,name,shut);view.hidden=true;
 // The options themselves only move, so whatever else works with them goes on working.
 const storage=library.querySelector('.storage-panel'),list=library.querySelector('footer');
 storage.prepend($('networkState'));$('importObsidian').className='link';$('trashOpen').after($('importObsidian'),$('exportAll'));$('accountOpen').textContent='Society of Mind account';
 view.append(top,storage,list);head.querySelector('h1').after(entry);head.after(view);
 let who={name:'',photo:''},trouble='',news=false;
 function describe(){
  const says=['Account',who.name,trouble,news?'App update available':''].filter(Boolean).join(' · ');entry.title=says;entry.setAttribute('aria-label',says);
  mark.hidden=!trouble&&!news;mark.textContent=trouble?'!':'';mark.classList.toggle('trouble',Boolean(trouble));$('networkState').classList.toggle('trouble',Boolean(trouble));
 }
 const draw=node=>drawFace(node,who,el);
 function show(on,focus){if(view.hidden!==on)return;view.hidden=!on;library.classList.toggle('account-open',on);entry.setAttribute('aria-expanded',String(on));if(on)view.scrollTop=0;else closed();if(focus)(on?shut:entry).focus({preventScroll:true});}
 const api={button:entry,get isOpen(){return !view.hidden;},open:({focus=true}={})=>show(true,focus),close:({focus=true}={})=>show(false,focus),
  /** Who is signed in. An empty name and photo is nobody. */
  person(next){const v={name:next?.name||'',photo:next?.photo||''};if(v.name===who.name&&v.photo===who.photo)return;who=v;name.textContent=who.name||'Account';draw(small);draw(large);describe();},
  /** What is wrong with syncing, or nothing. */
  sync(text){if(trouble===text)return;trouble=text;describe();},update(available){if(news===available)return;news=available;describe();}};
 entry.onclick=()=>api.open();shut.onclick=()=>api.close();
 document.addEventListener('keydown',e=>{if(e.key!=='Escape'||e.defaultPrevented||!api.isOpen||document.querySelector('dialog[open]')||e.target!==document.body&&!library.contains(e.target))return;e.preventDefault();api.close();});
 draw(small);draw(large);describe();return api;
}
