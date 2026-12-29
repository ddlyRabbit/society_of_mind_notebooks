import {watchClosed,isClosed} from './idb.js';
import {toSearchRow,matchRow,SEARCH_SCHEMA} from './search-index.js';
const req=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
const done=t=>new Promise((ok,no)=>{t.oncomplete=ok;t.onabort=()=>no(t.error||Error('Search index transaction aborted'));t.onerror=()=>no(t.error);});
let opening;
function db(){
 if(!opening)opening=new Promise((ok,no)=>{const r=indexedDB.open('workspace-private-search-v1',1);r.onupgradeneeded=()=>{const s=r.result.createObjectStore('pages',{keyPath:'key'});s.createIndex('byScope','scope');};r.onsuccess=()=>ok(watchClosed(r.result,()=>{opening=null;}));r.onerror=()=>{opening=null;no(r.error);};});
 return opening;
}
async function transaction(mode,fn){let t;try{t=(await db()).transaction('pages',mode);}catch(e){if(!isClosed(e))throw e;opening=null;t=(await db()).transaction('pages',mode);}const finish=done(t);try{const result=await fn(t.objectStore('pages'));await finish;return result;}catch(e){try{t.abort()}catch{}await finish.catch(()=>{});throw e;}}
function cursor(source,range,visit){return new Promise((ok,no)=>{const r=source.openCursor(range);r.onerror=()=>no(r.error);r.onsuccess=()=>{const c=r.result;if(!c){ok();return;}try{if(visit(c)===false){ok();return;}c.continue();}catch(e){no(e);}};});}
function permit(allowed,row){const keys=allowed.get(row.scope+'\0'+row.docId);return keys?.has(row.pageId);}
const allowMap=rows=>new Map(rows.map(x=>[x.scope+'\0'+x.docId,new Set(['',...x.pages])]));
const handlers={
 get:({key})=>transaction('readonly',async s=>{const row=await req(s.get(key));return row?{revision:row.revision}:null;}),
 put:({row})=>transaction('readwrite',s=>req(s.put(toSearchRow(row)))),
 remove:({key})=>transaction('readwrite',s=>req(s.delete(key))),
 clearDoc:({docId})=>transaction('readwrite',s=>cursor(s,null,c=>{if(c.value.docId===docId)c.delete();})),
 clearOtherScopes:({scopes})=>transaction('readwrite',s=>{const keep=new Set(scopes);return cursor(s,null,c=>{if(!keep.has(c.value.scope))c.delete();});}),
 clearScope:({scope})=>transaction('readwrite',s=>cursor(s.index('byScope'),IDBKeyRange.only(scope),c=>c.delete())),
 // Drop obsolete pages/documents for scopes that are still authorized, not other users' data.
 prune:({scope,allowed})=>transaction('readwrite',s=>{const a=allowMap(allowed);return cursor(s.index('byScope'),IDBKeyRange.only(scope),c=>{if(c.value.schema!==SEARCH_SCHEMA||!permit(a,c.value))c.delete();});}),
 search:({allowed,query,docId,max=100})=>transaction('readonly',async s=>{
  const a=allowMap(allowed),out=[],scopes=[...new Set(allowed.map(r=>r.scope))];
  for(const scope of scopes){await cursor(s.index('byScope'),IDBKeyRange.only(scope),c=>{const row=c.value;if(row.schema!==SEARCH_SCHEMA||!permit(a,row)||docId&&row.docId!==docId)return;const hit=matchRow(row,query);if(hit)out.push(hit);if(out.length>=Math.min(200,max))return false;});if(out.length>=Math.min(200,max))break;}
  return out;
 })
};
let chain=Promise.resolve();
self.onmessage=e=>{const {id,operation,...args}=e.data||{};chain=chain.catch(()=>{}).then(async()=>{try{if(!handlers[operation])throw Error('Unknown search operation');const result=await handlers[operation](args);self.postMessage({id,result});}catch(error){self.postMessage({id,error:String(error?.message||error)});}});};
