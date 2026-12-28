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
/** How far the next page's own things move for what comes in above them. null: they do not fit, so a page goes between. */
export function planNext(items,bottom,row){
 if(!items.length)return 0;const top=Math.min(...items.map(i=>i.top));if(top>=bottom)return 0;
 const down=Math.ceil((bottom-top)/row+.1)*row;return Math.max(...items.map(i=>i.bottom))+down<=FOOT?down:null;
}
