// Optional in-context tour. No account, API calls, data creation, navigation,
// permission prompt or persistent UI when completed. Only local tour state.
export function startTour({app,steps,version=1}){
 if(!Array.isArray(steps)||steps.length<1||steps.length>5)return null;
 const key="som-"+app+"-tour-v"+version,replay="[data-som-tour-replay]";
 const read=()=>{try{const x=JSON.parse(localStorage.getItem(key)||"null");return x&&["active","paused","done"].includes(x.status)&&Number.isInteger(x.step)&&x.step>=0&&x.step<steps.length?x:null;}catch{return null;}};
 let state=read()||{status:"active",step:0},target=null,frame=0,returnFocus=null,started=false;
 const save=()=>{try{localStorage.setItem(key,JSON.stringify(state));}catch{}};
 const make=(tag,attrs={},text="")=>{const n=document.createElement(tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);if(text)n.textContent=text;return n;};
 const btn=(caption,kind="")=>make("button",{type:"button",class:"som-tour-button "+kind},caption);
 const card=make("section",{class:"som-tour",role:"dialog","aria-modal":"false","aria-labelledby":"som-tour-title","aria-describedby":"som-tour-description",hidden:""});
 const top=make("div",{class:"som-tour-kicker"}),count=make("span",{}),skip=btn("Skip tour","som-tour-quiet");
 top.append(count,skip);
 const title=make("h2",{id:"som-tour-title",tabindex:"-1"}),desc=make("p",{id:"som-tour-description"}),progress=make("div",{class:"som-tour-dots","aria-hidden":"true"}),footer=make("div",{class:"som-tour-actions"});
 const back=btn("Back"),next=btn("Next","som-tour-primary"),pause=btn("Later","som-tour-quiet");
 footer.append(pause,back,next);
 const live=make("div",{class:"som-tour-sr",role:"status","aria-live":"polite","aria-atomic":"true"});
 card.append(top,title,desc,progress,footer,live);
 document.body.append(card);
 function unmark(){if(target){target.classList.remove("som-tour-highlight");target=null;}}
 function visible(n){
  if(!n||n.closest("[hidden]")||!n.getClientRects().length)return false;
  const r=n.getBoundingClientRect(),s=getComputedStyle(n);
  return s.visibility!=="hidden"&&r.width>0&&r.height>0&&r.bottom>4&&r.top<innerHeight-4&&r.right>4&&r.left<innerWidth-4;
 }
 function update(){
  frame=0;for(const b of document.querySelectorAll(replay))if(b.textContent!==(state.status==="paused"?"Resume tour":"Quick tour"))b.textContent=state.status==="paused"?"Resume tour":"Quick tour";if(state.status!=="active"||card.hidden){unmark();return;}
  if([...document.querySelectorAll("dialog[open],[role=dialog][aria-modal=true]")].some(n=>!card.contains(n)&&visible(n))){finish("paused",false);return;}
  const selectors=steps[state.step].targets||[],candidate=selectors.flatMap(s=>Array.from(document.querySelectorAll(s))).find(n=>visible(n)&&!card.contains(n))||null;
  if(candidate!==target){unmark();target=candidate;target?.classList.add("som-tour-highlight");}
  // Avoid covering the highlighted control. No scrolling, resizing or
  // viewport interception; user can continue using the app at any time.
  const rect=target?.getBoundingClientRect();
  const preferred=rect&&rect.top+rect.height/2>innerHeight/2?"top":"bottom";
  // The independent library can populate after the first-run tour has
  // started. A newly discovered document must never be obscured by it.
  const documents=[...document.querySelectorAll("#documents button.document")].filter(visible);
  if(!documents.length){if(card.dataset.place!==preferred)card.dataset.place=preferred;return;}
  const controls=[candidate,...documents].filter(n=>n&&visible(n)).map(n=>n.getBoundingClientRect());
  const overlaps=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
  const fits=place=>{if(card.dataset.place!==place)card.dataset.place=place;const r=card.getBoundingClientRect();return !controls.some(c=>overlaps(r,c));};
  if(!fits(preferred)&&!fits(preferred==="top"?"bottom":"top"))finish("paused",false);
 }
 function schedule(){if(!frame)frame=requestAnimationFrame(update);}
 function show({focus=false}={}){
  if(state.status==="active"){
   card.hidden=false;
   const s=steps[state.step];count.textContent="Quick tour · "+(state.step+1)+" of "+steps.length;
   title.textContent=s.title;desc.textContent=s.text;
   progress.replaceChildren(...steps.map((_,i)=>make("i",{"class":i===state.step?"current":""})));
   back.disabled=state.step===0;next.textContent=state.step===steps.length-1?"Finish":"Next";
   live.textContent="Step "+(state.step+1)+" of "+steps.length+": "+s.title;
   schedule();if(focus)title.focus({preventScroll:true});
  }else{card.hidden=true;unmark();}
  for(const b of document.querySelectorAll(replay))if(b.textContent!==(state.status==="paused"?"Resume tour":"Quick tour"))b.textContent=state.status==="paused"?"Resume tour":"Quick tour";
 }
 function finish(status="done",focus=true){
  state={status,step:state.step};save();show();
  const restore=returnFocus;returnFocus=null;
  if(focus&&restore?.isConnected)restore.focus({preventScroll:true});
  else if(focus){const b=[...document.querySelectorAll(replay)].find(visible);b?.focus({preventScroll:true});}
 }
 function begin(origin){returnFocus=origin||null;state={status:"active",step:state.status==="paused"?state.step:0};save();show({focus:true});}
 function change(delta){const step=state.step+delta;if(step>=steps.length)return finish();if(step<0)return;state={status:"active",step};save();show({focus:true});}
 skip.onclick=()=>finish();pause.onclick=()=>finish("paused");next.onclick=()=>change(1);back.onclick=()=>change(-1);
 document.addEventListener("click",e=>{const b=e.target.closest?.(replay);if(b){e.preventDefault();begin(b);}});
 card.addEventListener("keydown",e=>{if(e.key==="Escape"){e.preventDefault();e.stopPropagation();finish();}});
 // Writing and text entry pause the card without consuming the interaction.
 // Other navigation continues the current tour step across routes.
 document.addEventListener("pointerdown",e=>{
  if(state.status==="active"&&!card.contains(e.target)&&e.target.closest?.("canvas,#pageArea,.ink-reader canvas,#documents .document,#editor button"))finish("paused",false);
 },{capture:true,passive:true});
 document.addEventListener("focusin",e=>{
  if(started&&state.status==="active"&&!card.contains(e.target)&&e.target.matches?.("input,textarea,[contenteditable=true]"))finish("paused",false);
 });
 new MutationObserver(schedule).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden","class","open"]});
 if(typeof ResizeObserver==="function")new ResizeObserver(schedule).observe(card);
 addEventListener("resize",schedule,{passive:true});addEventListener("scroll",schedule,{passive:true,capture:true});
 save();show();started=true;
 return {replay:begin,getState:()=>({...state})};
}

const notebookSteps=[
 {title:"Choose where notes live",text:"Use Storage to connect a private Google Drive, OneDrive or supported Files folder. You can also work entirely on this device. Nothing is connected for you.",targets:["#cloudOpen"]},
 {title:"Create your first notebook",text:"Choose New notebook, name your notebook and pick ruled, grid, dotted, plain or another paper. Add and organize pages as you go.",targets:["#newNotebook","#welcomeCreate","#paperStyle"]},
 {title:"Write, type and organize",text:"Use Pen, Highlight, Erase, Type or Image. Explore More for shapes, lasso, pen styles and cleanup. Undo is always available while editing.",targets:["#pen","#insertText","#moreTools"]},
 {title:"Annotate a PDF",text:"Choose Import PDF or Import from link. Add private annotations to your copy while keeping the original unchanged. Search PDF text, capture pages or add study links.",targets:["#importPdf","#importUrl","#findPdf","#capturePdf"]},
 {title:"Work offline and export",text:"Your notebook is available locally. When connected, changes sync privately to your selected storage. Export PDF to share a separate copy you control.",targets:["#exportPDF","#networkState","#cloudOpen"]}
];
if(window.parent===window)startTour({app:"notebooks",steps:notebookSteps});
