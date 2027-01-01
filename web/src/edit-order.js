// Ink and typed items keep their own histories. This remembers the order they
// were made in, so one Undo takes back whatever came last, and several changes
// made as one (turning handwriting into text) come back together.
export class EditOrder{
 constructor({ink,history}){
  this.past=[];this.future=[];this.group=null;
  for(const name of ['addStroke','addStrokes','erase','replaceStrokes']){const run=ink[name].bind(ink);ink[name]=async(...a)=>{const out=await run(...a);if(Array.isArray(out)?out.length:out)this.note('ink',a[0],a[1]);return out;};}
  const record=history.record.bind(history);history.record=(doc,page,before,after)=>{const size=()=>history._state(doc,page).past,was=size().at(-1);record(doc,page,before,after);if(size().at(-1)!==was)this.note('object',doc,page);};
 }
 note(kind,doc,page){this.past.push({kind,doc,page,group:this.group});if(this.past.length>400)this.past.shift();const gone=new Set(this.future.filter(e=>e.page===page).map(e=>e.group).filter(Boolean));this.future=this.future.filter(e=>e.page!==page&&!gone.has(e.group));}
 /** Was this page made by the change that was made last? */
 madeWithLast(page){const {group}=this.past.at(-1)||{};return !!group&&this.past.some(e=>e.group===group&&e.kind?.addedPage===page);}
 async together(run){const mine=this.group={};try{return await run();}finally{if(this.group===mine)this.group=null;}}
 /** apply(kind, page) does one step. Returns false when this page has nothing noted. A group may reach over more than one page. */
 async step(redo,docs,page,apply){
  const from=redo?this.future:this.past,to=redo?this.past:this.future,start=from.findLastIndex(e=>e.page===page&&docs.includes(e.doc));if(start<0)return false;const {group}=from[start],member=()=>group?from.findLastIndex(e=>e.group===group):-1;
  if(group){const pages=new Set(from.filter(e=>e.group===group).map(e=>e.page)),later=from.findLast(e=>pages.has(e.page)&&docs.includes(e.doc));if(later.group!==group)throw Error((redo?'Redo':'Undo')+' the later change on the page beside this one first.');}
  let i=group?member():start;do{const [entry]=from.splice(i,1);await apply(entry.kind,entry.page);to.push(entry);i=member();}while(i>=0);
  return true;
 }
}
