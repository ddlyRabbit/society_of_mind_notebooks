import {RECORDINGS,CHUNKS,TRANSCRIPT,TRANSCRIPT_STATE,SUMMARY,INK,DELETED,MAX_RECORD_MS,MAX_SEGMENTS,scopeHash,chunkId,sortedRecords,transcriptSegment,extractSummary,summarizeMeetingSources,timelineGap,normalizeText,validId,matchingDigitalEcho} from './meeting-model.js';
import {SPEAKERS,rosterEntries,rosterRecord,nextSpeakerName,legacySpeakerLabel,resolvedSpeaker,speakerEvidenceLabel,speakerIdentity,assignmentFor} from './meeting-speakers.js';
import {finalizedMeetingEligible} from './meeting-processing-eligibility.js';
import {meetingNudgeState,recordMeetingCompletion,acknowledgeMeetingNudge} from './meeting-nudge.js';
import {MeetingStorage,MeetingCloud} from './meeting-storage.js';
import {activeCapture,beginCapture,captureCapability,installMeetingLifecycle,nativeCommand,readNativeStatus,recoverNativeChunks,purgeNative,stopActive,trackCaptureJournalWrite,captureJournalBusy} from './meeting-capture.js';
import {decodeMeetingImport,storeMeetingImport,nativeMeetingImportCapability,selectNativeMeetingImport} from './meeting-audio-import.js';
import {nativeMeetingImportCapability as androidMeetingImportCapability,chooseNativeMeetingImport,stopNativeMeetingImport} from './meeting-native-audio-import.js';
import {mountRecordingOverlay} from './meeting-overlay.js';
import {onlineCaptureCapability,selectOnlineRecording} from './meeting-online-capture.js';
import {SPEECH_PACKS} from './meeting-asr.js';
import {meetingSpeechSelector} from './meeting-speech-selector.js';
import {getMeetingAIStatus,installMeetingAI,summarizeMeetingAI} from './meeting-ai-pack.js';
import {installMeetingProcessing,enqueueMeetingProcessing,pauseMeetingProcessingForCapture,resumeMeetingProcessingAfterCapture,isMeetingProcessing,buildAuthorizedMeetingSummary} from './meeting-processing-queue.js';

const storage=new MeetingStorage();
let processingOwner=null; // only one local inference job in this app context
const autoSettingsKey=owner=>'som-meeting-auto:'+owner;
function loadAuto(owner,catalog=SPEECH_PACKS){try{const x=JSON.parse(localStorage.getItem(autoSettingsKey(owner))||'{}');return x.enabled&&Object.hasOwn(catalog,x.pack)?{enabled:true,pack:x.pack,language:'auto',includeNotes:x.includeNotes===true}:{enabled:false};}catch{return {enabled:false};}}
function setAuto(owner,value){localStorage.setItem(autoSettingsKey(owner),JSON.stringify(value));return value;}
const uid=()=>crypto.randomUUID();
const fmt=ms=>{const s=Math.max(0,Math.floor(Number(ms||0)/1000));return s>=3600?Math.floor(s/3600)+':'+String(Math.floor(s/60)%60).padStart(2,'0')+':'+String(s%60).padStart(2,'0'):Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
const el=(name,text,cls)=>{const x=document.createElement(name);if(text!=null)x.textContent=text;if(cls)x.className=cls;return x;};
function button(label,handler,{disabled=false,primary=false}={}){const b=el('button',label,primary?'primary':'');b.type='button';b.disabled=disabled;b.addEventListener('click',handler);return b;}
function labeled(label,input){const x=el('label',null,'meeting-label');x.append(input,document.createTextNode(' '+label));return x;}
function detail(title,open=true){const d=el('details',null,'meeting-detail');d.open=open;d.append(el('summary',title));return d;}
const activeState=s=>['starting','recording','paused'].includes(s);
function deviceKey(owner){try{const key='som-meeting-device:'+owner;let value=localStorage.getItem(key);if(!value||!/^[-a-f0-9]{36}$/.test(value)){value=uid();localStorage.setItem(key,value);}return value;}catch{return uid();}}
// Capability is deliberately not invented: no third-party session or paid API is used.
function aiManualText(segments,records){return 'Summarize the transcript below into key points, decisions and action items. Keep timestamped evidence. Do not invent owners or deadlines; use Unknown when absent. Review privately.\n\n'+segments.map(s=>'['+fmt(s.startMs)+'] '+resolvedSpeaker(s,records)+': '+s.text).join('\n');}

export async function mount(root,ctx){
 installMeetingLifecycle();installMeetingProcessing();const signal=ctx.signal;if(signal?.aborted)return ()=>{};const authority=await ctx.authorize();const scope=await scopeHash(authority);if(ctx.refresh){await ctx.refresh();if(signal?.aborted||await scopeHash(await ctx.authorize())!==scope)return ()=>{};}const ownerKey=await scopeHash({docId:'meeting-nudge',sectionId:'all',binding:authority.binding});
 const selector=await meetingSpeechSelector({enabled:ctx.allowLocalSpeech!==false&&ctx.embedded!==true});if(signal?.aborted)return ()=>{};const availablePacks=selector.packs,packSize=id=>selector.packSize(id);
 let aiStatus=ctx.embedded===true?{ready:false,available:false,reason:'Use Notebooks for Meeting AI.'}:await getMeetingAIStatus({signal});if(signal?.aborted)return ()=>{};
 const installation=deviceKey(ownerKey);let auto=aiStatus.ready?{enabled:true,pack:selector.preferred,language:'auto',includeNotes:true}:loadAuto(ownerKey,availablePacks),autoTimer=null,autoId=null,autoPause=false;
 let playbackSource=null;let records=structuredClone(ctx.records||{}),selected=null,disposed=false,busy=false,speech=null,playURL=null,playEpoch=0,playing=false,transcribing=false,liveStatus=null,timer=null,inkTimer=null,markers=[],seenChunks=new Set(),chosenPack=selector.preferred,manualDraft='',manualSeconds='';const transcriptDrafts=new Map(),actionDrafts=new Map(),selectedSpeakerSegments=new Set(),speakerNameDrafts=new Map(),speakerSelectionExpected=new Map();let newSpeakerDraft='',speakerRefreshPending=false;
 const assert=async(write=false)=>{if(disposed||signal?.aborted)throw Error('Notebook access changed');const a=await ctx.authorize({write});if(await scopeHash(a)!==scope)throw Error('Notebook access changed');return {...a,scope};};
 async function nativeWorkspace({create=false,expected=null,write=false}={}){
  const a=await assert(write);if(a.binding?.provider!=='native'||typeof ctx.getNativeAudioContext!=='function')throw Error('Select the original native cloud folder to access recording audio');
  const x=await ctx.getNativeAudioContext({create});await assert(write);
  if(!x||!(/^[a-f0-9]{64}$/.test(x.workspaceId||''))||expected&&x.workspaceId!==expected||x.binding?.provider!=='native'||x.binding.accountId!==x.workspaceId||x.cloud?.portableNativeAudio!==true)throw Error('Recording belongs to a different selected native folder');
  const audioScope=await scopeHash({docId:a.docId,sectionId:a.sectionId,binding:x.binding});if(x.scope&&x.scope!==audioScope)throw Error('Native recording workspace identity mismatch');
  return {...a,binding:x.binding,scope:audioScope,cloud:x.cloud,workspaceId:x.workspaceId};
 }
 async function audioContext(id,write=false){const s=get(RECORDINGS,id);if(s?.audioWorkspaceId)return nativeWorkspace({expected:s.audioWorkspaceId,write});const a=await assert(write);return {...a,cloud:ctx.cloud};}
 async function audioCloud(id,write=false){const a=await audioContext(id,write);return {audio:a,cloud:new MeetingCloud({cloud:a.cloud,authority:w=>audioContext(id,w),scope:a.scope,storage})};}
 const trackStorage=operation=>Promise.resolve().then(()=>ctx.trackStorageSync?ctx.trackStorageSync(operation):operation());
 const canDeleteRemote=session=>session?.audioWorkspaceId?typeof ctx.getNativeAudioContext==='function':!!ctx.cloud?.deletePrivateAudioSession;

 const get=(col,id)=>records[col]?.[id];const items=col=>Object.entries(records[col]||{});
 const save=async(col,id,value)=>{await assert(true);if(disposed)throw Error('Notebook closed');await ctx.putRecord(col,validId(id),value,get(col,id)??null);if(disposed)return;records[col]??={};records[col][id]=structuredClone(value);};
 const refreshRecords=async()=>{await assert(true);await ctx.refresh?.();await assert(true);records=structuredClone(ctx.records||records);speakerRefreshPending=true;};
 const scopedWrite=async(col,id,value,expected)=>{await assert(true);await ctx.putRecord(col,validId(id),value,expected);await assert(true);records[col]??={};records[col][id]=structuredClone(value);if(col===SPEAKERS||col===TRANSCRIPT)speakerRefreshPending=true;};
 async function createSpeaker(name){await refreshRecords();const id=uid();const row=rosterRecord(id,name||nextSpeakerName(records));if(rosterEntries(records).some(r=>r.speakerName.toLocaleLowerCase()===row.speakerName.toLocaleLowerCase()))throw Error('That speaker name already exists. Select the existing speaker.');await scopedWrite(SPEAKERS,id,row,null);return id;}
 async function renameSpeaker(id,name,expected){await refreshRecords();const old=get(SPEAKERS,id);if(!old)throw Error('Speaker no longer exists');if(!expected||old.speakerId!==expected.speakerId||old.speakerName!==expected.speakerName||old.createdAt!==expected.createdAt)throw Error('Speaker changed elsewhere. Review the latest name.');const row=rosterRecord(id,name,old.createdAt);if(rosterEntries(records).some(r=>r.id!==id&&r.speakerName.toLocaleLowerCase()===row.speakerName.toLocaleLowerCase()))throw Error('That speaker name already exists.');await scopedWrite(SPEAKERS,id,row,old);speakerNameDrafts.delete(id);}
 async function assignSpeakers(ids,id,expected=speakerSelectionExpected){await refreshRecords();const target=selected;if(!target)throw Error('Select a recording');for(const key of ids){await assert(true);const old=get(TRANSCRIPT,key);if(!old||old.recordingId!==target)throw Error('Transcript segment no longer belongs to the selected recording');if(expected.get(key)!==speakerIdentity(old))throw Error('Speaker assignment changed elsewhere. Review the latest transcript.');const value=transcriptSegment(assignmentFor(old,id,records));await scopedWrite(TRANSCRIPT,key,value,old);selectedSpeakerSegments.delete(key);speakerSelectionExpected.delete(key);}await refreshRecords();}
 function speakerSelect(seg,{label='Speaker assignment',editable=true}={}){const pick=el('select');pick.setAttribute('aria-label',label);const prior=legacySpeakerLabel(seg),unknown=el('option','Unassigned');unknown.value='';pick.append(unknown);if(prior){const legacy=el('option','Previous label: '+prior+' (unassigned)');legacy.value='@legacy';legacy.disabled=true;pick.append(legacy);}for(const row of rosterEntries(records)){const option=el('option',row.speakerName);option.value=row.id;pick.append(option);}pick.value=rosterEntries(records).some(r=>r.id===seg?.speakerId)?seg.speakerId:prior?'@legacy':'';pick.disabled=!editable;return pick;}
 function renderSpeakers(){const panel=el('section',null,'meeting-speakers');panel.append(el('h4','Speakers'),el('p','Assign transcript segments to named speakers. Rename here once to update this meeting everywhere. Unassigned speech stays unknown. Audio source is not a person.','muted'));const editable=ctx.canWrite(),roster=rosterEntries(records);for(const row of roster){const line=el('div',null,'meeting-speaker-row'),name=el('input'),expected=structuredClone(get(SPEAKERS,row.id));name.value=speakerNameDrafts.get(row.id)??row.speakerName;name.maxLength=40;name.setAttribute('aria-label','Speaker name '+row.speakerName);name.disabled=!editable;name.oninput=()=>speakerNameDrafts.set(row.id,name.value);line.append(name,button('Rename',()=>act(()=>renameSpeaker(row.id,name.value,expected)),{disabled:!editable||busy}));panel.append(line);}if(editable){const input=el('input');input.placeholder=nextSpeakerName(records);input.value=newSpeakerDraft;input.oninput=()=>newSpeakerDraft=input.value;input.maxLength=40;input.setAttribute('aria-label','New speaker name');panel.append(input,button('Add speaker',()=>act(async()=>{await createSpeaker(input.value);newSpeakerDraft='';}),{disabled:busy}));}return panel;}
 const report=e=>{if(!disposed&&!signal?.aborted)status.textContent=String(e?.message||e).slice(0,220);};
 async function act(fn,{rendered=true}={}){if(busy||disposed)return;busy=true;status.textContent='';try{await fn();}catch(error){report(error);}finally{busy=false;if(rendered&&!disposed)render();}}
 const wrap=el('section',null,'meeting-workspace'),heading=el('header',null,'meeting-heading'),title=el('h3',({meeting:'Meeting recording',voice:'Voice notes',lecture:'Lecture recording',interview:'Interview recording'})[ctx.section.type]||'Recording and transcript'),status=el('p','','meeting-status'),body=el('div',null,'meeting-body');
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');heading.append(title);const nudgeHost=el('div',null,'meeting-nudge-host');wrap.append(heading,status,nudgeHost,body);root.replaceChildren(wrap);
 let sessionList=()=>items(RECORDINGS).map(([id,v])=>({...v,id})).sort((a,b)=>b.startedAt-a.startedAt);const current=()=>selected?get(RECORDINGS,selected):null;
 selected=sessionList()[0]?.id||null;
 const baseCapture=captureCapability(),captureAllowed=ctx.allowRecording!==false&&ctx.embedded!==true,localSpeechAllowed=ctx.allowLocalSpeech!==false&&ctx.embedded!==true,capture={...baseCapture,available:baseCapture.available&&captureAllowed,background:captureAllowed?baseCapture.background:'Record or transcribe in Notebooks. Existing transcript and authorized audio playback remain available.'};
 const appleAudioImport=captureAllowed&&await nativeMeetingImportCapability();
 const nativeImport=captureAllowed?await androidMeetingImportCapability():{available:false};
 const online=captureAllowed?await onlineCaptureCapability():{supported:false};let sourceMode='in-person';try{if(online.supported&&localStorage.getItem('som-meeting-source-mode:'+ownerKey)==='online')sourceMode='online';}catch{}
 function updateSourceLevels(live){const node=body.querySelector('.meeting-source-levels');if(!node)return;for(const source of ['microphone','remote']){const level=live?.sourceLevels?.[source],meter=node.querySelector('[data-source="'+source+'"]'),caption=node.querySelector('[data-source-caption="'+source+'"]');if(meter){meter.hidden=level==null;meter.value=Math.min(1,Math.max(0,(Number(level)||0)*4));}if(caption)caption.textContent=level==null?'Level unavailable':level<.0006?'Silent':'Audio detected';}const warning=node.querySelector('.meeting-source-warning');if(warning)warning.textContent=live?.state==='paused'?'Paused — source sharing stays connected.':live?.remoteSilent?'No shared audio detected. Check meeting playback and browser audio sharing.':'';}
 async function onImportedChunk(rec){const key=chunkId(rec.recordingId,rec.index);if(!get(CHUNKS,key))await save(CHUNKS,key,rec);seenChunks.add(key);}
 async function onChunk(rec){const id=chunkId(rec.recordingId,rec.index);if(get(CHUNKS,id)||seenChunks.has(id))return;seenChunks.add(id);try{await save(CHUNKS,id,rec);}catch(error){seenChunks.delete(id);if(!disposed){try{await refreshRecovery();if(get(CHUNKS,id)?.sha256===rec.sha256){seenChunks.add(id);return;}}catch{}report(error);}}}
 async function onState(id,state){if(disposed||signal?.aborted)return;liveStatus=state;updateSourceLevels(state);const old=get(RECORDINGS,id);if(!old)return;
  if(state.state&&state.state!==old.state&&['starting','recording','paused','stopped','interrupted'].includes(state.state)){
   if(!activeState(old.state)||get(DELETED,id))return;
   const patch={...old,state:state.state,elapsedMs:Math.max(old.elapsedMs||0,Number(state.elapsedMs)||0),reason:normalizeText(state.reason,160)};
   try{await save(RECORDINGS,id,patch);if(!activeState(state.state)){await flushMarkers();if(state.state==='stopped'&&ctx.section.type==='meeting'){recordMeetingCompletion(ownerKey,id);}if(patch.syncAudio)void syncAudio(id);resumeMeetingProcessingAfterCapture();if(state.state==='stopped')scheduleAutomatic();}
   }catch(error){report(error);}if(!disposed)render();
  }else{const timerEl=body.querySelector('.meeting-timer');if(timerEl)timerEl.textContent=fmt(state.elapsedMs||old.elapsedMs);}
 }
 async function flushMarkers(){clearTimeout(inkTimer);inkTimer=null;if(!markers.length)return;const batch=markers.splice(0,20),first=batch[0],id=uid(),packet={recordingId:first.recordingId,startMs:first.atMs,markers:batch};try{await save(INK,id,packet);}catch(e){if((disposed||ctx.isUpdateRequired?.())&&captureJournal)await captureJournal.putInk(id,packet).catch(()=>{});else{markers.unshift(...batch);if(!disposed)report(e);}}if(markers.length&&!disposed)inkTimer=setTimeout(flushMarkers,500);}
 const unsubscribeInk=ctx.subscribeInk?.(event=>{if(disposed||event.docId!==ctx.doc.id||event.sectionId!==ctx.section.id||!current()||current().state!=='recording')return;const active=activeCapture();const t=active?.docId===ctx.doc.id&&active.id===selected?active.capture.status():liveStatus;
  const atMs=Math.max(0,Math.min(MAX_RECORD_MS,Number(t?.elapsedMs??(Date.now()-current().startedAt))||0));markers.push({recordingId:selected,pageId:validId(event.pageId),strokeId:validId(event.strokeId),atMs:Math.round(atMs)});if(markers.length>=20)void flushMarkers();else if(!inkTimer)inkTimer=setTimeout(flushMarkers,900);
 });
 let syncJobs=new Map(),captureJournal=null;
 function attachCaptureCallbacks(active,id,journal){
  const chunks=async rec=>{if(!journal)return onChunk(rec);await journal.putChunk(rec);if(!disposed&&!signal?.aborted){await ctx.refresh?.();records=structuredClone(ctx.records||records);}};
  const state=next=>{void trackCaptureJournalWrite((async()=>{if(!journal){await onState(id,next);return;}const old=get(RECORDINGS,id);await journal.putState(next);if(!activeState(next.state)){resumeMeetingProcessingAfterCapture();if(!disposed&&!signal?.aborted)await flushMarkers();}
   if(disposed||signal?.aborted)return;liveStatus=next;updateSourceLevels(next);await ctx.refresh?.();records=structuredClone(ctx.records||records);
   if(old&&activeState(old.state)&&!activeState(next.state)){if(next.state==='stopped'&&ctx.section.type==='meeting')recordMeetingCompletion(ownerKey,id);if(old.syncAudio&&!ctx.isUpdateRequired?.())void syncAudio(id);scheduleAutomatic();render();}else if(old?.state!==next.state){render();}else{const node=body.querySelector('.meeting-timer');if(node)node.textContent=fmt(next.elapsedMs||0);}
  })()).catch(report);};if(active){active.capture.onChunk=chunks;active.capture.onState=state;}return {onChunk:chunks,onState:state};}

 async function syncAudio(id){
  if(ctx.embedded===true)return;
  if(syncJobs.has(id))return syncJobs.get(id);
  const task=(async()=>{try{await trackStorage(async()=>{await assert();const session=get(RECORDINGS,id);if(!session?.syncAudio||session.audioOmitted||get(DELETED,id))return;const {audio,cloud}=await audioCloud(id);const audioScope=audio.scope;if(await storage.deleted(audioScope,id))return;
    if(await cloud.checkDeleted(id)){await purgeNative(audioScope,id);if(!get(DELETED,id)&&ctx.canWrite())await save(DELETED,id,{recordingId:id,deletedAt:Date.now(),permanent:true});return;}
    const chunks=await storage.list(audioScope,id);if(!chunks.length){if(!disposed)status.textContent='No local audio chunks available to sync.';return;}for(const chunk of chunks){if(disposed||signal?.aborted)return;await assert();await audioContext(id);const bytes=await storage.read(audioScope,id,chunk.index);if(bytes&&!await cloud.upload(id,chunk,bytes)){await purgeNative(audioScope,id);if(!get(DELETED,id))await save(DELETED,id,{recordingId:id,deletedAt:Date.now(),permanent:true});if(!disposed)status.textContent='Audio was removed from another device.';return;}}
    if(!disposed)status.textContent='Audio saved in your selected private cloud.';
  });}catch(e){if(!disposed)status.textContent='Audio remains on this device. '+String(e.message||e).slice(0,140);}finally{syncJobs.delete(id);}})();
  syncJobs.set(id,task);return task;
 }
 async function start(mode,syncRequested,preparedOnline){
  await assert(true);resetPlayback();if(ctx.isUpdateRequired?.())throw Error('Update required before recording');if(mode==='online'&&!preparedOnline)throw Error('Select an online audio source');if(!capture.available)throw Error('Recording unavailable on this device');
  aiStatus=await getMeetingAIStatus({signal});await assert(true);if(!aiStatus.ready||!selector.preferred)throw Error(aiStatus.reason||'Download and verify Meeting AI before recording.');auto={enabled:true,pack:selector.preferred,language:'auto',includeNotes:true};
  if(sessionList().some(s=>activeState(s.state)))throw Error('Finish the existing recording before starting another');if(processingOwner)throw Error('Pause local post-recording processing before starting another recording');await pauseMeetingProcessingForCapture();
  const id=uid();selected=id;let recordingAudio={...authority,scope,cloud:ctx.cloud},meta;
  try{
   await assert(true);
   if(syncRequested&&authority.binding?.provider==='native')recordingAudio=await nativeWorkspace({create:true,write:true});await assert(true);
   const sources=mode==='online'?(preparedOnline?.native&&preparedOnline.microphoneEnabled===false?['remote']:['microphone','remote']):['microphone'];
   meta={recordingId:id,deviceKey:installation,state:'starting',startedAt:Date.now(),elapsedMs:0,syncAudio:!!syncRequested&&!!recordingAudio.binding,engine:capture.native?'native-aac':'browser-mediarecorder',bitrate:48000,consent:true,mode,sources,...(recordingAudio.workspaceId?{audioWorkspaceId:recordingAudio.workspaceId}:{}),processing:{state:'queued',pack:auto.pack,language:'auto',includeNotes:true,origin:installation}};
   await save(RECORDINGS,id,meta);captureJournal=await ctx.createCaptureJournal?.(id);const callbacks=attachCaptureCallbacks(null,id,captureJournal);await beginCapture({scope:recordingAudio.scope,id,docId:ctx.doc.id,sectionId:ctx.section.id,journal:captureJournal,consent:true,mode,preparedOnline,authorize:captureJournal?captureJournal.authorize:()=>audioContext(id,true),store:storage,...callbacks});
  }catch(e){resumeMeetingProcessingAfterCapture();if(meta&&get(RECORDINGS,id))try{await save(RECORDINGS,id,{...meta,state:'interrupted',reason:normalizeText(e.message,160)});}catch{}throw e;}
 }
 async function importAudio(file){aiStatus=await getMeetingAIStatus({signal});if(!aiStatus.ready||!selector.preferred)throw Error(aiStatus.reason||'Download Meeting AI first.');auto={enabled:true,pack:selector.preferred,language:'auto',includeNotes:true};if(ctx.isUpdateRequired?.())throw Error('Update required before importing');await assert(true);if(sessionList().some(s=>activeState(s.state)))throw Error('Stop the active recording before importing');
  const controller=new AbortController(),abort=()=>controller.abort(),cancelButton=button('Cancel import',abort);signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();heading.append(cancelButton);
  let decoded,id,meta;
  try{decoded=file?await decodeMeetingImport(file,{signal:controller.signal,authorize:()=>assert(true)}):await selectNativeMeetingImport({scope,signal:controller.signal,authorize:()=>assert(true)});await assert(true);if(controller.signal.aborted)throw new DOMException('Import cancelled','AbortError');
   id=uid();selected=id;playbackSource=null;meta={recordingId:id,deviceKey:installation,state:'starting',startedAt:Date.now(),elapsedMs:Math.round(decoded.duration*1000),mode:'imported',sources:['imported-recording'],syncAudio:false,engine:'local-file-import',consent:true,...(localSpeechAllowed&&auto.enabled?{processing:{state:'queued',pack:auto.pack,language:auto.language,includeNotes:auto.includeNotes===true,origin:installation}}:{})};
   await save(RECORDINGS,id,meta);await storeMeetingImport(decoded,{id,scope,store:storage,signal:controller.signal,authorize:()=>assert(true),onChunk,onProgress:p=>status.textContent='Importing local audio '+Math.round(p*100)+'%'});await save(RECORDINGS,id,{...meta,state:'stopped'});if(ctx.section.type==='meeting')recordMeetingCompletion(ownerKey,id);if(ctx.createProcessingJournal)await enqueueMeetingProcessing(await ctx.createProcessingJournal(id));else scheduleAutomatic();status.textContent='Imported private recording. Original stays unchanged.';
  }catch(e){if(id&&meta&&!disposed&&!signal?.aborted)await save(RECORDINGS,id,{...meta,state:'interrupted',reason:'Partial import; completed audio retained. '+normalizeText(e.message,120)});throw e;}finally{await decoded?.close?.();signal?.removeEventListener('abort',abort);cancelButton.remove();}
 }
 async function importNativeAudio(){
  if(!nativeImport.available||!captureAllowed)throw Error('Native local recording import unavailable');
  const authorize=async()=>{if(ctx.isUpdateRequired?.())throw Error('Update required before importing');await assert(true);};
  aiStatus=await getMeetingAIStatus({signal});if(!aiStatus.ready||!selector.preferred)throw Error(aiStatus.reason||'Download Meeting AI first.');auto={enabled:true,pack:selector.preferred,language:'auto',includeNotes:true};
  await authorize();if(sessionList().some(s=>activeState(s.state))||processingOwner)throw Error('Finish the active recording or local processing before importing');
  const id=uid(),chosen=await chooseNativeMeetingImport({scope,id,signal,authorize});if(!chosen.selected)return;
  const meta={recordingId:id,deviceKey:installation,state:'starting',startedAt:Date.now(),elapsedMs:0,mode:'imported',sources:['imported-recording'],syncAudio:false,engine:'native-file-import',consent:true,...(localSpeechAllowed&&auto.enabled?{processing:{state:'queued',pack:auto.pack,language:auto.language,includeNotes:auto.includeNotes===true,origin:installation}}:{})};
  const stop=button('Cancel import',()=>{stop.disabled=true;status.textContent='Stopping import; committed audio will be retained.';void chosen.stop().catch(report);});
  let journalStarted=false;
  try{
   await authorize();await save(RECORDINGS,id,meta);selected=id;playbackSource=null;heading.append(stop);status.textContent='Opening selected local recording…';
   journalStarted=true;const result=await chosen.run({store:storage,onChunk:onImportedChunk,onProgress:p=>{if(!disposed)status.textContent=p.durationMs?'Importing local audio '+Math.round(p.fraction*100)+'%':'Opening selected local recording…';}});
   await authorize();await save(RECORDINGS,id,{...meta,state:result.state,elapsedMs:Number(result.elapsedMs)||0,reason:normalizeText(result.reason,160)});
   if(result.state==='stopped'){if(ctx.section.type==='meeting')recordMeetingCompletion(ownerKey,id);if(ctx.createProcessingJournal)await enqueueMeetingProcessing(await ctx.createProcessingJournal(id));else scheduleAutomatic();status.textContent='Imported private recording. Original stays unchanged.';}
   else status.textContent=normalizeText(result.reason,160)||'Partial import; completed audio retained.';
  }catch(e){
   // Do not close the notebook journal early: recovery can still retrieve
   // native chunks committed just before cancellation. Scope changes never
   // authorize new metadata or transfers from another account.
   chosen.cancel();if(journalStarted&&!disposed&&!signal?.aborted)status.textContent='Import interrupted; committed audio can be recovered. '+normalizeText(e.message,100);throw e;
  }finally{stop.remove();chosen.cancel();}
 }
 let recovering=false;
 async function refreshRecovery(){await assert();if(!ctx.refresh)return;const previous=JSON.stringify(records[RECORDINGS]||{});await ctx.refresh();await assert();records=structuredClone(ctx.records||records);if(previous!==JSON.stringify(records[RECORDINGS]||{})){if(!activeState(current()?.state)){liveStatus=null;if(status.textContent==='Finalizing recording…')status.textContent=current()?.state==='stopped'?'Recording saved.':'';}render();}}
 async function recover(){
  if(disposed||busy||recovering||!captureAllowed||!sessionList().some(s=>activeState(s.state)))return;recovering=true;
  try{
   // The current page may have been opened from a stale document snapshot
   // while detached recording/processing committed its final metadata.
   await refreshRecovery();if(disposed||busy)return;
   const list=sessionList().filter(s=>activeState(s.state));
   for(const meta of list){
    if(disposed||busy||get(DELETED,meta.id)||meta.deviceKey!==installation||!activeState(get(RECORDINGS,meta.id)?.state))continue;
    let audio;try{audio=await audioContext(meta.id);}catch(e){report(e);continue;}const audioScope=audio.scope;const active=activeCapture();
    if(active?.scope===audioScope&&active.id===meta.id&&!active.invalidated){
     captureJournal=active.journal;const known=active.capture.status();if(selected===meta.id)liveStatus=known;
     if(!active.capture.closed){attachCaptureCallbacks(active,meta.id,captureJournal);for(const rec of await storage.list(audioScope,meta.id)){if(captureJournal)await captureJournal.putChunk(rec);else await onChunk(rec);}await refreshRecovery();const node=body.querySelector('.meeting-timer');if(selected===meta.id&&node&&activeState(get(RECORDINGS,meta.id)?.state))node.textContent=fmt(known.elapsedMs);continue;}
     // A closed in-memory capture is not a vanished recorder. Its exact
     // terminal journal callback may still be committing. Never infer an
     // interruption while that authoritative write is in flight.
     if(captureJournalBusy()){status.textContent='Finalizing recording…';render();continue;}
     if(['stopped','interrupted'].includes(known.state)){
      try{await refreshRecovery();if(activeState(get(RECORDINGS,meta.id)?.state)){if(captureJournal)await trackCaptureJournalWrite(captureJournal.putState(known));else await onState(meta.id,known);}await refreshRecovery();if(!activeState(get(RECORDINGS,meta.id)?.state)&&status.textContent==='Finalizing recording…')status.textContent='Recording saved.';}
      catch(e){await refreshRecovery();if(activeState(get(RECORDINGS,meta.id)?.state))report(e);}
      continue;
     }
    }
    try{
     const recovered=await recoverNativeChunks(audioScope,meta.id,storage,{signal,onChunk:meta.engine==='native-file-import'?onImportedChunk:onChunk});
     await refreshRecovery();if(!activeState(get(RECORDINGS,meta.id)?.state))continue;
     if(recovered&&recovered.state!=='missing'){await onState(meta.id,recovered);continue;}
     // A genuinely missing recorder after reload/suspension has no
     // authoritative in-memory Stop result. Preserve only finalized clips.
     const stored=await storage.list(audioScope,meta.id);for(const rec of stored)await onChunk(rec);
     await refreshRecovery();if(!activeState(get(RECORDINGS,meta.id)?.state))continue;
     await onState(meta.id,{state:'interrupted',elapsedMs:Math.max(meta.elapsedMs||0,...stored.map(c=>c.startMs+c.durationMs)),reason:meta.engine==='native-file-import'?'Local import did not finish. Completed chunks are retained.':'Browser recording ended or reloaded. Completed chunks are retained; any unfinished audio is a gap.'});
    }catch(e){await refreshRecovery();if(activeState(get(RECORDINGS,meta.id)?.state))report(e);}
   }
  }catch(e){report(e);}finally{recovering=false;}
 }
 async function control(action){
  const active=activeCapture();const id=selected;if(!id)return;await assert(action==='resume');if(!captureAllowed||get(RECORDINGS,id)?.deviceKey!==installation)throw Error('Control this recording on the device that started it');
  const audio=await audioContext(id,action==='resume'),audioScope=audio.scope;if(active?.scope===audioScope&&active.id===id&&!active.capture.closed){if(action==='resume'&&ctx.isUpdateRequired?.())throw Error('Update required before resuming. Stop to save the recording.');await active.capture[action]();return;}
  await nativeCommand(audioScope,id,action);for(let i=0;i<10;i++){const n=await recoverNativeChunks(audioScope,id,storage,{signal,onChunk});if(n)await onState(id,n);if(!n||!activeState(n.state)||action!=='stop')break;await new Promise(r=>setTimeout(r,200));}
 }
 function resetPlayback(){playEpoch++;playing=false;const node=body.querySelector('audio');if(node){node.pause();node.removeAttribute('src');node.load();}if(playURL){URL.revokeObjectURL(playURL);playURL=null;}}
 async function getBytes(id,record){
  const {audio,cloud}=await audioCloud(id);const audioScope=audio.scope;
  if(get(DELETED,id)||await storage.deleted(audioScope,id))throw Error('Recording audio was removed');
  let bytes=await storage.read(audioScope,id,record.index);await audioContext(id);
  if(!bytes&&audio.binding&&get(RECORDINGS,id)?.syncAudio){bytes=await cloud.read(id,record);await audioContext(id);if(bytes)await storage.put(audioScope,id,record,bytes);}
  await audioContext(id);if(!bytes)throw Error('Audio chunk is not available on this device. Sync the original recording first.');return bytes;
 }
 async function playAt(ms,continuePlayback=false){
  if(!selected)return;const id=selected;await assert();const chunks=sortedRecords(records,CHUNKS,id).filter(c=>!playbackSource||(c.source||'microphone')===playbackSource);const rec=chunks.find(c=>ms>=c.startMs&&ms<c.startMs+c.durationMs);
  if(!rec){status.textContent='No audio was captured at '+fmt(ms)+' (recording gap or audio removed).';return;}
  const node=body.querySelector('audio');if(!node)return;node.closest('details').open=true;resetPlayback();const epoch=playEpoch;const bytes=await getBytes(id,rec);if(disposed||selected!==id||playEpoch!==epoch)return;
  playURL=URL.createObjectURL(new Blob([bytes],{type:rec.mime}));node.src=playURL;playing=true;node.addEventListener('loadedmetadata',()=>{if(!disposed&&playing&&playEpoch===epoch){node.currentTime=Math.min(node.duration||Infinity,Math.max(0,(ms-rec.startMs)/1000));void node.play().catch(()=>{status.textContent='Tap Play to hear the recording.';});}},{once:true});
  node.onended=()=>{const next=chunks.find(c=>c.index>rec.index);if(next&&playing&&playEpoch===epoch&&continuePlayback){if(next.startMs>rec.startMs+rec.durationMs+150)status.textContent='Skipped a recording gap before '+fmt(next.startMs);void playAt(next.startMs,true).catch(report);}else{playing=false;}};
 }
 async function eraseAudio(id){
  if(ctx.embedded===true||(authority.binding&&get(RECORDINGS,id)?.syncAudio&&!canDeleteRemote(get(RECORDINGS,id))))throw Error('Delete synced recording audio from Notebooks.');const {audio,cloud}=await audioCloud(id,true),audioScope=audio.scope;
  await assert(true);if(activeState(get(RECORDINGS,id)?.state))throw Error('Stop recording before deleting audio');resetPlayback();
  // Durable metadata tombstone first prevents playback on peers after their next sync.
  if(!get(DELETED,id))await save(DELETED,id,{recordingId:id,deletedAt:Date.now(),permanent:true});
  await storage.purge(audioScope,id);await purgeNative(audioScope,id);
  try{if(audio.binding&&get(RECORDINGS,id)?.syncAudio){await trackStorage(()=>cloud.eraseRemote(id));status.textContent='Audio removed from this device and private cloud. Written notes, transcript and summary retained.';}else status.textContent='Audio removed from this device. Written notes, transcript and summary retained.';}
  catch(e){status.textContent='Audio removed locally; private cloud deletion pending. Retry after reconnecting. '+String(e.message||e).slice(0,100);}
 }
 async function transcribeOne(id,pack){
  await assert(true);if(transcribing)return;if(activeCapture()&&!activeCapture().capture.closed||sessionList().some(s=>activeState(s.state)))throw Error('Finish recording before running local speech inference');if(processingOwner&&processingOwner!==scope)throw Error('Another local processing job is active');const x=selector.create(pack,{signal});const manualOwner=!processingOwner;if(manualOwner)processingOwner=scope;transcribing=true;speech=x;let generated=0,segmentCount=sortedRecords(records,TRANSCRIPT,id).length;
  try{const verified=await x.status(pack);if(verified.installed!==true||verified.verified!==true)throw Error('Install the verified selected local speech model first');await x.resetSpeakers();const chunks=sortedRecords(records,CHUNKS,id);for(let clip=0;clip<chunks.length;clip++){const rec=chunks[clip];await assert(true);if(get(DELETED,id))throw Error('Recording audio was removed');
    // Existing user corrections must never be overwritten by a retry.
    const key=chunkId(id,rec.index);if(get(TRANSCRIPT_STATE,key)?.complete)continue;
    const bytes=await getBytes(id,rec);status.textContent='Transcribing clip '+(clip+1)+' of '+chunks.length+' locally…';let result=await x.transcribe(pack,bytes,'auto');const segs=result.segments||[];
    if(segs.length>80)throw Error('Local speech output exceeds the safe segment limit; existing transcript retained');
    for(let k=0;k<segs.length;k++){const v=segs[k],segId=validId(key+'-'+k);if(get(TRANSCRIPT,segId))continue;if(segmentCount>=MAX_SEGMENTS)throw Error('Transcript limit reached; split long recordings into another section.');const startMs=rec.startMs+Math.max(0,Math.round(v.start*1000)),endMs=rec.startMs+Math.max(0,Math.round(v.end*1000));
     const candidate=transcriptSegment({recordingId:id,chunkIndex:rec.index,source:rec.source,startMs,endMs:Math.min(rec.startMs+rec.durationMs,Math.max(startMs,endMs)),speaker:v.speaker,speakerSuggested:v.speakerSuggested,text:v.text,overlapUncertain:v.overlapUncertain,languageUncertain:v.languageUncertain,languageCode:v.languageCode,languageConfidence:v.languageConfidence,engine:result.engine});if(matchingDigitalEcho(sortedRecords(records,TRANSCRIPT,id),candidate))continue;await save(TRANSCRIPT,segId,candidate);generated++;segmentCount++;}
    await save(TRANSCRIPT_STATE,key,{recordingId:id,chunkIndex:rec.index,complete:true,silence:!!result.silence,pack,backend:result.backend||'wasm',gpuNote:normalizeText(result.gpuNote,100)});
  }status.textContent='Local transcription finished ('+generated+' new segments). Please review.';}
  finally{transcribing=false;x.stop();if(speech===x)speech=null;if(manualOwner&&processingOwner===scope)processingOwner=null;}
 }
 async function transcribe(id,pack){
  if(ctx.createProcessingJournal){const session=get(RECORDINGS,id);if(!aiStatus.ready||!session||!['stopped','interrupted'].includes(session.state)||!sortedRecords(records,CHUNKS,id).length||get(DELETED,id))throw Error('Verified finalized audio is unavailable or recording is still active');if(isMeetingProcessing(scope,id))return;await save(RECORDINGS,id,{...session,processing:{state:'queued',pack,language:'auto',includeNotes:true,origin:installation,...(session.state==='interrupted'?{partialAccepted:true}:{})}});await enqueueMeetingProcessing(await ctx.createProcessingJournal(id));return;}
  if(!aiStatus.ready)throw Error(aiStatus.reason||'Both Meeting AI models must be verified.');try{return await transcribeOne(id,pack);}
  catch(error){
   if(disposed||signal?.aborted||autoPause||get(DELETED,id))throw error;
   // Only the same selected model on another installed backend is a fallback;
   // never download or substitute another model in response to failure.
   for(const fallback of selector.fallbacks(pack)){const x=selector.create(fallback,{signal});let installed=false;try{const verified=await x.status(fallback);installed=verified.installed===true&&verified.verified===true;}finally{x.stop();}
    if(installed){await assert(true);status.textContent='Preferred local backend unavailable. Continuing with the same installed model on another supported backend.';return transcribeOne(id,fallback);}
   }
   throw error;
  }
 }
 // User opt-in belongs to the current account; model installation is an explicit button.
 async function setupMeetingAI(){
  await assert(true);status.textContent='Preparing both required local models…';
  aiStatus=await installMeetingAI({signal,onProgress:p=>{if(!disposed)status.textContent=p.stage+' · '+Math.floor(100*p.loaded/Math.max(1,p.total))+'%';}});
  await assert(true);if(!aiStatus.ready)throw Error('Both Meeting AI models need verification.');
  auto={enabled:true,pack:selector.preferred,language:'auto',includeNotes:true};status.textContent='Both meeting AI models are verified. Recording and automatic local processing are available.';
 }
 async function createSummary(id,{includeNotes=true}={}){
  await assert(true);if(window.notebooksMeetingProcessing?.active?.())throw Error('Finish the current local processing job before creating another summary.');if(!aiStatus.ready)throw Error(aiStatus.reason||'Meeting AI models are not ready.');
  if(activeCapture()&&!activeCapture().capture.closed||sessionList().some(s=>activeState(s.state)))throw Error('Finish recording before running local summary processing');
  let notes={items:[],omittedUncertain:0,omittedUnprocessed:0};
  if(includeNotes&&ctx.getSummaryNoteEvidence){status.textContent='Reading your authorized section notes locally…';notes=await ctx.getSummaryNoteEvidence({recordingId:id});await assert(true);}
  const segments=sortedRecords(records,TRANSCRIPT,id),value=await buildAuthorizedMeetingSummary({segments,notes,signal,check:async()=>{try{await assert(true);return true;}catch{return false;}},progress:p=>{if(!disposed)status.textContent='Qwen3.5 2B summary · evidence batch '+p.completed+'/'+p.total;}});
  if(value.qwenFallback)status.textContent='Qwen3.5 2B could not complete; using a clearly labeled local extractive summary.';
  await save(SUMMARY,id,{...value,recordingId:id,...(get(RECORDINGS,id)?.state==='interrupted'?{partialAudio:true}:{})});
 }
 async function updateProcessing(id,state,reason=''){
  const session=get(RECORDINGS,id);if(!session?.processing)return;
  await save(RECORDINGS,id,{...session,processing:{...session.processing,state,reason:normalizeText(reason,220)}});
 }
 function scheduleAutomatic(){
  if(ctx.isUpdateRequired?.()||disposed||autoTimer||!localSpeechAllowed||!auto.enabled||!aiStatus.ready||!selector.available)return;
  autoTimer=setTimeout(()=>{autoTimer=null;if(ctx.createProcessingJournal){void (async()=>{for(const session of sessionList().filter(s=>finalizedMeetingEligible(s)&&s.processing?.origin===installation&&['queued','running'].includes(s.processing.state)&&!get(DELETED,s.id)&&!isMeetingProcessing(scope,s.id))){try{await assert(true);const journal=await ctx.createProcessingJournal(session.id);await enqueueMeetingProcessing(journal);}catch(e){report(e);}}})()}else void runAutomatic();},600);
 }
 async function runAutomatic(){
  if(ctx.isUpdateRequired?.()||disposed||busy||processingOwner||document.visibilityState==='hidden'||!auto.enabled||!aiStatus.ready||!ctx.canWrite())return;
  if(activeCapture()&&!activeCapture().capture.closed||sessionList().some(s=>activeState(s.state)))return;
  const session=sessionList().find(s=>finalizedMeetingEligible(s)&&s.processing?.origin===installation&&['queued','running'].includes(s.processing.state)&&!get(DELETED,s.id)&&!s.audioOmitted);
  if(!session)return;
  const id=session.id,job=session.processing;processingOwner=scope;autoId=id;autoPause=false;busy=true;render();
  try{
   await assert(true);await updateProcessing(id,'running');
   // Recognition checks installation; it never downloads implicitly. Each completed clip has a durable checkpoint.
   if(!sortedRecords(records,CHUNKS,id).length)throw Error('No completed audio clips are available');
   await transcribe(id,job.pack);await assert(true);
   if(autoPause)throw Error('Processing paused');
   const segments=sortedRecords(records,TRANSCRIPT,id);
   // Never replace an edited or previously generated summary automatically.
   if(!get(SUMMARY,id))await createSummary(id,{includeNotes:job.includeNotes});
   await updateProcessing(id,'complete');status.textContent=get(SUMMARY,id)?.qwenFallback?'Automatic transcription finished; summary uses local extractive fallback because Qwen3.5 2B did not complete.':'Automatic local transcription and summary finished.';
  }catch(e){
   if(!disposed&&!signal?.aborted){try{await updateProcessing(id,autoPause?'paused':'failed',autoPause?'Paused; completed clips retained':String(e.message||e));}catch(err){report(err);}report(e);}
  }finally{if(processingOwner===scope)processingOwner=null;autoId=null;busy=false;if(!disposed){render();scheduleAutomatic();}}
 }
 function renderAutomation(editable){
  if(!localSpeechAllowed)return null;
  const pane=detail('Meeting AI',false);
  pane.append(el('p',aiStatus.ready?'Required local meeting AI models are verified. Transcription and Qwen3.5 2B summary run automatically after Stop.':aiStatus.reason||'Both required local models must be installed and verified.','muted'));
  if(aiStatus.speakerAssignment?.reason)pane.append(el('p',aiStatus.speakerAssignment.reason,'muted'));
  if(!aiStatus.ready&&aiStatus.available&&aiStatus.downloadRequired)pane.append(button('Download Meeting AI',()=>act(setupMeetingAI),{disabled:!editable||busy,primary:true}));
  if(aiStatus.requiredBytes)pane.append(el('p',Math.round(aiStatus.requiredBytes/1024/1024)+' MiB local model storage'+(aiStatus.runtimeBytes?' (plus up to '+Math.ceil(aiStatus.runtimeBytes/1024**2)+' MiB browser runtime if not cached)':'')+'. No audio or transcript is sent to a model service.','muted'));
  return pane;
 }
 function renderRecordings(){
  const d=detail('Recording',true);const cap=el('p',capture.background,'muted');d.append(cap);
  const list=sessionList();if(list.length){const label=el('label','Sessions '),select=el('select');select.setAttribute('aria-label','Recording session');for(const item of list){const o=el('option',new Date(item.startedAt).toLocaleString()+' · '+item.state);o.value=item.id;o.selected=item.id===selected;select.append(o);}select.addEventListener('change',()=>{resetPlayback();selectedSpeakerSegments.clear();speakerSelectionExpected.clear();selected=select.value;playbackSource=null;liveStatus=null;render();});label.append(select);d.append(label);}
  const session=current();const editable=ctx.canWrite();const activeRunning=session&&activeState(session.state),currentCapture=activeCapture(),finalizing=activeRunning&&currentCapture?.id===selected&&currentCapture.docId===ctx.doc.id&&currentCapture.capture.closed&&!currentCapture.invalidated;const automation=renderAutomation(editable);if(automation)d.append(automation);
  if(captureAllowed&&aiStatus.ready&&!sessionList().some(s=>activeState(s.state))){
   const source=el('select');source.setAttribute('aria-label','Recording source');for(const [mode,label] of [['in-person','In person · microphone'],['online','Online · shared audio + microphone']]){const opt=el('option',label);opt.value=mode;opt.disabled=mode==='online'&&!online.supported;opt.selected=sourceMode===mode;source.append(opt);}source.onchange=()=>{sourceMode=source.value;try{localStorage.setItem('som-meeting-source-mode:'+ownerKey,sourceMode);}catch{}};d.append(labeled('Recording source',source),el('p',online.reason||'Select the meeting audio source.','muted'),el('p','Only record when you have permission.','muted'));
   const mic=el('input');mic.type='checkbox';mic.checked=true;if(online.microphoneOptional&&sourceMode==='online')d.append(labeled('Include microphone audio',mic));source.onchange=()=>{sourceMode=source.value;try{localStorage.setItem('som-meeting-source-mode:'+ownerKey,sourceMode);}catch{}render();};const sync=el('input');sync.type='checkbox';sync.disabled=!authority.binding||!['google','microsoft'].includes(authority.binding.provider)&&!(authority.binding.provider==='native'&&ctx.getNativeAudioContext);d.append(labeled('Also sync audio to my selected private storage after recording (not to an AI service).',sync));
   const startButton=button('Record',()=>act(async()=>{let preparedOnline;try{if(sourceMode==='online')preparedOnline=await selectOnlineRecording({signal,microphone:mic.checked});await start(sourceMode,sync.checked,preparedOnline);}catch(e){preparedOnline?.stop?.();throw e;}}),{disabled:!editable||!capture.available||busy,primary:true});startButton.setAttribute('aria-label','Start recording');const file=el('input');file.type='file';file.accept='audio/*,.m4a,.wav,.ogg,.webm,.mp3';file.hidden=true;file.onchange=()=>{const chosen=file.files?.[0];file.value='';if(chosen)void act(()=>importAudio(chosen));};d.append(file,button('Import permitted recording',()=>nativeImport.available?void act(importNativeAudio):appleAudioImport?void act(()=>importAudio(null)):file.click(),{disabled:!editable||busy}),startButton,el('p',nativeImport.available||appleAudioImport?'Import supported audio recordings locally up to 90 minutes.':'Import: PCM WAV up to 90 minutes; other supported audio formats up to 20 minutes / 32 MB.','muted'),el('p','48 kbps mono target. Recording is local first. Your browser or device can interrupt capture; gaps are shown rather than hidden.','muted'));
  }
  if(!session)return d;
  const line=el('p',null,'meeting-state');line.append(el('strong',finalizing?'Finalizing recording…':session.state==='recording'?'● Recording':session.state==='paused'?'Ⅱ Paused':session.state),el('span',fmt(liveStatus?.elapsedMs??session.elapsedMs),'meeting-timer'));d.append(line);
  if(activeRunning&&session.mode==='online'){const levels=el('div',null,'meeting-source-levels');for(const [source,label] of [['microphone','Microphone'],['remote','Shared audio']]){const row=el('p',label+' '),meter=el('meter'),caption=el('span','Level unavailable');meter.max=1;meter.min=0;meter.dataset.source=source;meter.hidden=true;caption.dataset.sourceCaption=source;row.append(meter,caption);levels.append(row);}levels.append(el('p','','meeting-source-warning'));d.append(levels);queueMicrotask(()=>updateSourceLevels(liveStatus));}
  if(session.reason)d.append(el('p',session.reason,'muted'));if(session.state==='interrupted')d.append(el('p','Interrupted recording. Only verified completed audio clips can be transcribed; missing intervals are not reconstructed.','muted'));
  if(session.processing){const job=session.processing;d.append(el('p','Automatic processing: '+job.state+(job.reason?' · '+job.reason:''),'muted'));
   if(autoId===selected)d.append(button('Pause automatic processing',()=>{autoPause=true;speech?.stop(Error('Processing paused'));}));
   if(localSpeechAllowed&&editable&&auto.enabled&&job.origin===installation&&['failed','paused'].includes(job.state)&&!get(DELETED,selected))d.append(button('Resume automatic processing',()=>act(async()=>{await updateProcessing(selected,'queued');scheduleAutomatic();}),{disabled:busy}));
  }
  if(activeRunning&&session.engine==='native-file-import'&&session.deviceKey===installation){d.append(button('Cancel import',()=>act(async()=>{await stopNativeMeetingImport(scope,selected);}),{disabled:busy}));}
  else if(finalizing)d.append(el('p','Saving the completed recording.','muted'));else if(activeRunning&&captureAllowed&&session.deviceKey===installation){const controls=el('div',null,'meeting-controls');if(session.state==='recording')controls.append(button('Pause',()=>act(()=>control('pause')),{disabled:busy||!editable}));if(session.state==='paused')controls.append(button('Resume',()=>act(()=>control('resume')),{disabled:busy||!editable}));controls.append(button('Stop recording',()=>act(()=>control('stop')),{disabled:busy,primary:true}));d.append(controls);}
  else if(activeRunning)d.append(el('p','This recording was started on another device. Stop or resume it there; completed audio can sync to this notebook.','muted'));
  const chunks=sortedRecords(records,CHUNKS,selected);const removed=!!get(DELETED,selected);
  if(session.audioOmitted){d.append(el('p','Audio was explicitly omitted from this restored archive. Transcript, summary and original timestamps are retained.','muted'));}
  else if(removed){d.append(el('p','Audio removed; transcript, summary and handwritten/typed notes are retained.','muted'));if(session.syncAudio&&ctx.embedded!==true&&canDeleteRemote(session))d.append(button('Retry private cloud audio deletion',()=>act(()=>eraseAudio(selected)),{disabled:!editable||busy}));}
  else if(chunks.length){
   const total=chunks.reduce((n,c)=>n+c.size,0);d.append(el('p',chunks.length+' captured clip'+(chunks.length===1?'':'s')+' · '+(total/1024/1024).toFixed(1)+' MB','muted'));
   const sources=[...new Set(chunks.map(c=>c.source||'microphone'))];if(!sources.includes(playbackSource))playbackSource=sources.includes('remote')?'remote':sources[0];if(sources.length>1){const pick=el('select');pick.setAttribute('aria-label','Playback audio source');for(const source of sources){const option=el('option',({remote:'Shared audio',microphone:'Microphone','eligible-app-playback':'Eligible app playback','imported-recording':'Imported recording'})[source]||source);option.value=source;option.selected=source===playbackSource;pick.append(option);}pick.onchange=()=>{resetPlayback();playbackSource=pick.value;};d.append(labeled('Playback source',pick));}
   const audio=el('audio');audio.controls=true;audio.preload='none';audio.setAttribute('aria-label','Recording playback');const seek=el('input');seek.type='range';seek.min='0';seek.max=String(Math.max(...chunks.map(c=>c.startMs+c.durationMs)));seek.step='1000';seek.value=String(chunks[0].startMs);seek.setAttribute('aria-label','Recording time');const seekText=el('span',fmt(seek.value));seek.oninput=()=>seekText.textContent=fmt(seek.value);const controls=el('div',null,'meeting-controls');controls.append(button('Play from time',()=>{void playAt(Number(seek.value),true).catch(report);}),seek,seekText);d.append(audio,controls);
   const gaps=timelineGap(chunks.filter(c=>(c.source||'microphone')===playbackSource),session.elapsedMs||0);if(gaps.length){const gapsEl=detail('Recording gaps: '+gaps.length,false);for(const g of gaps.slice(0,60))gapsEl.append(el('p',fmt(g.fromMs)+' – '+fmt(g.toMs)+' (no captured content)'));d.append(gapsEl);}
   if(session.syncAudio&&!activeRunning&&ctx.embedded!==true)d.append(button('Sync private audio',()=>{void syncAudio(selected);},{disabled:busy}));
   if(!activeRunning&&ctx.embedded!==true&&(!authority.binding||!session.syncAudio||canDeleteRemote(session))){const deleteBox=el('details',null,'meeting-delete');deleteBox.append(el('summary','Delete audio only'));const check=el('input');check.type='checkbox';deleteBox.append(labeled('Permanently remove this recording’s audio from this device and its synced private storage. Keep notes, transcript and summary.',check),button('Delete recording audio',()=>act(async()=>{if(!check.checked)throw Error('Confirm permanent audio deletion');await eraseAudio(selected);}),{disabled:busy||!editable}));d.append(deleteBox);}
  }
  if(chunks.length&&!removed){const markerGroups=sortedRecords(records,INK,selected).flatMap(x=>x.markers||[]).sort((a,b)=>a.atMs-b.atMs||a.pageId.localeCompare(b.pageId)||a.strokeId.localeCompare(b.strokeId));if(markerGroups.length){const m=detail('Ink playback markers',false),list=el('div'),caption=el('p','','muted'),controls=el('div',null,'meeting-controls'),size=50;let offset=0;const previous=button('Earlier markers',()=>{offset=Math.max(0,offset-size);draw();}),next=button('Later markers',()=>{offset=Math.min(markerGroups.length-1,offset+size);draw();});function draw(){list.replaceChildren();for(const item of markerGroups.slice(offset,offset+size))list.append(button(fmt(item.atMs)+' · Jump to ink page',async()=>{try{await assert();await ctx.jumpToPage?.(item.pageId);if(!disposed)await playAt(item.atMs);}catch(e){report(e);}}));caption.textContent='Markers '+(offset+1)+'–'+Math.min(offset+size,markerGroups.length)+' of '+markerGroups.length;previous.disabled=offset===0;next.disabled=offset+size>=markerGroups.length;}controls.append(previous,next);m.append(caption,list,controls);draw();d.append(m);}}
  return d;
 }
 function renderTranscript(){
  const d=detail('Transcript',false);if(!selected)return d;const id=selected,session=current();const editable=ctx.canWrite(),segments=sortedRecords(records,TRANSCRIPT,id);if(!localSpeechAllowed)d.append(el('p','Record or transcribe in Notebooks. You can read and edit an existing transcript here.','muted'));d.append(el('p','Your transcript is editable. Use speaker labels to organize the conversation.','muted'));
  if(localSpeechAllowed&&aiStatus.ready&&!session.audioOmitted&&!get(DELETED,id)&&!activeState(session.state)&&selector.available&&sortedRecords(records,CHUNKS,id).length){
   const pack=selector.preferred;
   const transcribeButton=button(session.state==='interrupted'?'Transcribe available audio':'Transcribe on this device',()=>act(()=>transcribe(id,pack)),{disabled:busy||!editable,primary:true});d.append(transcribeButton,el('p','Optional model download retrieves public weights only. Recognition detects language independently for speech utterances and retains original spoken script. Recognition runs offline using the downloaded model. WebGPU is attempted when a hardware adapter is available; unsupported models or devices fall back to CPU. Local inference may be slow on some devices. No audio or transcript is sent.','muted'));
  }
  const backends=[...new Set(sortedRecords(records,TRANSCRIPT_STATE,id).map(x=>x.backend).filter(Boolean))];if(backends.length)d.append(el('p','Local inference: '+backends.map(x=>x==='webgpu'?'WebGPU session (some operators may use CPU)':x==='native-cpu'?'Native local CPU':x==='native-metal-selected'?'Metal backend selected (CPU operators possible)':x==='native-mixed'?'Mixed native backends':x==='native-silence-check'?'Local silence check':x==='vulkan-requested-unverified'?'Vulkan requested (hardware use unverified)':x==='wasm'?'CPU WASM':normalizeText(x,40)).join(', '),'muted'));
  if(!segments.length)d.append(el('p','No transcript yet. You can type one manually.','muted'));
  let shown=100;
  const sourceCount=new Set(segments.map(s=>s.source||'microphone')).size;const list=el('div',null,'meeting-transcript-list');
  if(editable&&segments.length){const bulk=el('div',null,'meeting-controls meeting-speaker-bulk'),count=el('span',selectedSpeakerSegments.size+' selected'),target=speakerSelect(null,{label:'Assign selected segments to speaker'}),apply=button('Assign selected',()=>act(()=>assignSpeakers([...selectedSpeakerSegments],target.value)),{disabled:!selectedSpeakerSegments.size||busy}),all=button('Select all visible segments',()=>{for(const seg of segments.slice(0,shown)){selectedSpeakerSegments.add(seg.id);speakerSelectionExpected.set(seg.id,speakerIdentity(seg));}drawSegments();refreshCount();}),clear=button('Clear selection',()=>{selectedSpeakerSegments.clear();speakerSelectionExpected.clear();drawSegments();refreshCount();}),create=button('Create speaker from selected',()=>act(async()=>{const ids=[...selectedSpeakerSegments];if(!ids.length)return;const labels=ids.map(id=>legacySpeakerLabel(get(TRANSCRIPT,id))),legacy=labels[0]&&labels.every(x=>x===labels[0])?labels[0]:null;const speaker=await createSpeaker(legacy||nextSpeakerName(records));await assignSpeakers(ids,speaker);}),{disabled:!selectedSpeakerSegments.size||busy});const refreshCount=()=>{count.textContent=selectedSpeakerSegments.size+' selected';apply.disabled=create.disabled=!selectedSpeakerSegments.size||busy;const labels=[...selectedSpeakerSegments].map(id=>legacySpeakerLabel(get(TRANSCRIPT,id))),legacy=labels[0]&&labels.every(x=>x===labels[0])?labels[0]:null;create.textContent=legacy?'Use previous label '+legacy+' for selected':'Create speaker from selected';};refreshCount();bulk.append(count,target,apply,create,all,clear);d.append(bulk);list.updateSelection=refreshCount;}
  const drawSegments=()=>{list.replaceChildren();for(const seg of segments.slice(0,shown)){const row=el('div',null,'meeting-transcript-segment'),text=el('textarea'),speaker=speakerSelect(seg,{label:'Speaker assignment '+fmt(seg.startMs),editable});speaker.onchange=()=>act(()=>assignSpeakers([seg.id],speaker.value,new Map([[seg.id,speakerIdentity(seg)]])));text.value=transcriptDrafts.get(seg.id)?.text??seg.text;text.rows=2;text.maxLength=1400;text.setAttribute('aria-label','Transcript text '+fmt(seg.startMs));text.disabled=!editable;const draft=()=>transcriptDrafts.set(seg.id,{text:text.value});text.oninput=draft;
    if(editable){const chosen=el('input');chosen.type='checkbox';chosen.checked=selectedSpeakerSegments.has(seg.id);chosen.setAttribute('aria-label','Select transcript segment '+fmt(seg.startMs));chosen.onchange=()=>{if(chosen.checked){selectedSpeakerSegments.add(seg.id);speakerSelectionExpected.set(seg.id,speakerIdentity(seg));}else{selectedSpeakerSegments.delete(seg.id);speakerSelectionExpected.delete(seg.id);}list.updateSelection?.();};row.append(chosen);}
    if(sourceCount>1)row.append(el('small',seg.source==='remote'?'Remote audio':seg.source==='eligible-app-playback'?'App playback':seg.source==='imported-recording'?'Imported recording':'Microphone','muted'));row.append(button(fmt(seg.startMs),()=>{playbackSource=seg.source||'microphone';void playAt(seg.startMs).catch(report);},{disabled:!!get(DELETED,id)}),speaker,text,button('Save transcript edit',()=>act(async()=>{const before=seg;await refreshRecords();const latest=get(TRANSCRIPT,seg.id);if(!latest||latest.recordingId!==id||latest.text!==before?.text)throw Error('Transcript changed elsewhere. Review the latest text.');await scopedWrite(TRANSCRIPT,seg.id,transcriptSegment({...latest,languageUncertain:false,overlapUncertain:false,text:text.value}),latest);transcriptDrafts.delete(seg.id);}),{disabled:!editable||busy}));list.append(row);}
   if(shown<segments.length)list.append(button('Show more transcript',()=>{shown+=100;drawSegments();}));};
  drawSegments();d.append(list);
  if(editable){const manual=el('textarea');manual.rows=3;manual.maxLength=1400;manual.placeholder='Add additional transcript text';manual.value=manualDraft;manual.oninput=()=>manualDraft=manual.value;const time=el('input');time.type='number';time.min='0';time.step='1';time.placeholder='Seconds';time.value=manualSeconds;time.oninput=()=>manualSeconds=time.value;time.setAttribute('aria-label','Transcript time in seconds');d.append(manual,time,button('Add transcript segment',()=>act(async()=>{const startMs=Math.max(0,Math.round(Number(time.value||0)*1000));if(!manual.value.trim())throw Error('Enter transcript text');if(sortedRecords(records,TRANSCRIPT,id).length>=MAX_SEGMENTS)throw Error('Transcript limit reached; split long recordings into another section.');await save(TRANSCRIPT,uid(),transcriptSegment({recordingId:id,chunkIndex:0,startMs,endMs:startMs,speaker:'Unknown speaker',speakerSuggested:false,text:manual.value,engine:'manual'}));manualDraft='';manualSeconds='';}),{disabled:busy}));}
  return d;
 }
 function renderSummary(){
  const d=detail('Summary, decisions and actions',false);if(!selected)return d;const id=selected,segments=sortedRecords(records,TRANSCRIPT,id),existing=get(SUMMARY,id),editable=ctx.canWrite();
  d.append(el('p','The local summary extracts transcript passages and marks unknown owners or deadlines rather than guessing. Every item retains its time and source quote.','muted'));if(existing)d.append(el('p',existing.method==='qwen3.5-2b-source-selection'?'Qwen3.5 2B local source-grounded summary':existing.qwenFallback?'Local extractive fallback (Qwen3.5 2B did not complete)':'Local extractive summary','muted'));
  if(editable&&aiStatus.ready&&!isMeetingProcessing(scope,id)&&(segments.length||ctx.getSummaryNoteEvidence))d.append(button(existing?'Regenerate local summary':'Create local summary',()=>act(async()=>{if(existing&&!globalThis.confirm('Replace the generated summary?'))return;await createSummary(id,{includeNotes:true});}),{disabled:busy,primary:true}));
  if(existing&&(existing.partialAudio||sessionList().find(s=>s.id===id)?.state==='interrupted'))d.append(el('p','Partial recording: only available finalized audio and section notes were used; missing intervals were not reconstructed.','muted'));
  if(existing){for(const [name,field] of [['Key points','overview'],['Decisions','decisions'],['Action items','actions'],['Open questions','questions']]){const block=detail(name,field!=='overview');for(let i=0;i<(existing[field]||[]).length;i++){const item=existing[field][i],row=el('div',null,'meeting-summary-item');row.append(el('p',item.quote),button('Evidence '+fmt(item.startMs)+(speakerEvidenceLabel(item,records,id)?' · '+speakerEvidenceLabel(item,records,id):'')+(item.audioSource==='remote'?' · Remote audio':item.audioSource==='eligible-app-playback'?' · App playback':''),()=>{const transcript=body.querySelector('.meeting-transcript-list');if(transcript)transcript.closest('details').open=true;if(item.audioSource)playbackSource=item.audioSource;void playAt(item.startMs).catch(report);},{disabled:!!get(DELETED,id)}));if(field==='actions'){const owner=el('input'),deadline=el('input');const editKey=id+':'+i;owner.value=actionDrafts.get(editKey)?.owner??item.owner??'Unknown';deadline.value=actionDrafts.get(editKey)?.deadline??item.deadline??'Unknown';const draft=()=>actionDrafts.set(editKey,{owner:owner.value,deadline:deadline.value});owner.oninput=draft;deadline.oninput=draft;owner.setAttribute('aria-label','Action owner');deadline.setAttribute('aria-label','Action deadline');owner.disabled=deadline.disabled=!editable;row.append(owner,deadline,button('Save action details',()=>act(async()=>{const updated=structuredClone(existing);updated.actions[i].owner=normalizeText(owner.value,80)||'Unknown';updated.actions[i].deadline=normalizeText(deadline.value,80)||'Unknown';updated.actions[i].userEdited=true;await save(SUMMARY,id,updated);actionDrafts.delete(editKey);}),{disabled:busy||!editable}));}block.append(row);}if(!(existing[field]||[]).length)block.append(el('p','None explicitly identified.','muted'));d.append(block);}}
  if(existing?.noteCoverage){const cov=existing.noteCoverage;d.append(el('p','Section note evidence: '+cov.included+' included, '+cov.omittedUncertain+' uncertain OCR omitted, '+cov.omittedUnprocessed+' unprocessed. Written notes may disagree with the recording.','muted'));
    for(const [label,field] of [['Written notes: highlights','noteHighlights'],['Written notes: possible decisions','noteDecisions'],['Written notes: possible actions','noteActions'],['Written notes: open questions','noteQuestions']]){const group=detail(label,false);for(const item of existing[field]||[]){const row=el('div',null,'meeting-summary-item');row.append(el('p',item.quote),el('small',(item.source==='typed-note'?'Typed section note':item.reviewed?'Reviewed handwritten text':item.acceptedCleanup?'Previously accepted handwriting cleanup':'Handwritten section note (review OCR)')+(item.startMs!=null?' · '+fmt(item.startMs):' · No recording timestamp'),'muted'),button('Open source note page',()=>{void (async()=>{await assert();await ctx.jumpToPage?.(item.pageId);})().catch(report);}));
     if(field==='noteActions')row.append(el('small','Possible owner: '+(item.owner||'Unknown')+' · Possible deadline: '+(item.deadline||'Unknown'),'muted'));group.append(row);}
     if(!(existing[field]||[]).length)group.append(el('p','No explicit note items identified.','muted'));d.append(group);
    }
  }
  if(segments.length){const hand=detail('Optional personal AI (manual handoff)',false);hand.append(el('p','No linked ChatGPT or Claude capability is currently configured. You may explicitly copy just the transcript for your own AI. Review consent and that service’s privacy terms before sharing. Audio is never sent.','muted'));const check=el('input');check.type='checkbox';hand.append(labeled('I choose to copy this transcript for my own AI service.',check),button('Copy transcript-only prompt',()=>act(async()=>{await assert();if(!check.checked)throw Error('Confirm transcript-only handoff');const value=aiManualText(segments,records);if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(value);else throw Error('Clipboard unavailable; copy the visible prompt instead');status.textContent='Transcript-only prompt copied. Nothing was sent to an AI service.';})),button('Show copyable prompt',()=>{if(!check.checked){report(Error('Confirm transcript-only handoff'));return;}const area=el('textarea');area.readOnly=true;area.rows=8;area.value=aiManualText(segments,records);hand.append(area);}));d.append(hand);}

  return d;
 }
 let overlayCleanup=null;
 function render(){
  if(disposed)return;const wasOpen=[...body.querySelectorAll(':scope > details')].map(x=>x.open);
  // Don't tear down live audio playback when status metadata updates.
  if(playing&&body.querySelector('audio')?.src){if(speakerRefreshPending){const roster=body.querySelector(':scope > .meeting-speakers'),details=[...body.querySelectorAll(':scope > details')];roster?.replaceWith(renderSpeakers());for(const [index,make] of [[1,renderTranscript],[2,renderSummary]])if(details[index]){const next=make();next.open=details[index].open;const priorOpen=new Map([...details[index].querySelectorAll('details')].map(d=>[d.querySelector('summary')?.textContent,d.open]));for(const d of next.querySelectorAll('details'))if(priorOpen.has(d.querySelector('summary')?.textContent))d.open=priorOpen.get(d.querySelector('summary')?.textContent);details[index].replaceWith(next);}speakerRefreshPending=false;}return;}speakerRefreshPending=false;
  overlayCleanup?.();overlayCleanup=null;body.replaceChildren(renderSpeakers(),renderRecordings(),renderTranscript(),renderSummary());if(ctx.embedded!==true&&captureAllowed){const root=el('div',null,'meeting-native-overlay');body.querySelector(':scope > details')?.append(root);overlayCleanup=mountRecordingOverlay(root,{signal,canWrite:()=>ctx.canWrite()&&!ctx.isUpdateRequired?.(),report});}
  [...body.querySelectorAll(':scope > details')].forEach((d,i)=>{if(wasOpen[i]!=null)d.open=wasOpen[i];});
 }
 function refreshNudge(){if(disposed)return;nudgeHost.replaceChildren();if(ctx.embedded===true||ctx.section.type!=='meeting'||!meetingNudgeState(ownerKey).pending)return;const card=el('aside',null,'meeting-nudge');card.append(el('p','A personal ChatGPT or Claude summary may be more useful for your meeting. Linked accounts are not available yet; if you choose, use the transcript-only handoff in Summary. No audio or information is sent automatically.'),button('Dismiss',()=>{acknowledgeMeetingNudge(ownerKey);refreshNudge();}),button('Never show this tip again',()=>{acknowledgeMeetingNudge(ownerKey,{never:true});refreshNudge();}));nudgeHost.append(card);}
 const onNudge=()=>{void assert().then(refreshNudge).catch(()=>{});};window.addEventListener('som-meeting-completed',onNudge);window.addEventListener('storage',onNudge);refreshNudge();
 let processingRefresh=null;
 const processingEvent=event=>{const p=event.detail;if(disposed||p?.docId!==ctx.doc.id||p?.sectionId!==ctx.section.id)return;
  if(p.stage&&p.stage!=='idle')status.textContent=p.stage+(p.total?' · '+p.completed+'/'+p.total:'');
  if(!processingRefresh){processingRefresh=setTimeout(()=>{processingRefresh=null;void (async()=>{try{await assert();await ctx.refresh?.();await assert();records=structuredClone(ctx.records||records);render();}catch(e){report(e);}})();},350);}
 };
 window.addEventListener('som-meeting-processing',processingEvent);
 render();void recover();scheduleAutomatic();timer=setInterval(()=>{void recover();scheduleAutomatic();},1800);
 const offlineSync=()=>{if(!disposed&&ctx.embedded!==true){for(const s of sessionList())if(s.syncAudio&&!activeState(s.state)){if(get(DELETED,s.id))void trackStorage(()=>audioCloud(s.id,true).then(({cloud})=>cloud.eraseRemote(s.id))).catch(report);else void syncAudio(s.id);}}};
 window.addEventListener('online',offlineSync);if(navigator.onLine)void offlineSync();
 const cleanup=()=>{if(disposed)return;disposed=true;clearInterval(timer);clearTimeout(inkTimer);clearTimeout(autoTimer);clearTimeout(processingRefresh);window.removeEventListener('som-meeting-processing',processingEvent);window.removeEventListener('som-meeting-completed',onNudge);window.removeEventListener('storage',onNudge);unsubscribeInk?.();window.removeEventListener('online',offlineSync);overlayCleanup?.();speech?.stop();resetPlayback();const active=activeCapture();
  if(active?.docId===ctx.doc.id&&active.id===selected){const journal=active.journal;if(journal&&markers.length){while(markers.length){const batch=markers.splice(0,20),first=batch[0];void journal.putInk(uid(),{recordingId:first.recordingId,startMs:first.atMs,markers:batch}).catch(()=>{});}}if(!journal&&!capture.native)void stopActive(active.scope,selected).catch(()=>{});}
  records={};markers=[];transcriptDrafts.clear();actionDrafts.clear();selectedSpeakerSegments.clear();speakerNameDrafts.clear();speakerSelectionExpected.clear();newSpeakerDraft='';manualDraft='';manualSeconds='';root.replaceChildren();
 };signal?.addEventListener('abort',cleanup,{once:true});return cleanup;
}
