// Backward-compatible metadata patch. Older clients ignore this optional
// field and retain the data. New clients use an observed-remove token set:
// restore cancels only trash events the user actually saw; a concurrent
// unseen trash event remains active. Permanent legacy tombstones always win.
const ITEM=/^[-\w.:]{1,180}$/,EVENT=/^[-\w]{1,90}$/;
export function trashTarget(scope,id=null){
 if(!['document','page','reference'].includes(scope))throw Error('Invalid Trash target');
 if(scope==='document'){if(id!==null&&id!==undefined)throw Error('Invalid document Trash target');return 'document';}
 if(typeof id!=='string'||!ITEM.test(id))throw Error('Invalid Trash item ID');
 return scope+':'+id;
}
export function validTrashEvent(e){
 if(e.kind!=='patch'||!Object.hasOwn(e.payload,'trash'))return e;
 const x=e.payload.trash;if(!x||typeof x!=='object'||Array.isArray(x)||!['trash','restore'].includes(x.action))throw Error('Invalid Trash event');
 trashTarget(x.scope,x.id);
 const keys=Object.keys(x).sort().join(',');
 const expected=(x.scope==='document'?['action','scope']:['action','id','scope']).concat(x.action==='restore'?['tokens']:[]).sort().join(',');
 if(keys!==expected)throw Error('Unexpected Trash event fields');
 if(x.action==='restore'&&(!Array.isArray(x.tokens)||!x.tokens.length||x.tokens.length>4096||new Set(x.tokens).size!==x.tokens.length||x.tokens.some(t=>typeof t!=='string'||!EVENT.test(t))))throw Error('Invalid observed Trash tokens');
 return e;
}
export function reduceTrash(events){
 const adds=new Map(),removes=new Map();
 for(const e of events){if(e.kind!=='patch'||!e.payload.trash)continue;validTrashEvent(e);const t=e.payload.trash,key=trashTarget(t.scope,t.id);
  if(t.action==='trash'){if(!adds.has(key))adds.set(key,[]);adds.get(key).push(e.id);}
  else{if(!removes.has(key))removes.set(key,new Set());for(const token of t.tokens)removes.get(key).add(token);}
 }
 return Object.fromEntries([...adds].map(([key,ids])=>[key,ids.filter(id=>!removes.get(key)?.has(id)).sort()]).filter(([,ids])=>ids.length));
}
