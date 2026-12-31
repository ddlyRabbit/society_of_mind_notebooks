// Nothing that was said goes missing because of the language it was said in. The speech engine writes a piece of up to
// half a minute in one language. Speech in another one it leaves out without a word, or spells by sound. Where that
// shows, that part is heard once more on its own, and an engine that hears one language gets it right.
//
// What shows it: speech that no words lie over; words it was very unsure of; far too few words for the time; and doubt
// about the language of the piece. A piece in one language has none of these, and is heard once, as before.
const RATE=16000,FRAME=512;
export const UNHEARD=Object.freeze({
 speech:.5,        // chance of speech from which a moment counts as such
 least:.8,         // seconds of speech without words that are worth hearing again
 unsureLeast:2,    // the same, for words that are there but unsure
 sure:.985,        // a piece in one language is surer of it than this,
 sureShort:.9,     // or than this when it is shorter than ten seconds, with less to go by
 known:.85,        // below this a part's language is a guess, and no reason to take the piece apart
 words:.6,         // below this the engine was guessing at the words
 slow:5,           // letters a second; the slowest speakers say about eight
 fewer:.75,        // a part heard on its own with fewer letters than this share of what was there before has lost some
 again:8,          // the most a piece is heard again, in all its parts
});
const DENSE=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u; // a letter is a syllable or a word
const words=t=>String(t||'').normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)||[];
const mean=(rows,key)=>{let sum=0,n=0;for(const r of rows)if(Number.isFinite(r[key])){const w=Math.max(1,r.text.length);sum+=r[key]*w;n+=w;}return n?sum/n:null;};
const letters=t=>(t.match(/[\p{L}\p{M}\p{N}]/gu)||[]).length,lettersOf=rows=>rows.reduce((n,s)=>n+letters(s.text),0);
const voicedIn=(voice,a,b)=>{let n=0;for(let i=Math.max(0,Math.floor(a*RATE/FRAME));i<voice.length&&i*FRAME/RATE<b;i++)if(voice[i]>=UNHEARD.speech)n++;return n*FRAME/RATE;};
/** Words that may stand for the time they are said to take. */
export function trusted(s,voice){
 if(Number.isFinite(s.tokenConfidence)&&s.tokenConfidence<UNHEARD.words)return false;
 const spoken=voicedIn(voice,s.start,s.end);
 return spoken<3||letters(s.text)/spoken>=UNHEARD.slow||DENSE.test(s.text);
}
/** Stretches of speech that no trusted words lie over, with the quiet around them: [{start,end,speech}] in seconds. */
export function unheard(voice,segments,duration){
 const sure=[],unsure=[];for(const s of segments)(trusted(s,voice)?sure:unsure).push(s);
 const over=(rows,t)=>rows.some(s=>t>=s.start-.15&&t<=s.end+.15),out=[];let now=null;
 const close=()=>{if(now&&now.speech>=(now.empty>=UNHEARD.least?UNHEARD.least:UNHEARD.unsureLeast))out.push({start:now.start,end:now.end,speech:now.speech});now=null;};
 for(let i=0;i<voice.length;i++){
  if(voice[i]<UNHEARD.speech)continue;const a=i*FRAME/RATE,b=Math.min(duration,a+FRAME/RATE);
  if(over(sure,(a+b)/2)){if(now&&(now.heard+=b-a)>.4)close();continue;}
  now??={start:a,end:b,speech:0,empty:0,heard:0};now.heard=0;now.end=b;now.speech+=b-a;if(!over(unsure,(a+b)/2))now.empty+=b-a;
 }
 close();
 const quiet=t=>!(voice[Math.floor(t*RATE/FRAME)]>=UNHEARD.speech);
 for(const g of out){for(let k=0;k<10&&g.start>.03&&quiet(g.start-.03);k++)g.start-=.03;for(let k=0;k<10&&g.end<duration-.03&&quiet(g.end+.03);k++)g.end+=.03;}
 return out;
}
/** The middle of the longest pause that has speech on both sides, in seconds. */
export function longestPause(voice,duration){
 const runs=[];let start=-1,last=-1;const at=i=>i*FRAME/RATE;
 for(let i=0;i<=voice.length;i++){if(i<voice.length&&voice[i]>=(start<0?UNHEARD.speech:.35)){if(start<0)start=i;last=i;}else if(start>=0&&(i===voice.length||at(i-last)>=.2)){runs.push([at(start),Math.min(duration,at(last+1))]);start=-1;}}
 let best=null;for(let k=1;k<runs.length;k++){const a=runs[k-1][1],b=runs[k][0];if(voicedIn(voice,0,a)>=.7&&voicedIn(voice,b,duration)>=.7&&(!best||b-a>best.long))best={long:b-a,cut:(a+b)/2};}
 return best?.cut??null;
}
/** Words worth keeping, and not what an engine makes of a cough. */
function believable(r){
 if(!r||r.silence||!r.segments.length||r.languageConfidence!=null&&r.languageConfidence<.5)return false;
 const said=words(r.segments.map(s=>s.text).join(' '));if(!said.length)return false;
 if(said.length>=6){const seen=new Set();let twice=0;for(let i=2;i<said.length;i++){const k=said.slice(i-2,i+1).join(' ');if(seen.has(k))twice++;seen.add(k);}if(twice/(said.length-2)>.25)return false;}
 const sure=mean(r.segments,'tokenConfidence')??r.meanTokenPosterior,none=mean(r.segments,'noSpeech')??r.noSpeechProbability;
 return !(sure<.55)&&!(none>.6);
}
const shift=(rows,by,from=-Infinity,to=Infinity)=>rows.map(s=>({...s,start:Math.min(to,Math.max(from,s.start+by)),end:Math.min(to,Math.max(from,s.end+by))})).filter(s=>s.end>s.start);
const known=r=>new Set(r.languageCode&&!(r.languageConfidence<UNHEARD.known)?[r.languageCode]:[]);
/**
 * Hear one piece of at most half a minute, and once more whatever of it was not written down.
 * hear(samples) gives {segments:[{text,start,end,…}],voice:[chance of speech, every 512 samples],silence,languageCode,
 * languageConfidence,…}. Gives the segments in order, the first answer, and every answer that is in the segments.
 */
export async function hearEverything(samples,hear,{check=()=>{}}={}){
 let left=UNHEARD.again;const used=[];
 // least: letters that were heard here before, when this was part of something longer.
 async function listen(from,to,depth,least=0){
  const part=samples.subarray(from,to),duration=part.length/RATE,r=await hear(part);await check();
  const voice=r.voice,plain={first:r,segments:r.segments,languages:known(r),answers:[r],good:believable(r)};
  if(r.silence||!voice||voice.length!==Math.ceil(part.length/FRAME)||depth>4||left<=0)return plain;
  const all=voicedIn(voice,0,duration),gaps=unheard(voice,r.segments,duration),missing=gaps.reduce((n,g)=>n+g.speech,0),short=lettersOf(r.segments)<least*UNHEARD.fewer,doubt=short||r.languageConfidence!=null&&r.languageConfidence<(duration<10?UNHEARD.sureShort:UNHEARD.sure);
  if(!gaps.length&&!doubt)return plain;
  // Most of it is there: only what is missing is heard again.
  if(gaps.length&&!short&&missing<=all*.6){
   let rows=r.segments;const answers=[r],languages=known(r);
   for(const g of [...gaps].sort((a,b)=>b.speech-a.speech)){
    if(left<=0)break;left--;
    // The engine wants a second of sound at least.
    const spare=Math.max(0,1.2-(g.end-g.start))/2,a=from+Math.round(Math.max(0,g.start-spare)*RATE),b=from+Math.round(Math.min(duration,g.end+spare)*RATE),again=await listen(a,b,depth+1);if(!again.good)continue;
    const near=new Set(words(rows.filter(s=>s.end>g.start-3&&s.start<g.end+3&&trusted(s,voice)).map(s=>s.text).join(' '))),said=words(again.segments.map(s=>s.text).join(' '));
    // Times are not exact: these may be words that are there already.
    if(said.filter(w=>near.has(w)).length>said.length*.6)continue;
    rows=[...rows.filter(s=>trusted(s,voice)||s.end<=g.start||s.start>=g.end),...shift(again.segments,(a-from)/RATE,g.start,g.end)];
    answers.push(...again.answers);for(const l of again.languages)languages.add(l);
   }
   return {first:r,segments:rows.sort((x,y)=>x.start-y.start||x.end-y.end),languages,answers,good:plain.good||answers.length>1};
  }
  // Two languages in one piece, most likely: each side of its longest pause on its own.
  const cut=left>=2?longestPause(voice,duration):null;if(cut==null)return plain;left-=2;
  // What was there before on each side. Words said to lie on both sides count for each by their time.
  const inside=(s,a,b)=>Math.max(0,Math.min(s.end,b)-Math.max(s.start,a))/Math.max(.01,s.end-s.start),had=(a,b)=>r.segments.reduce((n,s)=>n+letters(s.text)*inside(s,a,b),0);
  const sides=[[0,cut],[cut,duration]],was=sides.map(([a,b])=>r.segments.filter(s=>(s.start+s.end)/2>=a&&(s.start+s.end)/2<(b===duration?Infinity:b))),middle=from+Math.round(cut*RATE);
  const before=await listen(from,middle,depth+1,had(...sides[0])),after=await listen(middle,to,depth+1,had(...sides[1]));
  // One language after all: the whole piece had more to go by than its halves.
  if(!gaps.length&&!short&&[...before.languages,...after.languages].every(l=>l===r.languageCode))return plain;
  // A side that is still short of words after all that keeps the words it had, though they are spelled by sound.
  const enough=(side,k)=>side.good&&lettersOf(side.segments)>=had(...sides[k])*UNHEARD.fewer;let first=enough(before,0),second=enough(after,1);
  // Words that lie on both sides cannot be kept for one of them. Then it is the parts together or the whole.
  if(first!==second&&r.segments.some(s=>sides.every(([a,b])=>inside(s,a,b)>.15))){
   const sum=(before.good?lettersOf(before.segments):0)+(after.good?lettersOf(after.segments):0);if(sum<lettersOf(r.segments)*UNHEARD.fewer)return plain;
   if(!before.good)before.segments=[];if(!after.good)after.segments=[];first=second=true;
  }
  return {first:r,segments:[...(first?before.segments:was[0]),...(second?shift(after.segments,cut):was[1])],languages:new Set([...before.languages,...after.languages]),
   answers:[...(first&&second?[]:[r]),...(first?before.answers:[]),...(second?after.answers:[])],good:plain.good||first||second};
 }
 const heard=await listen(0,samples.length,0);used.push(...heard.answers);
 return {segments:heard.segments,first:heard.first,answers:used,again:UNHEARD.again-left};
}
