// Two people, or a person and a model, changed the same words while only one of them could see it. What each side
// changed is kept, measured against the words both began with. Where both changed the same spot, both stand there:
// the ones that were saved first, then the ones typed here. Nothing that someone wrote is dropped unseen.
/** For each of a, the place in b that stands for it, or -1. Longest common run of keys. */
function matches(a,b){
 const out=Array(a.length).fill(-1);let start=0,ea=a.length,eb=b.length;
 while(start<ea&&start<eb&&a[start]===b[start]){out[start]=start;start++;}
 while(ea>start&&eb>start&&a[ea-1]===b[eb-1])out[--ea]=--eb;
 const n=ea-start,m=eb-start;if(!n||!m)return out;
 const w=m+1,t=new Uint16Array((n+1)*w);
 for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)t[i*w+j]=a[start+i]===b[start+j]?t[(i+1)*w+j+1]+1:Math.max(t[(i+1)*w+j],t[i*w+j+1]);
 for(let i=0,j=0;i<n&&j<m;)if(a[start+i]===b[start+j])out[start+i++]=start+j++;else if(t[(i+1)*w+j]>=t[i*w+j+1])i++;else j++;
 return out;
}
const within=(small,large)=>{for(let i=0;i+small.length<=large.length;i++)if(small.every((k,n)=>k===large[i+n]))return true;return false;};
/** Lists of rows. `both` says that some spot was changed on both sides and now holds both. */
export function mergeRows(base,theirs,mine,{key=x=>x,same=(b,t,m)=>key(t)===key(b)?m:t,end=(b,changed)=>changed,each=null,near=0}={}){
 const kb=base.map(key),kt=theirs.map(key),km=mine.map(key),at=matches(kb,kt),am=matches(kb,km),parts=[];let both=false,b=0,t=0,m=0;
 for(let i=0;i<=base.length;i++){
  if(i<base.length&&(at[i]<0||am[i]<0))continue;const last=i===base.length,ti=last?theirs.length:at[i],mi=last?mine.length:am[i];
  const x=kb.slice(b,i),y=kt.slice(t,ti),z=km.slice(m,mi),is=(p,q)=>p.length===q.length&&p.every((k,n)=>k===q[n]);
  if(x.length||y.length||z.length){
   const clash=!is(x,y)&&!is(x,z)&&!is(y,z),before=parts.findLastIndex(p=>p.clash!==undefined),near2=clash&&parts[before]?.clash&&parts.length-1-before<=near;
   // A word or two that both left alone, between two such spots, would only tear the sentences apart.
   if(near2){const p=parts[before];p.t[1]=ti;p.m[1]=mi;p.b[1]=i;parts.length=before+1;}else parts.push({clash,b:[b,i],t:[t,ti],m:[m,mi]});
  }
  if(!last){parts.push({row:same(base[i],theirs[ti],mine[mi])});b=i+1;t=ti+1;m=mi+1;}
 }
 const rows=[];
 for(const p of parts){
  if('row' in p){rows.push(p.row);continue;}
  const cut=(list,[from,to])=>list.slice(from,to),x=cut(kb,p.b),y=cut(kt,p.t),z=cut(km,p.m),is=(p,q)=>p.length===q.length&&p.every((k,n)=>k===q[n]);
  const T=cut(theirs,p.t),M=cut(mine,p.m),n=x.length,ending=(list,other)=>list.map((r,i)=>n&&other.length>=n&&i===list.length-1?end(base[p.b[1]-1],r,other[n-1]):r);
  if(!p.clash)rows.push(...(is(y,z)?M:is(x,y)?ending(M,T):ending(T,M)));
  else if(within(z,y))rows.push(...T);
  else if(within(y,z))rows.push(...M);
  else{
   const pairs=each&&n&&n===T.length&&n===M.length?base.slice(...p.b).map((b,i)=>key(T[i])===key(b)?M[i]:key(M[i])===key(b)||key(M[i])===key(T[i])?T[i]:each(b,T[i],M[i])):null;if(pairs?.every(Boolean)){rows.push(...pairs);continue;}
   // One side only added words before or after what the other changed: that is no dispute.
   const from=(k,l)=>l.length>k.length&&k.length&&is(k,l.slice(0,k.length)),to=(k,l)=>l.length>k.length&&k.length&&is(k,l.slice(-k.length));
   if(from(x,z))rows.push(...ending(T,M),...M.slice(n));else if(to(x,z))rows.push(...M.slice(0,-n),...T);
   else if(from(x,y))rows.push(...ending(M,T),...T.slice(n));else if(to(x,y))rows.push(...T.slice(0,-n),...M);
   else{let a=0,e=0;while(y[a]===z[a])a++;while(y.at(-1-e)===z.at(-1-e)&&e<Math.min(y.length,z.length)-a)e++;
    rows.push(...M.slice(0,a),...T.slice(a,T.length-e),...M.slice(a));both=true;}
  }
 }
 return {rows,both};
}
const LETTER='\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}',WORD=new RegExp('^\\s+|['+LETTER+']\\s*|[^\\s'+LETTER+']+\\s*','gu'),joined=new RegExp('['+LETTER+']$','u');
const wordsOf=text=>(text.match(WORD)||[]).map(x=>{const word=x.trimEnd();return {word,space:x.slice(word.length)};});
/** Said beside what now holds both. */
export const BOTH_KEPT='Also changed elsewhere. Both versions are kept.';
/** Points or other rows with words in them: the words inside a row are put together too, unless they are in dispute. */
export const mergePoints=(base,theirs,mine)=>mergeRows(base,theirs,mine,{key:p=>p.text,each:(b,t,m)=>{const r=mergeText(b.text,t.text,m.text);return r.both?null:{...t,text:r.text};}});
/** A table's cells, given as rows of cells with as many columns on every side. */
export const mergeCells=(base,theirs,mine)=>mergeRows(base,theirs,mine,{key:row=>row.join('\t'),each:(b,t,m)=>{const row=b.map((c,i)=>mergeText(c,t[i],m[i]));return row.some(r=>r.both)?null:row.map(r=>r.text);}});
/** One text. Spaces and line breaks go with the word before them. */
export function mergeText(base,theirs,mine){
 if(theirs===base||theirs===mine)return {text:mine,both:false};if(mine===base)return {text:theirs,both:false};
 const {rows,both}=mergeRows(wordsOf(base),wordsOf(theirs),wordsOf(mine),{key:x=>x.word,same:(b,t,m)=>t.space===b.space?m:t,end:(b,changed,other)=>changed.space===b.space?{...changed,space:other.space}:changed,near:2});
 // The last word of a text has no space after it; when something follows it now, it gets one.
 return {text:rows.map((x,i)=>x.word+(x.space||(i<rows.length-1&&x.word&&!joined.test(x.word)?' ':''))).join('').replace(/[^\S\n]+$/,''),both};
}
