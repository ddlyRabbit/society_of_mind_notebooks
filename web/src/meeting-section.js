import {mergeText,BOTH_KEPT} from './keep-both.js';
import {summaryEditor,speakerDialog} from './meeting-editor.js';
import {speakerOf,labelledText,suggestions,betterSuggestions} from './meeting-details.js';
import {SPEAKERS} from './meeting-speakers.js';
import {createPlayer} from './meeting-player.js';
import {RECORDINGS,CHUNKS,TRANSCRIPT,SUMMARY,INK,DELETED,MAX_RECORD_MS,scopeHash,chunkId,sortedRecords,normalizeText,validId,withoutNotes} from './meeting-model.js';
import {TRANSCRIPT_BLOCKS,SUMMARY_SCHEMA,clock,untranslatedNote} from './meeting-compose.js';
import {MEETING_INFO,HEADER,meetingInfo,mountMeetingHeader} from './meeting-header.js';
import {finalizedMeetingEligible} from './meeting-processing-eligibility.js';
import {MeetingStorage,MeetingCloud} from './meeting-storage.js';
import {runningPieces} from './meeting-running.js';
import {askAboutLiveUpdates,activeCapture,beginCapture,captureCapability,installMeetingLifecycle,nativeCommand,readNativeStatus,recoverNativeChunks,purgeNative,stopActive,trackCaptureJournalWrite,captureJournalBusy} from './meeting-capture.js';
import {decodeMeetingImport,storeMeetingImport,nativeMeetingImportCapability,selectNativeMeetingImport} from './meeting-audio-import.js';
import {nativeMeetingImportCapability as androidMeetingImportCapability,chooseNativeMeetingImport,stopNativeMeetingImport} from './meeting-native-audio-import.js';
import {onlineCaptureCapability,selectOnlineRecording} from './meeting-online-capture.js';
import {meetingSpeechSelector} from './meeting-speech-selector.js';
import {localAI,speechText,speechCanStart,sizeText} from './local-ai.js';
import {getMeetingAIStatus,installMeetingAI,withMeetingText} from './meeting-ai-pack.js';
import {transcriptToCopy,filePasted,suspicion,modelDoubts,firstLines} from './pasted-summary.js';
import {copyText,readClipboard} from './clipboard.js';
import {NOTES_LANGUAGE} from './primary-language.js';
import {installMeetingProcessing,enqueueMeetingProcessing,isMeetingProcessing,recheckMeetingProcessing} from './meeting-processing-queue.js';

const storage=new MeetingStorage();
const uid=()=>crypto.randomUUID();
const fmt=ms=>{const s=Math.max(0,Math.floor(Number(ms||0)/1000));return s>=3600?Math.floor(s/3600)+':'+String(Math.floor(s/60)%60).padStart(2,'0')+':'+String(s%60).padStart(2,'0'):Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
const el=(name,text,cls)=>{const x=document.createElement(name);if(text!=null)x.textContent=text;if(cls)x.className=cls;return x;};
function button(label,handler,{disabled=false,primary=false}={}){const b=el('button',label,primary?'primary':'');b.type='button';b.disabled=disabled;b.addEventListener('click',handler);return b;}
function detail(title,open=true,...tools){const d=el('details',null,'meeting-detail');d.open=open;const head=el('summary');head.append(el('span',title));for(const b of tools){b.addEventListener('click',e=>e.preventDefault());b.classList.add('meeting-tool');head.append(b);}d.append(head);return d;}
/** A small question over the page. Resolves to the chosen value, or null. */
function askPerson(title,parts,choices,signal){return new Promise(done=>{
 const d=el('dialog',null,'ask-dialog'),row=el('div',null,'ask-actions');let answer=null;for(const [label,value,primary] of choices)row.append(button(label,()=>{answer=value();d.close();},{primary}));
 d.append(el('h2',title),...parts,row);const dismiss=()=>d.close();signal?.addEventListener('abort',dismiss,{once:true});d.addEventListener('close',()=>{signal?.removeEventListener('abort',dismiss);d.remove();done(answer);});document.body.append(d);d.showModal();});}
const plainMic=e=>({NotAllowedError:'Allow the microphone for Notebooks, then try again.',NotFoundError:'No microphone found.',NotReadableError:'Another app is using the microphone.'})[e?.name]||String(e?.message||e);
// The web, desktop and Android use the same card and recording controls.
const card=globalThis.Capacitor?.getPlatform?.()!=='ios';
/** Three rising bars, the mark of a meeting card. */
function badge(){const s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('class','meeting-mark');s.setAttribute('aria-hidden','true');const p=document.createElementNS(s.namespaceURI,'path');p.setAttribute('d','M5 10v4M9.7 6.5v11M14.3 9v6M19 7.5v9');s.append(p);return s;}
const activeState=s=>['starting','recording','paused'].includes(s);
function deviceKey(){try{const key='som-meeting-device';let value=localStorage.getItem(key);if(!value||!/^[-a-f0-9]{36}$/.test(value)){value=uid();localStorage.setItem(key,value);}return value;}catch{return uid();}}
export async function mount(root,ctx){
 root.replaceChildren(el('p','Checking meeting models…','meeting-loading'+(card?' meeting-card-loading':'')));
 installMeetingLifecycle();installMeetingProcessing();const signal=ctx.signal;if(signal?.aborted)return ()=>{};const authority=await ctx.authorize();const scope=await scopeHash(authority);if(ctx.refresh){await ctx.refresh();if(signal?.aborted||await scopeHash(await ctx.authorize())!==scope)return ()=>{};}
 const selector=await meetingSpeechSelector({enabled:ctx.allowLocalSpeech!==false&&ctx.embedded!==true});if(signal?.aborted)return ()=>{};
 const ai=ctx.embedded===true?null:await localAI().catch(()=>null);
 let aiStatus=ctx.embedded===true?{ready:false,available:false,reason:'Use Notebooks for Meeting AI.'}:null;
 // Right after a download or an update the models are tried once, which can take a minute. The page does not wait for that.
 const fullStatus=aiStatus?null:getMeetingAIStatus({signal}),CHECKING={ready:false,available:true,textAvailable:false,textState:'checking'};if(fullStatus)aiStatus=ai?await Promise.race([fullStatus,new Promise(r=>setTimeout(()=>r(CHECKING),1500))]):await fullStatus;if(signal?.aborted)return ()=>{};
 const installation=deviceKey();let auto={enabled:aiStatus.ready,pack:selector.preferred,language:'auto',includeNotes:true},autoTimer=null;
 let records=structuredClone(ctx.records||{}),selected=null,disposed=false,busy=false,playEpoch=0,liveStatus=null,timer=null,inkTimer=null,markers=[],seenChunks=new Set();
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
 const save=async(col,id,value,expected=get(col,id)??null)=>{await assert(true);if(disposed)throw Error('Notebook closed');const kept=await ctx.putRecord(col,validId(id),value,expected);if(disposed)return;records[col]??={};records[col][id]=structuredClone(kept??value);};
 const refreshRecords=async()=>{await assert(true);await ctx.refresh?.();await assert(true);records=structuredClone(ctx.records||records);};
 /** Saves what change(newest) makes of the newest record. When a newer one turns out to be there, it is made of that one. */
 async function saveOver(col,id,change){
  for(let tries=0;;tries++){
   const now=get(col,id),next=change(now);if(!next)return now;
   try{await save(col,id,next,now??null);return get(col,id);}
   catch(e){if(tries>2||!/^Record changed elsewhere/.test(e?.message||''))throw e;await refreshRecords();if(mark(records)!==drawn)owed=true;}
  }
 }
 const report=e=>{if(!disposed&&!signal?.aborted)status.textContent=String(e?.message||e).slice(0,220);};
 async function act(fn,{rendered=true}={}){if(busy||disposed)return;busy=true;status.textContent='';try{await fn();}catch(error){report(error);}finally{busy=false;if(rendered&&!disposed)render();}}
 const wrap=el('section',null,'meeting-workspace'+(card?' meeting-card':'')),status=el('p','','meeting-status'),body=el('div',null,'meeting-body');
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');const header=mountMeetingHeader({defaults:()=>meetingInfo(records),get:()=>get(MEETING_INFO,HEADER),save:change=>saveOver(MEETING_INFO,HEADER,change),note:text=>{status.textContent=text;},canWrite:()=>ctx.canWrite(),signal,report});
 const title=el('h3',ctx.section.title,'meeting-title');
 if(card){const sheet=el('div',null,'meeting-sheet'),head=el('header',null,'meeting-head');title.prepend(badge());head.append(title,header.element);sheet.append(head,body);wrap.append(sheet);}else wrap.append(title,header.element,body);
 root.replaceChildren(wrap);header.sync();
 // A recording that never got a microphone holds nothing, so it is no recording.
 const began=s=>activeState(s.state)||s.elapsedMs>0||s.audioOmitted||s.processing?.state==='complete'||Object.values(records[CHUNKS]||{}).some(c=>c.recordingId===s.id);
 let sessionList=()=>items(RECORDINGS).map(([id,v])=>({...v,id})).filter(began).sort((a,b)=>b.startedAt-a.startedAt);const current=()=>selected?get(RECORDINGS,selected):null;
 selected=sessionList()[0]?.id||null;
 const baseCapture=captureCapability(),captureAllowed=ctx.allowRecording!==false&&ctx.embedded!==true,localSpeechAllowed=ctx.allowLocalSpeech!==false&&ctx.embedded!==true,capture={...baseCapture,available:baseCapture.available&&captureAllowed,background:captureAllowed?baseCapture.background:'Record or transcribe in Notebooks. Existing transcript and authorized audio playback remain available.'};
 const appleAudioImport=captureAllowed&&await nativeMeetingImportCapability();
 const nativeImport=captureAllowed?await androidMeetingImportCapability():{available:false};
 const online=captureAllowed?await onlineCaptureCapability():{supported:false};
 function updateSourceLevels(){}
 async function onImportedChunk(rec){const key=chunkId(rec.recordingId,rec.index);if(!get(CHUNKS,key))await save(CHUNKS,key,rec);seenChunks.add(key);}
 async function onChunk(rec){const id=chunkId(rec.recordingId,rec.index);if(get(CHUNKS,id)||seenChunks.has(id))return;seenChunks.add(id);try{await save(CHUNKS,id,rec);}catch(error){seenChunks.delete(id);if(!disposed){try{await refreshRecovery();if(get(CHUNKS,id)?.sha256===rec.sha256){seenChunks.add(id);return;}}catch{}report(error);}}}
 async function onState(id,state){if(disposed||signal?.aborted)return;liveStatus=state;updateSourceLevels(state);const old=get(RECORDINGS,id);if(!old)return;
  if(state.state&&state.state!==old.state&&['starting','recording','paused','stopped','interrupted'].includes(state.state)){
   if(!activeState(old.state)||get(DELETED,id))return;
   const patch={...old,state:state.state,elapsedMs:Math.max(old.elapsedMs||0,Number(state.elapsedMs)||0),reason:normalizeText(state.reason,160)};
   try{await save(RECORDINGS,id,patch);if(!activeState(state.state)){await flushMarkers();if(patch.syncAudio)void syncAudio(id);if(state.state==='stopped')scheduleAutomatic();}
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
  const state=next=>{void trackCaptureJournalWrite((async()=>{if(!journal){await onState(id,next);return;}const old=get(RECORDINGS,id);await journal.putState(next);if(!activeState(next.state)){if(!disposed&&!signal?.aborted)await flushMarkers();}
   if(disposed||signal?.aborted)return;liveStatus=next;updateSourceLevels(next);await ctx.refresh?.();records=structuredClone(ctx.records||records);
   if(old&&activeState(old.state)&&!activeState(next.state)){if(old.syncAudio&&!ctx.isUpdateRequired?.())void syncAudio(id);scheduleAutomatic();render();}else if(old?.state!==next.state){render();}else{const node=body.querySelector('.meeting-timer');if(node)node.textContent=fmt(next.elapsedMs||0);}
  })()).catch(report);};if(active){active.capture.onChunk=chunks;active.capture.onState=state;}return {onChunk:chunks,onState:state};}

 // How much of each recording's sound is where it belongs: in Drive on the device that made it, here on the others.
 const sound=new Map();let askSound=0,soundWait=15000;
 const soundText=()=>{const parts=[...sound.values()],total=parts.reduce((n,p)=>n+p.total,0),done=parts.reduce((n,p)=>n+p.done,0);if(!total||done>=total)return '';
  const own=[...sound.keys()].every(id=>get(RECORDINGS,id)?.deviceKey===installation);return (own?'Audio is going to Drive':'Audio is on its way')+' · '+done+' of '+total;};
 function noteAudio(id,p){
  if(disposed)return;const was=sound.get(id);if(p&&p.done<p.total){if(!was||p.done>was.done)soundWait=15000;sound.set(id,{done:p.done,total:p.total});}else sound.delete(id);
  const text=soundText(),node=body.querySelector('.meeting-audio');if(node){node.textContent=text;node.hidden=!text;}
 }
 /** A meeting that is open keeps looking for sound that is still missing, less often when none comes. */
 function lookForSound(){
  if(disposed||Date.now()<askSound||document.visibilityState==='hidden'||!sound.size)return;askSound=Date.now()+soundWait;soundWait=Math.min(120000,soundWait*2);
  for(const id of sound.keys())if(!syncJobs.has(id))void syncAudio(id);
 }
 // The web app has a sender of its own, which site-src/app/build.mjs puts in this place.
 async function moveSound(id,session,audio,cloud){
  const chunks=sortedRecords(records,CHUNKS,id);if(!audio.binding||!chunks.length)return;
  // Installed apps bring every sound to the device. The web app sends its own, and fetches a part when it is played.
  const result=audio.binding.provider==='google'&&ctx.syncDriveAudio?await ctx.syncDriveAudio(id):await cloud.reconcile(id,chunks,{origin:true,fetch:false,onProgress:p=>noteAudio(id,p)});
  if(disposed||signal?.aborted)return;
  if(result==='deleted'){sound.delete(id);await purgeNative(audio.scope,id);if(!get(DELETED,id)&&ctx.canWrite())await save(DELETED,id,{recordingId:id,deletedAt:Date.now(),permanent:true});if(!disposed)status.textContent='Audio was removed from another device.';}
  else if(result==='synced')noteAudio(id,null);
 }
 async function syncAudio(id){
  if(ctx.embedded===true)return;
  if(syncJobs.has(id))return syncJobs.get(id);
  const task=(async()=>{try{await trackStorage(async()=>{await assert();const session=get(RECORDINGS,id);if(!session?.syncAudio||session.audioOmitted||get(DELETED,id))return;const {audio,cloud}=await audioCloud(id);const audioScope=audio.scope;if(await storage.deleted(audioScope,id))return;
    await moveSound(id,session,audio,cloud);
  });}catch(e){if(!disposed)status.textContent='Audio sync incomplete. '+String(e.message||e).slice(0,140);}finally{syncJobs.delete(id);}})();
  syncJobs.set(id,task);return task;
 }
 // Whether a transcriber is here. While it works on another meeting it may not say; what sign-in knows counts then.
 const unsure=()=>aiStatus===CHECKING||aiStatus.unsure===true,canWriteNotes=()=>Boolean(selector.preferred)&&(aiStatus.ready||unsure()&&ai?.state.speech.ready===true);
 async function start(mode,syncRequested,preparedOnline){
  await assert(true);resetPlayback();if(ctx.isUpdateRequired?.())throw Error('Update required before recording');if(mode==='online'&&!preparedOnline)throw Error('Select an online audio source');if(!capture.available)throw Error('Recording unavailable on this device');
  if(sessionList().some(s=>activeState(s.state)))throw Error('Finish the existing recording before starting another');
  const id=uid();let recordingAudio={...authority,scope,cloud:ctx.cloud},meta;
  try{
   // Recording needs only a microphone. Without a transcriber the meeting waits for one, here or on another device.
   await assert(true);const notes=canWriteNotes();auto={enabled:notes,pack:selector.preferred,language:'auto',includeNotes:true};
   selected=id;liveStatus=null;
   if(syncRequested&&authority.binding?.provider==='native')recordingAudio=await nativeWorkspace({create:true,write:true});await assert(true);
   const sources=mode==='online'?(preparedOnline?.native&&preparedOnline.microphoneEnabled===false?['remote']:['microphone','remote']):['microphone'];
   meta={recordingId:id,deviceKey:installation,state:'starting',startedAt:Date.now(),elapsedMs:0,syncAudio:!!syncRequested&&!!recordingAudio.binding,engine:capture.native?'native-aac':'browser-mediarecorder',bitrate:48000,consent:true,mode,sources,...(recordingAudio.workspaceId?{audioWorkspaceId:recordingAudio.workspaceId}:{}),...(notes?{processing:{state:'queued',pack:auto.pack,language:'auto',includeNotes:true,origin:installation}}:{awaitsNotes:true})};
   await save(RECORDINGS,id,meta);captureJournal=await ctx.createCaptureJournal?.(id);const callbacks=attachCaptureCallbacks(null,id,captureJournal);await beginCapture({scope:recordingAudio.scope,id,docId:ctx.doc.id,sectionId:ctx.section.id,journal:captureJournal,consent:true,mode,preparedOnline,authorize:captureJournal?captureJournal.authorize:()=>audioContext(id,true),store:storage,...callbacks});
   // The recording is already running; the question does not hold it up.
   if(capture.native)void askAboutLiveUpdates(()=>askPerson('Show recordings at the top of the screen?',[el('p','See the time and tap back to your meeting from any app.')],[['Not now',()=>false],['Open settings',()=>true,true]],signal)).catch(()=>{});
  }catch(e){if(meta&&get(RECORDINGS,id))try{if(Object.values(records[CHUNKS]||{}).some(c=>c.recordingId===id))await save(RECORDINGS,id,{...meta,state:'interrupted',reason:normalizeText(e.message,160)});else{const now=get(RECORDINGS,id);await ctx.deleteRecord(RECORDINGS,id,now);delete records[RECORDINGS][id];selected=sessionList()[0]?.id||null;}}catch{/* an empty one is not shown either way */}throw Error(plainMic(e));}
 }
 // An imported recording is copied to the person's own Drive like a new one. An old
 // sync folder files its audio under a workspace of its own, which imports do not have.
 const syncsAudio=()=>['google','microsoft'].includes(authority.binding?.provider);
 async function importAudio(file){auto={enabled:canWriteNotes(),pack:selector.preferred,language:'auto',includeNotes:true};if(ctx.isUpdateRequired?.())throw Error('Update required before importing');await assert(true);if(sessionList().some(s=>activeState(s.state)))throw Error('Stop the active recording before importing');
  const controller=new AbortController(),abort=()=>controller.abort(),cancelButton=button('Cancel import',abort);signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();if(card)body.before(cancelButton);else wrap.prepend(cancelButton);
  let decoded,id,meta;
  try{decoded=file?await decodeMeetingImport(file,{signal:controller.signal,authorize:()=>assert(true)}):await selectNativeMeetingImport({scope,signal:controller.signal,authorize:()=>assert(true)});await assert(true);if(controller.signal.aborted)throw new DOMException('Import cancelled','AbortError');
   id=uid();selected=id;meta={recordingId:id,deviceKey:installation,state:'starting',startedAt:Date.now(),elapsedMs:Math.round(decoded.duration*1000),mode:'imported',sources:['imported-recording'],syncAudio:syncsAudio(),engine:'local-file-import',consent:true,...(localSpeechAllowed&&auto.enabled?{processing:{state:'queued',pack:auto.pack,language:auto.language,includeNotes:auto.includeNotes===true,origin:installation}}:{awaitsNotes:true})};
   await save(RECORDINGS,id,meta);await storeMeetingImport(decoded,{id,scope,store:storage,signal:controller.signal,authorize:()=>assert(true),onChunk,onProgress:p=>status.textContent='Importing local audio '+Math.round(p*100)+'%'});await save(RECORDINGS,id,{...meta,state:'stopped'});if(meta.syncAudio)void syncAudio(id);if(ctx.createProcessingJournal)await enqueueMeetingProcessing(await ctx.createProcessingJournal(id));else scheduleAutomatic();status.textContent='Imported.';
  }catch(e){if(id&&meta&&!disposed&&!signal?.aborted)await save(RECORDINGS,id,{...meta,state:'interrupted',reason:'Partial import; completed audio retained. '+normalizeText(e.message,120)});throw e;}finally{await decoded?.close?.();signal?.removeEventListener('abort',abort);cancelButton.remove();}
 }
 async function importNativeAudio(){
  if(!nativeImport.available||!captureAllowed)throw Error('Native local recording import unavailable');
  const authorize=async()=>{if(ctx.isUpdateRequired?.())throw Error('Update required before importing');await assert(true);};
  auto={enabled:canWriteNotes(),pack:selector.preferred,language:'auto',includeNotes:true};
  await authorize();if(sessionList().some(s=>activeState(s.state)))throw Error('Finish the active recording or local processing before importing');
  const synced=syncsAudio(),id=uid(),chosen=await chooseNativeMeetingImport({scope,id,signal,authorize});if(!chosen.selected)return;
  const meta={recordingId:id,deviceKey:installation,state:'starting',startedAt:Date.now(),elapsedMs:0,mode:'imported',sources:['imported-recording'],syncAudio:synced,engine:'native-file-import',consent:true,...(localSpeechAllowed&&auto.enabled?{processing:{state:'queued',pack:auto.pack,language:auto.language,includeNotes:auto.includeNotes===true,origin:installation}}:{awaitsNotes:true})};
  const stop=button('Cancel import',()=>{stop.disabled=true;status.textContent='Stopping import; committed audio will be retained.';void chosen.stop().catch(report);});
  let journalStarted=false;
  try{
   await authorize();await save(RECORDINGS,id,meta);selected=id;wrap.prepend(stop);status.textContent='Opening selected local recording…';
   journalStarted=true;const result=await chosen.run({store:storage,onChunk:onImportedChunk,onProgress:p=>{if(!disposed)status.textContent=p.durationMs?'Importing local audio '+Math.round(p.fraction*100)+'%':'Opening selected local recording…';}});
   await authorize();await save(RECORDINGS,id,{...meta,state:result.state,elapsedMs:Number(result.elapsedMs)||0,reason:normalizeText(result.reason,160)});
   if(meta.syncAudio)void syncAudio(id);
   if(result.state==='stopped'){if(ctx.createProcessingJournal)await enqueueMeetingProcessing(await ctx.createProcessingJournal(id));else scheduleAutomatic();status.textContent='Imported.';}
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
 /** The sound of the piece that was being made when Notebooks closed. False while another window still records it. */
 async function rescueRunning(audioScope,id){
  let made;try{made=await runningPieces.take(audioScope,id);}catch{return true;}if(!made)return false;
  const have=await storage.have(audioScope,id);for(const {row,bytes} of made)if(!have.has(row.index))try{await storage.put(audioScope,id,row,bytes);}catch{/* the rest of the recording stays as it is */}
  await runningPieces.drop(audioScope,id).catch(()=>{});void runningPieces.tidy().catch(()=>{});return true;
 }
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
     if(meta.engine==='browser-mediarecorder'&&!globalThis.somWeb&&!await rescueRunning(audioScope,meta.id))continue;
     const stored=await storage.list(audioScope,meta.id);for(const rec of stored)await onChunk(rec);
     await refreshRecovery();if(!activeState(get(RECORDINGS,meta.id)?.state))continue;
     await onState(meta.id,{state:'interrupted',elapsedMs:Math.max(meta.elapsedMs||0,...stored.map(c=>c.startMs+c.durationMs)),reason:meta.engine==='native-file-import'?'The import did not finish. What was imported is kept.':'Notebooks closed while this was being recorded. '+(meta.engine==='browser-mediarecorder'?'The last few seconds may be missing.':'Up to 15 seconds at the end may be missing.')});
    }catch(e){await refreshRecovery();if(activeState(get(RECORDINGS,meta.id)?.state))report(e);}
   }
  }catch(e){report(e);}finally{recovering=false;}
 }
 async function control(action){
  const active=activeCapture();const id=selected;if(!id)return;await assert(action==='resume');if(!captureAllowed||get(RECORDINGS,id)?.deviceKey!==installation)throw Error('Control this recording on the device that started it');
  const audio=await audioContext(id,action==='resume'),audioScope=audio.scope;if(active?.scope===audioScope&&active.id===id&&!active.capture.closed){if(action==='resume'&&ctx.isUpdateRequired?.())throw Error('Update required before resuming. Stop to save the recording.');await active.capture[action]();return;}
  await nativeCommand(audioScope,id,action);for(let i=0;i<10;i++){const n=await recoverNativeChunks(audioScope,id,storage,{signal,onChunk});if(n)await onState(id,n);if(!n||!activeState(n.state)||action!=='stop')break;await new Promise(r=>setTimeout(r,200));}
 }
 let player=null;function resetPlayback(){playEpoch++;player?.close();player=null;body.querySelector('.meeting-recording')?.classList.remove('playing');}
 async function getBytes(id,record){
  const {audio,cloud}=await audioCloud(id);const audioScope=audio.scope;
  if(get(DELETED,id)||await storage.deleted(audioScope,id))throw Error('Recording audio was removed');
  let bytes=await storage.read(audioScope,id,record.index);await audioContext(id);
  if(!bytes&&audio.binding&&get(RECORDINGS,id)?.syncAudio){bytes=await cloud.read(id,record);await audioContext(id);if(bytes)await storage.put(audioScope,id,record,bytes);}
  await audioContext(id);if(!bytes)throw Error(get(RECORDINGS,id)?.syncAudio?'This part of the audio is still on its way from your other device.':'Audio is local to the original device. Open the meeting there to sync audio.');return bytes;
 }
 // Plays the whole meeting, part after part, from one button.
 async function play(host,from=null){
  const list=finished().filter(hasAudio).flatMap(s=>{const chunks=sortedRecords(records,CHUNKS,s.id),remote=chunks.some(c=>c.source==='remote');return chunks.filter(c=>!remote||c.source==='remote').map(c=>({id:s.id,c}));});
  resetPlayback();if(!list.length)return;const epoch=playEpoch,mine=player=createPlayer({list,report,read:async(id,c)=>{const bytes=await getBytes(id,c);if(disposed||playEpoch!==epoch)throw Error('Stopped.');return bytes;}});if(card)host.prepend(mine.box);else host.append(mine.box);host.classList.add('playing');
  const i=from?Math.max(0,list.findIndex(x=>x.id===from.id&&x.c.startMs+x.c.durationMs>from.ms)):0;await mine.start(i,from?Math.max(0,from.ms-list[i].c.startMs):0);
 }
 async function eraseAudio(id){
  if(ctx.embedded===true||(authority.binding&&get(RECORDINGS,id)?.syncAudio&&!canDeleteRemote(get(RECORDINGS,id))))throw Error('Delete synced recording audio from Notebooks.');const {audio,cloud}=await audioCloud(id,true),audioScope=audio.scope;
  await assert(true);if(activeState(get(RECORDINGS,id)?.state))throw Error('Stop recording before deleting audio');resetPlayback();
  // Durable metadata tombstone first prevents playback on peers after their next sync.
  if(!get(DELETED,id))await save(DELETED,id,{recordingId:id,deletedAt:Date.now(),permanent:true});
  await storage.purge(audioScope,id);await purgeNative(audioScope,id);if(!globalThis.somWeb)await runningPieces.drop(audioScope,id).catch(()=>{});
  try{if(audio.binding&&get(RECORDINGS,id)?.syncAudio){await trackStorage(()=>cloud.eraseRemote(id));status.textContent='Audio removed from this device and private cloud. Written notes, transcript and summary retained.';}else status.textContent='Audio removed from this device. Written notes, transcript and summary retained.';}
  catch(e){status.textContent='Audio removed locally; private cloud deletion pending. Retry after reconnecting. '+String(e.message||e).slice(0,100);}
 }
 async function transcribe(id,pack){
  if(ctx.createProcessingJournal){const session=get(RECORDINGS,id);if(!aiStatus.ready||!session||!['stopped','interrupted'].includes(session.state)||!sortedRecords(records,CHUNKS,id).length||get(DELETED,id))throw Error('Verified finalized audio is unavailable or recording is still active');if(isMeetingProcessing(scope,id))return;await save(RECORDINGS,id,{...session,processing:{state:'queued',pack,language:'auto',includeNotes:true,origin:installation,...(session.state==='interrupted'?{partialAccepted:true}:{})}});await enqueueMeetingProcessing(await ctx.createProcessingJournal(id));return;}
 }
 // User opt-in belongs to the current account; model installation is an explicit button.
 async function setupMeetingAI(){
  await assert(true);progress={label:'Getting ready',download:0};render();
  aiStatus=await installMeetingAI({signal,onProgress:p=>{if(!disposed){progress={label:'Downloading',download:p.loaded/Math.max(1,p.total)};drawProgress();}}}).finally(()=>{progress=null;});
  await assert(true);if(!aiStatus.ready)throw Error('The download could not be verified. Try again.');
  auto={enabled:true,pack:selector.preferred,language:'auto',includeNotes:true};status.textContent='';
 }
 // A meeting recorded in the web app has sound but no transcript, because a browser has no
 // models. The first device with the notebook open and transcription ready takes it, once
 // all of its sound has come from Drive. Two devices doing so write the same records.
 let adopting=null,adoptAgain=0,arriving='';
 const fromWeb=s=>(s.awaitsNotes===true&&(s.deviceKey===installation||s.syncAudio===true)||s.engine==='browser-mediarecorder'&&s.deviceKey!==installation&&s.syncAudio===true)&&!s.audioOmitted&&!s.processing&&!get(DELETED,s.id)&&sortedRecords(records,CHUNKS,s.id).length>0&&!sortedRecords(records,TRANSCRIPT_BLOCKS,s.id).length;
 function adoptWebMeetings(){
  if(adopting||!ai||!ctx.canWrite()||Date.now()<adoptAgain)return;const s=sessionList().find(x=>['stopped','interrupted'].includes(x.state)&&fromWeb(x)&&(authority.binding||x.deviceKey===installation));if(!s)return;
  adopting=(async()=>{
   const {audio,cloud}=await audioCloud(s.id),chunks=sortedRecords(records,CHUNKS,s.id);let have=chunks.length;const here=await storage.have(audio.scope,s.id);
   if(!chunks.every(c=>here.has(c.index)))await cloud.reconcile(s.id,chunks,{onProgress:p=>{have=p.done;const now='Getting the recording from Drive · '+have+' of '+chunks.length;if(!disposed&&now!==arriving&&have<chunks.length){const first=!arriving;arriving=now;if(first)render();else for(const n of body.querySelectorAll('.meeting-arriving'))n.textContent=now;}}});if(disposed)return;
   if(have<chunks.length){arriving='The rest of the recording is still on its way to Drive.';adoptAgain=Date.now()+30000;render();return;}
   arriving='';if(!disposed&&fromWeb({...s,...get(RECORDINGS,s.id),id:s.id}))await transcribe(s.id,selector.preferred);
  })().catch(()=>{adoptAgain=Date.now()+60000;arriving='The recording could not be read from Drive yet.';if(!disposed)render();}).finally(()=>{adopting=null;});
 }
 function scheduleAutomatic(){
  if(ctx.isUpdateRequired?.()||disposed||autoTimer||!localSpeechAllowed||!auto.enabled||!aiStatus.ready||!selector.available)return;adoptWebMeetings();
  autoTimer=setTimeout(()=>{autoTimer=null;if(ctx.createProcessingJournal){void (async()=>{for(const session of sessionList().filter(s=>finalizedMeetingEligible(s)&&s.processing?.origin===installation&&['queued','running'].includes(s.processing.state)&&!get(DELETED,s.id)&&!isMeetingProcessing(scope,s.id))){try{await assert(true);const journal=await ctx.createProcessingJournal(session.id);await enqueueMeetingProcessing(journal);}catch(e){report(e);}}})();}},600);
 }
 // Three stages, one line, there from the moment someone presses Stop: until there is something to count it stands at 0%,
 // and the line below says what it waits for, if it is anything. The fill eases between updates so it never jumps.
 const STAGES=[['Transcribe',/^(queued|Checking|Waiting|Transcribing)/i],['Translate',/^Translating/],['Summarize',/^Writing/]];let progress=null,ahead=0,stopping=null,ended=false;
 const notesOpen=s=>['queued','running'].includes(s.processing?.state)||s.awaitsNotes===true&&!s.processing&&!sortedRecords(records,TRANSCRIPT_BLOCKS,s.id).length;
 /** A meeting that has ended here and still has to get its notes, on a device that can make them. */
 const expected=()=>!aiStatus.recordsOnly&&(aiStatus.available||unsure())&&localSpeechAllowed&&ctx.canWrite()&&sessionList().some(s=>!activeState(s.state)&&(s.processing?.origin??s.deviceKey)===installation&&notesOpen(s)&&!s.audioOmitted&&!get(DELETED,s.id));
 const waitText=()=>ahead?'Waiting for the notes of '+(ahead===1?'another meeting':ahead+' other meetings')+' to finish.':ai&&aiStatus.available&&!canWriteNotes()&&!unsure()&&!ai.state.speech.ready?speechText(ai.state.speech):'';
 const progressView=el('div',null,'meeting-progress');progressView.setAttribute('role','progressbar');progressView.setAttribute('aria-valuemin','0');progressView.setAttribute('aria-valuemax','100');
 const waitView=el('p','','muted meeting-wait'),stopNotes=button('Stop notes',()=>act(async()=>{
  // The recording stays, and so does what has been written. Create notes goes on from there.
  await refreshRecords();for(const s of sessionList())if(!activeState(s.state)&&(s.processing?.origin??s.deviceKey)===installation&&notesOpen(s)){const {id,...session}=s;await save(RECORDINGS,s.id,withoutNotes(session,installation),get(RECORDINGS,s.id));}
  progress=null;recheckMeetingProcessing();
 }));stopNotes.classList.add('meeting-stop-notes');
 function drawProgress(){
  const progress=currentProgress(),wait=progress?.waiting?waitText():'';waitView.textContent=wait;waitView.hidden=!wait;
  // Not beside the Stop of a recording: one of the two would be pressed by mistake.
  stopNotes.hidden=!progress||progress.download!=null||Boolean(stopping)||!expected()||sessionList().some(s=>activeState(s.state));
  if(!progress){progressView.hidden=true;return;}progressView.hidden=false;
  const parts=progress.download!=null?[[progress.label,progress.download]]:STAGES.map(([name],i)=>[name,i<progress.stage?1:i===progress.stage?progress.fraction:0]);
  while(progressView.children.length>parts.length)progressView.lastChild.remove();
  parts.forEach(([name,value],i)=>{let step=progressView.children[i];if(!step){step=el('div',null,'meeting-step');const track=el('i');track.append(el('b'));step.append(el('span'),track);progressView.append(step);}
   const active=progress.download!=null||i===progress.stage;step.classList.toggle('active',active);step.classList.toggle('done',value>=1&&!active);step.firstChild.textContent=name+(active?' '+Math.round(value*100)+'%':'');step.querySelector('b').style.width=Math.round(value*100)+'%';});
  const total=parts.reduce((n,[,v])=>n+v,0)/parts.length;progressView.setAttribute('aria-valuenow',String(Math.round(total*100)));progressView.setAttribute('aria-label',progress.download!=null?progress.label:'Making notes: '+STAGES[progress.stage][0]);
 }
 // What the queue says, and before it has said anything that this meeting is next.
 const currentProgress=()=>progress||(stopping&&!aiStatus.recordsOnly&&(aiStatus.available||unsure())&&localSpeechAllowed||expected()?{stage:0,fraction:0,waiting:true}:null);
 let working=null;
 function noteStage(p){
  // Two recordings of this meeting: what is being done counts, not the one that comes after it.
  if(p.stage==='queued'&&working&&working!==p.recordingId)return;working=/^(Checking|Waiting|Transcribing|Translating|Writing)/.test(p.stage||'')?p.recordingId:null;ahead=p.stage==='queued'?p.ahead||0:0;const stage=STAGES.findIndex(([,re])=>re.test(p.stage||''));
  // Done, or it could not go on: the bar stays as it is until the notes are read again and take its place.
  if(stage<0&&progress){ended=true;return;}ended=false;progress=stage<0?null:{stage,fraction:p.total?Math.min(.98,p.completed/p.total):0,waiting:/^(queued|Checking|Waiting)/i.test(p.stage)};drawProgress();}
 // Kept with recordings by earlier versions.
 const SAID={'Local import did not finish. Completed chunks are retained.':'The import did not finish. What was imported is kept.','Browser recording ended or reloaded. Completed chunks are retained; any unfinished audio is a gap.':'Notebooks closed while this was being recorded. Up to 15 seconds at the end may be missing.'};SAID['Notebooks closed while this was being recorded. Everything up to then is saved.']=Object.values(SAID)[1];
 const problem=session=>session.processing?.state==='failed'?session.processing.reason||'These notes could not be finished.':'';
 function renderRecorder(){
  const bar=el('div',null,'meeting-bar'),editable=ctx.canWrite(),active=sessionList().find(s=>activeState(s.state)),mine=active?.deviceKey===installation;
  if(active){
   selected=active.id;bar.dataset.state=active.state==='paused'?'paused':'live';bar.append(el('strong',active.state==='paused'?'Paused':active.engine==='native-file-import'?'Importing':'● Recording','meeting-live'),el('span',fmt(liveStatus?.elapsedMs??active.elapsedMs),'meeting-timer'));
   if(!mine)bar.append(el('span','on another device','muted'));
   else if(stopping===active.id){/* the bar below says what is happening */}
   else if(active.engine==='native-file-import')bar.append(button('Cancel',()=>act(async()=>{await stopNativeMeetingImport(scope,active.id);}),{disabled:busy}));
   else bar.append(active.state==='paused'?button('Resume',()=>act(()=>control('resume')),{disabled:busy||!editable}):button('Pause',()=>act(()=>control('pause')),{disabled:busy||!editable}),button('Stop',()=>{stopping=active.id;render();void act(()=>control('stop')).finally(()=>{stopping=null;if(!disposed)render();});},{disabled:busy,primary:true}));
  }else if(captureAllowed&&editable){
   {
    const sync=['google','microsoft','native'].includes(authority.binding?.provider);
    const more=finished().length>0;bar.append(button(more?'● Resume':'● Record',()=>act(()=>start('in-person',sync)),{disabled:busy||!capture.available,primary:true}));
    if(online.supported)bar.append(button(more?'Resume online meeting':'Record online meeting',()=>act(async()=>{let prepared;try{prepared=await selectOnlineRecording({signal,microphone:true});await start('online',sync,prepared);}catch(e){prepared?.stop?.();throw e;}}),{disabled:busy}));
    const file=el('input');file.type='file';file.accept='audio/*,.m4a,.wav,.ogg,.webm,.mp3';file.hidden=true;file.onchange=()=>{const chosen=file.files?.[0];file.value='';if(chosen)void act(()=>importAudio(chosen));};
    bar.append(file,button('Import audio',()=>nativeImport.available?void act(importNativeAudio):appleAudioImport?void act(()=>importAudio(null)):file.click(),{disabled:busy}));
   }
   // What the notes are waiting for. Recording does not wait for it.
   if(!canWriteNotes()&&!unsure()){
    if(ai&&aiStatus.available){const s=ai.state.speech;if(!s.ready&&!expected())bar.append(el('span',speechText(s),'muted meeting-speech'));if(speechCanStart(s))bar.append(button(s.waiting?'Download now':'Try now',()=>{void ai.speech({now:true});}));}
    else if(aiStatus.available&&aiStatus.downloadRequired)bar.append(button('Download meeting models · '+(aiStatus.requiredBytes/1024**3).toFixed(1)+' GB, once',()=>act(setupMeetingAI),{disabled:busy}));
    else if(!aiStatus.available)bar.append(el('span',aiStatus.reason||'Meeting notes are not available on this device.','muted meeting-notice'));
   }
  }
  bar.append(status,progressView,waitView,stopNotes);drawProgress();return bar;
 }
 const finished=()=>sessionList().filter(s=>!activeState(s.state)).reverse();
 const hasAudio=s=>sortedRecords(records,CHUNKS,s.id).length>0&&!get(DELETED,s.id)&&!s.audioOmitted;
 function renderPlayback(){
  const row=el('div',null,'meeting-recording'),parts=finished(),audio=parts.filter(hasAudio);if(!parts.length)return row;
  const when=el('span',new Date(parts[0].startedAt).toLocaleString([],{dateStyle:'medium',timeStyle:'short'})+' · '+fmt(parts.reduce((n,s)=>n+(s.elapsedMs||0),0)),'muted meeting-when');if(!card||!audio.length)row.append(when);
  if(audio.length){
   const android=document.body.classList.contains('android-notes');
   const listen=button(android?'Play':'▶ Play',()=>void play(row).catch(report));
   listen.classList.add('meeting-listen');row.append(listen);if(card)row.append(when);
   // Existing local-only sessions need explicit consent before uploading sound.
   const local=audio.filter(s=>!s.syncAudio&&s.deviceKey===installation&&!s.audioWorkspaceId);
   if(local.length&&ctx.canWrite()&&!ctx.embedded&&authority.binding?.provider==='google')
    row.append(button('Sync audio to Drive',()=>act(async()=>{
     for(const s of local){
      await assert(true);const session=get(RECORDINGS,s.id);
      if(!session||get(DELETED,s.id)||session.audioOmitted)continue;
      await save(RECORDINGS,s.id,{...session,syncAudio:true});await syncAudio(s.id);
     }
    }),{disabled:busy}));
   if(ctx.canWrite()&&ctx.embedded!==true){
    const remove=button('Delete audio',()=>{if(globalThis.confirm('Delete the audio for good?'))void act(async()=>{for(const s of audio)await eraseAudio(s.id);});},{disabled:busy});
    if(android){
     remove.classList.add('meeting-delete');remove.title=remove.textContent;remove.setAttribute('aria-label',remove.title);
     const icon=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS(icon.namespaceURI,'path');
     icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');
     path.setAttribute('d','M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7');
     icon.append(path);remove.replaceChildren(icon);
    }
    row.append(remove);
   }
   const retry=audio.filter(s=>!isMeetingProcessing(scope,s.id)&&(!s.processing||s.processing.state==='failed'||s.processing.state==='complete'&&!sortedRecords(records,TRANSCRIPT_BLOCKS,s.id).length||s.state==='interrupted'&&s.processing.state!=='complete'&&!s.processing.partialAccepted));
   // A meeting recorded on a phone that cannot summarise: this device can, from the same transcript.
   const last=audio.at(-1);if(!retry.length&&last&&writes()&&last.processing?.state==='complete'&&!get(SUMMARY,last.id)&&sortedRecords(records,TRANSCRIPT_BLOCKS,last.id).length&&!isMeetingProcessing(scope,last.id))retry.push(last);
   // A summary written by an earlier version can be written again from the same transcript.
   const latest=audio.filter(s=>get(SUMMARY,s.id)?.schema>=2).sort((a,b)=>get(SUMMARY,b.id).generatedAt-get(SUMMARY,a.id).generatedAt)[0];if(!retry.length&&latest&&get(SUMMARY,latest.id).schema<SUMMARY_SCHEMA&&!isMeetingProcessing(scope,latest.id)&&aiStatus.ready&&writes()&&ctx.canWrite())row.append(button('Update summary',()=>act(()=>transcribe(latest.id,selector.preferred)),{disabled:busy}));
   if(retry.length&&aiStatus.ready&&ctx.canWrite())row.append(button('Create notes',()=>act(async()=>{for(const s of retry)await transcribe(s.id,selector.preferred);}),{disabled:busy,primary:card}));
  }
  if(audio.length){const text=soundText(),note=el('span',text,'muted meeting-notice meeting-audio');note.hidden=!text;row.append(note);}
  if(parts.some(s=>['queued','running'].includes(s.processing?.state)&&s.processing.origin!==installation))row.append(el('span','Notes are being made on your other device.','muted meeting-notice'));
  if(parts.some(fromWeb)&&!expected()&&(arriving||parts.some(s=>s.awaitsNotes))||arriving)row.append(el('span',arriving||(canWriteNotes()?'Notes start in a moment.':'Notes follow once transcription is ready here'+(parts.some(s=>s.syncAudio)?', or on another of your devices.':'.')),'muted meeting-notice meeting-arriving'));
  for(const s of parts)if(problem(s)||s.reason)row.append(el('span',problem(s)||SAID[s.reason]||s.reason,'muted meeting-notice meeting-problem'));
  return row;
 }
 // The whole transcript, with times that run on across every part.
 function transcriptLines(names=false){const out=[];let at=0;for(const x of finished()){for(const b of sortedRecords(records,TRANSCRIPT_BLOCKS,x.id))out.push({atMs:at+b.startMs,text:names?labelledText(b,records):b.text});at+=x.elapsedMs||0;}return out;}
 async function copyTranscript(){
  const lines=transcriptLines(true),info=meetingInfo(records),read={};
  await copyText(transcriptToCopy({title:info.title||read.title||'',participants:info.participants||read.participants||'',when:ctx.section.title.replace(/^Meeting · /,''),lines,language:NOTES_LANGUAGE}));status.textContent='Copied, instructions included.';
 }
 // A device that records and transcribes but does not summarise says so in one line.
 const writes=()=>aiStatus.textAvailable!==false,summaryHelp=()=>{const box=el('div',null,'meeting-help muted'),state=aiStatus.textState,s=ai?.state;
  if(state==='checking'){box.append(el('p','Checking…'));return box;}
  if(state==='download'&&s){
   if(s.progress)box.append(el('p','Downloading Gemma 4 · '+Math.floor(s.progress.loaded/Math.max(1,s.progress.total)*100)+'%. You can record meanwhile.'));
   else box.append(button('Download Gemma 4 · '+sizeText(s.remaining||s.bytes),()=>{void ai.download().catch(report);},{primary:true,disabled:busy}));
   if(s.problem)box.append(el('p',s.problem));return box;
  }
  box.append(el('p',(state==='off'?'Local AI is off on this device.':aiStatus.textReason)+' Use Copy transcript for ChatGPT or Claude.'));
  if(transcriptLines().length)box.append(button('Copy transcript',()=>void act(copyTranscript,{rendered:false}),{primary:true}));return box;};
 async function pasteSummary(){
  let text=await readClipboard();if(text===null){const box=el('textarea');box.rows=8;box.placeholder='Paste the summary here';box.setAttribute('aria-label','Summary to paste');text=await askPerson('Paste the summary',[box],[['Cancel',()=>null],['Use it',()=>box.value,true]]);if(text===null)return;}
  if(!text.trim()){status.textContent='Copy the summary first.';return;}
  const target=finished()[finished().length-1],lines=transcriptLines(),transcript=lines.map(l=>l.text).join(' '),info=get(MEETING_INFO,HEADER)||{};if(!target)return;let doubt=suspicion(text,{transcript,title:info.title||''});
  const work=async generate=>{
   if(doubt&&generate&&/about this meeting/.test(doubt)&&!await modelDoubts(text,transcript,generate))doubt=null;
   if(doubt){const quote=el('blockquote');for(const l of firstLines(text))quote.append(el('p',l));const go=await askPerson('Is this the right text?',[el('p',doubt),quote],[['Cancel',()=>false],['Use it anyway',()=>true,true]]);if(!go)return null;}
   return filePasted(text,{generate,progress:p=>{status.textContent='Sorting the summary… '+(p.completed+1)+' of '+p.total;}});
  };
  // The local model is only opened when headings alone cannot settle it.
  const needsModel=aiStatus.ready&&writes()&&(/about this meeting/.test(doubt||'')||!/^\W*(key points|action items|open questions)\b/im.test(text));if(needsModel)status.textContent='Reading the summary…';
  const lists=needsModel?await withMeetingText({signal},work).catch(e=>{if(signal?.aborted)throw e;return work(null);}):await work(null);if(!lists){status.textContent='';return;}
  const {about,...points}=lists;
  if(!lists.keyPoints.length&&!lists.actions.length&&!lists.questions.length){status.textContent='No points were found in that text.';return;}
  await refreshRecords();await save(SUMMARY,target.id,{recordingId:target.id,schema:SUMMARY_SCHEMA,language:NOTES_LANGUAGE,generatedAt:Date.now(),pasted:true,suggestions:betterSuggestions(about,suggestions(points,lines)),...points});status.textContent='Summary added: '+[[lists.keyPoints,'key point'],[lists.actions,'action item'],[lists.questions,'open question']].map(([l,w])=>l.length+' '+w+(l.length===1?'':'s')).join(', ')+'.';
 }
 function renderSummary(){
  // The newest summary covers every part of the meeting.
  const all=finished().map(s=>get(SUMMARY,s.id)).filter(x=>x?.schema>=2).sort((a,b)=>b.generatedAt-a.generatedAt).slice(0,1),paste=finished().length&&ctx.canWrite()?[button('Paste summary',()=>void act(pasteSummary),{disabled:busy})]:[];if(paste[0])paste[0].title='Fill these lists from a summary you copied, for example from ChatGPT or Claude';
  const d=detail('Summary',true,...paste);
  if(!all.length){d.append(aiStatus.available&&!writes()?summaryHelp():el('p',sessionList().length?'The summary appears here when your notes are ready.':'Record a meeting to get a summary.','muted'));return d;}
  if(all.some(x=>x.partialAudio))d.append(el('p','Part of this recording is missing.','muted'));
  const shown=all[0];
  summaryEditor(shown,{parent:d,card,editable:ctx.canWrite(),report,save:async change=>{
   await saveOver(SUMMARY,shown.recordingId,change);
   // Drawn anew while this was being saved, the card shows the words from before: it is drawn once more.
   if(d.isConnected)drawn=mark(records);else owed=true;
  },note:text=>{status.textContent=text;}});
  return d;
 }
 // The words each line was drawn with. Leaving a line saves what someone typed, measured against those, onto the newest
 // words; a line that was only looked at saves nothing. What could not be saved stays on the page.
 const lineWas=new WeakMap(),unsaved=new Map();let lineJobs=Promise.resolve();
 function drawLine(p,text,was=text){if(p.textContent!==text)p.textContent=text;lineWas.set(p,was);}
 function leaveLine(p,id){
  const was=lineWas.get(p),value=normalizeText(p.textContent,6000),there=()=>{const line=body.querySelector('p[data-block="'+CSS.escape(id)+'"]');return line!==document.activeElement?line:null;};
  if(!value||value===normalizeText(was,6000)){unsaved.delete(id);drawLine(p,get(TRANSCRIPT_BLOCKS,id)?.text??was);return;}
  lineWas.set(p,value);
  lineJobs=lineJobs.then(async()=>{
   let both=false;const now=await saveOver(TRANSCRIPT_BLOCKS,id,old=>{if(!old)throw Error('This line was removed elsewhere.');const merged=mergeText(was,old.text,value);both=merged.both;return merged.text===old.text?null:{...old,text:merged.text,edited:true};});
   unsaved.delete(id);const line=there();if(line)drawLine(line,now.text);drawn=mark(records);if(both)status.textContent=BOTH_KEPT;
  }).catch(e=>{unsaved.set(id,{value,was});const line=there();if(line)drawLine(line,value,was);report(e);});
 }
 function renderTranscript(){
  const sessions=finished().map(s=>({s,blocks:sortedRecords(records,TRANSCRIPT_BLOCKS,s.id)})).filter(x=>x.blocks.length),copy=sessions.length?[button('Copy transcript',()=>void act(copyTranscript,{rendered:false}))]:[];if(copy[0])copy[0].title='Copy it with the instructions, ready to paste into ChatGPT or Claude';
  const blocks=sessions.flatMap(s=>s.blocks);
  const editSpeaker=block=>void act(()=>speakerDialog({block,blocks,records,ask:askPerson,save,signal}));
  if(blocks.length&&ctx.canWrite())copy.unshift(button('Speakers',()=>editSpeaker(null)));
  const d=detail('Transcript',false,...copy);
  if(!sessions.length){d.append(el('p',sessionList().length?'The transcript appears here when your notes are ready.':'Record a meeting to get a transcript.','muted'));return d;}
  const note=untranslatedNote(blocks,{writes:writes(),state:aiStatus.textState});
  if(note){
   const box=el('div',null,'meeting-help muted meeting-not-english'),waiting=sessions.filter(x=>x.blocks.some(b=>b.untranslated&&!b.edited)&&!isMeetingProcessing(scope,x.s.id));box.append(el('p',note));
   if(writes()&&aiStatus.ready&&ctx.canWrite()&&waiting.length)box.append(button('Translate',()=>act(async()=>{for(const {s} of waiting)await transcribe(s.id,selector.preferred);}),{disabled:busy}));d.append(box);
  }
  const text=el('div',null,'meeting-transcript'),offset=new Map();let elapsed=0;for(const s of finished()){offset.set(s.id,elapsed);elapsed+=s.elapsedMs||0;}
  for(const {s,blocks} of sessions){
   for(const b of blocks){
    const p=el('p'),waits=unsaved.get(b.id);drawLine(p,waits?.value??b.text,waits?.was??b.text);p.dataset.block=b.id;if(b.untranslated&&!b.edited){p.title='This part is not translated yet.';p.classList.add('meeting-untranslated');}
    if(ctx.canWrite()){p.contentEditable='plaintext-only';p.spellcheck=false;p.setAttribute('role','textbox');p.setAttribute('aria-multiline','true');p.setAttribute('aria-label','Transcript at '+clock(offset.get(s.id)+b.startMs));
     p.onblur=()=>leaveLine(p,b.id);}
    const line=el('div',null,'meeting-line'),at=button(clock(offset.get(s.id)+b.startMs),()=>void play(body.querySelector('.meeting-recording'),{id:s.id,ms:b.startMs}).catch(report),{disabled:!hasAudio(s)});at.className='meeting-time';at.title='Play from here';const who=speakerOf(b,records),words=el('div',null,'spoken-words');
    if(ctx.canWrite()){
     const label=button(who.name||'Unassigned',()=>editSpeaker(b));
     label.className='speaker-label';label.title=who.suggested?'Suggested speaker. Tap to correct.':'Assign or rename speaker';
     words.append(label);
    }else if(who.name)words.append(el('strong',who.name,'speaker-label'));
    words.append(p);line.append(at,words);text.append(line);
   }
  }
  d.append(text);return d;
 }
 // What is on the page, so that news which could not be drawn when it came is drawn later: it came while someone
 // edited the transcript or listened, or in the same moment as something saved here.
 let drawn='',owed=false,seenRevision=-1,couldWrite=null,askAgain=0;
 const mark=r=>JSON.stringify([RECORDINGS,TRANSCRIPT_BLOCKS,SUMMARY,DELETED,SPEAKERS,MEETING_INFO].map(c=>r[c]||{}).concat([[...new Set(Object.values(r[CHUNKS]||{}).map(c=>c.recordingId))]]));
 const held=()=>body.contains(document.activeElement)&&document.activeElement?.isContentEditable||body.querySelector('audio')&&!body.querySelector('audio').paused;
 function catchUp(){
  if(disposed||busy)return;const revision=ctx.recordsRevision?.()??0;
  if(revision!==seenRevision){seenRevision=revision;if(mark(ctx.records||records)!==drawn){records=structuredClone(ctx.records||records);header.sync();owed=true;}}
  // Whether this notebook can be edited may settle after the meeting was drawn; so may the engine.
  if(couldWrite!==ctx.canWrite())owed=true;
  if(aiStatus.unsure&&Date.now()>askAgain){askAgain=Date.now()+5000;void follow(getMeetingAIStatus({signal}));}
  if(owed&&!held())render();
 }
 function render(){
  if(disposed)return;
  // Never rebuild while the user is editing the transcript or listening.
  if(held()){owed=true;body.querySelector('.meeting-bar')?.replaceWith(renderRecorder());return;}
  owed=false;couldWrite=ctx.canWrite();header.sync();drawn=mark(records);
  const open=[...body.querySelectorAll(':scope > details')].map(x=>x.open);
  body.replaceChildren(...(card?[renderRecorder(),renderPlayback(),renderSummary(),renderTranscript()]:[renderRecorder(),renderSummary(),renderTranscript(),renderPlayback()]));
  [...body.querySelectorAll(':scope > details')].forEach((d,i)=>{if(open[i]!=null)d.open=open[i];});
 }
 let processingRefresh=null,lastStep='';
 const reload=(wait=900)=>{if(!wait){clearTimeout(processingRefresh);processingRefresh=null;}if(!processingRefresh)processingRefresh=setTimeout(()=>{processingRefresh=null;void (async()=>{try{await assert();await ctx.refresh?.();await assert();records=structuredClone(ctx.records||records);if(ended){progress=null;ended=false;}render();}catch(e){if(ended){progress=null;ended=false;}report(e);}})();},wait);};
 const processingEvent=event=>{const p=event.detail;if(disposed||p?.docId!==ctx.doc.id||p?.sectionId!==ctx.section.id)return;
  noteStage(p);if(/attention/.test(p.stage||''))status.textContent=p.stage;
  // The bar moves by itself. The card is read again only when something new may be on it.
  const step=p.stage+'|'+p.completed+'|'+p.recordingId;if(step!==lastStep){lastStep=step;reload(ended?0:900);}
 };
 window.addEventListener('som-meeting-processing',processingEvent);const stopChanges=ctx.subscribeChanges?.(()=>{records=structuredClone(ctx.records||records);header.sync();render();});
 render();void recover();scheduleAutomatic();timer=setInterval(()=>{void recover();scheduleAutomatic();catchUp();lookForSound();},1800);
 // Models come and go beside sign-in while this meeting is open.
 let seenAI='',shownAI='';const markAI=()=>{const s=ai.state;return [s.on,s.textReady,s.ready,s.speech.ready,s.removing].join();},onAI=()=>{if(disposed)return;const now=markAI();if(now===seenAI){const at=[ai.state.progress,ai.state.speech.progress].map(p=>p?Math.floor(p.loaded/Math.max(1,p.total)*100):'').join()+ai.state.speech.waiting+ai.state.problem+ai.state.speech.problem;if(!busy&&at!==shownAI){shownAI=at;render();}return;}seenAI=now;void follow(getMeetingAIStatus({signal}));},follow=p=>p.then(next=>{if(disposed||aiStatus.ready&&!next.ready&&/busy/i.test(next.reason||''))return;aiStatus=next;auto={...auto,enabled:next.ready};render();scheduleAutomatic();}).catch(report);
 if(ai){seenAI=markAI();if(aiStatus===CHECKING)void follow(fullStatus);}const stopAI=ai?.onChange(onAI);
 const offlineSync=()=>{if(!disposed&&ctx.embedded!==true){for(const s of sessionList())if(s.syncAudio&&!activeState(s.state)){if(get(DELETED,s.id))void trackStorage(()=>audioCloud(s.id,true).then(({cloud})=>cloud.eraseRemote(s.id))).catch(report);else void syncAudio(s.id);}}};
 const soundEvent=event=>{const p=event.detail;if(!disposed&&p?.docId===ctx.doc.id&&p.sectionId===ctx.section.id)noteAudio(p.recordingId,p);};window.addEventListener('som-meeting-audio',soundEvent);
 window.addEventListener('online',offlineSync);if(navigator.onLine)void offlineSync();
 // Paint elapsed time independently of journal and cloud I/O.
 const recordingClock=setInterval(()=>{
  const a=activeCapture();if(!a||a.invalidated||a.id!==selected||a.docId!==ctx.doc.id||a.sectionId!==ctx.section.id)return;
  const node=body.querySelector('.meeting-timer');if(node)node.textContent=fmt(a.capture.status().elapsedMs);
 },400);
 const cleanup=()=>{if(disposed)return;disposed=true;clearInterval(recordingClock);clearInterval(timer);clearTimeout(inkTimer);clearTimeout(autoTimer);clearTimeout(processingRefresh);window.removeEventListener('som-meeting-processing',processingEvent);stopChanges?.();stopAI?.();unsubscribeInk?.();window.removeEventListener('online',offlineSync);window.removeEventListener('som-meeting-audio',soundEvent);resetPlayback();const active=activeCapture();
  if(active?.docId===ctx.doc.id&&active.id===selected){const journal=active.journal;if(journal&&markers.length){while(markers.length){const batch=markers.splice(0,20),first=batch[0];void journal.putInk(uid(),{recordingId:first.recordingId,startMs:first.atMs,markers:batch}).catch(()=>{});}}if(!journal&&!capture.native)void stopActive(active.scope,selected).catch(()=>{});}
  records={};markers=[];root.replaceChildren();
 };signal?.addEventListener('abort',cleanup,{once:true});return cleanup;
}
