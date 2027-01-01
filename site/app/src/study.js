import {ownName} from './section-model.js';
import {stripInline} from './text-blocks.js';
import {fold} from './search-index.js';
// User-authored study references. These contain only metadata and locally
// provided text; opening a reference is an explicit user action, not a fetch.
const idPattern=/^[-\w]{1,80}$/;
const kinds=new Set(['web','video','pdf','quote']);
const capped=(s,max)=>typeof s==='string'?s.trim().slice(0,max):'';
const assertId=id=>{if(typeof id!=='string'||!idPattern.test(id))throw Error('Invalid reference ID');return id;};
export const STUDY_KINDS=['study-add','study-remove','study-organize'];
export function sourceUrl(raw){
 let u;try{u=new URL(String(raw).trim());}catch{throw Error('Enter a valid HTTPS link.');}
 if(u.protocol!=='https:'||u.username||u.password||!u.hostname||u.href.length>4096)throw Error('Only HTTPS source links without credentials are supported.');
 return u.href;
}
export function parseTimestamp(value){
 if(value==null||String(value).trim()==='')return null;
 if(typeof value==='number'){if(!Number.isSafeInteger(value)||value<0||value>3599999)throw Error('Enter a valid timestamp.');return value;}
 const parts=String(value).trim().split(':');if(parts.length>3||parts.some((p,i)=>!/^\d{1,7}$/.test(p)||(i>0&&Number(p)>59)))throw Error('Enter a timestamp as seconds, M:SS, or H:MM:SS.');
 const total=parts.reduce((n,p)=>n*60+Number(p),0);if(total>3599999)throw Error('Timestamp is too large.');return total;
}
export function timestampLabel(seconds){
 if(seconds==null)return '';
 seconds=parseTimestamp(seconds);const hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60),sec=seconds%60;
 return hours?hours+':'+String(minutes).padStart(2,'0')+':'+String(sec).padStart(2,'0'):minutes+':'+String(sec).padStart(2,'0');
}
export function referenceUrl(reference){
 if(!reference.url)return null;
 const u=new URL(sourceUrl(reference.url)),t=reference.timestamp;
 // Learn already encodes its source position in a canonical SPA deep link.
 if(u.origin==='https://learn.societyofmind.co'&&u.pathname==='/c++/')return u.href;
 if(t!=null&&reference.kind==='video'){
  if(['youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(u.hostname)){
   if(u.pathname==='/watch'||u.hostname==='youtu.be'||u.pathname.startsWith('/shorts/'))u.searchParams.set('t',String(t)+'s');
  }else if(['vimeo.com','www.vimeo.com','player.vimeo.com'].includes(u.hostname)){
   u.hash='t='+String(t)+'s';
  }
 }
 // PDF fragments use the RFC 8118 page fragment. Do not remove preexisting parameters.
 if(reference.pdfPage&&reference.kind==='pdf'){
  const params=new URLSearchParams(u.hash.slice(1));params.set('page',String(reference.pdfPage));u.hash=params.toString();
 }
 return u.href;
}
export function cleanReference(raw){
 const kind=String(raw.kind||'web');if(!kinds.has(kind))throw Error('Unsupported source type.');
 const url=raw.url?sourceUrl(raw.url):null,excerpt=capped(raw.excerpt,12000);
 if(!url&&!excerpt)throw Error('Add a source link or an excerpt.');
 if(kind!=='quote'&&!url)throw Error('This source type requires a link.');
 const title=capped(raw.title,180)||(url?new URL(url).hostname.replace(/^www\./,''):'Excerpt');
 const timestamp=kind==='video'?parseTimestamp(raw.timestamp):null;
 const pdfPage=kind==='pdf'&&raw.pdfPage!==''&&raw.pdfPage!=null?Number(raw.pdfPage):null;
 if(pdfPage!=null&&(!Number.isSafeInteger(pdfPage)||pdfPage<1||pdfPage>100000))throw Error('Enter a valid PDF page number.');
 return {id:assertId(raw.id),pageId:raw.pageId==null?null:assertId(raw.pageId),kind,title,url,excerpt,timestamp,pdfPage};
}
export function cleanOrganization(raw){
 const folder=capped(raw.folder,80);
 const source=Array.isArray(raw.tags)?raw.tags:String(raw.tags||'').split(',');
 const tags=[...new Map(source.map(t=>capped(t,40)).filter(Boolean).map(t=>[t.toLocaleLowerCase(),t])).values()].slice(0,20);
 return {folder,tags,pinned:raw.pinned===true};
}
export function validateStudyEvent(e){
 if(e.kind==='study-add')cleanReference(e.payload.reference);
 else if(e.kind==='study-remove')assertId(e.payload.id);
 else if(e.kind==='study-organize')cleanOrganization(e.payload);
 return e;
}
export function reduceStudy(events){
 const refs=new Map(),removed=new Set();let org={folder:'',tags:[],pinned:false};
 // The library has already supplied canonical Lamport-clock/ID ordering.
 for(const e of events){
  const q=e.payload;
  if(e.kind==='study-add'){
   const ref=cleanReference(q.reference);if(!refs.has(ref.id))refs.set(ref.id,ref);
  }else if(e.kind==='study-remove'){removed.add(assertId(q.id));}
  else if(e.kind==='study-organize'){org=cleanOrganization(q);}
 }
 return {...org,references:[...refs.values()].filter(r=>!removed.has(r.id))};
}
export function matchesStudy(doc,query){
 const tokens=fold(query||'').trim().split(/\s+/).filter(Boolean);
 const s=doc.study||{},terms=[doc.title,s.folder,...(doc.sections||[]).filter(s=>!ownName(s)).map(s=>s.title),...(s.tags||[]),...(s.references||[]).flatMap(r=>[r.title,r.excerpt,r.url]),...(doc.objects||[]).filter(o=>o.kind==='text').map(o=>stripInline(o.text))].join(' '),words=fold(terms);
 return tokens.every(t=>words.includes(t));
}
export function sortStudy(a,b){return Number(Boolean(b.study?.pinned))-Number(Boolean(a.study?.pinned))||b.updatedAt-a.updatedAt||String(a.id).localeCompare(String(b.id));}
export async function openReference(ref){
 const url=referenceUrl(ref);if(!url)throw Error('No source link attached.');
 // Native WebViews must open the system browser rather than navigate the editor.
 const native=globalThis.Capacitor?.Plugins?.WorkspaceNative;
 if(globalThis.Capacitor?.isNativePlatform?.()){
  if(!native?.openExternalLink)throw Error('Open external links from your browser.');
  await native.openExternalLink({url});return;
 }
 globalThis.open(url,'_blank','noopener,noreferrer');
}
export function sharedText(text){
 text=capped(text,20000);
 const match=text.match(/https:\/\/[^\s<>"']+/i);let url=null;
 if(match)try{url=sourceUrl(match[0].replace(/[),.;!?]+$/,''));}catch{}
 const excerpt=url?text.replace(match[0],'').trim():text;
 const host=url?new URL(url).hostname:'';
 const kind=url?(['youtube.com','www.youtube.com','m.youtube.com','youtu.be','vimeo.com','www.vimeo.com','player.vimeo.com'].includes(host)?'video':/\.pdf$/i.test(new URL(url).pathname)?'pdf':'web'):'quote';
 return {url:url||'',excerpt:capped(excerpt,12000),kind};
}

// Modal surface using the editor's existing design system. The host supplies
// the current document and callbacks; study data never touches global storage.
export function createStudyUI({library,modal,close,report,getCurrent,getPage,onChange,onJump,onInsertText,canEdit=()=>true}){
 const node=(tag,text,attrs={})=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
 const run=fn=>async(...args)=>{try{await fn(...args);}catch(e){report(e);}};
 const btn=(text,fn,klass='')=>{const b=node('button',text,{type:'button',class:klass});b.addEventListener('click',run(fn));return b;};
 const field=(text,control)=>{const n=node('label',null,{class:'field'});n.append(node('span',text),control);return n;};
 const input=(value='',attrs={})=>{const n=node('input',null,attrs);n.value=value;return n;};
 const select=options=>{const n=node('select');for(const [value,name]of options)n.add(new Option(name,value));return n;};
 const actions=(...children)=>{const n=node('div',null,{class:'form-actions study-actions'});n.append(...children);return n;};
 const live=async()=>{const d=getCurrent();if(!d)throw Error('Open a notebook or PDF first.');const current=await library.get(d.id);if(!current||current.deleted)throw Error('Document not found.');return current;};
 async function changed(doc){await onChange?.(doc);}
 async function showSources(){
  const doc=await live(),body=node('div',null,{class:'page-list study-list'});
  body.append(node('p',canEdit()?'Save a link beside your notes, capture a passage, or remember the exact moment in a video. Sources sync privately with this document.':'Read your saved sources and excerpts.',{class:'muted'}));if(canEdit())body.append(btn('Add a source or excerpt',()=>showAdd(),'primary'));
  // Imported web PDFs remember their original URL in the private manifest.
  if(doc.type==='pdf'&&doc.source?.webUrl){
   try{
    const url=sourceUrl(doc.source.webUrl),pageNumber=doc.pages.findIndex(p=>p.id===getPage?.()?.id)+1;
    const card=node('section',null,{class:'study-card storage-row'});
    const webCapture=doc.source.captureKind==='html',kind=webCapture?'web':'pdf',captured=typeof doc.source.capturedAt==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(doc.source.capturedAt)?' · Captured '+doc.source.capturedAt.slice(0,10):'';
    card.append(node('strong',webCapture?'Original webpage source':'Original PDF source'),node('p',new URL(url).hostname+captured,{class:'muted small'}),actions(
      btn('Open source',()=>openReference({kind,url,...(!webCapture?{pdfPage:pageNumber||null}:{})})),
      ...(canEdit()?[btn('Save reference',()=>showAdd({kind,url,title:doc.title,...(!webCapture?{pdfPage:pageNumber||''}:{})}))]:[])
    ));body.append(card);
   }catch{/* Unsupported legacy URL is not presented as an active link. */}
  }
  for(const ref of (doc.study?.references||[])){
   const card=node('section',null,{class:'study-card storage-row'}),page=doc.pages.findIndex(p=>p.id===ref.pageId);
   const label=[ref.kind==='pdf'?'PDF':ref.kind==='video'?'Video':ref.kind==='quote'?'Excerpt':'Web page',...(page>=0?['Notebook page '+(page+1)]:[]),...(ref.pdfPage!=null?['Source page '+ref.pdfPage]:[]),...(ref.timestamp!=null?[timestampLabel(ref.timestamp)]:[])].join(' · ');
   card.append(node('strong',ref.title),node('p',label,{class:'muted small'}));
   if(ref.url)card.append(node('p',new URL(ref.url).hostname,{class:'muted small'}));
   if(ref.excerpt)card.append(node('blockquote',ref.excerpt,{class:'study-excerpt'}));
   const controls=[];
   if(ref.url)controls.push(btn('Open source',()=>openReference(ref)));
   if(page>=0&&onJump)controls.push(btn('Go to page',async()=>{close();await onJump(page);}));
   if(canEdit()&&ref.excerpt&&onInsertText)controls.push(btn('Insert excerpt',async()=>{close();await onInsertText(ref.excerpt+(ref.url?'\n'+ref.url:''));}));
   controls.push(btn('Move to Trash',()=>modal('Move source to Trash?',node('p','You can restore the reference later. The original source stays unchanged.'),actions(btn('Cancel',showSources),btn('Move to Trash',async()=>{if(getCurrent()?.id!==doc.id)throw Error('Document changed. Reopen the source.');await changed(await library.trashReference(doc.id,ref.id));await showSources();},'danger')))));
   card.append(actions(...controls));body.append(card);
  }
  if(!(doc.study?.references||[]).length)body.append(node('p','No sources saved yet.',{class:'muted'}));
  modal('Study sources',body);
 }
 async function showAdd(prefill={}){
  if(!canEdit())throw Error('Workspace is read-only.');
  const doc=await live(),page=getPage?.(),title=input(prefill.title||'',{maxlength:'180',placeholder:'Optional title'}),url=input(prefill.url||'',{type:'url',placeholder:'https://…',maxlength:'4096'});
  const kind=select([['web','Web page'],['pdf','PDF'],['video','Video'],['quote','Excerpt / quote']]);kind.value=kinds.has(prefill.kind)?prefill.kind:'web';
  const excerpt=node('textarea',null,{rows:'5',maxlength:'12000',placeholder:'Paste an important passage or write a note…'});excerpt.value=prefill.excerpt||'';
  const timestamp=input(prefill.timestamp!=null?timestampLabel(prefill.timestamp):'',{placeholder:'M:SS or H:MM:SS',inputmode:'text'});
  const pdfPage=input(prefill.pdfPage==null?'':String(prefill.pdfPage),{type:'number',min:'1',max:'100000',placeholder:'Optional page number'});
  const timeField=field('Video timestamp (optional)',timestamp),pdfField=field('Source PDF page (optional)',pdfPage);
  const scope=select([['document','Whole document'],...(page?.id?[['page','Current page']]:[])]);if(page?.id)scope.value='page';
  const kindChanged=()=>{timeField.hidden=kind.value!=='video';pdfField.hidden=kind.value!=='pdf';url.required=kind.value!=='quote';};kind.onchange=kindChanged;kindChanged();
  const save=async()=>{if(!canEdit())throw Error('Workspace is read-only.');const ref=cleanReference({id:crypto.randomUUID(),pageId:scope.value==='page'?page?.id:null,kind:kind.value,title:title.value,url:url.value,excerpt:excerpt.value,timestamp:timestamp.value,pdfPage:pdfPage.value});await changed(await library.addStudyReference(doc.id,ref));await showSources();};
  const controls=[btn('Cancel',showSources),btn('Save source',save,'primary')];
  modal('Capture study material',field('Type',kind),field('Source title',title),field('Source link',url),timeField,pdfField,field('Attach to',scope),field('Excerpt or note',excerpt),actions(...controls));
 }
 async function showOrganize(){
  if(!canEdit())throw Error('Workspace is read-only.');
  const doc=await live(),s=doc.study||{},folder=input(s.folder||'',{maxlength:'80',placeholder:'e.g. Robotics'}),tags=input((s.tags||[]).join(', '),{placeholder:'Comma-separated labels',maxlength:'900'}),pin=node('input',null,{type:'checkbox'});pin.checked=!!s.pinned;
  const toggle=node('label',null,{class:'study-pin'});toggle.append(pin,node('span','Pin to top of library'));
  modal('Organize document',node('p','Folders and searchable tags are private and sync with the document.',{class:'muted'}),field('Folder',folder),field('Tags',tags),toggle,actions(btn('Cancel',close),btn('Save',async()=>{await changed(await library.organizeStudy(doc.id,cleanOrganization({folder:folder.value,tags:tags.value,pinned:pin.checked})));close();},'primary')));
 }
 /** Keeps the link as a source of the document, without a form. */
 async function keep(link){if(!canEdit())throw Error('Workspace is read-only.');const doc=await live();await changed(await library.addStudyReference(doc.id,cleanReference({id:crypto.randomUUID(),pageId:getPage?.()?.id||null,...link})));}
 return {keep,showSources:run(showSources),showAdd:run(showAdd),showOrganize:run(showOrganize)};
}

// Compose a preview for a user-initiated share from another app. The source remains
// staged in a private temporary file until the user explicitly confirms.
// The host handles the actual PDF/image import and releases the transfer by
// using the existing readTransfer utility.
export async function installIncomingShares({native,dialog,modal,close,report,getCurrent,onText,onPdf,onImage,textAction='Attach to document',textNote=()=>''}){
 if(!['android','ios'].includes(globalThis.Capacitor?.getPlatform?.())||!native?.takeIncomingShare)return;
 let reading=false,active=false,processing=false;
 const make=(name,text)=>{const n=document.createElement(name);n.textContent=text;return n;};
 const release=async share=>{if(share.token)await native.releaseTransfer({token:share.token}).catch(()=>{});};
 async function drain(){
  if(reading||active||processing||dialog.open)return;
  reading=true;let share;
  try{
   share=await native.takeIncomingShare();
   if(!share?.kind)return;
   if(!['text','pdf','image'].includes(share.kind)){await release(share);return;}
   active=true;
   const text=share.kind==='text'?{...sharedText(share.text),title:share.title||''}:null;
   const summary=make('p',share.kind==='text'?(text.url||text.excerpt).slice(0,400):share.name||'Shared file');
   summary.className='study-excerpt';
   const explanation=make('p',getCurrent()||share.kind==='pdf'?(text&&textNote())||'This item stays local until you choose to sync the document to your own storage.':'Open a notebook or PDF before attaching this item, then share it again.');
   const row=make('div','');row.className='form-actions';
   const cancel=make('button','Cancel');cancel.type='button';cancel.onclick=close;
   const accept=make('button',share.kind==='pdf'?'Import PDF':text?textAction:'Attach to document');accept.type='button';accept.className='primary';
   accept.disabled=share.kind!=='pdf'&&!getCurrent();
   if((share.kind==='image'&&!onImage)||(share.kind==='text'&&!onText)||(share.kind==='pdf'&&!onPdf))accept.disabled=true;
   let handled=false;
   const closed=()=>{active=false;if(!handled)release(share).finally(()=>queueMicrotask(drain));else queueMicrotask(drain);};
   dialog.addEventListener('close',closed,{once:true});
   accept.onclick=async()=>{
    if(handled)return;handled=true;processing=true;accept.disabled=true;cancel.disabled=true;
    try{
     // Keep dialog open while the bytes are consumed so another share does not
     // interrupt this operation. Each handler may replace the dialog with its UI.
     if(share.kind==='pdf'){await onPdf(share);close();}
     else if(share.kind==='image'){await onImage(share);close();}
     else {close();await onText(text);}
    }catch(e){report(e);close();}finally{await release(share);processing=false;if(!dialog.open)queueMicrotask(drain);}
   };
   row.append(cancel,accept);modal('Shared to Notebooks',summary,explanation,row);
  }catch(e){if(share)await release(share);report(e);}finally{reading=false;}
 }
 await native.addListener('incomingShare',drain);
 dialog.addEventListener('close',()=>setTimeout(drain,0));
 await drain();
}
