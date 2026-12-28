// A short tour of the real screen: each step opens the right tab or drawer and
// points at the buttons it talks about. It never creates or changes a note.
const KEY='som-notebooks-tour-v2';
export const TOUR=[
 {title:'One long notebook',text:'The name is at the top; click it to change it. Every heading you add is numbered and listed under Contents. Just keep scrolling and writing, there are no page breaks.',targets:['#titleBlock']},
 {title:'Draw',text:'Pen, marker, eraser and lasso, with colours one click away. Ink to text turns the handwriting on the page into typed text, and Undo brings the ink back.',tab:'draw',targets:['#pen','#cleanInk']},
 {title:'Type and insert',text:'Click Text, then anywhere on the page. Add headings, lists, to-dos, tables, pictures and photos. New things appear in the middle of the screen.',tab:'insert',targets:['#insertText','#insertTable']},
 {title:'Record a meeting',text:'Add meeting, then Record. After Stop, the transcript and summary are made on this device: key points, action items, and open questions with blockers. Notes you type or write below the meeting guide the summary, and Resume adds to it later.',tab:'insert',targets:['.meeting-bar','#addMeeting']},
 {title:'Use your own ChatGPT or Claude for the summary',text:'Optional, and one click each way:',steps:['Click Copy transcript in the meeting.','Paste it into ChatGPT or Claude and copy the answer. The instructions are already in it.','Click Paste summary. The three lists fill themselves.'],after:'If the copied text does not look right, you are asked first. Your transcript leaves this device only when you paste it somewhere.',targets:['.meeting-tool']},
 {title:'Your library',text:'Folders on the left, notebooks and PDFs on the right; drag to move them. The lock button puts a password on a folder. Paste a link to save a web page as PDF, or bring in your Obsidian notes.',drawer:true,targets:['.columns','#linkForm']},
 {title:'Use a folder again',text:'Right-click a folder, or hold it on a touch screen, and duplicate its structure: the original template, or the notebooks and headings as they are now. Your notes stay out of the copy.',drawer:true,targets:['#folderColumn','.columns']},
 {title:'Keep it safe',text:'Sign in with Google Drive to have everything on all your devices. Export all saves every notebook and PDF in one zip. You can open this tour again from here.',drawer:true,account:true,targets:['#storagePanel button','#exportAll']}];
export function createTour({showTab=()=>{},showDrawer=()=>{},ended=()=>{},steps:source=TOUR}={}){
 let steps;
 const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;},button=(text,cls,fn)=>{const b=make('button',cls,text);b.type='button';b.onclick=fn;return b;};
 let card=null,ring=null,at=0,frame=0,back=null,scrolled=-1;
 const seen=()=>{try{return localStorage.getItem(KEY)==='done';}catch{return true;}},visible=n=>{const r=n.getBoundingClientRect();return r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth;};
 function place(){
  frame=0;if(!card)return;const target=(steps[at].targets||[]).map(q=>[...document.querySelectorAll(q)].find(visible)).find(Boolean),w=card.offsetWidth,h=card.offsetHeight,gap=14,edge=12;
  // On a short screen the thing may be further down: bring it into view once.
  if(!target&&scrolled!==at){const below=(steps[at].targets||[]).flatMap(q=>[...document.querySelectorAll(q)]).find(n=>n.getClientRects().length);if(below){scrolled=at;below.scrollIntoView({block:'center'});later();}}
  if(!target){ring.hidden=true;Object.assign(card.style,{left:Math.max(edge,(innerWidth-w)/2)+'px',top:Math.max(edge,(innerHeight-h)/2)+'px'});return;}
  const r=target.getBoundingClientRect(),top=Math.max(4,r.top),bottom=Math.min(innerHeight-4,r.bottom);ring.hidden=false;Object.assign(ring.style,{left:r.left-5+'px',top:top-5+'px',width:r.width+10+'px',height:bottom-top+10+'px'});
  // Beside the thing it explains: below, above, right, left, and never over it.
  const fits=[[r.left,bottom+gap],[r.left,top-gap-h],[r.right+gap,top],[r.left-gap-w,top]].map(([x,y])=>[Math.max(edge,Math.min(innerWidth-w-edge,x)),y]).find(([x,y])=>y>=edge&&y+h<=innerHeight-edge&&(y>=bottom||y+h<=top||x>=r.right||x+w<=r.left));
  const [x,y]=fits||[innerWidth-w-edge,innerHeight-h-edge];Object.assign(card.style,{left:x+'px',top:y+'px'});
 }
 const later=()=>{if(!frame)frame=requestAnimationFrame(place);};
 function show(focus=true){
  const s=steps[at];scrolled=-1;if(s.tab)showTab(s.tab);showDrawer(!!s.drawer,!!s.account);card.replaceChildren();const head=make('div','tour-head');head.append(make('span','',(at+1)+' of '+steps.length),button('Skip','tour-skip',finish));const title=make('h2','',s.title);title.id='tourTitle';title.tabIndex=-1;card.append(head,title,make('p','',s.text));
  if(s.steps){const list=make('ol');for(const t of s.steps)list.append(make('li','',t));card.append(list);}if(s.after)card.append(make('p','tour-after',s.after));
  const row=make('div','tour-row');if(at)row.append(button('Back','',()=>{at--;show();}));row.append(button(at===steps.length-1?'Done':'Next','primary',()=>{if(at===steps.length-1)finish();else{at++;show();}}));card.append(row);if(focus)title.focus({preventScroll:true});later();setTimeout(later,280);
 }
 function finish(){try{localStorage.setItem(KEY,'done');}catch{}card?.remove();ring?.remove();card=ring=null;window.removeEventListener('resize',later);document.removeEventListener('scroll',later,true);document.removeEventListener('keydown',key,true);ended();back?.focus?.({preventScroll:true});back=null;}
 function key(e){if(e.key==='Escape'){e.preventDefault();e.stopPropagation();finish();}}
 // Started by itself, it leaves the keyboard where it is: someone may be typing.
 function start(from=null,{quiet=false}={}){if(card)finish();steps=typeof source==='function'?source():source;back=from;at=0;card=make('section','tour');card.setAttribute('role','dialog');card.setAttribute('aria-labelledby','tourTitle');ring=make('div','tour-ring');ring.setAttribute('aria-hidden','true');document.body.append(ring,card);window.addEventListener('resize',later);document.addEventListener('scroll',later,true);document.addEventListener('keydown',key,true);show(!quiet);}
 return {start,finish,seen,get open(){return !!card;}};
}
