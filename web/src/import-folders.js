// The folder rule of the notes and Obsidian imports (loaded early with Obsidian, so it is not named notes-import): every note goes into the folder that held it, however deep that was. Folders that
// share a name are told apart by the folder they were in, then by the account, then by a number. Nothing else is in here.
export const MAX_NAME=80;
const cut=s=>s.replace(/\s+/g,' ').trim().slice(0,MAX_NAME).trim(),numbered=(name,n)=>cut(name.slice(0,MAX_NAME-String(n).length-1))+' '+n;
const stem=name=>name.replace(/\.[^.]+$/,'');
const withNote=(name,note)=>{const n=cut(note).slice(0,Math.floor(MAX_NAME/2)).trim();return cut(name.slice(0,MAX_NAME-n.length-3))+' ('+n+')';};
/**
 * notes: [{path:[folder,…],title,account?}] → the same order of {folder,title}.
 * root: what was chosen. zip: it was a zip. book: the chosen file is itself a notebook, so its name is the folder of everything in it.
 */
export function placeNotes(notes,{root='',zip=false,book=false}={}){
 const name=zip||book?stem(root):root,rows=notes.map(n=>({...n,path:n.path.filter(Boolean)}));
 if(book)for(const r of rows)r.path.unshift(name);
 else{
  // A zip often wraps everything in one folder of its own name. That is only a wrapper when it holds folders itself.
  if(zip&&rows.length&&rows.every(r=>r.path[0]===name)&&rows.some(r=>r.path.length>1))for(const r of rows)r.path.shift();
  // What was chosen only holds the others, unless there are no others.
  if(name&&rows.every(r=>!r.path.length))for(const r of rows)r.path=[name];
 }
 const places=new Map(),key=r=>(r.account||'')+'\n'+r.path.join('\n');
 for(const r of rows)if(r.path.length&&!places.has(key(r)))places.set(key(r),{own:r.path.at(-1),above:r.path.at(-2)||'',account:r.account||''});
 const count=(list,f)=>{const m=new Map();for(const p of list)m.set(f(p),(m.get(f(p))||0)+1);return m;};
 const same=count(places.values(),p=>cut(p.own)),label=new Map();
 for(const [k,p] of places){
  let out=cut(p.own);
  if(same.get(out)>1){
   // The folder above says where it was; the account says whose it was when the folder above is the same or missing.
   const alike=[...places.values()].filter(q=>cut(q.own)===out),aboveTells=p.above&&alike.filter(q=>q.above===p.above).length===1,accountTells=p.account&&alike.filter(q=>q.account===p.account).length===1;
   out=aboveTells?withNote(out,p.above):accountTells?withNote(out,p.account):p.above?withNote(out,p.above):p.account?withNote(out,p.account):out;
  }
  label.set(k,out);
 }
 const taken=new Set(),names=new Map();
 for(const [k] of places){const wanted=label.get(k);let out=wanted;for(let n=2;taken.has(out);n++)out=numbered(wanted,n);taken.add(out);names.set(k,out);}
 return rows.map(r=>({folder:r.path.length?names.get(key(r)):'',title:r.title}));
}
/** Notebooks in one folder that share a name are told apart by a number. */
export function tellApart(titles){
 const taken=new Set();return titles.map(t=>{let title=t;for(let i=2;taken.has(title);i++)title=t+' '+i;taken.add(title);return title;});
}
