import {hasLocalAI,localAIOn} from './local-ai.js';
import {SearchClient} from './search-client.js';
import {rowKey,pageKey,toSearchRow,normalizeEntries} from './search-index.js';
import {titleEntries,revision,pageText,getCachedPdf,extractPdfPage,searchRecognizer,recognisePage} from './search-content.js';
import {inkDocumentId} from './sync.js';
import {NOTE_SIZE} from './reader.js';
import {sectionsFor} from './section-model.js';
const sleep=ms=>new Promise(ok=>setTimeout(ok,ms));
const yieldIdle=()=>new Promise(ok=>globalThis.requestIdleCallback?requestIdleCallback(ok,{timeout:150}):setTimeout(ok,16));
const sourceNames={title:'Name or folder',typed:'Typed note',handwriting:'Handwriting',pdf:'PDF text'};
export class SearchUI{
 constructor(options){
  Object.assign(this,options);this.client=new SearchClient();this.generation=0;this.session=null;this.scopes=new Set();this.indexedKnown=new Set();this.dirty=new Set();this.disabled=false;this.dialog.addEventListener('close',()=>{if(this.session&&!this.session.inline&&!this.dialog.open)this.close();});
  this.ink.onChange=change=>{if(this.dirty.size>5000)this.dirty.clear();this.dirty.add(pageKey(change.doc,change.page));if(this.session)this.refresh();};
 }
 async scopeFor(doc,connections){
  if(!doc||doc.deleted||doc.trashed)return null;
  if(doc.locked&&(!this.canReadLocked||!await this.canReadLocked(doc.id).catch(()=>false)))return null;
  const binding=await this.sync.bindingFor(doc.id);
  if(binding&&binding.provider!=='native'&&!connections.some(x=>x.provider===binding.provider&&x.accountId===binding.accountId))return null;
  if(!binding&&(this.embedded||doc.course||doc.provider&&doc.provider!=='local'))return null;
  if(this.embedded&&binding?.provider!=='google')return null;
  if(this.authorizeDoc&&!(await this.authorizeDoc(doc).catch(()=>false)))return null;
  return binding?await revision(['search-account-v1',binding.provider,binding.accountId]):'local-device-v1';
 }
 async authorized(){
  const connections=await this.cloud.listConnections().catch(()=>[]),out=[];
  for(const doc of this.getDocs()){const scope=await this.scopeFor(doc,connections);if(scope)out.push({scope,docId:doc.id,pages:doc.pages.map(p=>p.id),doc});}
  return out;
 }
 allowed(rows){return rows.map(({scope,docId,pages})=>({scope,docId,pages}));}
 decorate(doc){const shown=this.getDocs().find(d=>d.id===doc.id);return Array.isArray(shown?.searchAliases)?{...doc,searchAliases:shown.searchAliases}:doc;}
 active(session){return this.session===session&&!session.controller.signal.aborted&&(session.inline||this.dialog.open)&&session.results?.isConnected;}
 close({purge=false}={}){
  const s=this.session;this.session=null;this.generation++;
  if(s){clearTimeout(s.resultTimer);s.controller.abort();s.recognizer?.stop();s.pendingRecognizer?.stop();s.results?.replaceChildren();}
  if(purge){
   const scopes=[...this.scopes].filter(x=>x!=='local-device-v1');this.scopes.clear();
   // Ordered after any already posted writes; new account results always use a new scope.
   for(const scope of scopes)this.client.send('clearScope',{scope}).catch(()=>{});
  }
 }
 refresh(){const live=new Set(this.getDocs().filter(d=>!d.deleted&&!d.trashed).map(d=>d.id));for(const id of this.indexedKnown)if(!live.has(id)){this.indexedKnown.delete(id);this.invalidateDoc(id);}const s=this.session;if(s){if(s.recognizing)s.recognizer?.stop();s.needsRefresh=true;s.queryGeneration++;s.results?.replaceChildren();if(!s.scanning){s.needsRefresh=false;void this.scan(s);}this.scheduleResults(s,0);}}
 invalidateDoc(docId){if(this.session){this.session.results.replaceChildren();this.session.seen.delete(docId);this.session.needsRefresh=true;}void this.client.send('clearDoc',{docId}).catch(()=>{});}
 // Lock policy is owned by the shared notebook authority. Relock cancels
 // recognition and navigation synchronously, then forgets derived text.
 lockChanged(docId){const active=this.session&&!this.session.inline&&this.session.results?.isConnected;this.close();if(active)this.closeModal();this.onLock?.(docId);this.indexedKnown.delete(docId);void this.client.send('clearDoc',{docId}).catch(()=>{});}

 async indexRow(session,allowed,pageId,kind,rev,entries){
  if(!this.active(session))return false;
  const key=rowKey(allowed.scope,allowed.docId,pageId,kind),cached=await this.client.send('get',{key});
  if(cached?.revision===rev)return false;
  if(!this.active(session))return false;
  await this.client.send('put',{row:toSearchRow({scope:allowed.scope,docId:allowed.docId,pageId,kind,revision:rev,entries})});return true;
 }
 async noteRevision(doc,page,raw,language){
  const content=pageText(doc,page,raw);
  const typed=await revision(['typed-v1',content.typed]);
  const handwriting=await revision(['ink-search-v1',language,content.cleaned,content.visible.map(s=>s.id)]);
  return {content,typed,handwriting};
 }
 async validHit(session,hit,allowed){
  const fresh=await this.library.get(hit.docId);if(!fresh||fresh.deleted||fresh.trashed||!this.active(session))return null;const doc=this.decorate(fresh);
  const now=await this.scopeFor(doc,await this.cloud.listConnections().catch(()=>[]));
  if(now!==hit.scope||!this.getDocs().some(x=>x.id===doc.id))return null;
  if(hit.kind==='title')return hit.revision===await revision(['title-v1',titleEntries(doc)])?{doc,page:null}:null;
  const page=doc.pages.find(p=>p.id===hit.pageId);if(!page)return null;
  if(hit.kind==='pdf'){
   if(doc.type!=='pdf'||hit.revision!==('pdf-text-v1:'+doc.contentHash))return null;
   if(this.library.hasCachedOriginal&&!await this.library.hasCachedOriginal(doc.id))return null;
  }else{
   const raw=await this.ink.getPage(inkDocumentId(doc),page.id),r=await this.noteRevision(doc,page,raw,session.language);
   if(hit.kind==='typed'?hit.revision!==r.typed:hit.revision!==r.handwriting&&hit.revision!==r.handwriting+':cleaned-only')return null;
  }
  return {doc,page};
 }
 async renderResults(session){
  if(!this.active(session))return;
  const query=session.query.value.trim();const gen=++session.queryGeneration;if(query.length<2){session.results.replaceChildren();session.resultStatus.textContent='Enter at least two characters.';return;}
  const rows=await this.authorized();if(!this.active(session)||gen!==session.queryGeneration)return;
  const authority=JSON.stringify(rows.map(r=>[r.docId,r.scope]).sort());const hits=await this.client.send('search',{allowed:this.allowed(rows),query,docId:session.scope.value||null,max:100});const resultNodes=[];
  for(const hit of hits){
   if(!this.active(session)||gen!==session.queryGeneration)return;
   /* a name stands in the list of notebooks already */if(session.inline&&hit.kind==='title')continue;const valid=await this.validHit(session,hit,rows);if(!valid)continue;
   const {doc,page}=valid,n=page?doc.pages.findIndex(p=>p.id===page.id)+1:null;
   const b=this.button('',async()=>{
    if(!this.active(session))return;const verified=await this.validHit(session,hit,rows);if(!verified||!this.active(session)){session.resultStatus.textContent='This result changed. Search again.';return;}
    const inline=session.inline;this.close();if(!inline)this.closeModal();await this.navigate(verified.doc.id,verified.page?.id,hit.boxes,hit.scope);
   },'search-result content-search-result');
   b.append(this.el('strong',doc.title+(n?' · Page '+n:'')),this.el('small',sourceNames[hit.kind],{class:'search-source'}),this.el('span',hit.snippet));
   if(session.scope.value&&hit.kind==='pdf'&&n)b.setAttribute('aria-label','Page '+n+' · '+hit.snippet);
   resultNodes.push(b);
  }
  if(!this.active(session)||gen!==session.queryGeneration)return;
  const latest=JSON.stringify((await this.authorized()).map(r=>[r.docId,r.scope]).sort());if(!this.active(session)||gen!==session.queryGeneration)return;if(latest!==authority){session.results.replaceChildren();this.scheduleResults(session,0);return;}
  session.results.replaceChildren(...resultNodes);session.resultStatus.textContent=resultNodes.length?resultNodes.length+' matching '+(resultNodes.length===1?'result':'results')+(hits.length===100?' · refine your term':''):(session.scanning?session.inline?'Looking inside…':'Searching indexed pages…':session.inline?document.querySelector('#documents button.document')?'Nothing more inside your notes.':'Nothing found.':'No matches in the indexed content.');
 }
 scheduleResults(session,delay=150){clearTimeout(session.resultTimer);session.resultTimer=setTimeout(()=>{this.renderResults(session).catch(e=>{if(this.active(session))session.resultStatus.textContent='Search unavailable: '+e.message;});},delay);}
 async scan(session){
  if(!this.active(session)||session.scanning)return;session.scanning=true;
  try{
   const rows=await this.authorized();if(!this.active(session))return;
   const scopes=new Set(rows.map(x=>x.scope));
   for(const old of this.scopes)if(old!=='local-device-v1'&&!scopes.has(old))await this.client.send('clearScope',{scope:old});
   this.scopes=scopes;this.indexedKnown=new Set(rows.map(r=>r.docId));
   await this.client.send('clearOtherScopes',{scopes:[...scopes,'local-device-v1']});
   for(const scope of scopes)await this.client.send('prune',{scope,allowed:this.allowed(rows)});
   let count=0,total=rows.filter(x=>!session.scope.value||session.scope.value===x.docId).reduce((n,x)=>n+x.doc.pages.length+1,0),unavailable=0,scannedPdf=0,emptyPdf=0,inkUnavailable=0;
   session.status.textContent='Indexing local content · '+count+' / '+total+' pages and documents';
   for(const a of rows){
    if(!this.active(session))return;
    const fresh=await this.library.get(a.docId);if(!fresh||fresh.deleted||fresh.trashed)continue;const doc=this.decorate(fresh);
    if(session.scope.value&&session.scope.value!==doc.id)continue;
    const dirtyPages=new Set([...this.dirty].flatMap(k=>{try{const [d,p]=JSON.parse(k);return d===inkDocumentId(doc)?[p]:[];}catch{return [];}}));
    const docRevision=await revision(['doc-search-v1',titleEntries(doc),doc.pages.map(p=>[p.id,p.context?.dayTitle,p.context?.topicTitle,p.outlineTitle]),sectionsFor(doc).map(s=>[s.id,s.title,s.type,s.pageIds,s.records]),(doc.objects||[]).filter(o=>o.kind==='text').map(o=>[o.id,o.pageId,o.text,o.x,o.y,o.w,o.h,o.cleanup])]);const sameDoc=session.seen.get(doc.id)===docRevision&&!session.forceInk;
    if(sameDoc&&!dirtyPages.size){count+=doc.pages.length+1;continue;}
    const title=titleEntries(doc);await this.indexRow(session,a,'','title',await revision(['title-v1',title]),title);count++;
    const withInk=new Set(await this.ink.pageIds(inkDocumentId(doc))),objectPages=new Set((doc.objects||[]).filter(o=>o.kind==='text').map(o=>o.pageId)),sectionAnchors=new Set(sectionsFor(doc).map(s=>s.pageIds[0]).filter(Boolean));
    let loaded=null,attemptedPdf=false;
    try{
     for(const [i,page] of doc.pages.entries()){
      if(!this.active(session))return;
      if(sameDoc&&!dirtyPages.has(page.id)){count++;continue;}
      await yieldIdle();if(!this.active(session))return;
      const hasInk=withInk.has(page.id),hasText=objectPages.has(page.id)||sectionAnchors.has(page.id)||page.context||page.outlineTitle;
      // Avoid reading thousands of empty notebook pages; PDF text is immutable
      // and revisited only if its content hash changes or its index is absent.
      if(hasInk||hasText||this.dirty.has(pageKey(inkDocumentId(doc),page.id))){
       const fresh=doc;
       const raw=hasInk||this.dirty.has(pageKey(inkDocumentId(doc),page.id))?await this.ink.getPage(inkDocumentId(doc),page.id):[];
       const note=await this.noteRevision(fresh,page,raw,session.language);
       await this.indexRow(session,a,page.id,'typed',note.typed,note.content.typed);
       const hk=rowKey(a.scope,doc.id,page.id,'handwriting'),old=await this.client.send('get',{key:hk});
       if(old?.revision!==note.handwriting||session.forceInk){
        let entries=note.content.cleaned;
        if(note.content.visible.length){
         if(session.recognizer&&!session.recognizer.failed){
          let geometry=NOTE_SIZE;
          if(doc.type==='pdf'){
           if(!attemptedPdf){attemptedPdf=true;loaded=await getCachedPdf(this.library,doc,this.getActivePdf(),session.controller.signal);}
           if(loaded){const p=await loaded.pdf.getPage(i+1);const v=p.getViewport({scale:1});geometry={width:v.width,height:v.height};}
           else geometry=null;
          }
          if(geometry){session.recognizing=true;try{const recognized=await recognisePage(note.content.visible,(fresh.objects||[]).filter(o=>o.pageId===page.id),geometry,session.language,session.recognizer,()=>this.active(session));entries=normalizeEntries([...entries,...recognized]);}finally{session.recognizing=false;}if(session.recognizer.failed){inkUnavailable++;session.inkPending.add(pageKey(inkDocumentId(doc),page.id));session.enable.hidden=false;session.recognizer=null;}}
          else inkUnavailable++;
         }else {inkUnavailable++;session.inkPending.add(pageKey(inkDocumentId(doc),page.id));}
        }
        // A missing model is not a complete raw-ink index. Keep cleaned text
        // searchable, and allow installed model to reprocess this page later.
        const rev=note.handwriting+(note.content.visible.length&&!session.recognizer?':cleaned-only':'');
        if(this.active(session)){if(old?.revision===rev&&!session.forceInk){}else await this.client.send('put',{row:toSearchRow({scope:a.scope,docId:doc.id,pageId:page.id,kind:'handwriting',revision:rev,entries})});}
       }
       this.dirty.delete(pageKey(inkDocumentId(doc),page.id));
      }else{
       // A deleted/erased last text object must not leave a stale searchable row.
       for(const kind of ['typed','handwriting']){const key=rowKey(a.scope,doc.id,page.id,kind);if(await this.client.send('get',{key}))await this.client.send('remove',{key});}
      }
      if(doc.type==='pdf'){
       const rev='pdf-text-v1:'+doc.contentHash,key=rowKey(a.scope,doc.id,page.id,'pdf'),cached=await this.client.send('get',{key});
       if(cached?.revision!==rev){
        try{
         if(!attemptedPdf){attemptedPdf=true;loaded=await getCachedPdf(this.library,doc,this.getActivePdf(),session.controller.signal);}
         if(loaded){const data=await extractPdfPage(loaded.pdf,i+1);if(!data.entries.length)emptyPdf++;scannedPdf++;await this.indexRow(session,a,page.id,'pdf',rev,data.entries);if(loaded.owned&&i%20===19)await loaded.pdf.cleanup().catch(()=>{});}
         else unavailable++;
        }catch(error){if(this.active(session))unavailable++;}
       }
      }
      count++;if(count%10===0){session.status.textContent='Indexing local content · '+count+' / '+total;this.scheduleResults(session);}
     }
    }finally{if(loaded?.owned)await loaded.pdf.destroy().catch(()=>{});}
    session.seen.set(doc.id,docRevision);
   }
   if(this.active(session)){
    session.status.textContent='Local index ready · '+count+' items checked'+(unavailable?' · '+unavailable+' PDF pages are not cached or could not be read':'')+(emptyPdf?' · '+emptyPdf+' pages have no selectable text (scanned-image OCR is not enabled)':'')+(inkUnavailable?' · handwriting model/geometry unavailable on '+inkUnavailable+' pages':'')+'.';
    session.forceInk=false;this.scheduleResults(session,0);
   }
  }catch(e){if(this.active(session))session.status.textContent='Index paused: '+e.message;}
  finally{session.scanning=false;if(this.active(session)&&session.pendingRecognizer){const recognizer=session.pendingRecognizer;session.pendingRecognizer=null;this.installOptionalRecognizer(session,recognizer);}
   if(this.active(session)&&session.needsRefresh){session.needsRefresh=false;setTimeout(()=>this.scan(session),300);}else if(this.session===session&&!this.active(session))this.close();}
 }
 installOptionalRecognizer(session,recognizer){
  if(!this.active(session)){recognizer.stop();return;}
  if(session.scanning){session.pendingRecognizer?.stop();session.pendingRecognizer=recognizer;return;}
  session.recognizer?.stop();session.recognizer=recognizer;
  // Only revisit the raw ink pages which lacked a recognizer. Typed/PDF
  // indices remain usable and are not re-read for an optional model check.
  if(session.inkPending.size){for(const key of session.inkPending)this.dirty.add(key);session.inkPending.clear();session.needsRefresh=true;}
 }
 async discoverOptionalRecognizer(session,enable){
  // Native capability discovery and local model initialization are optional.
  // A suspended native bridge must not hold typed/PDF indexing or navigation.
  const controller=new AbortController(),cancel=()=>controller.abort();
  session.controller.signal.addEventListener('abort',cancel,{once:true});
  let timer;session.probe=controller;
  const cancelled=new Promise(resolve=>controller.signal.addEventListener('abort',()=>resolve(null),{once:true}));
  const task=searchRecognizer(session.language,controller.signal).then(recognizer=>{
   if(controller.signal.aborted||session.probe!==controller||!this.active(session)){recognizer?.stop();return null;}
   return recognizer;
  }).catch(()=>null);
  timer=setTimeout(cancel,2500);
  try{const recognizer=await Promise.race([task,cancelled]);if(!recognizer||session.probe!==controller||!this.active(session)){recognizer?.stop();return;}
   enable.hidden=true;this.installOptionalRecognizer(session,recognizer);
   if(!session.scanning&&session.needsRefresh){session.needsRefresh=false;void this.scan(session);}
  }finally{clearTimeout(timer);session.controller.signal.removeEventListener('abort',cancel);if(session.probe===controller)session.probe=null;}
 }
 /** Results inside notes and PDFs, listed under the library's own search box. */
 async openInline(query,host){
  const old=this.session;if(old?.inline&&this.active(old)){this.scheduleResults(old,0);return;}
  this.close();const session={inline:true,controller:new AbortController(),queryGeneration:0,language:this.getLanguage(),scanning:false,needsRefresh:false,forceInk:false,seen:new Map(),inkPending:new Set(),query,scope:{value:''},status:this.el('p'),enable:this.el('span')};this.session=session;
  session.resultStatus=this.el('p','Looking inside…',{class:'small muted','aria-live':'polite'});session.results=this.el('div',undefined,{class:'content-search-results'});host.hidden=false;host.replaceChildren(session.resultStatus,session.results);
  this.scheduleResults(session,0);const indexing=this.scan(session);void this.discoverOptionalRecognizer(session,session.enable);await indexing;
 }
 async open(docId=null){
  this.close();const session={controller:new AbortController(),queryGeneration:0,language:this.getLanguage(),scanning:false,needsRefresh:false,forceInk:false,seen:new Map(),inkPending:new Set()};this.session=session;
  session.query=this.el('input',undefined,{type:'search',placeholder:'Search words and phrases','aria-label':'Search term'});
  session.scope=this.el('select',undefined,{'aria-label':'Search scope'});session.scope.append(new Option('All notebooks and PDFs',''));
  const docs=await this.authorized();if(this.session!==session)return;for(const r of docs)session.scope.append(new Option(r.doc.title,r.docId));if(docId&&docs.some(r=>r.docId===docId))session.scope.value=docId;
  session.status=this.el('p','Preparing local index…',{class:'small muted','aria-live':'polite'});
  session.resultStatus=this.el('p','Enter at least two characters.',{class:'small muted','aria-live':'polite'});
  session.results=this.el('div',undefined,{class:'page-list content-search-results'});
  const enable=this.button('Enable local handwriting search',async()=>{
   if(!this.active(session))return;
   if(session.scanning){session.status.textContent='Wait for the current local index pass, then enable handwriting search.';return;}
   session.probe?.abort();session.probe=null;enable.disabled=true;session.status.textContent='Preparing private on-device model…';
   try{session.recognizer?.stop();session.recognizer=await searchRecognizer(session.language,session.controller.signal,{download:true,progress:(n,t)=>{if(this.active(session))session.status.textContent='Downloading model · '+Math.round(n/t*100)+'%';}});if(!this.active(session)){session.recognizer?.stop();return;}
    if(!session.recognizer){session.status.textContent='Qualified local handwriting recognition is unavailable for this device or language.';return;}
    session.forceInk=true;enable.hidden=true;await this.scan(session);
   }catch(e){if(this.active(session))session.status.textContent='Handwriting model unavailable: '+e.message;}finally{enable.disabled=false;}
  });
  session.enable=enable;enable.hidden=hasLocalAI()&&!localAIOn();
  this.modal(docId?'Find in PDF':'Search notebook and PDF content',this.el('p','Search stays on this device. Typed notes, PDF text and confidently recognized handwriting are indexed without changing your original ink. Optional on-device recognition needs one model download. Scanned PDFs may have no searchable text.',{class:'muted'}),session.scope,session.query,this.button('Search',()=>this.renderResults(session),'primary'),enable,session.status,session.resultStatus,session.results);
  session.query.addEventListener('input',()=>this.scheduleResults(session));session.scope.addEventListener('change',()=>{session.needsRefresh=true;if(!session.scanning){session.needsRefresh=false;void this.scan(session);}this.scheduleResults(session,0);});session.query.focus();
  if(this.active(session)){this.scheduleResults(session,0);const indexing=this.scan(session);void this.discoverOptionalRecognizer(session,enable);await indexing;}
 }
}
