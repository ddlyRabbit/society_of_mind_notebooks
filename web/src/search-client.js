export class SearchClient{
 constructor(){this.worker=null;this.pending=new Map();this.next=0;}
 start(){if(this.worker)return;this.worker=new Worker(new URL('./search-worker.js',import.meta.url),{type:'module'});this.worker.onmessage=e=>{const {id,result,error}=e.data||{},p=this.pending.get(id);if(!p)return;this.pending.delete(id);error?p.reject(Error(error)):p.resolve(result);};this.worker.onerror=()=>this.stop(Error('Local search index unavailable'));}
 send(operation,fields={}){this.start();const id=++this.next;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});try{this.worker.postMessage({id,operation,...fields});}catch(e){this.pending.delete(id);reject(e);}});}
 stop(error=Error('Search cancelled')){this.worker?.terminate();this.worker=null;for(const p of this.pending.values())p.reject(error);this.pending.clear();}
}
