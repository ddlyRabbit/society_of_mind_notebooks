// What this window last saw in the person's Drive, so that it need not list everything again for each change of its own.
// Drive is asked once for each round what changed since then. Only what this window did itself: the picture still holds.
// Anything else, any error, another account, and every half hour: it is thrown away, and the next look is a whole one.
export const ROUND=10000,WHOLE=30*60000;
export class DriveMirror{
 constructor({mark,root,entries,now=()=>Date.now()}){this.now=now;this.mark=mark;this.root=root;this.full=this.asked=now();this.entries=new Map(entries.map(e=>[e.path,{...e}]));this.own=new Map();this.news=[];this.asking=null;/* the app's own folder has its proper name */this.named=false;}
 get old(){return this.now()-this.full>=WHOLE;}
 list(prefix=''){return [...this.entries.values()].filter(e=>e.path.startsWith(prefix)).map(e=>({...e}));}
 /** This window made or changed that file. Files never change what is in them, so a name and a place are all there is. */
 made(id,entry=null){this.own.set(id,'made');if(entry)this.entries.set(entry.path,{...entry,id});}
 moved(id,change){this.own.set(id,'made');for(const e of this.entries.values())if(e.id===id)Object.assign(e,change);}
 gone(id){this.own.set(id,'gone');for(const [path,e] of this.entries)if(e.id===id)this.entries.delete(path);}
 /** changes: what Drive says happened. True when somebody else had a hand in it. news: their files that a look must now find. */
 foreign(changes){const theirs=changes.filter(x=>{const own=this.own.get(x?.fileId);return own==='gone'?false:own!=='made'||x.removed===true||x.file?.trashed===true;});
  this.news=theirs.filter(x=>!x.removed&&x.file?.trashed!==true&&x.file?.appProperties?.somPath).map(x=>x.fileId);return theirs.length>0;}
 /** ask(mark): one page of {changes, nextPageToken, newStartPageToken}. True while the picture still holds.
  * afresh: someone wants to know now; else what Drive said a moment ago in the same round is good enough. */
 async holds(ask,afresh=false){
  if(this.old)return false;if(!afresh&&this.now()-this.asked<ROUND)return true;
  return this.asking??=(async()=>{let mark=this.mark;for(let page=0;page<5;page++){const r=await ask(mark);if(!Array.isArray(r?.changes))throw Error('Google Drive did not say what changed');if(this.foreign(r.changes))return false;
   if(!r.nextPageToken){if(typeof r.newStartPageToken==='string'&&r.newStartPageToken)mark=r.newStartPageToken;this.mark=mark;this.asked=this.now();return true;}mark=r.nextPageToken;}return false;})().finally(()=>{this.asking=null;});
 }
}
