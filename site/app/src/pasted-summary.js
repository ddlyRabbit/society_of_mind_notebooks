// A summary written elsewhere, for example in the person's own Claude account:
// copy the transcript, paste it there, copy the answer, and one click files it
// under the three headings here. Nothing is sent anywhere by this app.
import {languageName} from './primary-language.js';
import {chatPrompt,clock,covered,splitSentences} from './meeting-compose.js';
const REQUEST='Summarise this meeting';
/** What "Copy transcript" puts on the clipboard: a short request, then the words. */
export function transcriptToCopy({title='',participants='',when='',lines,language}){
 return REQUEST+' in '+languageName(language)+', using only what was said. Reply with exactly these three headings and short bullet points under each:\n\nKey points\nAction items (start with a verb; add who and by when, if said)\nOpen questions (unanswered questions and things not decided; start each blocker with "Blocker:")\n\n'+
  [title&&'Meeting: '+title,when&&'Date: '+when,participants&&'Participants: '+participants].filter(Boolean).join('\n')+'\n\nTranscript:\n'+lines.map(l=>'['+clock(l.atMs)+'] '+l.text).join('\n')+'\n';
}
const HEADINGS=[['actions',/\b(action|next steps?|to-?\s?dos?|tasks?|follow[- ]?ups?)\b/i],['questions',/\b(open|questions?|blockers?|risks?|issues?|unresolved|undecided|concerns?|pending|obstacles?)\b/i],['keyPoints',/\b(key|takeaways?|highlights?|decisions?|decided|main points?|discussion|discussed|overview|summary|tl;?dr|notes|facts?|updates?)\b/i]];
const plain=t=>t.replace(/!?\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/(\*\*|__|`+|~~)/g,'').replace(/(^|\s)[*_](\S[^*_]*)[*_](?=\s|[.,;:!?]|$)/g,'$1$2').replace(/^[\p{Extended_Pictographic}\uFE0F\s]+/u,'').replace(/\s+/g,' ').trim();
const CHATTER=/^(here(['’]s| is| are)\b|sure\b|certainly\b|of course\b|let me know\b|i hope\b|i can also\b|would you like\b|do you want\b|feel free\b|based on (the|your) transcript\b)/i;
const nothing=t=>/^(none|n\/a|nothing|no (action items?|open questions?|blockers?|tasks?|questions?|key points?)\b.*)[.!]?$/i.test(t);
/** Reads headings, bullets, checkboxes and tables. loose: text with no known heading. */
export function parseSummary(source){
 const out={keyPoints:[],actions:[],questions:[],loose:[],headed:false},lines=String(source).replace(/\r\n?/g,'\n').replace(/^```.*$/gm,'').split('\n');let list=null,blocker=false,parent=null,columns=null;
 const add=t=>{const text=plain(t).replace(/^\[[ xX]?\]\s*/,'');if(!text||nothing(text)||CHATTER.test(text))return;const value=blocker&&!/^blocker\b/i.test(text)&&!/[?？؟]$/u.test(text)?'Blocker: '+text:text;out[list||'loose'].push(value.slice(0,400));};
 for(const raw of lines){
  if(!raw.trim()||/^\s*([-*_])(\s*\1){2,}\s*$/.test(raw)){parent=null;if(!raw.includes('|'))columns=null;continue;}
  if(/^\s*\|.*\|\s*$/.test(raw)){
   const cells=raw.trim().slice(1,-1).split('|').map(plain);if(cells.every(c=>/^:?-+:?$/.test(c)))continue;
   if(!columns){columns=cells.map(c=>/task|action|item|what|point|question|issue/i.test(c)?'text':/owner|who|assignee|person|responsible/i.test(c)?'who':/due|when|date|deadline/i.test(c)?'when':/^(#|no\.?|id)$/i.test(c)?'skip':'more');continue;}
   const pick=k=>cells.filter((c,i)=>columns[i]===k&&c&&!/^(-|–|—|n\/a|tbd|none|unassigned)$/i.test(c)),main=pick('text').join(' ')||pick('more').join(' — '),extra=[...pick('who'),...pick('when')].join(', ');if(main)add(main.replace(/[.]$/,'')+(extra?' ('+extra+')':''));continue;
  }
  columns=null;const mark=/^(\s*)(?:[-*+•▪◦–]|\d{1,2}[.)])\s+(.*)$/.exec(raw),bare=plain(mark?mark[2]:raw).replace(/:$/,''),bold=/^\s*(#{1,6}\s|\*\*[^*]+\*\*:?\s*$|__[^_]+__:?\s*$)/.test(raw),short=bare.length<=60&&bare.split(' ').length<=8;
  // "Key points: we launch today" keeps the words after the colon as an item.
  const inline=!bold&&/^\s*(?:[-*]\s+)?(?:\*\*)?([^:*]{3,40}?)(?:\*\*)?:(?:\*\*)?\s+(\S.*)$/.exec(raw),named=t=>HEADINGS.find(([,re])=>re.test(t));
  const lead=inline&&/^(key points?|action items?|next steps?|open questions?|blockers?|decisions?|summary)$/i.test(inline[1].trim());
  const heading=!lead&&(bold||!mark&&short&&(/:\s*$/.test(raw)||named(bare)&&!/[.!?]$/.test(bare)&&bare.split(' ').length<=5))&&short?bare:null;
  if(heading){const hit=named(heading);list=hit?.[0]||null;blocker=/blocker|risk|obstacle|\bissues?\b/i.test(heading)&&!/question/i.test(heading);if(hit)out.headed=true;parent=null;continue;}
  if(lead&&!mark){list=named(inline[1])[0];blocker=/blocker/i.test(inline[1]);out.headed=true;add(inline[2]);continue;}
  if(mark){const depth=mark[1].replace(/\t/g,'    ').length;if(parent&&depth>parent.depth){add(parent.text+' '+plain(mark[2]));continue;}parent=/:\s*(\*\*)?$/.test(mark[2])?{depth,text:plain(mark[2])}:null;if(!parent)add(mark[2]);continue;}
  parent=null;if(list)for(const s of plain(raw).length>160?splitSentences(plain(raw)):[raw])add(s);else for(const s of splitSentences(plain(raw)))out.loose.push(s.slice(0,400));
 }
 return out;
}
/** null when it looks right; otherwise why it does not. */
export function suspicion(text,{transcript,title=''}){
 const t=text.trim();if(t.startsWith(REQUEST)&&/\nTranscript:\n/.test(t))return 'This is the transcript you copied, not the answer to it.';
 if(t.length<25)return 'This is too short to be a summary.';if(t.length>40000)return 'This is too long to be a summary.';
 const p=parseSummary(t),items=[...p.keyPoints,...p.actions,...p.questions,...p.loose];if(!items.length)return 'There is nothing to file in this text.';
 const share=covered(items.join(' '),transcript+' '+title);return p.headed&&share>=.35||share>=.5?null:'It does not seem to be about this meeting.';
}
const asked=(system,user,grammar)=>({prompt:chatPrompt(system,user),grammar});
const COMMITTED=/^(?:[A-Z][\w.]+(?: [A-Z][\w.]+)? (?:will|to|needs? to|should|must)\b|(?:we|you|i) (?:need|have) to\b|(?:add|ask|book|build|buy|call|catalog|check|clean|contact|create|decide|draft|email|find|finish|fix|follow|get|give|hire|investigate|make|order|plan|prepare|publish|release|review|schedule|send|set|share|ship|sign|start|talk|test|update|write)\b)/i;
const guess=t=>/[?？؟]$/u.test(t)||/^blocker\b/i.test(t)?'questions':COMMITTED.test(t)?'actions':/\b(blocked|stuck|waiting (?:on|for))\b/i.test(t)?'questions':'keyPoints';
/** Files a pasted answer under the three headings. generate is the local model, or
 * null where it is not installed; headings are read directly either way. */
export async function filePasted(text,{generate=null,progress=()=>{}}={}){
 const p=parseSummary(text),loose=p.loose.filter(t=>t.length>8).slice(0,40);let i=0;
 for(const t of p.headed&&loose.length<=2?[]:loose){
  progress({completed:i++,total:loose.length});if(CHATTER.test(t))continue;let list=guess(t);
  if(generate&&list==='keyPoints'){const a=String(await generate(asked('Answer with one word.','"'+t+'"\n\nIn meeting notes, is this a FACT, a TASK still to be done, an OPEN question or unsolved problem, or CHAT that belongs in none of them?','root ::= "FACT" | "TASK" | "OPEN" | "CHAT"\n'))).trim();if(a==='CHAT')continue;list={FACT:'keyPoints',TASK:'actions',OPEN:'questions'}[a]||list;}
  p[list].push(t);
 }
 // The answer is taken as written; only exact repeats are dropped.
 const seen=new Set(),tidy=l=>l.filter(t=>{const k=t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();return k&&!seen.has(k)&&seen.add(k);}).slice(0,40).map(text=>({text}));return {actions:tidy(p.actions),questions:tidy(p.questions),keyPoints:tidy(p.keyPoints)};
}
/** The local model's own opinion, for text the plain check doubts. */
export async function modelDoubts(text,transcript,generate){return String(await generate(asked('Answer YES or NO.','Meeting:\n'+transcript.slice(0,3500)+'\n\nText:\n'+text.slice(0,1500)+'\n\nIs the text a summary of the meeting?','root ::= "YES" | "NO"\n'))).trim()!=='YES';}
/** First two lines of what was pasted, for the question to the person. */
export const firstLines=text=>text.split('\n').map(l=>l.trim()).filter(Boolean).slice(0,2).map(l=>l.length>140?l.slice(0,139)+'…':l);
