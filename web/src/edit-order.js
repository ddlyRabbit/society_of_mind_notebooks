// Ink and typed items keep their own histories. This remembers the order they
// were made in, so one Undo takes back whatever came last, and several changes
// made as one (turning handwriting into text) come back together. A notebook is
// one sheet: the order is the same on all of its pages.
const book=doc=>String(doc).split(':')[0];
export class EditOrder{
 constructor({ink,history}){
  this.past=[];this.future=[];this.group=null;this.touched=new Set();
  for(const name of ['addStroke','addStrokes','erase','replaceStrokes']){const run=ink[name].bind(ink);ink[name]=async(...a)=>{const out=await run(...a);if(Array.isArray(out)?out.length:out)this.note('ink',a[0],a[1]);return out;};}
  const record=history.record.bind(history);history.record=(doc,page,before,after)=>{const size=()=>history._state(doc,page).past,was=size().at(-1);record(doc,page,before,after);if(size().at(-1)!==was)this.note('object',doc,page);};
 }
 note(kind,doc,page){this.past.push({kind,doc,page,group:this.group});if(this.past.length>400)this.past.shift();this.future=this.future.filter(e=>book(e.doc)!==book(doc));this.touched.add(book(doc));}
 /** Has anything been done in this notebook since it was opened here? */
 knows(doc){return this.touched.has(book(doc));}
 /** Was this page made by the change that was made last? */
 madeWithLast(page){const {group}=this.past.at(-1)||{};return !!group&&this.past.some(e=>e.group===group&&e.kind?.addedPage===page);}
 /** Several changes as one step. One inside another belongs to it. */
 async together(run){if(this.group)return run();const mine=this.group={};try{return await run();}finally{if(this.group===mine)this.group=null;}}
 /** apply(kind, page) does one step, on whichever page it was made. Returns false when this notebook has nothing noted. */
 async step(redo,docs,apply){
  const from=redo?this.future:this.past,to=redo?this.past:this.future,start=from.findLastIndex(e=>docs.includes(e.doc));if(start<0)return false;const {group}=from[start],member=()=>group?from.findLastIndex(e=>e.group===group):-1;
  let i=group?member():start;do{const [entry]=from.splice(i,1);await apply(entry.kind,entry.page);to.push(entry);i=member();}while(i>=0);
  return true;
 }
}
