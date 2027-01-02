// Runs a notes import: looks through the chosen files, then brings the notes in one at a time. It can be stopped or cut
// off anywhere and run again: what is complete is left alone, and what was cut off is finished.
import {placeNotes,tellApart} from './notes-import-folders.js';
import {oneNoteSheets,oneNotePageTitle,samsungSheets,appleSheets,markdownSheets} from './notes-import-blocks.js';
import {prepareImage} from './objects.js';
import {rasterFile} from './obsidian-import.js';
import {ensureFonts,DEFAULT_FONT} from './fonts.js';
import {sha256} from './library.js';
export const GROUP=20,MAX_SHEETS=500,PATIENCE=60000,COMPUTER_LIMIT=500*1024*1024,PHONE_LIMIT=200*1024*1024;
const FILES={onenote:/\.(one|onepkg|zip)$/i,samsung:/\.(sdocx|zip)$/i,apple:/^Apple Notes$|\.(md|markdown|pdf)$/i},uuid=()=>crypto.randomUUID();
export const takes=(kind,name)=>FILES[kind].test(name);
export class NoSpace extends Error{}
const full=e=>e?.name==='QuotaExceededError'||/quota|not enough space|disk.*full/i.test(String(e?.message||''));
/** Asks the worker, and starts a new one when it does not answer in time or breaks down. */
export class NotesReader{
 constructor({make=()=>new Worker(new URL('./notes-import-worker.js',import.meta.url),{type:'module',name:'som-notes-import'}),patience=PATIENCE}={}){Object.assign(this,{make,patience,worker:null,waiting:new Map(),n:0});}
 ask(op,data={},transfer=[]){
  if(!this.worker){
   this.worker=this.make();this.worker.onmessage=({data})=>{const w=this.waiting.get(data.id);if(!w)return;this.waiting.delete(data.id);clearTimeout(w.timer);if('result' in data)w.ok(data.result);else{if(data.dead)this.end();w.no(Object.assign(Error(data.error),{locked:!!data.locked,lost:!!data.dead,away:!!data.away}));}};
   this.worker.onerror=e=>{e.preventDefault?.();this.end(Object.assign(Error('The reader stopped.'),{lost:true}));};
  }
  const id=++this.n;return new Promise((ok,no)=>{this.waiting.set(id,{ok,no,timer:setTimeout(()=>this.end(Object.assign(Error('This took too long.'),{lost:true})),this.patience)});this.worker.postMessage({id,op,...data},transfer);});
 }
 end(error=Object.assign(Error('Stopped'),{lost:true})){this.worker?.terminate();this.worker=null;const all=[...this.waiting.values()];this.waiting.clear();for(const w of all){clearTimeout(w.timer);w.no(error);}}
}
const stopped=signal=>{if(signal?.aborted)throw new DOMException('Stopped','AbortError');};
/**
 * What is in the chosen files. files: [{path:'Folder/Name.ext',read()}], root: the chosen folder's name, or ''.
 * → {notes:[{title,folder,file,index,key,hash,state}],locked,bad:[names],none}. state: 'new', 'changed', 'here' or 'rest' (was cut off).
 */
export async function lookThrough({kind,files,root='',zip=false,library,reader,limit=COMPUTER_LIMIT,signal,onProgress=()=>{}}){
 const mine=files.filter(f=>takes(kind,f.path)),notes=[],bad=[],sets=[];let locked=0,opened=0;
 // A folder that holds the notes themselves. Zips and notebooks bring their own folders.
 const loose=[];
 for(const [i,f] of mine.entries()){
  stopped(signal);onProgress(i,mine.length);const parts=f.path.split('/'),name=parts.pop();let rows;
  const list=async()=>reader.ask('list',{kind,name,path:f.path,file:await f.read(),limit});
  try{rows=await list();opened++;}catch(e){stopped(signal);if(full(e))throw new NoSpace();if(e.away)throw e;bad.push(name);continue;}
  const set=[];
  for(const [index,row] of rows.entries()){
   stopped(signal);if(row.locked){locked++;continue;}if(row.bad){bad.push(row.title);continue;}
   try{const seen=await reader.ask('check',{index});set.push({file:f,name,index,path:kind==='onenote'?[...row.path,...(row.inside||[]),seen.title||row.title]:[...(kind==='samsung'&&!/\.zip$/i.test(name)?parts:[]),...row.path],pages:seen.pages||1,group:row.group,account:row.account,title:seen.title||row.title,hash:seen.hash,partly:!!seen.partly,key:row.key||[...parts,...(/\.(one|sdocx)$/i.test(name)?[]:[name.replace(/\.[^.]+$/,'')]),...row.path,...row.inside,row.title].join('/')});}
   catch(e){stopped(signal);if(e.locked)locked++;else bad.push(row.title);if(e.lost)await list().catch(()=>{});}
  }
  if(kind==='samsung'&&/\.zip$/i.test(name))sets.push([set,{root:name,zip:true}]);else loose.push(...set);
 }
 sets.push([loose,{root:kind==='onenote'?'':root,zip}]);
 const have=new Map();for(const d of await library.list())if(d.source?.notesImport?.from===kind)have.set(d.source.notesImport.key,[...(have.get(d.source.notesImport.key)||[]),d]);
 for(const [set,how] of sets){
  const placed=placeNotes(set.map(n=>({path:n.path,title:n.title,account:n.account})),how),named=set.map((n,i)=>({...n,...placed[i]}));
  for(const n of named){
   const old=have.get(n.key)||[],same=old.filter(d=>d.source.notesImport.hash===n.hash);
   notes.push({...n,state:same.length?same.every(d=>d.source.notesImport.done)?'here':'rest':old.length?'changed':'new'});
  }
 }
 return {notes,locked,bad,none:!opened||!notes.length&&!locked&&!bad.length};
}
const strokesFor=(doc,page,strokes)=>{const time=Date.now();return strokes.map((stroke,i)=>{const id=uuid();return {id,doc,page,time:time+i,kind:'add',stroke:{id,...stroke}};});};
/**
 * Brings the notes in. file(rows) puts up to 20 of them into their folders; importPdf(title,bytes,source) keeps an attached PDF.
 * A notebook is marked complete only once its words, pictures, ink and folder are saved.
 */
export async function bringIn({kind,notes,library,ink,reader,file,importPdf,template,paper,limit=COMPUTER_LIMIT,signal,onProgress=()=>{}}){
 await ensureFonts([DEFAULT_FONT,'mono']);const ctx=document.createElement('canvas').getContext('2d'),todo=notes.filter(n=>n.state!=='here'),result={imported:0,total:todo.reduce((a,n)=>a+(n.pages||1),0),failed:[],partly:[],files:0,pictures:0,stopped:false};
 const today=new Date().toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'});let open=null,group=[];
 const settle=async()=>{if(!group.length)return;const rows=group;group=[];await file(rows.flatMap(r=>r.docs.map(id=>({id,folder:r.folder}))));for(const r of rows)if(!r.broken)for(const id of r.docs){const d=await library.get(id);if(d&&!d.deleted&&!d.trashed&&d.source?.notesImport&&!d.source.notesImport.done)await library.update(id,{source:{...d.source,notesImport:{...d.source.notesImport,done:true}}});}};
 const reopen=async n=>{if(open===n.file)return;open=null;await reader.ask('list',{kind,name:n.name,path:n.file.path,file:await n.file.read(),limit});open=n.file;};
 try{
  for(const [i,n] of todo.entries()){
   if(signal?.aborted)break;onProgress(i,todo.length,n.title);const docs=[];
   try{
    await reopen(n);const got=await reader.ask('read',{index:n.index}),mark={from:kind,key:n.key,hash:n.hash,done:false},title=n.state==='changed'?n.title+' ('+today+')':n.title;
    const prepared=new Map(),picture=async(blob,name=String(blob))=>{const k=String(blob);if(!prepared.has(k))prepared.set(k,(async()=>{try{const bytes=await reader.ask('blob',{blob});const file=new File([bytes],name);return await prepareImage(file).catch(async e=>{if(full(e)||!/\.\w+$/.test(name))throw e;return prepareImage(await rasterFile(file));});}catch(e){if(e.lost){open=null;throw e;}return null;}})());return prepared.get(k);};
    // The PDF is its own notebook in the same folder, known by the note it came with.
    const pdf=async(blob,name)=>{try{const key=n.key+'/'+name,old=(await library.list()).find(d=>d.source?.notesImport?.key===key&&d.source.notesImport.from===kind),bytes=await reader.ask('blob',{blob}),hash=await sha256(bytes);if(old?.source.notesImport.hash===hash){if(!old.source.notesImport.done)docs.push(old.id);return true;}docs.push((await importPdf(name.replace(/\.pdf$/i,''),bytes,{notesImport:{from:kind,key,hash,done:false}})).id);return true;}catch(e){if(e.lost){open=null;throw e;}return false;}};
    const before=n.state==='rest'?(await library.list()).filter(d=>d.source?.notesImport?.key===n.key&&d.source.notesImport.hash===n.hash&&d.source.notesImport.from===kind):[];
    // Saves one notebook, in parts of MAX_SHEETS pages. What a cut-off import already saved is used again.
    const save=async(made,title,mark,mine)=>{
     for(let from=0,part=1;from<made.sheets.length;from+=MAX_SHEETS,part++){
      const sheets=made.sheets.slice(from,from+MAX_SHEETS),used=new Set(sheets.flatMap(s=>s.objects).map(o=>o.assetHash).filter(Boolean));
      const doc=mine.find(d=>(d.source.notesImport.part||1)===part)||await library.createFilledNotebook(part>1?title+' '+part:title,sheets.map(s=>s.objects),{template,paper,source:{notesImport:{...mark,...(part>1?{part}:{})}},assets:new Map([...made.assets].filter(([hash])=>used.has(hash)))});
      docs.push(doc.id);const pages=(await library.get(doc.id)).pages;
      for(const [p,sheet] of sheets.entries())if(sheet.strokes.length&&pages[p]&&!(await ink.getOperations(doc.id,pages[p].id)).length)await ink.importPageOperations(doc.id,pages[p].id,strokesFor(doc.id,pages[p].id,sheet.strokes));
     }
     result.pictures+=made.left.pictures;result.files+=made.left.files.length;
    };
    // A OneNote section is a folder, and each of its pages a notebook. A section cut off by an older version stays one notebook.
    if(got.section&&!before.some(d=>!d.source.notesImport.page)){
     const titles=tellApart(got.section.pages.map((p,i)=>oneNotePageTitle(p)||'Page '+(i+1)));let cut=false;
     for(const [i,page] of got.section.pages.entries()){
      if(signal?.aborted){cut=true;break;}
      const made=await oneNoteSheets(ctx,{...got.section,pages:[page]},{picture,pdf,signal});if(signal?.aborted){cut=true;break;}
      await save(made,n.state==='changed'?titles[i]+' ('+today+')':titles[i],{...mark,page:i+1},before.filter(d=>d.source.notesImport.page===i+1));result.imported++;
     }
     if(cut){group.push({docs,folder:n.folder,broken:true});break;}
     if(n.partly)result.partly.push(n.title);
    }else{
     const made=got.section?await oneNoteSheets(ctx,got.section,{picture,pdf,signal}):got.apple?await appleSheets(ctx,got.apple,{picture,pdf}):got.markdown?await markdownSheets(ctx,got.markdown,{picture}):got.pdf?{sheets:[],assets:new Map(),left:{pictures:0,files:[]}}:await samsungSheets(ctx,got.note,{picture});if(signal?.aborted&&kind==='onenote'){group.push({docs,folder:n.folder});break;}
     if(got.pdf)docs.push((before[0]||await importPdf(title,await reader.ask('blob',{blob:'self'}),{notesImport:mark})).id);
     await save(made,title,mark,before);
     result.imported+=got.section?n.pages||1:1;if(n.partly)result.partly.push(n.title);
    }
   }catch(e){
    if(full(e))throw new NoSpace();if(e.lost)open=null;if(signal?.aborted)break;
    result.failed.push(n.title);console.error(e);if(docs.length)group.push({docs,folder:n.folder,broken:true});continue;
   }
   group.push({docs,folder:n.folder});if(group.length>=GROUP)await settle();
  }
 }catch(e){if(!(e instanceof NoSpace))throw e;result.full=true;}
 finally{await settle().catch(e=>{if(full(e))result.full=true;else throw e;});}
 return {...result,stopped:!!signal?.aborted};
}
