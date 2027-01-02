// Reads the chosen files away from the screen. It is asked for one thing at a time and never changes a file; if one
// takes too long, the page ends this worker and starts another.
import {openZip,ZIP_LIMITS} from './notes-import-zip.js';
import {parseSamsungNote} from './samsung-notes-reader.js';
const ONE=/\.one$/i,PACKAGE=/\.onepkg$/i,ZIP=/\.zip$/i,SAMSUNG=/\.sdocx$/i,BIN=/^OneNote_RecycleBin$/i,text=new TextDecoder();
const split=name=>name.split(/[\\/]/).filter(Boolean),stem=name=>name.replace(/\.[^.]+$/,''),hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
const hash=async v=>hex(await crypto.subtle.digest('SHA-256',typeof v==='string'?new TextEncoder().encode(v):v));
let wasm=null,open=null,inner=null;
async function oneNote(){
 if(wasm)return wasm;
 const answer=await fetch(new URL('../vendor/onenote/onenote-reader.wasm',import.meta.url)).catch(()=>null);if(!answer?.ok)throw Object.assign(Error('The OneNote reader could not be loaded. Check your connection and try again.'),{away:true});
 wasm=(await WebAssembly.instantiate(await answer.arrayBuffer(),{})).instance.exports;return wasm;
}
const answer=(x,code)=>{const b=new Uint8Array(x.memory.buffer,x.answer(),x.answer_size()).slice();if(code)throw Error(text.decode(b));return b;};
// Making room can move the memory, so its address is asked for first.
function give(x,bytes){const at=x.input(bytes.length);new Uint8Array(x.memory.buffer,at,bytes.length).set(bytes);}
/** The notes inside one chosen file, without reading them yet. A package inside a zip is opened too. */
async function list({kind,name,file,limit}){
 open=null;inner=null;note=null;wasm?.finish_file();if(file.size>limit)throw Error('too large');
 const limits={...ZIP_LIMITS,one:Math.min(limit,ZIP_LIMITS.one)},single=async()=>new Uint8Array(await file.arrayBuffer()),notes=[];
 if(kind==='samsung'){
  if(SAMSUNG.test(name))notes.push({path:[],title:stem(name),read:single});
  else if(ZIP.test(name))for(const e of await openZip(file,limits))if(SAMSUNG.test(e.name))notes.push({path:e.path,title:stem(e.name),locked:e.locked,read:e.read});
 }else{
  const x=await oneNote(),pack=async(path,name,read)=>{
   give(x,await read());const rows=JSON.parse(text.decode(answer(x,x.open_package()))),book=stem(name);inner=read;
   rows.forEach((row,index)=>{const parts=split(row.name),last=parts.pop();if(ONE.test(last||'')&&!parts.some(p=>BIN.test(p)))notes.push({path,book,groups:parts,title:stem(last),pack:read,index});});
  };
  if(PACKAGE.test(name))await pack([],name,single);else if(ONE.test(name))notes.push({path:[],title:stem(name),read:single});
  else if(ZIP.test(name)){
   const all=(await openZip(file,limits)).filter(e=>!e.path.some(p=>BIN.test(p)));
   // A notebook is the folder with OneNote's own table of contents, or else the top one. The zip itself may be it.
   const first=all.filter(e=>ONE.test(e.name)||/\.onetoc2$/i.test(e.name)),wrapped=first.length&&first.every(e=>e.path[0]===stem(name))&&!first.some(e=>e.path.length===1),skip=wrapped?1:0,itself=first.some(e=>e.path.length===skip);
   for(const e of all){
    if(PACKAGE.test(e.name)){try{await pack([],e.name,e.read);}catch{notes.push({path:[],title:stem(e.name),bad:true});}}
    else if(ONE.test(e.name)){const parts=e.path.slice(skip),book=itself?stem(name):parts.shift();notes.push({path:[],book,groups:parts,title:stem(e.name),locked:e.locked,read:e.read});}
   }
  }
 }
 open=notes;
 return notes.map(({path,book,groups=[],title,locked,bad})=>({path:book?[book]:path,inside:[...groups],group:groups.at(-1)||'',title,locked:!!locked,bad:!!bad}));
}
async function section(n){
 const x=await oneNote();
 if(n.pack){if(inner!==n.pack){give(x,await n.pack());answer(x,x.open_package());inner=n.pack;}return [x,JSON.parse(text.decode(answer(x,x.open_entry(n.index))))];}
 give(x,await n.read());return [x,JSON.parse(text.decode(answer(x,x.open_section())))];
}
async function samsung(n){
 const entries=await openZip(new Blob([await n.read()])),at=name=>entries.find(e=>[...e.path,e.name].join('/')===name),body=at('note.note');
 if(entries.some(e=>e.locked))throw Object.assign(Error('locked'),{name:'Locked'});if(!body)throw Error('not a note');
 const buffer=async e=>e?(await e.read()).buffer:undefined,pages=new Map();for(const e of entries)if(!e.path.length&&/\.page$/i.test(e.name))pages.set(stem(e.name),await buffer(e));
 const note=parseSamsungNote({note:await buffer(body),mediaInfo:await buffer(at('media/mediaInfo.dat')),pageOrder:await buffer(at('pageIdInfo.dat')),pages});
 return {note,media:name=>at('media/'+name)};
}
const sizes=o=>JSON.stringify(o,(k,v)=>k==='warnings'?undefined:v instanceof Map?[...v]:v);
const ops={
 list,
 /** What one note is called, what it holds and whether it can be read. */
 async check({index}){
  const n=open[index];
  if(current==='onenote'){const [,s]=await section(n);let blobs=0;const walk=o=>{if(Array.isArray(o))o.forEach(walk);else if(o&&typeof o==='object'){if(o.blob!==undefined)blobs++;Object.values(o).forEach(walk);}};walk(s.pages);return {title:n.title,hash:await hash(sizes(s)+blobs),pages:Math.max(1,s.pages?.length||0)};}
  const {note}=await samsung(n);return {title:note.title||n.title.replace(/_\d{6}_\d{6}$/,''),hash:await hash(sizes(note)),partly:note.unsupportedPages>0};
 },
 async read({index}){if(current==='onenote'){const [,s]=await section(open[index]);return {section:s};}const s=await samsung(open[index]);note=s;return {note:s.note};},
 /** A picture or file of the note read last. */
 async blob({blob}){if(current==='onenote'){const x=await oneNote();return answer(x,x.open_blob(blob));}const e=note?.media(blob);if(!e)throw Error('no picture');return e.read();},
};
let note=null,current='';
self.onmessage=async({data:{id,op,...rest}})=>{
 if(op==='list')current=rest.kind;
 try{const result=await ops[op](rest);self.postMessage({id,result},result instanceof Uint8Array?[result.buffer]:[]);}
 catch(e){self.postMessage({id,error:String(e?.message||e),locked:e?.name==='Locked'||/encrypt/i.test(e?.message||''),away:!!e?.away,dead:e instanceof WebAssembly.RuntimeError});}
};
