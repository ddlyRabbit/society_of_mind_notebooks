// Session-local object history. Shared document events remain append-only:
// restoring a deleted object always creates a new ID, never revives a tombstone.
const key=(doc,page)=>JSON.stringify([doc,page]);
const snapshot=o=>o?JSON.parse(JSON.stringify(o)):null;
function withoutId(o){if(!o)return null;const {id,...rest}=o;return rest;}
const same=(a,b)=>JSON.stringify(withoutId(a))===JSON.stringify(withoutId(b));
function mutablePatch(o){
 const {x,y,w,h}=o;const geom={x,y,w,h};
 if(o.kind!=='text')return o.kind==='image'&&!o.paperBackground?{...geom,caption:o.caption||''}:geom;
 const {text,color,fontSize,fontFamily,bold,italic,align}=o;return {...geom,text,color,fontSize,fontFamily,bold,italic,align,...(o.table?{table:o.table,caption:o.caption||''}:{})};
}
export class ObjectHistory{
 constructor(library){this.library=library;this.pages=new Map();this.active=false;}
 _state(doc,page){const k=key(doc,page);if(!this.pages.has(k))this.pages.set(k,{past:[],future:[],ids:new Map()});return this.pages.get(k);}
 record(doc,page,before,after){
  if(!before&&!after||same(before,after))return;
  const state=this._state(doc,page),id=before?.id||after?.id;let logical=id;
  for(const [origin,current] of state.ids)if(current===id){logical=origin;break;}
  state.ids.set(logical,after?.id??null);
  state.past.push({logical,before:snapshot(before),after:snapshot(after)});
  if(state.past.length>100)state.past.shift();state.future.length=0;
 }
 async undo(doc,page){return this._operate(doc,page,false);}
 async redo(doc,page){return this._operate(doc,page,true);}
 async _operate(docId,pageId,redo){
  if(this.active)return null;const state=this._state(docId,pageId),from=redo?state.future:state.past,to=redo?state.past:state.future,entry=from.at(-1);if(!entry)return null;this.active=true;
  try{
   const doc=await this.library.get(docId);if(!doc||doc.deleted||!doc.pages.some(p=>p.id===pageId))throw Error('This page was removed');
   const currentId=state.ids.get(entry.logical),current=(doc.objects||[]).find(o=>o.id===currentId)||null;
   const expected=redo?entry.before:entry.after,target=redo?entry.after:entry.before;
   if(!same(current,expected))throw Error('This item changed on another device. Undo or redo was not applied.');
   let result;
   if(!target){result=await this.library.removeObject(docId,currentId);state.ids.set(entry.logical,null);}
   else if(!expected){
    let bytes;if(target.kind!=='text'){bytes=await this.library.asset(docId,target.assetHash);if(!bytes)throw Error('The media is not available offline yet');}
    let restored;if(target.cleanup){const cleanup=await this.library.addCleanupObject(docId,pageId,target);result=cleanup.document;restored=cleanup.object;}else{result=await this.library.addObject(docId,pageId,target,{bytes});restored=result.objects.at(-1);}if(!restored||!same(restored,target))throw Error('Object restore identity mismatch');
    state.ids.set(entry.logical,restored.id);
   }else result=await this.library.updateObject(docId,currentId,mutablePatch(target));
   from.pop();to.push(entry);return result;
  }finally{this.active=false;}
 }
}
