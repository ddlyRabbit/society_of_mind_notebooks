// Where things go when space is opened on a page. Heights are shares of the page.
export const FOOT=.995;
const HEAD=.012;
/** Things that overlap move as one, so no word is cut in two. */
function bands(items){
 const out=[];
 for(const item of [...items].sort((a,b)=>a.top-b.top)){const last=out.at(-1);if(last&&item.top<last.bottom){last.bottom=Math.max(last.bottom,item.bottom);last.items.push(item);}else out.push({top:item.top,bottom:item.bottom,items:[item]});}
 return out;
}
/** What moves down on its page, and what no longer fits and goes on to the next one, still on the same rows. */
export function planSpace(items,delta,row){
 const all=bands(items),cut=all.findIndex(b=>b.bottom+delta>FOOT);
 if(cut<0)return {stay:items,over:[],shift:0,bottom:0};
 const over=all.slice(cut),top=over[0].top,end=Math.max(...over.map(b=>b.bottom));let shift=delta-1;
 while(top+shift<HEAD)shift+=row;
 if(end+shift>1)shift=Math.max(-top,1-end);
 return {stay:all.slice(0,cut).flatMap(b=>b.items),over:over.flatMap(b=>b.items),shift,bottom:end+shift};
}
/**
 * What moves up when empty space is closed, from a page's own things. over: what now fits on the page before it, moved by
 * back. The rest goes up by shift, at most to the head of its page, and nothing is cut by the edge between two pages.
 * room: how far down the page before is taken. Without one, things stay on their page.
 */
export function planClose(items,delta,row,room=null){
 const over=[];let shift=delta;const all=bands(items);
 for(const [i,b] of all.entries()){
  if(room!==null&&b.top-delta<0&&1+b.top-delta>=room-1e-6&&1+b.bottom-delta<=FOOT){over.push(...b.items);continue;}
  shift=Math.max(0,Math.min(delta,Math.floor((b.top+1e-6)/row)*row));return {over,back:1-delta,stay:all.slice(i).flatMap(x=>x.items),shift};
 }
 return {over,back:1-delta,stay:[],shift:0};
}
/** How far the next page's own things move for what comes in above them. null: they do not fit, so a page goes between. */
export function planNext(items,bottom,row){
 if(!items.length)return 0;const top=Math.min(...items.map(i=>i.top));if(top>=bottom)return 0;
 const down=Math.ceil((bottom-top)/row+.1)*row;return Math.max(...items.map(i=>i.bottom))+down<=FOOT?down:null;
}
// The whole gesture, the same in every app. pages: the page it is on and those after it, each {things, size: [w, h],
// held}. A thing is {top, bottom, at}: from at on it stands below the line. held: a page that is not empty although
// nothing shows on it, because a meeting lives there. Answers name pages by their place in that list.
const alike=(a,b)=>a&&b&&a.size.every((v,i)=>Math.abs(v-b.size[i])<.01);
const count=(v,row)=>Math.max(0,Math.floor(v/row+1e-6));
/** A line through writing, a picture or a paragraph means its nearer edge. */
export function lineAt(things,y){const band=bands(things).find(b=>y>b.top&&y<b.bottom);if(band)y=y-band.top<=band.bottom-y?band.top:band.bottom;return Math.max(0,Math.min(.998,y));}
/** Room below a line: what moves where. add: after which page a new one goes ('new' in jobs). With nothing below, only that. */
export function openPlan(pages,y,delta,row){
 let at=0,things=pages[0].things.filter(t=>t.at>=y);while(!things.length&&at+1<pages.length)things=pages[++at].things;
 if(!things.length)return {at:0,jobs:[],add:0,fixed:false};
 const plan=planSpace(things,delta,row),jobs=[{from:at,to:at,things:plan.stay,by:delta}],after=pages[at+1];let add=null,fixed=things.some(t=>t.fixed);
 if(plan.over.length){
  const down=alike(pages[at],after)&&!after.things.some(t=>t.fixed)?planNext(after.things,plan.bottom,row):null;if(down===null)add=at;
  // First what is there already, then what comes in above it.
  if(down)jobs.unshift({from:at+1,to:at+1,things:after.things,by:down});jobs.push({from:at,to:down===null?'new':at+1,things:plan.over,by:plan.shift});
 }
 return {at,jobs:jobs.filter(j=>j.things.length),add,fixed};
}
/**
 * The empty space around a line: up to what stands above it, down to what comes next, also on a later page. rows: how
 * many can go. edge: where on this page the closing shows, 1 for its foot.
 */
export function emptyAround(pages,y,row){
 const own=pages[0].things,below=own.filter(t=>t.at>=y),over=own.filter(t=>t.at<y).reduce((m,t)=>Math.max(m,t.bottom),0),above=over?over+row*.6:0;
 if(below.length){const top=Math.min(...below.map(t=>t.top));return {above,edge:Math.max(.001,top-.0005),from:0,rows:count(top-above,row)};}
 const tail=count(1-above,row),from=pages.findIndex((p,i)=>i&&p.things.length);
 if(from<0)return {above,edge:1,from:null,rows:pages.some((p,i)=>i&&!p.held)?tail:0};
 return {above,edge:1,from,rows:alike(pages[0],pages[from])?tail:Math.min(tail,count(Math.min(...pages[from].things.map(t=>t.top)),row))};
}
/** Empty space goes: what comes after it moves up, over the edge of a page too. remove: a page that is left with nothing. */
export function closePlan(pages,y,delta,row,last=true){
 const {above,from}=emptyAround(pages,y,row);
 if(from===null){const gone=pages.findLastIndex((p,i)=>i&&!p.held&&!p.things.length);return {at:0,jobs:[],remove:gone<0?null:gone,fixed:false};}
 const things=from?pages[from].things:pages[0].things.filter(t=>t.at>=y),fixed=things.some(t=>t.fixed);
 if(!from)return {at:0,jobs:[{from:0,to:0,things,by:-delta}],remove:null,fixed};
 // The page before it takes what fits there. That is this page, or an empty one in between.
 const plan=planClose(things,delta,row,alike(pages[from-1],pages[from])?from===1?above:0:null),jobs=[{from,to:from-1,things:plan.over,by:plan.back},{from,to:from,things:plan.stay,by:-plan.shift}].filter(j=>j.things.length&&j.by);
 // The last page stays, ready to write on.
 return {at:0,jobs,remove:!plan.stay.length&&!pages[from].held&&!(last&&from===pages.length-1)?from:null,fixed};
}
