// Small in-memory IndexedDB: enough for library.js, ink.js, notebook-files.js.
const type=k=>typeof k==='number'?0:k instanceof Date?1:typeof k==='string'?2:Array.isArray(k)?4:(()=>{throw new DOMException('bad key','DataError');})();
export const cmp=(a,b)=>{const x=type(a),y=type(b);if(x!==y)return x<y?-1:1;if(x===4){for(let i=0;i<Math.min(a.length,b.length);i++){const c=cmp(a[i],b[i]);if(c)return c;}return a.length-b.length;}return a<b?-1:a>b?1:0;};
class KR{constructor(l,u,lo,uo){Object.assign(this,{lower:l,upper:u,lowerOpen:lo,upperOpen:uo});}static bound(l,u,lo=false,uo=false){return new KR(l,u,lo,uo);}static only(v){return new KR(v,v,false,false);}static lowerBound(l,o=false){return new KR(l,undefined,o,false);}static upperBound(u,o=false){return new KR(undefined,u,false,o);}
 has(k){if(this.lower!==undefined){const c=cmp(k,this.lower);if(c<0||c===0&&this.lowerOpen)return false;}if(this.upper!==undefined){const c=cmp(k,this.upper);if(c>0||c===0&&this.upperOpen)return false;}return true;}}
const at=(v,p)=>Array.isArray(p)?p.map(x=>v?.[x]):v?.[p];const okKey=k=>{try{type(k);return !Array.isArray(k)||k.every(x=>x!==undefined&&okKey(x));}catch{return false;}};
const inR=(k,q)=>q==null||(q instanceof KR?q.has(k):cmp(k,q)===0);
const ks=k=>JSON.stringify(k);
class Req{constructor(){this.onsuccess=this.onerror=null;}addEventListener(t,f){this['on'+t]=f;}}
export function makeIDB(){const dbs=new Map();
 class Tx{constructor(db,stores,mode){this.db=db;this.names=[].concat(stores);this.mode=mode;this.q=[];this.started=false;this.over=false;this.undo=[];db.d.queue.push(this);setImmediate(()=>db.pump());}
  objectStore(n){if(!this.names.includes(n))throw new DOMException('no store '+n,'NotFoundError');return new Store(this,this.db.d.stores.get(n));}
  op(f,src){if(this.over)throw new DOMException('Transaction inactive','TransactionInactiveError');const r=new Req();r.source=src;r.transaction=this;this.q.push([r,f]);return r;}
  abort(){if(this.over)throw new DOMException('over','InvalidStateError');this.over=true;for(const u of this.undo.reverse())u();const e=this.error||null;setImmediate(()=>{this.onabort?.({target:this});this.db.d.done(this);});}
  run(){this.started=true;const step=()=>{if(this.over)return;if(!this.q.length){setImmediate(()=>{if(this.over)return;if(this.q.length)return step();this.over=true;this.oncomplete?.({target:this});this.db.d.done(this);});return;}
    const [r,f]=this.q.shift();let err=null;try{r.result=f();}catch(e){err=e;r.error=e;}
    if(err){let stop=false;const ev={target:r,preventDefault(){stop=true;},stopPropagation(){}};r.onerror?.(ev);if(!stop&&!this.over){this.error=err;try{this.onerror?.(ev);}catch{}if(!this.over)this.abort();}}else r.onsuccess?.({target:r});
    setImmediate(step);};step();}
  addEventListener(t,f){this['on'+t]=f;}}
 const rows=(s,q)=>[...s.map.values()].filter(r=>inR(r.k,q)).sort((a,b)=>cmp(a.k,b.k));
 class Store{constructor(tx,s){this.tx=tx;this.s=s;this.name=s.name;}
  _w(v,key,add){const val=structuredClone(v),k=this.s.keyPath!=null?at(val,this.s.keyPath):key;if(!okKey(k))throw new DOMException('bad key','DataError');return this.tx.op(()=>{if(this.tx.mode==='readonly')throw new DOMException('ro','ReadOnlyError');const id=ks(k),old=this.s.map.get(id);if(add&&old)throw new DOMException('exists','ConstraintError');this.tx.undo.push(()=>old?this.s.map.set(id,old):this.s.map.delete(id));this.s.map.set(id,{k,v:val});return k;},this);}
  put(v,k){return this._w(v,k,false);}add(v,k){return this._w(v,k,true);}
  get(q){return this.tx.op(()=>{const r=q instanceof KR?rows(this.s,q)[0]:this.s.map.get(ks(q));return r?structuredClone(r.v):undefined;},this);}
  getKey(q){return this.tx.op(()=>rows(this.s,q)[0]?.k,this);}
  getAll(q){return this.tx.op(()=>rows(this.s,q).map(r=>structuredClone(r.v)),this);}
  getAllKeys(q){return this.tx.op(()=>rows(this.s,q).map(r=>r.k),this);}
  count(q){return this.tx.op(()=>rows(this.s,q).length,this);}
  delete(q){return this.tx.op(()=>{for(const r of q instanceof KR?rows(this.s,q):[this.s.map.get(ks(q))].filter(Boolean)){const id=ks(r.k);this.tx.undo.push(()=>this.s.map.set(id,r));this.s.map.delete(id);}},this);}
  clear(){return this.delete(new KR());}
  index(n){return new Index(this.tx,this.s,this.s.indexes.get(n));}
  createIndex(n,p,o={}){this.s.indexes.set(n,{path:p,...o});}
  openCursor(q,d){return cursor(this.tx,()=>rows(this.s,q).map(r=>({key:r.k,primaryKey:r.k,value:r.v})),d,this);}}
 const irows=(s,ix,q)=>[...s.map.values()].map(r=>({key:at(r.v,ix.path),r})).filter(x=>okKey(x.key)&&inR(x.key,q)).sort((a,b)=>cmp(a.key,b.key)||cmp(a.r.k,b.r.k));
 function cursor(tx,list,dir,src){let all=null,i=0;const r=new Req();r.transaction=tx;const load=()=>{all??=(()=>{let l=list();if(/^prev/.test(dir||''))l.reverse();if(/unique/.test(dir||'')){const seen=new Set();l=l.filter(x=>!seen.has(ks(x.key))&&seen.add(ks(x.key)));}return l;})();const x=all[i];return x?{...x,value:structuredClone(x.value),continue(){i++;tx.q.push([r,load]);},delete(){return new Store(tx,src.s).delete(x.primaryKey);},update(v){return new Store(tx,src.s).put(v);}}:null;};tx.q.push([r,load]);return r;}
 class Index{constructor(tx,s,ix){Object.assign(this,{tx,s,ix});}
  getAll(q){return this.tx.op(()=>irows(this.s,this.ix,q).map(x=>structuredClone(x.r.v)));}get(q){return this.tx.op(()=>{const x=irows(this.s,this.ix,q)[0];return x&&structuredClone(x.r.v);});}
  count(q){return this.tx.op(()=>irows(this.s,this.ix,q).length);}getAllKeys(q){return this.tx.op(()=>irows(this.s,this.ix,q).map(x=>x.r.k));}
  openKeyCursor(q,d){return cursor(this.tx,()=>irows(this.s,this.ix,q).map(x=>({key:x.key,primaryKey:x.r.k})),d,this);}openCursor(q,d){return cursor(this.tx,()=>irows(this.s,this.ix,q).map(x=>({key:x.key,primaryKey:x.r.k,value:x.r.v})),d,this);}}
 class DB{constructor(d){this.d=d;this.objectStoreNames={contains:n=>d.stores.has(n)};this.name=d.name;}createObjectStore(n,o={}){const s={name:n,keyPath:o.keyPath??null,map:new Map(),indexes:new Map()};this.d.stores.set(n,s);return new Store(null,s);}
  transaction(s,m='readonly'){const t=new Tx(this,s,m);return t;}close(){}
  pump(){const d=this.d;const busy=new Set();for(const t of d.running)for(const n of t.names)if(t.mode==='readwrite')busy.add(n);const wantsRead=new Set();for(const t of d.running)if(t.mode!=='readwrite')for(const n of t.names)wantsRead.add(n);
   for(const t of [...d.queue]){const w=t.mode==='readwrite',blocked=t.names.some(n=>busy.has(n)||w&&wantsRead.has(n));if(!blocked){d.queue.splice(d.queue.indexOf(t),1);d.running.add(t);t.run();}for(const n of t.names)(w?busy:wantsRead).add(n);}}}
 return {IDBKeyRange:KR,indexedDB:{open(name,version=1){const r=new Req();setImmediate(()=>{let d=dbs.get(name),fresh=false;if(!d){d={name,stores:new Map(),queue:[],running:new Set(),version:0};d.done=t=>{d.running.delete(t);d.any.pump();};dbs.set(name,d);fresh=true;}const db=new DB(d);d.any=db;r.result=db;if(d.version<version){r.onupgradeneeded?.({target:r,oldVersion:d.version,newVersion:version});d.version=version;}r.onsuccess?.({target:r});});return r;},deleteDatabase(n){dbs.delete(n);const r=new Req();setImmediate(()=>r.onsuccess?.({target:r}));return r;}}};
}
