// Where things go when space is opened or closed in a notebook. A notebook is one sheet: pages are only how it is kept and
// printed. Heights are shares of a page, and a height on the sheet is the page's place in the list plus the height on it.
export const FOOT=.995;
const HEAD=.012;
// Later pages make way, or close up, for so many pages. After that a page goes between, or the empty space there takes it.
const REACH=8;
// As much empty space as this between two things, and the later one stays where it is when a gap above is closed.
const APART=6;
/** Things that overlap move as one, so no word is cut in two. */
function bands(items){
 const out=[];
 for(const item of [...items].sort((a,b)=>a.top-b.top)){const last=out.at(-1);if(last&&item.top<last.bottom){last.bottom=Math.max(last.bottom,item.bottom);last.items.push(item);}else out.push({top:item.top,bottom:item.bottom,items:[item]});}
 return out;
}
// pages: the page it is on and those after it, each {things, size: [w, h], held}. A thing is {top, bottom, at}: from at on it
// stands below the line. held: a page that is not empty although nothing shows on it, because a meeting lives there.
// A note also has {note, tall, line}: it goes on over the edge of a page, tall is all of it and line one row of it. What it
// has on the pages after the one it begins on is there as {rest: note}. Answers name pages by their place in that list;
// 'new', 'new1' and so on are pages that go in after the one named by add.
const alike=(a,b)=>a&&b&&a.size.every((v,i)=>Math.abs(v-b.size[i])<.01);
const count=(v,row)=>Math.max(0,Math.floor(v/row+1e-6));
/** A line through writing, a picture or a paragraph means its nearer edge. */
export function lineAt(things,y){const band=bands(things).find(b=>y>b.top&&y<b.bottom);if(band)y=y-band.top<=band.bottom-y?band.top:band.bottom;return Math.max(0,Math.min(.998,y));}
const rowsDown=(v,row)=>Math.ceil(v/row-1e-6)*row;
/** One band from its own height on the sheet to a new one: whole on one page, or for a note alone over the edge. */
function put(band,top,row){
 const note=band.items.length===1&&band.items[0].note?band.items[0]:null,page=Math.floor(top+1e-9),high=band.bottom-band.top;
 if(note){if(page+1-top<note.line*2.2)top=page+1+HEAD;const end=top+note.tall;return {top,bottom:end+(Math.floor(end)-Math.floor(top+1e-9))*note.line*1.5};}
 if(top-page+high>FOOT){top+=rowsDown(page+1+HEAD-top,row);if(top-page-1+high>1)top=page+1+Math.max(0,1-high);}
 return {top,bottom:top+high};
}
/** What moves as one job: from one page to one page by one distance. */
function jobsOf(moves){
 const jobs=[];for(const m of moves){const by=m.top-m.to-m.band.top,job=jobs.find(j=>j.from===m.from&&j.to===m.to&&Math.abs(j.by-by)<1e-9);if(job)job.things.push(...m.band.items);else jobs.push({from:m.from,to:m.to,things:[...m.band.items],by});}
 // Later pages first: what is there makes way before something comes in.
 return jobs.sort((a,b)=>b.to-a.to||b.from-a.from);
}
/** Everything from a page on makes way for what ends at bottom. push: what the things asked for on the first page move by. */
function makeWay(pages,first,asked,push,bottom,row){
 const moves=[],gone=new Set();let p=first,fixed=false,room=false;
 for(;p<pages.length;p++){
  const page=pages[p],later=p>first||!asked;if(later&&bottom<=p){room=true;break;}
  const own=later?page.things:asked,list=bands(own.filter(t=>!t.rest)),stuck=own.filter(t=>t.rest&&!gone.has(t.rest));
  for(const t of stuck)bottom=Math.max(bottom,p+t.bottom);
  if(later){
   // A page of another size, or one that cannot move, is never mixed with this one.
   if(!alike(pages[first],page)||page.things.some(t=>t.fixed)||p-first>=REACH)break;
   if(!list.length)continue;const top=p+list[0].top;if(top>=bottom){room=true;break;}push=Math.ceil((bottom-top)/row+.1)*row;
  }
  for(const band of list){
   if(band.items.some(t=>t.fixed))fixed=true;const at=p+band.top,{top,bottom:end}=put(band,at+push,row);push=Math.max(push,top-at);bottom=Math.max(bottom,end);
   moves.push({from:p,to:Math.floor(top+1e-9),top,band});for(const t of band.items)if(t.note)gone.add(t.note);
  }
 }
 // What reaches past the pages that made way needs pages of its own.
 const news=room?0:Math.max(0,Math.ceil(bottom-1e-9)-p),jobs=jobsOf(moves);for(const j of jobs)if(!room&&j.to>=p)j.to='new'+(j.to-p||'');
 return {jobs,add:news?p-1:null,news,fixed};
}
/** Room below a line: what moves where. add: after which page new ones go. With nothing below, only that. */
export function openPlan(pages,y,delta,row){
 let at=0,things=pages[0].things.filter(t=>t.at>=y&&!t.rest);while(!things.length&&at+1<pages.length)things=pages[++at].things.filter(t=>!t.rest);
 if(!things.length)return {at:0,jobs:[],add:0,news:1,fixed:false};
 return {at,...makeWay(pages,at,things,delta,0,row)};
}
/** Room at the top of the first of these pages, for a note that goes on there down to bottom. */
export const wayPlan=(pages,bottom,row)=>({at:0,...makeWay(pages,0,null,0,bottom,row)});
/**
 * The empty space around a line, which may be on a later page than the first: up to what stands above it, down to what comes
 * next. rows: how many can go. edge: the height on the sheet where the closing shows. from: the page of what comes next.
 */
export function emptyAround(pages,y,row){
 const on=Math.min(pages.length-1,Math.floor(y)),rel=y-on;let over=0;
 pages.slice(0,on+1).forEach((p,i)=>{for(const t of p.things)if(i<on||t.at<rel)over=Math.max(over,i+t.bottom);});
 const above=over?over+row*.6:0,below=i=>pages[i].things.filter(t=>!t.rest&&(i>on||t.at>=rel));
 let from=on;while(from<pages.length&&!below(from).length)from++;
 if(from>=pages.length)return {above,edge:on+1,from:null,rows:pages.some((p,i)=>i>on&&!p.held)?count(on+1-above,row):0};
 const top=Math.min(...below(from).map(t=>t.top)),next=from+top;
 return {above,edge:from===0?Math.max(.001,top-.0005):next,from,rows:pages.slice(0,from).every(p=>alike(p,pages[from]))?count(next-above,row):count(top,row)};
}
/** Empty space goes: what comes after it moves up, over the edge of a page too. removes: pages that are left with nothing. */
export function closePlan(pages,y,delta,row,last=true){
 const {from}=emptyAround(pages,y,row),on=Math.min(pages.length-1,Math.floor(y));
 if(from===null){const gone=pages.findLastIndex((p,i)=>i>on&&!p.held&&!p.things.length);return {at:on,jobs:[],removes:gone<0?[]:[gone],fixed:false};}
 const moves=[],left=new Map();let push=-delta,bottom=0,fixed=false,p=from;
 for(;p<pages.length;p++){
  const own=pages[p].things.filter(t=>p>from||p>on||t.at>=y-on),list=bands(own.filter(t=>!t.rest));
  if(p>from){if(!list.length||!alike(pages[from],pages[p])||p-from>=REACH||push>-1e-9||own.some(t=>t.fixed)||p+list[0].top-Math.max(...pages[p-1].things.map(t=>p-1+t.bottom),0)>APART*row)break;}
  for(const band of list){
   if(band.items.some(t=>t.fixed))fixed=true;const at=p+band.top;let want=at+push;if(want<bottom)want+=rowsDown(bottom-want,row);
   const spot=put(band,want,row);if(spot.top>=at-1e-9){push=0;bottom=at+(band.items[0].tall||band.bottom-band.top);continue;}push=spot.top-at;bottom=spot.bottom;moves.push({from:p,to:Math.floor(spot.top+1e-9),top:spot.top,band});
  }
 }
 // Which pages are left with nothing. The rest of a note goes where the note goes.
 const moved=new Set(moves.flatMap(m=>m.band.items)),notes=new Set([...moved].filter(t=>t.note).map(t=>t.note));
 pages.forEach((page,i)=>left.set(i,page.things.filter(t=>!moved.has(t)&&!notes.has(t.rest)).length));
 for(const m of moves){const end=m.band.items.reduce((n,t)=>Math.max(n,m.top+(t.tall||0)),m.top);for(let i=m.to;i<=Math.floor(end-1e-6)||i===m.to;i++)left.set(i,(left.get(i)||0)+1);}
 // The last page stays, ready to write on.
 const removes=pages.map((_,i)=>i).filter(i=>i>0&&i>=from&&pages[i].things.length&&!left.get(i)&&!pages[i].held&&!(last&&i===pages.length-1));
 return {at:on,jobs:jobsOf(moves).reverse(),removes,fixed};
}
