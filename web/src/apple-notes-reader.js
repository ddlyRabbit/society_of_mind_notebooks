// Reads Apple Notes: a Mac's whole library through our Mac app, or the Markdown files Notes exports anywhere else.
// How a note and a table are kept comes from Obsidian's importer (MIT, Copyright (c) 2023 Obsidian), which builds on
// apple_cloud_notes_parser (MIT, Copyright (c) 2019 Three Planets Software).
import {openZip} from './notes-import-zip.js';
import {parseMarkdown,planVault} from './obsidian-import.js';
const utf8=new TextDecoder(),hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join(''),hash=async v=>hex(await crypto.subtle.digest('SHA-256',typeof v==='string'?new TextEncoder().encode(v):v));
const stem=name=>name.replace(/\.[^.]+$/,''),damaged=()=>{throw Error('This note is damaged.');};
/** The fields of one stored message: number → [values]. Nothing is trusted to end where it says. */
function fields(b){
 const out=new Map();let at=0;const number=()=>{let n=0n,shift=0n;for(;;){if(at>=b.length||shift>63n)damaged();const x=b[at++];n|=BigInt(x&127)<<shift;if(x<128)return BigInt.asIntN(64,n);shift+=7n;}};
 while(at<b.length){
  const tag=Number(number()),id=tag>>>3,type=tag&7;let v;if(!id)damaged();
  if(type===0)v=Number(number());else{const n=type===2?Number(number()):type===1?8:type===5?4:-1;if(n<0||at+n>b.length)damaged();v=b.subarray(at,at+n);at+=n;}
  if(!out.has(id))out.set(id,[]);out.get(id).push(v);
 }
 return out;
}
const one=(f,id)=>f?.get(id)?.at(-1),sub=(f,id)=>{const b=one(f,id);return b instanceof Uint8Array?fields(b):null;},all=(f,id)=>(f?.get(id)||[]).filter(b=>b instanceof Uint8Array).map(fields),word=(f,id)=>{const b=one(f,id);return b instanceof Uint8Array?utf8.decode(b):'';},num=(f,id,none=0)=>{const n=one(f,id);return typeof n==='number'?n:none;};
/** → {text,runs:[{from,to,style,depth,done,bold,underline,link,thing:{key,type}}]} */
function noteOf(f){
 const text=word(f,2),runs=[];let at=0;
 for(const r of all(f,5)){
  const to=Math.min(text.length,at+Math.max(0,num(r,1))),p=sub(r,2),check=sub(p,5),weight=num(r,5),thing=sub(r,12);
  if(to>at)runs.push({from:at,to,style:num(p,1,-1),depth:Math.max(0,num(p,4)),done:num(check,2)===1,bold:weight===1||weight===3,underline:!!num(r,6),link:word(r,9),...(thing?{thing:{key:word(thing,1),type:word(thing,2)}}:{})});at=to;
 }
 return {text,runs};
}
export function readNote(bytes){const note=sub(sub(fields(bytes),2),3);if(!note)damaged();return noteOf(note);}
const inside=bytes=>{const d=sub(sub(fields(bytes),2),3);if(!d)damaged();return {things:all(d,3),keys:(d.get(4)||[]).map(b=>utf8.decode(b)),types:(d.get(5)||[]).map(b=>utf8.decode(b)),ids:(d.get(6)||[]).map(hex)};};
/** A table as rows of notes. People can write in it together, so rows and columns are found through what they point at. */
export function readTable(bytes){
 const {things,keys,types,ids}=inside(bytes),root=things.find(t=>types[num(sub(t,13),1)]==='com.apple.notes.ICTable');if(!root)return [];
 const at=ref=>things[num(ref,6,-1)],name=ref=>{const e=all(sub(at(ref),13),3)[0];return ids[num(sub(e,2),2,-1)];},pairs=d=>all(d,1).map(e=>[sub(e,1),sub(e,2)]);
 const order=o=>{const set=sub(sub(o,16),1),list=all(sub(set,1),2).map(a=>hex(one(a,2)||new Uint8Array())),places=new Map();for(const [k,v] of pairs(sub(set,2)))places.set(name(v),list.indexOf(name(k)));return {places,n:list.length};};
 let rows,columns,cells;for(const e of all(sub(root,13),3)){const o=at(sub(e,2)),key=keys[num(e,1,-1)];if(key==='crRows')rows=order(o);else if(key==='crColumns')columns=order(o);else if(key==='cellColumns')cells=o;}
 if(!rows||!columns||!cells||rows.n>5000||columns.n>500)return [];
 const out=Array.from({length:rows.n},()=>Array(columns.n).fill(null));
 for(const [c,v] of pairs(sub(cells,6))){const x=columns.places.get(name(c));if(!(x>=0))continue;for(const [r,cell] of pairs(sub(at(v),6))){const y=rows.places.get(name(r)),note=sub(at(cell),10);if(y>=0&&note)out[y][x]=noteOf(note);}}
 return out;
}
/** The pages of a scan, by the name of each picture. */
export const readScan=bytes=>inside(bytes).things.map(t=>word(sub(all(sub(t,13),3)[0],2),4)).filter(Boolean);
const first=text=>text.split('\n').map(l=>l.replace(/\ufffc/g,'').replace(/\s+/g,' ').trim()).find(Boolean)||'';

/** The library of this Mac. Answers the same questions as the reader of chosen files. library: what the Mac app's open() gave. */
export class AppleLibrary{
 constructor(bridge,{accounts,folders,notes}){Object.assign(this,{bridge,notes:[],things:new Map()});
  const folder=new Map(folders.map(f=>[f.id,f])),account=new Map(accounts.map(a=>[a.id,a.name||'']));
  for(const n of notes){
   const path=[];let f=folder.get(n.folder),out=false;const seen=new Set();let owner=null;
   while(f&&!seen.has(f.id)){seen.add(f.id);if(f.trash)out=true;if(f.name&&!f.smart)path.unshift(f.name);owner??=f.account;f=folder.get(f.parent);}
   if(!out)this.notes.push({id:n.id,key:n.key||'note '+n.id,path,account:account.get(owner)||'',title:(n.title||'').trim()||'Untitled',locked:n.locked});
  }
 }
 async read(n){
  const {data}=await this.bridge.note({id:n.id});if(!data)throw Error('This note has nothing in it.');const note=readNote(data),things=new Map();
  const collect=async note=>{for(const {thing} of note.runs)if(thing?.key&&!things.has(thing.key)){
   const t=await this.bridge.thing({key:thing.key});things.set(thing.key,t);if(!t?.data)continue;
   if(/table/.test(thing.type)){t.rows=readTable(t.data);for(const row of t.rows)for(const cell of row)if(cell)await collect(cell);}else if(/gallery/.test(thing.type))t.pages=readScan(t.data);delete t.data;
  }};
  await collect(note);return {note,things};
 }
 async ask(op,{index,blob}={}){
  if(op==='list')return this.notes.map(({path,account,title,locked,key})=>({path,account,title,locked,key,inside:[]}));
  if(op==='blob'){const scan=blob.startsWith('scan:'),got=await this.bridge.file({key:scan?blob.slice(5):blob,scan});if(!got)throw Error('no file');return got.bytes;}
  const n=this.notes[index],got=await this.read(n);if(op==='read')return {apple:got};
  return {title:first(got.note.text).slice(0,200)||n.title,hash:await hash(JSON.stringify([got.note,[...got.things].map(([k,t])=>[k,t&&{...t,id:0,file:0}])]))};
 }
 end(){void this.bridge.close().catch(()=>{});}
}
/** The files of a folder or a zip, for Markdown. A single zip may hold everything. → {files,root,zip} */
export async function markdownFiles(files,root=''){
 const out=[],zips=files.filter(f=>/\.zip$/i.test(f.path)),alone=zips.length===1&&files.length===1;
 for(const f of files){if(!/\.zip$/i.test(f.path)){out.push(f);continue;}for(const e of await openZip(await f.read()))out.push({path:[...(alone?[]:[stem(f.path.split('/').pop())]),...e.path,e.name].join('/'),read:async()=>new File([await e.read()],e.name)});}
 return {files:out.filter(f=>!f.path.split('/').some(p=>p.startsWith('.'))),root:alone?files[0].path:root,zip:alone};
}
/** Markdown files, with their pictures and PDFs beside them. Notes saves attached files in an Attachments folder next to
 * the notes, so a PDF there goes into the folder of its notes. */
export class MarkdownReader{
 constructor(files){this.plan=planVault(files);this.files=new Map(files.map(f=>[f.path,f]));this.open=null;}
 async ask(op,{file,path,blob}={}){
  if(op==='list'){this.open={path,bytes:new Uint8Array(await file.arrayBuffer())};const folders=path.split('/').slice(0,-1);if(/\.pdf$/i.test(path)&&/^Attachments$/i.test(folders.at(-1)||''))folders.pop();return [{path:folders,inside:[],title:stem(path.split('/').pop()),key:path}];}
  if(op==='blob'){const f=blob==='self'?this.files.get(this.open.path):this.plan.find(blob,this.open.path);if(!f)throw Error('no file');return new Uint8Array(await (await f.read()).arrayBuffer());}
  if(op==='check')return {hash:await hash(this.open.bytes)};
  return /\.pdf$/i.test(this.open.path)?{pdf:true}:{markdown:parseMarkdown(utf8.decode(this.open.bytes))};
 }
 end(){this.open=null;}
}
