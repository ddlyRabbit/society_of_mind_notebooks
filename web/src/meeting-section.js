import {RECORDINGS,CHUNKS,TRANSCRIPT,TRANSCRIPT_STATE,SUMMARY,INK,DELETED,MAX_RECORD_MS,MAX_SEGMENTS,scopeHash,chunkId,sortedRecords,transcriptSegment,extractSummary,summarizeMeetingSources,timelineGap,normalizeText,validId} from './meeting-model.js';
import {MeetingStorage,MeetingCloud} from './meeting-storage.js';
import {activeCapture,beginCapture,captureCapability,installMeetingLifecycle,nativeCommand,readNativeStatus,recoverNativeChunks,purgeNative,stopActive} from './meeting-capture.js';
import {SPEECH_PACKS} from './meeting-asr.js';
import {meetingSpeechSelector} from './meeting-speech-selector.js';

const storage=new MeetingStorage();
let processingOwner=null; // only one local inference job in this app context
const autoSettingsKey=owner=>'som-meeting-auto:'+owner;
function loadAuto(owner,catalog=SPEECH_PACKS){try{const x=JSON.parse(localStorage.getItem(autoSettingsKey(owner))||'{}');return x.enabled&&Object.hasOwn(catalog,x.pack)?{enabled:true,pack:x.pack,language:typeof x.language==='string'?x.language:'auto',includeNotes:x.includeNotes===true}:{enabled:false};}catch{return {enabled:false};}}
function setAuto(owner,value){localStorage.setItem(autoSettingsKey(owner),JSON.stringify(value));return value;}
const uid=()=>crypto.randomUUID();
const fmt=ms=>{const s=Math.max(0,Math.floor(Number(ms||0)/1000));return s>=3600?Math.floor(s/3600)+':'+String(Math.floor(s/60)%60).padStart(2,'0')+':'+String(s%60).padStart(2,'0'):Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
const el=(name,text,cls)=>{const x=document.createElement(name);if(text!=null)x.textContent=text;if(cls)x.className=cls;return x;};
function button(label,handler,{disabled=false,primary=false}={}){const b=el('button',label,primary?'primary':'');b.type='button';b.disabled=disabled;b.addEventListener('click',handler);return b;}
function labeled(label,input){const x=el('label',null,'meeting-label');x.append(input,document.createTextNode(' '+label));return x;}
function detail(title,open=true){const d=el('details',null,'meeting-detail');d.open=open;d.append(el('summary',title));return d;}
const activeState=s=>['starting','recording','paused'].includes(s);
function deviceKey(owner){try{const key='som-meeting-device:'+owner;let value=localStorage.getItem(key);if(!value||!/^[-a-f0-9]{36}$/.test(value)){value=uid();localStorage.setItem(key,value);}return value;}catch{return uid();}}
function settingsKey(scope){return 'som-meeting-nudge:'+scope;}
function nudgeState(scope){try{return JSON.parse(localStorage.getItem(settingsKey(scope))||'{}')||{};}catch{return {};}}
function updateNudge(scope,id){try{const cur=nudgeState(scope);if(cur.never)return false;let ids=Array.isArray(cur.ids)?cur.ids:[];if(!ids.includes(id)){ids=[...ids.slice(-299),id];cur.count=(Number(cur.count)||0)+1;cur.ids=ids;}const show=cur.count>0&&cur.count%3===0&&cur.last!==cur.count;if(show)cur.last=cur.count;localStorage.setItem(settingsKey(scope),JSON.stringify(cur));return show;}catch{return false;}}
// Capability is deliberately not invented: no third-party session or paid API is used.
function aiManualText(segments){return 'Summarize the transcript below into key points, decisions and action items. Keep timestamped evidence. Do not invent owners or deadlines; use Unknown when absent. Review privately.\n\n'+segments.map(s=>'['+fmt(s.startMs)+'] '+s.speaker+': '+s.text).join('\n');}

export async function mount(root,ctx){
 installMeetingLifecycle();const signal=ctx.signal;if(signal?.aborted)return ()=>{};const authority=await ctx.authorize();const scope=await scopeHash(authority);const ownerKey=await scopeHash({docId:'meeting-nudge',sectionId:'all',binding:authority.binding});
 const selector=await meetingSpeechSelector({enabled:ctx.allowLocalSpeech!==false&&ctx.embedded!==true});if(signal?.aborted)return ()=>{};const availablePacks=selector.packs,packSize=id=>selector.packSize(id);
 const installation=deviceKey(ownerKey);let auto=loadAuto(ownerKey,availablePacks),autoTimer=null,autoId=null,autoPause=false;
 let records=structuredClone(ctx.records||{}),selected=null,disposed=false,busy=false,speech=null,playURL=null,playEpoch=0,playing=false,transcribing=false,liveStatus=null,timer=null,inkTimer=null,markers=[],seenChunks=new Set(),nudge=false,chosenPack=Object.hasOwn(availablePacks,'multilingual-base')?'multilingual-base':Object.keys(availablePacks)[0],chosenLanguage='auto',manualDraft='',manualSeconds='';const transcriptDrafts=new Map(),actionDrafts=new Map();
 const assert=async(write=false)=>{if(disposed||signal?.aborted)throw Error('Notebook access changed');const a=await ctx.authorize({write});if(await scopeHash(a)!==scope)throw Error('Notebook access changed');return {...a,scope};};
 const cloud=new MeetingCloud({cloud:ctx.cloud,authority:assert,scope,storage});
 const trackStorage=operation=>Promise.resolve().then(()=>ctx.trackStorageSync?ctx.trackStorageSync(operation):operation());
 const get=(col,id)=>records[col]?.[id];const items=col=>Object.entries(records[col]||{});
 const save=async(col,id,value)=>{await assert(true);if(disposed)throw Error('Notebook closed');await ctx.putRecord(col,validId(id),value);if(disposed)return;records[col]??={};records[col][id]=structuredClone(value);};
 const report=e=>{if(!disposed&&!signal?.aborted)status.textContent=String(e?.message||e).slice(0,220);};
 async function act(fn,{rendered=true}={}){if(busy||disposed)return;busy=true;status.textContent='';try{await fn();}catch(error){report(error);}finally{busy=false;if(rendered&&!disposed)render();}}
 const wrap=el('section',null,'meeting-workspace'),heading=el('header',null,'meeting-heading'),title=el('h3',({meeting:'Meeting recording',voice:'Voice notes',lecture:'Lecture recording',interview:'Interview recording'})[ctx.section.type]||'Recording and transcript'),status=el('p','','meeting-status'),body=el('div',null,'meeting-body');
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');heading.append(title);wrap.append(heading,status,body);root.replaceChildren(wrap);
 let sessionList=()=>items(RECORDINGS).map(([id,v])=>({...v,id})).sort((a,b)=>b.startedAt-a.startedAt);const current=()=>selected?get(RECORDINGS,selected):null;
 selected=sessionList()[0]?.id||null;
 const baseCapture=captureCapability(),captureAllowed=ctx.allowRecording!==false&&ctx.embedded!==true,localSpeechAllowed=ctx.allowLocalSpeech!==false&&ctx.embedded!==true,capture={...baseCapture,available:baseCapture.available&&captureAllowed,background:captureAllowed?baseCapture.background:'Record or transcribe in Notebooks. Existing transcript and authorized audio playback remain available.'};
 async function onChunk(rec){const id=chunkId(rec.recordingId,rec.index);if(get(CHUNKS,id)||seenChunks.has(id))return;seenChunks.add(id);try{await save(CHUNKS,id,rec);}catch(error){seenChunks.delete(id);if(!disposed)report(error);}}
 async function onState(id,state){if(disposed||signal?.aborted)return;liveStatus=state;const old=get(RECORDINGS,id);if(!old)return;
  if(state.state&&state.state!==old.state&&['starting','recording','paused','stopped','interrupted'].includes(state.state)){
   if(old.state==='stopped'||get(DELETED,id))return;
   const patch={...old,state:state.state,elapsedMs:Math.max(old.elapsedMs||0,Number(state.elapsedMs)||0),reason:normalizeText(state.reason,160)};
   try{await save(RECORDINGS,id,patch);if(!activeState(state.state)){await flushMarkers();if(state.state==='stopped'&&ctx.section.type==='meeting'){nudge=updateNudge(ownerKey,id);}if(patch.syncAudio)void syncAudio(id);if(state.state==='stopped')scheduleAutomatic();}
   }catch(error){report(error);}if(!disposed)render();
  }else{const timerEl=body.querySelector('.meeting-timer');if(timerEl)timerEl.textContent=fmt(state.elapsedMs||old.elapsedMs);}
 }
 async function flushMarkers(){clearTimeout(inkTimer);inkTimer=null;if(!markers.length)return;const batch=markers.splice(0,20),first=batch[0];try{await save(INK,uid(),{recordingId:first.recordingId,startMs:first.atMs,markers:batch});}catch(e){markers.unshift(...batch);if(!disposed)report(e);}if(markers.length&&!disposed)inkTimer=setTimeout(flushMarkers,500);}
 const unsubscribeInk=ctx.subscribeInk?.(event=>{if(disposed||event.docId!==ctx.doc.id||event.sectionId!==ctx.section.id||!current()||current().state!=='recording')return;const active=activeCapture();const t=active?.scope===scope&&active.id===selected?active.capture.status():liveStatus;
  const atMs=Math.max(0,Math.min(MAX_RECORD_MS,Number(t?.elapsedMs??(Date.now()-current().startedAt))||0));markers.push({recordingId:selected,pageId:validId(event.pageId),strokeId:validId(event.strokeId),atMs:Math.round(atMs)});if(markers.length>=20)void flushMarkers();else if(!inkTimer)inkTimer=setTimeout(flushMarkers,900);
 });
 let syncJobs=new Map();
 async function syncAudio(id){
  if(ctx.embedded===true)return;
  if(syncJobs.has(id))return syncJobs.get(id);
  const task=(async()=>{try{await trackStorage(async()=>{await assert();const session=get(RECORDINGS,id);if(!session?.syncAudio||session.audioOmitted||get(DELETED,id)||await storage.deleted(scope,id))return;
    if(await cloud.checkDeleted(id)){await purgeNative(scope,id);return;}
    const chunks=await storage.list(scope,id);if(!chunks.length){if(!disposed)status.textContent='No local audio chunks available to sync.';return;}for(const chunk of chunks){if(disposed||signal?.aborted)return;await assert();const bytes=await storage.read(scope,id,chunk.index);if(bytes&&!await cloud.upload(id,chunk,bytes)){await purgeNative(scope,id);if(!get(DELETED,id))await save(DELETED,id,{recordingId:id,deletedAt:Date.now(),permanent:true});if(!disposed)status.textContent='Audio was removed from another device.';return;}}
    if(!disposed)status.textContent='Audio saved in your selected private cloud.';
  });}catch(e){if(!disposed)status.textContent='Audio remains on this device. '+String(e.message||e).slice(0,140);}finally{syncJobs.delete(id);}})();
  syncJobs.set(id,task);return task;
 }
 async function start(consented,syncRequested){
  await assert(true);resetPlayback();if(!consented)throw Error('Confirm that everyone who must consent has agreed to recording');if(!capture.available)throw Error('Recording unavailable on this device');if(sessionList().some(s=>activeState(s.state)))throw Error('Finish the existing recording before starting another');if(processingOwner)throw Error('Pause local post-recording processing before starting another recording');
  const id=uid();selected=id;const meta={recordingId:id,deviceKey:installation,state:'starting',startedAt:Date.now(),elapsedMs:0,syncAudio:!!syncRequested&&!!authority.binding,engine:capture.native?'native-aac':'browser-mediarecorder',bitrate:48000,consent:true,...(localSpeechAllowed&&auto.enabled?{processing:{state:'queued',pack:auto.pack,language:auto.language,includeNotes:auto.includeNotes===true,origin:installation}}:{})};
  await save(RECORDINGS,id,meta);
  try{await beginCapture({scope,id,docId:ctx.doc.id,consent:true,authorize:()=>assert(true),store:storage,onChunk,onState:state=>void onState(id,state)});}
  catch(e){await save(RECORDINGS,id,{...meta,state:'interrupted',reason:normalizeText(e.message,160)});throw e;}
 }
 async function recover(){
  if(disposed||busy||!captureAllowed)return;
  const list=sessionList().filter(s=>activeState(s.state));
  for(const meta of list){
   if(get(DELETED,meta.id)||meta.deviceKey!==installation)continue;
   const active=activeCapture();if(active?.scope===scope&&active.id===meta.id&&!active.capture.closed){liveStatus=active.capture.status();active.capture.onChunk=onChunk;active.capture.onState=state=>void onState(meta.id,state);const node=body.querySelector('.meeting-timer');if(selected===meta.id&&node)node.textContent=fmt(liveStatus.elapsedMs);continue;}
   try{
    const native=await recoverNativeChunks(scope,meta.id,storage,{signal,onChunk});
    if(native&&native.state!=='missing'){await onState(meta.id,native);continue;}
    // A closed or suspended browser cannot guarantee continued capture.
    for(const rec of await storage.list(scope,meta.id))await onChunk(rec);
    await onState(meta.id,{state:'interrupted',elapsedMs:Math.max(meta.elapsedMs||0,...(await storage.list(scope,meta.id)).map(c=>c.startMs+c.durationMs)),reason:'Browser recording ended or reloaded. Completed chunks are retained; any unfinished audio is a gap.'});
   }catch(e){report(e);}
  }
 }
 async function control(action){
  const active=activeCapture();const id=selected;if(!id)return;await assert(action!=='stop');if(!captureAllowed||get(RECORDINGS,id)?.deviceKey!==installation)throw Error('Control this recording on the device that started it');
  if(active?.scope===scope&&active.id===id&&!active.capture.closed){await active.capture[action]();return;}
  await nativeCommand(scope,id,action);for(let i=0;i<10;i++){const n=await recoverNativeChunks(scope,id,storage,{signal,onChunk});if(n)await onState(id,n);if(!n||!activeState(n.state)||action!=='stop')break;await new Promise(r=>setTimeout(r,200));}
 }
 function resetPlayback(){playEpoch++;playing=false;const node=body.querySelector('audio');if(node){node.pause();node.removeAttribute('src');node.load();}if(playURL){URL.revokeObjectURL(playURL);playURL=null;}}
 async function getBytes(id,record){
  await assert();if(get(DELETED,id)||await storage.deleted(scope,id))throw Error('Recording audio was removed');
  let bytes=await storage.read(scope,id,record.index);if(!bytes&&authority.binding&&get(RECORDINGS,id)?.syncAudio){bytes=await cloud.read(id,record);if(bytes)await storage.put(scope,id,record,bytes);}
  await assert();if(!bytes)throw Error('Audio chunk is not available on this device. Sync the original recording first.');return bytes;
 }
 async function playAt(ms,continuePlayback=false){
  if(!selected)return;const id=selected;await assert();const chunks=sortedRecords(records,CHUNKS,id);const rec=chunks.find(c=>ms>=c.startMs&&ms<c.startMs+c.durationMs);
  if(!rec){status.textContent='No audio was captured at '+fmt(ms)+' (recording gap or audio removed).';return;}
  const node=body.querySelector('audio');if(!node)return;node.closest('details').open=true;resetPlayback();const epoch=playEpoch;const bytes=await getBytes(id,rec);if(disposed||selected!==id||playEpoch!==epoch)return;
  playURL=URL.createObjectURL(new Blob([bytes],{type:rec.mime}));node.src=playURL;playing=true;node.addEventListener('loadedmetadata',()=>{if(!disposed&&playing&&playEpoch===epoch){node.currentTime=Math.min(node.duration||Infinity,Math.max(0,(ms-rec.startMs)/1000));void node.play().catch(()=>{status.textContent='Tap Play to hear the recording.';});}},{once:true});
  node.onended=()=>{const next=chunks.find(c=>c.index>rec.index);if(next&&playing&&playEpoch===epoch&&continuePlayback){if(next.startMs>rec.startMs+rec.durationMs+150)status.textContent='Skipped a recording gap before '+fmt(next.startMs);void playAt(next.startMs,true).catch(report);}else{playing=false;}};
 }
 async function eraseAudio(id){
  if(ctx.embedded===true||(authority.binding&&get(RECORDINGS,id)?.syncAudio&&!ctx.cloud?.deletePrivateAudioSession))throw Error('Delete synced recording audio from Notebooks.');
  await assert(true);if(activeState(get(RECORDINGS,id)?.state))throw Error('Stop recording before deleting audio');resetPlayback();
  // Durable metadata tombstone first prevents playback on peers after their next sync.
  if(!get(DELETED,id))await save(DELETED,id,{recordingId:id,deletedAt:Date.now(),permanent:true});
  await storage.purge(scope,id);await purgeNative(scope,id);
  try{if(authority.binding&&get(RECORDINGS,id)?.syncAudio){await trackStorage(()=>cloud.eraseRemote(id));status.textContent='Audio removed from this device and private cloud. Written notes, transcript and summary retained.';}else status.textContent='Audio removed from this device. Written notes, transcript and summary retained.';}
  catch(e){status.textContent='Audio removed locally; private cloud deletion pending. Retry after reconnecting. '+String(e.message||e).slice(0,100);}
 }
 async function transcribe(id,pack,language){
  await assert(true);if(transcribing)return;if(activeCapture()&&!activeCapture().capture.closed||sessionList().some(s=>activeState(s.state)))throw Error('Finish recording before running local speech inference');if(processingOwner&&processingOwner!==scope)throw Error('Another local processing job is active');const x=selector.create(pack,{signal});const manualOwner=!processingOwner;if(manualOwner)processingOwner=scope;transcribing=true;speech=x;let generated=0,segmentCount=sortedRecords(records,TRANSCRIPT,id).length;
  try{if(!(await x.status(pack)).installed)throw Error('Install the selected local speech model first');await x.resetSpeakers();const chunks=sortedRecords(records,CHUNKS,id);for(let clip=0;clip<chunks.length;clip++){const rec=chunks[clip];await assert(true);if(get(DELETED,id))throw Error('Recording audio was removed');
    // Existing user corrections must never be overwritten by a retry.
    const key=chunkId(id,rec.index);if(get(TRANSCRIPT_STATE,key)?.complete)continue;
    const bytes=await getBytes(id,rec);status.textContent='Transcribing clip '+(clip+1)+' of '+chunks.length+' locally…';let result=await x.transcribe(pack,bytes,language);const segs=result.segments||[];
    if(segs.length>80)throw Error('Local speech output exceeds the safe segment limit; existing transcript retained');
    for(let k=0;k<segs.length;k++){const v=segs[k],segId=validId(key+'-'+k);if(get(TRANSCRIPT,segId))continue;if(segmentCount>=MAX_SEGMENTS)throw Error('Transcript limit reached; split long recordings into another section.');const startMs=rec.startMs+Math.max(0,Math.round(v.start*1000)),endMs=rec.startMs+Math.max(0,Math.round(v.end*1000));
     await save(TRANSCRIPT,segId,transcriptSegment({recordingId:id,chunkIndex:rec.index,startMs,endMs:Math.min(rec.startMs+rec.durationMs,Math.max(startMs,endMs)),speaker:v.speaker,speakerSuggested:v.speakerSuggested,text:v.text,engine:result.engine}));generated++;segmentCount++;}
    await save(TRANSCRIPT_STATE,key,{recordingId:id,chunkIndex:rec.index,complete:true,silence:!!result.silence,pack,backend:result.backend||'wasm',gpuNote:normalizeText(result.gpuNote,100)});
  }status.textContent='Local transcription finished ('+generated+' new segments). Please review.';}
  finally{transcribing=false;x.stop();if(speech===x)speech=null;if(manualOwner&&processingOwner===scope)processingOwner=null;}
 }
 // User opt-in belongs to the current account; model installation is an explicit button.
 async function configureAutomatic(pack,language,enabled,includeNotes=false){
  await assert(true);if(!localSpeechAllowed)throw Error('Use Notebooks to configure local processing');
  if(!enabled){auto=setAuto(ownerKey,{enabled:false});return;}
  if(!Object.hasOwn(availablePacks,pack))throw Error('Select a local speech model');
  const x=selector.create(pack,{signal});speech=x;try{if(!(await x.status(pack)).installed)await x.install(pack,p=>{if(!disposed)status.textContent='Downloading public model assets '+Math.round(100*p.loaded/p.total)+'%';});await assert(true);auto=setAuto(ownerKey,{enabled:true,pack,language,includeNotes:!!includeNotes&&!!ctx.getSummaryNoteEvidence});status.textContent='Automatic local transcription and summary enabled after recording. No meeting audio is sent.';}finally{x.stop();if(speech===x)speech=null;}
 }
 async function createSummary(id,{includeNotes=false}={}){
  await assert(true);if(activeCapture()&&!activeCapture().capture.closed||sessionList().some(s=>activeState(s.state)))throw Error('Finish recording before running local summary processing');let notes={items:[],omittedUncertain:0,omittedUnprocessed:0};
  if(includeNotes&&ctx.getSummaryNoteEvidence){status.textContent='Reading your authorized section notes locally…';notes=await ctx.getSummaryNoteEvidence({recordingId:id});await assert(true);}
  const segments=sortedRecords(records,TRANSCRIPT,id),value=includeNotes?summarizeMeetingSources(segments,notes):extractSummary(segments);
  await save(SUMMARY,id,{...value,recordingId:id});
 }
 async function updateProcessing(id,state,reason=''){
  const session=get(RECORDINGS,id);if(!session?.processing)return;
  await save(RECORDINGS,id,{...session,processing:{...session.processing,state,reason:normalizeText(reason,220)}});
 }
 function scheduleAutomatic(){
  if(disposed||autoTimer||!localSpeechAllowed||!auto.enabled||!selector.available)return;
  autoTimer=setTimeout(()=>{autoTimer=null;void runAutomatic();},600);
 }
 async function runAutomatic(){
  if(disposed||busy||processingOwner||document.visibilityState==='hidden'||!auto.enabled||!ctx.canWrite())return;
  if(activeCapture()&&!activeCapture().capture.closed||sessionList().some(s=>activeState(s.state)))return;
  const session=sessionList().find(s=>s.state==='stopped'&&s.processing?.origin===installation&&['queued','running'].includes(s.processing.state)&&!get(DELETED,s.id)&&!s.audioOmitted);
  if(!session)return;
  const id=session.id,job=session.processing;processingOwner=scope;autoId=id;autoPause=false;busy=true;render();
  try{
   await assert(true);await updateProcessing(id,'running');
   // Recognition checks installation; it never downloads implicitly. Each completed clip has a durable checkpoint.
   if(!sortedRecords(records,CHUNKS,id).length)throw Error('No completed audio clips are available');
   await transcribe(id,job.pack,job.language);await assert(true);
   if(autoPause)throw Error('Processing paused');
   const segments=sortedRecords(records,TRANSCRIPT,id);
   // Never replace an edited or previously generated summary automatically.
   if(!get(SUMMARY,id))await createSummary(id,{includeNotes:job.includeNotes});
   await updateProcessing(id,'complete');status.textContent='Automatic local transcription and summary finished. Review the results.';
  }catch(e){
   if(!disposed&&!signal?.aborted){try{await updateProcessing(id,autoPause?'paused':'failed',autoPause?'Paused; completed clips retained':String(e.message||e));}catch(err){report(err);}report(e);}
  }finally{if(processingOwner===scope)processingOwner=null;autoId=null;busy=false;if(!disposed){render();scheduleAutomatic();}}
 }
 function renderAutomation(editable){
  if(!localSpeechAllowed||!selector.available)return null;
  const pane=detail('Automatic local processing',false);pane.append(el('p',auto.enabled?'Enabled. After Stop, transcript and source-grounded summary are generated locally when this notebook is open.':'Optional one-time download and enable. Nothing runs during recording or sends audio to an AI service.','muted'));
  const pack=el('select');pack.setAttribute('aria-label','Automatic speech model');for(const [id,p] of Object.entries(availablePacks)){const o=el('option',p.label+' · '+Math.round(packSize(id)/1024/1024)+' MiB');o.value=id;o.selected=id===(auto.pack||chosenPack);pack.append(o);}
  const lang=el('select');lang.setAttribute('aria-label','Automatic transcription language');for(const [id,v] of [['auto','Automatic language'],['en','English'],['hi','Hindi'],['es','Spanish'],['fr','French'],['de','German'],['zh','Chinese'],['ja','Japanese']]){const o=el('option',v);o.value=id;o.selected=id===(auto.language||chosenLanguage);lang.append(o);}
  const active=sessionList().some(s=>activeState(s.state))||!!(activeCapture()&&!activeCapture().capture.closed);
  const noteCheck=el('input');noteCheck.type='checkbox';noteCheck.checked=!!ctx.getSummaryNoteEvidence&&(!auto.enabled||auto.includeNotes===true);noteCheck.disabled=!ctx.getSummaryNoteEvidence||busy||active||!editable;pane.append(labeled('Include my typed and readable handwritten section notes in the local summary.',noteCheck));
  pane.append(pack,lang,button(auto.enabled?'Update automatic model (download if needed)':'Download and enable automatic processing',()=>act(()=>configureAutomatic(pack.value,lang.value,true,noteCheck.checked)),{disabled:!editable||busy||active,primary:!auto.enabled}));
  if(auto.enabled)pane.append(button('Disable automatic processing',()=>act(()=>configureAutomatic(pack.value,lang.value,false)),{disabled:busy||!editable}));
  return pane;
 }
 function renderRecordings(){
  const d=detail('Recording',true);const cap=el('p',capture.background,'muted');d.append(cap);
  const list=sessionList();if(list.length){const label=el('label','Sessions '),select=el('select');select.setAttribute('aria-label','Recording session');for(const item of list){const o=el('option',new Date(item.startedAt).toLocaleString()+' · '+item.state);o.value=item.id;o.selected=item.id===selected;select.append(o);}select.addEventListener('change',()=>{resetPlayback();selected=select.value;liveStatus=null;render();});label.append(select);d.append(label);}
  const session=current();const editable=ctx.canWrite();const activeRunning=session&&activeState(session.state);const automation=renderAutomation(editable);if(automation)d.append(automation);
  if(captureAllowed&&!sessionList().some(s=>activeState(s.state))){
   const consent=el('input');consent.type='checkbox';consent.setAttribute('aria-label','Recording consent');d.append(labeled('I have informed participants and obtained required consent to record.',consent));
   const sync=el('input');sync.type='checkbox';sync.disabled=!authority.binding||!['google','microsoft'].includes(authority.binding.provider);d.append(labeled('Also sync audio to my selected private Drive or OneDrive after recording (not to an AI service).',sync));
   const startButton=button('Start recording',()=>act(()=>start(consent.checked,sync.checked)),{disabled:!editable||!capture.available||busy,primary:true});d.append(startButton,el('p','48 kbps mono target. Recording is local first. Your browser or device can interrupt capture; gaps are shown rather than hidden.','muted'));
  }
  if(!session)return d;
  const line=el('p',null,'meeting-state');line.append(el('strong',session.state==='recording'?'● Recording':session.state==='paused'?'Ⅱ Paused':session.state),el('span',fmt(liveStatus?.elapsedMs??session.elapsedMs),'meeting-timer'));d.append(line);
  if(session.reason)d.append(el('p',session.reason,'muted'));
  if(session.processing){const job=session.processing;d.append(el('p','Automatic processing: '+job.state+(job.reason?' · '+job.reason:''),'muted'));
   if(autoId===selected)d.append(button('Pause automatic processing',()=>{autoPause=true;speech?.stop(Error('Processing paused'));}));
   if(localSpeechAllowed&&editable&&auto.enabled&&job.origin===installation&&['failed','paused'].includes(job.state)&&!get(DELETED,selected))d.append(button('Resume automatic processing',()=>act(async()=>{await updateProcessing(selected,'queued');scheduleAutomatic();}),{disabled:busy}));
  }
  if(activeRunning&&captureAllowed&&session.deviceKey===installation){const controls=el('div',null,'meeting-controls');if(session.state==='recording')controls.append(button('Pause',()=>act(()=>control('pause')),{disabled:busy||!editable}));if(session.state==='paused')controls.append(button('Resume',()=>act(()=>control('resume')),{disabled:busy||!editable}));controls.append(button('Stop recording',()=>act(()=>control('stop')),{disabled:busy,primary:true}));d.append(controls);}
  else if(activeRunning)d.append(el('p','This recording was started on another device. Stop or resume it there; completed audio can sync to this notebook.','muted'));
  const chunks=sortedRecords(records,CHUNKS,selected);const removed=!!get(DELETED,selected);
  if(session.audioOmitted){d.append(el('p','Audio was explicitly omitted from this restored archive. Transcript, summary and original timestamps are retained.','muted'));}
  else if(removed){d.append(el('p','Audio removed; transcript, summary and handwritten/typed notes are retained.','muted'));if(session.syncAudio&&ctx.embedded!==true&&ctx.cloud?.deletePrivateAudioSession)d.append(button('Retry private cloud audio deletion',()=>act(()=>eraseAudio(selected)),{disabled:!editable||busy}));}
  else if(chunks.length){
   const total=chunks.reduce((n,c)=>n+c.size,0);d.append(el('p',chunks.length+' captured clip'+(chunks.length===1?'':'s')+' · '+(total/1024/1024).toFixed(1)+' MB','muted'));
   const audio=el('audio');audio.controls=true;audio.preload='none';audio.setAttribute('aria-label','Recording playback');const seek=el('input');seek.type='range';seek.min='0';seek.max=String(Math.max(...chunks.map(c=>c.startMs+c.durationMs)));seek.step='1000';seek.value=String(chunks[0].startMs);seek.setAttribute('aria-label','Recording time');const seekText=el('span',fmt(seek.value));seek.oninput=()=>seekText.textContent=fmt(seek.value);const controls=el('div',null,'meeting-controls');controls.append(button('Play from time',()=>{void playAt(Number(seek.value),true).catch(report);}),seek,seekText);d.append(audio,controls);
   const gaps=timelineGap(chunks,session.elapsedMs||0);if(gaps.length){const gapsEl=detail('Recording gaps: '+gaps.length,false);for(const g of gaps.slice(0,60))gapsEl.append(el('p',fmt(g.fromMs)+' – '+fmt(g.toMs)+' (no captured content)'));d.append(gapsEl);}
   if(session.syncAudio&&!activeRunning&&ctx.embedded!==true)d.append(button('Sync private audio',()=>{void syncAudio(selected);},{disabled:busy}));
   if(!activeRunning&&ctx.embedded!==true&&(!authority.binding||!session.syncAudio||ctx.cloud?.deletePrivateAudioSession)){const deleteBox=el('details',null,'meeting-delete');deleteBox.append(el('summary','Delete audio only'));const check=el('input');check.type='checkbox';deleteBox.append(labeled('Permanently remove this recording’s audio from this device and its synced private storage. Keep notes, transcript and summary.',check),button('Delete recording audio',()=>act(async()=>{if(!check.checked)throw Error('Confirm permanent audio deletion');await eraseAudio(selected);}),{disabled:busy||!editable}));d.append(deleteBox);}
  }
  if(chunks.length&&!removed){const markerGroups=sortedRecords(records,INK,selected).flatMap(x=>x.markers||[]).slice(-100);if(markerGroups.length){const m=detail('Ink playback markers',false);for(const item of markerGroups)m.append(button(fmt(item.atMs)+' · Jump to ink page',async()=>{try{await assert();await ctx.jumpToPage?.(item.pageId);if(!disposed)await playAt(item.atMs);}catch(e){report(e);}}));d.append(m);}}
  return d;
 }
 function renderTranscript(){
  const d=detail('Transcript',false);if(!selected)return d;const id=selected,session=current();const editable=ctx.canWrite(),segments=sortedRecords(records,TRANSCRIPT,id);if(!localSpeechAllowed)d.append(el('p','Record or transcribe in Notebooks. You can read and edit an existing transcript here.','muted'));d.append(el('p','Local speech recognition produces a draft. Speaker labels are similarity suggestions, not identities; overlapping voices, names, accents and specialist vocabulary may be misrecognized. Edit labels and wording before relying on them.','muted'));
  if(localSpeechAllowed&&!session.audioOmitted&&!get(DELETED,id)&&!activeState(session.state)&&selector.available&&sortedRecords(records,CHUNKS,id).length){
   const pack=el('select');pack.setAttribute('aria-label','Local speech model');for(const [id,p] of Object.entries(availablePacks).sort(([a],[b])=>a==='multilingual-base'?-1:b==='multilingual-base'?1:0)){const o=el('option',p.label+' · '+p.languages+' · '+Math.round(packSize(id)/1024/1024)+' MiB');o.value=id;o.selected=id===chosenPack;pack.append(o);}
   const language=el('select');language.setAttribute('aria-label','Transcription language');for(const [k,v] of [['auto','Automatic language'],['en','English'],['hi','Hindi'],['es','Spanish'],['fr','French'],['de','German'],['zh','Chinese'],['ja','Japanese']]){const o=el('option',v);o.value=k;o.selected=k===chosenLanguage;language.append(o);}language.hidden=availablePacks[pack.value].languages==='English only';pack.onchange=()=>{chosenPack=pack.value;language.hidden=availablePacks[pack.value].languages==='English only';};language.onchange=()=>chosenLanguage=language.value;
   const download=button('Download local speech model',()=>act(async()=>{await assert(true);const x=selector.create(pack.value,{signal});speech=x;try{await x.install(pack.value,p=>{if(!disposed)status.textContent='Downloading public model assets '+Math.round(100*p.loaded/p.total)+'%';});status.textContent='Speech model verified and installed. No meeting audio has been sent.';}finally{x.stop();if(speech===x)speech=null;}}),{disabled:busy||!editable});
   const transcribeButton=button('Transcribe on this device',()=>act(()=>transcribe(id,pack.value,language.value)),{disabled:busy||!editable,primary:true});d.append(pack,language,download,transcribeButton,el('p','Optional model download retrieves public weights only. Recognition runs offline using the downloaded model. WebGPU is attempted when a hardware adapter is available; unsupported models or devices fall back to CPU. Local inference may be slow on some devices. No audio or transcript is sent.','muted'));
  }
  const backends=[...new Set(sortedRecords(records,TRANSCRIPT_STATE,id).map(x=>x.backend).filter(Boolean))];if(backends.length)d.append(el('p','Local inference: '+backends.map(x=>x==='webgpu'?'WebGPU session (some operators may use CPU)':x==='native-cpu'?'Native local CPU':x==='native-metal-selected'?'Metal backend selected (CPU operators possible)':x==='native-mixed'?'Mixed native backends':x==='native-silence-check'?'Local silence check':x==='vulkan-requested-unverified'?'Vulkan requested (hardware use unverified)':x==='wasm'?'CPU WASM':normalizeText(x,40)).join(', '),'muted'));
  if(!segments.length)d.append(el('p','No transcript yet. You can type one manually.','muted'));
  let shown=100;
  const list=el('div',null,'meeting-transcript-list');const drawSegments=()=>{list.replaceChildren();for(const seg of segments.slice(0,shown)){const row=el('div',null,'meeting-transcript-segment'),speaker=el('input'),text=el('textarea');speaker.value=transcriptDrafts.get(seg.id)?.speaker??seg.speaker;speaker.maxLength=40;speaker.setAttribute('aria-label','Speaker label '+fmt(seg.startMs));text.value=transcriptDrafts.get(seg.id)?.text??seg.text;text.rows=2;text.maxLength=1400;text.setAttribute('aria-label','Transcript text '+fmt(seg.startMs));speaker.disabled=text.disabled=!editable;const draft=()=>transcriptDrafts.set(seg.id,{speaker:speaker.value,text:text.value});speaker.oninput=draft;text.oninput=draft;
    row.append(button(fmt(seg.startMs),()=>{void playAt(seg.startMs).catch(report);},{disabled:!!get(DELETED,id)}),speaker,text,button('Save transcript edit',()=>act(async()=>{await save(TRANSCRIPT,seg.id,transcriptSegment({...seg,speaker:speaker.value,speakerSuggested:false,text:text.value}));transcriptDrafts.delete(seg.id);}),{disabled:!editable||busy}));if(seg.speakerSuggested)row.append(el('small','Suggested speaker · verify','muted'));list.append(row);}
   if(shown<segments.length)list.append(button('Show more transcript',()=>{shown+=100;drawSegments();}));};
  drawSegments();d.append(list);
  if(editable){const manual=el('textarea');manual.rows=3;manual.maxLength=1400;manual.placeholder='Add additional transcript text';manual.value=manualDraft;manual.oninput=()=>manualDraft=manual.value;const time=el('input');time.type='number';time.min='0';time.step='1';time.placeholder='Seconds';time.value=manualSeconds;time.oninput=()=>manualSeconds=time.value;time.setAttribute('aria-label','Transcript time in seconds');d.append(manual,time,button('Add transcript segment',()=>act(async()=>{const startMs=Math.max(0,Math.round(Number(time.value||0)*1000));if(!manual.value.trim())throw Error('Enter transcript text');if(sortedRecords(records,TRANSCRIPT,id).length>=MAX_SEGMENTS)throw Error('Transcript limit reached; split long recordings into another section.');await save(TRANSCRIPT,uid(),transcriptSegment({recordingId:id,chunkIndex:0,startMs,endMs:startMs,speaker:'Unknown speaker',speakerSuggested:false,text:manual.value,engine:'manual'}));manualDraft='';manualSeconds='';}),{disabled:busy}));}
  return d;
 }
 function renderSummary(){
  const d=detail('Summary, decisions and actions',false);if(!selected)return d;const id=selected,segments=sortedRecords(records,TRANSCRIPT,id),existing=get(SUMMARY,id),editable=ctx.canWrite();
  d.append(el('p','The local summary extracts transcript passages and marks unknown owners or deadlines rather than guessing. Every item retains its time and source quote.','muted'));
  if(editable&&(segments.length||ctx.getSummaryNoteEvidence)){const include=el('input');include.type='checkbox';include.checked=!!ctx.getSummaryNoteEvidence&&(!auto.enabled||auto.includeNotes===true);include.disabled=!ctx.getSummaryNoteEvidence;d.append(labeled('Include typed and readable handwritten notes from this section.',include),button(existing?'Regenerate local extractive summary':'Create local extractive summary',()=>act(async()=>{if(existing&&!globalThis.confirm('Replace the generated summary with a new extract from the selected sources?'))return;await createSummary(id,{includeNotes:include.checked});}),{disabled:busy,primary:true}));}
  if(existing){for(const [name,field] of [['Key points','overview'],['Decisions','decisions'],['Action items','actions']]){const block=detail(name,field!=='overview');for(let i=0;i<(existing[field]||[]).length;i++){const item=existing[field][i],row=el('div',null,'meeting-summary-item');row.append(el('p',item.quote),button('Evidence '+fmt(item.startMs),()=>{const transcript=body.querySelector('.meeting-transcript-list');if(transcript)transcript.closest('details').open=true;void playAt(item.startMs).catch(report);},{disabled:!!get(DELETED,id)}));if(field==='actions'){const owner=el('input'),deadline=el('input');const editKey=id+':'+i;owner.value=actionDrafts.get(editKey)?.owner??item.owner??'Unknown';deadline.value=actionDrafts.get(editKey)?.deadline??item.deadline??'Unknown';const draft=()=>actionDrafts.set(editKey,{owner:owner.value,deadline:deadline.value});owner.oninput=draft;deadline.oninput=draft;owner.setAttribute('aria-label','Action owner');deadline.setAttribute('aria-label','Action deadline');owner.disabled=deadline.disabled=!editable;row.append(owner,deadline,button('Save action details',()=>act(async()=>{const updated=structuredClone(existing);updated.actions[i].owner=normalizeText(owner.value,80)||'Unknown';updated.actions[i].deadline=normalizeText(deadline.value,80)||'Unknown';updated.actions[i].userEdited=true;await save(SUMMARY,id,updated);actionDrafts.delete(editKey);}),{disabled:busy||!editable}));}block.append(row);}if(!(existing[field]||[]).length)block.append(el('p','None explicitly identified.','muted'));d.append(block);}}
  if(existing?.noteCoverage){const cov=existing.noteCoverage;d.append(el('p','Section note evidence: '+cov.included+' included, '+cov.omittedUncertain+' uncertain OCR omitted, '+cov.omittedUnprocessed+' unprocessed. Written notes may disagree with the recording.','muted'));
    for(const [label,field] of [['Written notes: highlights','noteHighlights'],['Written notes: possible decisions','noteDecisions'],['Written notes: possible actions','noteActions']]){const group=detail(label,false);for(const item of existing[field]||[]){const row=el('div',null,'meeting-summary-item');row.append(el('p',item.quote),el('small',(item.source==='typed-note'?'Typed section note':item.reviewed?'Reviewed handwritten text':item.acceptedCleanup?'Previously accepted handwriting cleanup':'Handwritten section note (review OCR)')+(item.startMs!=null?' · '+fmt(item.startMs):' · No recording timestamp'),'muted'),button('Open source note page',()=>{void (async()=>{await assert();await ctx.jumpToPage?.(item.pageId);})().catch(report);}));
     if(field==='noteActions')row.append(el('small','Possible owner: '+(item.owner||'Unknown')+' · Possible deadline: '+(item.deadline||'Unknown'),'muted'));group.append(row);}
     if(!(existing[field]||[]).length)group.append(el('p','No explicit note items identified.','muted'));d.append(group);
    }
  }
  if(segments.length){const hand=detail('Optional personal AI (manual handoff)',false);hand.append(el('p','No linked ChatGPT or Claude capability is currently configured. You may explicitly copy just the transcript for your own AI. Review consent and that service’s privacy terms before sharing. Audio is never sent.','muted'));const check=el('input');check.type='checkbox';hand.append(labeled('I choose to copy this transcript for my own AI service.',check),button('Copy transcript-only prompt',()=>act(async()=>{await assert();if(!check.checked)throw Error('Confirm transcript-only handoff');const value=aiManualText(segments);if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(value);else throw Error('Clipboard unavailable; copy the visible prompt instead');status.textContent='Transcript-only prompt copied. Nothing was sent to an AI service.';})),button('Show copyable prompt',()=>{if(!check.checked){report(Error('Confirm transcript-only handoff'));return;}const area=el('textarea');area.readOnly=true;area.rows=8;area.value=aiManualText(segments);hand.append(area);}));d.append(hand);}
  if(nudge){const card=el('aside',null,'meeting-nudge');card.append(el('p','Tip: you can use your own AI with a transcript-only prompt. No separate billed API or linked service has been enabled.'),button('Dismiss',()=>{nudge=false;render();}),button('Never show this tip again',()=>{try{const n=nudgeState(ownerKey);n.never=true;localStorage.setItem(settingsKey(ownerKey),JSON.stringify(n));}catch{}nudge=false;render();}));d.append(card);}
  return d;
 }
 function render(){
  if(disposed)return;const wasOpen=[...body.querySelectorAll(':scope > details')].map(x=>x.open);
  // Don't tear down live audio playback when status metadata updates.
  if(playing&&body.querySelector('audio')?.src)return;
  body.replaceChildren(renderRecordings(),renderTranscript(),renderSummary());
  [...body.querySelectorAll(':scope > details')].forEach((d,i)=>{if(wasOpen[i]!=null)d.open=wasOpen[i];});if(nudge&&body.lastElementChild)body.lastElementChild.open=true;
 }
 render();void recover();scheduleAutomatic();timer=setInterval(()=>{void recover();scheduleAutomatic();},1800);
 const offlineSync=()=>{if(!disposed&&ctx.embedded!==true){for(const s of sessionList())if(s.syncAudio&&!activeState(s.state)){if(get(DELETED,s.id))void trackStorage(()=>cloud.eraseRemote(s.id)).catch(report);else void syncAudio(s.id);}}};
 window.addEventListener('online',offlineSync);if(navigator.onLine)void offlineSync();
 const cleanup=()=>{if(disposed)return;disposed=true;clearInterval(timer);clearTimeout(inkTimer);clearTimeout(autoTimer);unsubscribeInk?.();window.removeEventListener('online',offlineSync);speech?.stop();resetPlayback();const active=activeCapture();
  // Browser recordings cannot outlive an authorized section view. Native can remain active
  // on ordinary navigation/background, with OS notification and private journal; the host
  // invalidates explicitly on account or notebook lock changes.
  if(active?.scope===scope&&active.id===selected&&!capture.native)void stopActive(scope,selected).catch(()=>{});
  records={};markers=[];transcriptDrafts.clear();actionDrafts.clear();manualDraft='';manualSeconds='';root.replaceChildren();
 };signal?.addEventListener('abort',cleanup,{once:true});return cleanup;
}
