// The folder rule of the notes import: every note goes into its top folder, however deep it was. Nothing else is in here.
export const MAX_NAME=80;
const cut=s=>s.replace(/\s+/g,' ').trim().slice(0,MAX_NAME).trim(),numbered=(name,n)=>cut(name.slice(0,MAX_NAME-String(n).length-1))+' '+n;
const stem=name=>name.replace(/\.[^.]+$/,'');
/**
 * notes: [{path:[folder,…],title,group?,account?}] → the same order of {folder,title}.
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
 const tops=new Map(),key=r=>(r.account||'')+'\n'+r.path[0];
 for(const r of rows)if(r.path[0]&&!tops.has(key(r)))tops.set(key(r),{top:r.path[0],account:r.account||''});
 const same=new Map();for(const {top} of tops.values())same.set(top,(same.get(top)||0)+1);
 const taken=new Set(),names=new Map();
 for(const [k,{top,account}] of tops){const wanted=same.get(top)>1&&account?cut(top.slice(0,MAX_NAME-account.length-3))+' ('+account+')':cut(top);let out=wanted;for(let n=2;taken.has(out);n++)out=numbered(wanted,n);taken.add(out);names.set(k,out);}
 return rows.map(r=>({folder:r.path[0]?names.get(key(r)):'',title:r.title}));
}
/** Sections of one notebook that share a name are told apart by the group they were in, and then by a number. */
export function tellApart(notes){
 const k=(folder,title)=>folder+'\n'+title,count=new Map();for(const n of notes)count.set(k(n.folder,n.title),(count.get(k(n.folder,n.title))||0)+1);
 const taken=new Set();return notes.map(n=>{const first=count.get(k(n.folder,n.title))>1&&n.group?n.title+' ('+n.group+')':n.title;let title=first;for(let i=2;taken.has(k(n.folder,title));i++)title=first+' '+i;taken.add(k(n.folder,title));return {...n,title};});
}
