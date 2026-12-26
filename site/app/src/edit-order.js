// Ink and typed items keep their own histories. This remembers the order they
// were made in, so one Undo takes back whatever came last, and several changes
// made as one (turning handwriting into text) come back together.
export class EditOrder{
 constructor({ink,history}){
  this.past=[];this.future=[];this.group=null;
  for(const name of ['addStroke','erase','replaceStrokes']){const run=ink[name].bind(ink);ink[name]=async(...a)=>{const out=await run(...a);if(Array.isArray(out)?out.length:out)this.note('ink',a[0],a[1]);return out;};}
  const record=history.record.bind(history);history.record=(doc,page,before,after)=>{const size=()=>history._state(doc,page).past,was=size().at(-1);record(doc,page,before,after);if(size().at(-1)!==was)this.note('object',doc,page);};
 }
 note(kind,doc,page){this.past.push({kind,doc,page,group:this.group});if(this.past.length>400)this.past.shift();this.future=this.future.filter(e=>e.page!==page);}
 async together(run){const mine=this.group={};try{return await run();}finally{if(this.group===mine)this.group=null;}}
 /** apply(kind) does one step. Returns false when this page has nothing noted. */
 async step(redo,docs,page,apply){
  const from=redo?this.future:this.past,to=redo?this.past:this.future,last=()=>from.findLastIndex(e=>e.page===page&&docs.includes(e.doc));let i=last();if(i<0)return false;const {group}=from[i];
  do{const [entry]=from.splice(i,1);await apply(entry.kind);to.push(entry);i=last();}while(group&&i>=0&&from[i].group===group);
  return true;
 }
}
