'use strict';
// What makes the app a Mac app. The screens are the ones every computer shows; this adds what
// people expect around them on a Mac: one surface with the window's buttons in it, a menu bar,
// Dock, files opened from Finder, and a window that can be closed while the app goes on.
const path=require('node:path'),fs=require('node:fs/promises'),fss=require('node:fs'),crypto=require('node:crypto');
const LIGHTS={x:16,y:14},SITE='https://notebooks.societyofmind.co',MAX_PDF=200*1024*1024;
// Room for the window's three buttons: above the library, or before the tools when it is closed.
const CSS=`
.mac:not(.mac-full) #library{padding-top:42px}
.mac:not(.mac-full) body:not(.drawer-beside) .bar #libraryToggle{margin-left:76px}
.mac .bar,.mac .asidehead,.mac .account-head,.mac #welcome{-webkit-app-region:drag}
.mac .bar>*:not(.spacer),.mac .asidehead>button,.mac .account-head>button,.mac #welcome>*{-webkit-app-region:no-drag}
.mac #library::before,.mac dialog.hello::before{content:"";position:absolute;inset:0 0 auto;height:34px;-webkit-app-region:drag}
.mac dialog.hello::before{position:fixed}
.mac-full #library::before{display:none}
`;
/** Runs in the page. Everything goes through the buttons that are already there. */
function page(){
 const root=document.documentElement,$=id=>document.getElementById(id);root.classList.add('mac');if(globalThis.notebooksMac)return;
 for(const b of document.querySelectorAll('[title*="Ctrl+"]'))b.title=b.title.replace('Ctrl+','⌘');
 const press=id=>{const b=$(id);if(b&&!b.disabled)b.click();},tab=name=>{const b=document.querySelector('.bar-tabs [data-show='+name+']');if(b?.offsetParent)b.click();},
  typing=()=>Boolean(document.activeElement?.matches?.('input:not([type=range],[type=checkbox]),textarea')||document.activeElement?.isContentEditable),
  library=()=>{if(!$('library').classList.contains('open'))press('libraryToggle');};
 const tool=(where,id)=>()=>{tab(where);press(id);};
 const does={new:()=>press('newNotebook'),openPdf:()=>press('importPdf'),obsidian:()=>press('importObsidian'),export:()=>press('exportPDF'),exportAll:()=>press('exportAll'),find:()=>{const bar=$('findBar');if(bar&&!bar.hidden)bar.querySelector('input').select();else press('findText');},zoomIn:()=>press('zoomIn'),zoomOut:()=>press('zoomOut'),library:()=>press('libraryToggle'),tour:()=>press('tourOpen'),
  search:()=>{library();press('accountClose');$('search').focus();$('search').select();},settings:()=>{library();press('accountButton');},
  pen:tool('draw','pen'),pencil:tool('draw','pencil'),highlighter:tool('draw','highlighter'),eraser:tool('draw','eraser'),lasso:tool('draw','lasso'),inkToText:tool('draw','cleanInk'),
  text:tool('insert','insertText'),heading1:tool('insert','heading1'),heading2:tool('insert','heading2'),heading3:tool('insert','heading3'),bullets:tool('insert','bulletList'),numbers:tool('insert','numberList'),todo:tool('insert','todoList'),bold:tool('insert','textBold'),underline:tool('insert','textUnderline'),table:tool('insert','insertTable'),image:tool('insert','insertImage'),meeting:tool('insert','addMeeting')};
 let last='';
 const state=()=>({notebook:!$('editor').hidden,dialog:Boolean(document.querySelector('dialog[open]')),library:$('library').classList.contains('open'),busy:globalThis.notebooksBusy?.()===true}),
  tell=()=>{const s=state(),now=JSON.stringify(s);if(now!==last){last=now;globalThis.somDesktop.mac.state(s);}};
 globalThis.notebooksMac=Object.freeze({
  /** Answers 'text' when the system's own undo is meant. */
  run(name){if((name==='undo'||name==='redo')&&typing())return 'text';if(document.querySelector('dialog[open]'))return 'dialog';if(name==='undo'||name==='redo')press(name);else does[name]?.();setTimeout(tell);return 'done';},
  /** PDFs from Finder or the Dock land where a dropped one would. */
  async open(files){
   const data=new DataTransfer();for(const f of files){const r=await fetch(f.url);if(!r.ok)throw Error('This PDF could not be read.');data.items.add(new File([await r.blob()],f.name,{type:'application/pdf'}));}
   for(let i=0;i<600&&(document.querySelector('dialog[open]')||document.body.classList.contains('library-empty')&&i<6);i++)await new Promise(r=>setTimeout(r,500));
   ($('documents')||document.body).dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:data}));
  }});
 // Two fingers on the trackpad: the paper follows them at once, about the point under the pointer,
 // and is drawn sharp when they rest. The app's own zoom takes over from there.
 const area=$('pageArea'),frame=$('pageFrame'),between=(n,a,b)=>Math.max(a,Math.min(b,n));let pinch=null;
 const settle=p=>{p.sheet.style.transform=p.sheet.style.transformOrigin='';area.scrollLeft=(p.left+p.x)*p.by-p.x;area.scrollTop=(p.top+p.y)*p.by-p.y;};
 const rest=()=>{const p=pinch,width=frame.offsetWidth;p.ended=true;let seen=false;const done=()=>{clearTimeout(late);size.disconnect();if(pinch===p)pinch=null;},
   size=new ResizeObserver(()=>{if(!seen&&frame.offsetWidth!==width){seen=true;settle(p);requestAnimationFrame(()=>{settle(p);done();});}}),late=setTimeout(()=>{p.sheet.style.transform=p.sheet.style.transformOrigin='';done();},1500);
  size.observe(frame);area.dispatchEvent(new WheelEvent('wheel',{ctrlKey:true,cancelable:true,deltaY:-Math.log(p.by)/.002}));};
 area.addEventListener('wheel',e=>{
  if(!e.isTrusted||!e.ctrlKey&&!e.metaKey)return;e.preventDefault();e.stopImmediatePropagation();if(pinch?.ended||!pinch&&frame.dataset.pageReady!=='true')return;
  if(!pinch){const box=area.getBoundingClientRect(),sheet=area.querySelector('.continuous-pages')||frame;pinch={sheet,zoom:between(frame.offsetWidth/area.clientWidth,.5,4),by:1,x:e.clientX-box.x,y:e.clientY-box.y,left:area.scrollLeft,top:area.scrollTop};sheet.style.transformOrigin=(pinch.left+pinch.x)+'px '+(pinch.top+pinch.y)+'px';}
  // A mouse wheel turns in large steps, fingers in small ones.
  pinch.by=between(pinch.by*Math.exp(-e.deltaY*(Math.abs(e.deltaY)<50?.01:.002)),.5/pinch.zoom,4/pinch.zoom);pinch.sheet.style.transform='scale('+pinch.by+')';clearTimeout(pinch.timer);pinch.timer=setTimeout(rest,140);
 },{capture:true,passive:false});
 new MutationObserver(tell).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open','hidden','class']});setInterval(tell,2000);tell();
}
/** The window where it was left, if that place is still on a screen. */
function placed(saved,areas){
 const ok=saved&&['x','y','width','height'].every(k=>Number.isSafeInteger(saved[k]))&&saved.width>=320&&saved.height>=480;if(!ok)return null;
 const seen=areas.some(a=>saved.x+saved.width>a.x+80&&saved.x<a.x+a.width-80&&saved.y>=a.y-4&&saved.y<a.y+a.height-60);return seen?{x:saved.x,y:saved.y,width:saved.width,height:saved.height}:null;
}
/** The menu bar holds the app's own menu and no other. macOS wants that one. Everything else is a button
 * in the page, and its shortcut works from an item that isn't shown: on a Mac also Copy and Paste need one.
 * run(name) presses the button of that name in the page; s is what the page last said. */
function menuTemplate({name,run,edit,emoji=()=>{},full=()=>{},s={}}){
 const open=s.notebook===true&&!s.dialog,free=!s.dialog,sep={type:'separator'},item=(label,what,accelerator,enabled=open)=>({label,enabled,...(accelerator?{accelerator}:{}),click:()=>run(what)});
 const keys=[
  item('New Notebook','new','Command+N',free),item('Open PDF…','openPdf','Command+O',free),item('Export…','export','Command+E'),{role:'close'},{role:'minimize'},
  // macOS looks after its own full screen item, and doesn't answer to its shortcut while the item is hidden.
  {label:'Full Screen',accelerator:'Control+Command+F',click:full},
  {label:'Undo',accelerator:'Command+Z',click:()=>edit('undo')},{label:'Redo',accelerator:'Shift+Command+Z',click:()=>edit('redo')},{role:'cut'},{role:'copy'},{role:'paste'},{role:'pasteAndMatchStyle'},{role:'selectAll'},
  item('Find in Notebook…','find','Command+F'),item('Search All Notebooks','search','Shift+Command+F',free),{label:'Emoji & Symbols',accelerator:'Control+Command+Space',click:emoji},
  item('Text','text','Command+T'),item('Table','table','Alt+Command+T'),item('Meeting','meeting','Shift+Command+M'),
  item('Bold','bold','Command+B'),item('Underline','underline','Command+U'),item('Heading','heading1','Alt+Command+1'),item('Subheading','heading2','Alt+Command+2'),item('Smaller Heading','heading3','Alt+Command+3'),item('Bulleted List','bullets','Shift+Command+7'),item('Numbered List','numbers','Shift+Command+9'),item('To-do List','todo','Shift+Command+L'),
  item('Pen','pen','Command+1'),item('Pencil','pencil','Command+2'),item('Marker','highlighter','Command+3'),item('Eraser','eraser','Command+4'),item('Lasso','lasso','Command+5'),
  item('Library','library','Control+Command+S'),item('Zoom In','zoomIn','Command+Plus'),item('Zoom Out','zoomOut','Command+-')];
 return [{label:name,submenu:[{role:'about'},sep,item('Settings…','settings','Command+,',free),sep,{role:'services'},sep,{role:'hide'},{role:'hideOthers'},{role:'unhide'},sep,{role:'quit'},...keys.map(k=>({...k,visible:false,acceleratorWorksWhenHidden:true}))]}];
}
/** For text: the system's spelling, dictionary and clipboard, where a page has no menu of its own. */
function textMenu(p,contents){
 if(!p.isEditable&&!p.selectionText?.trim())return null;const sep={type:'separator'},words=p.isEditable&&p.misspelledWord?(p.dictionarySuggestions||[]).slice(0,5):[],found=p.selectionText?.trim();
 return [
  ...words.map(w=>({label:w,click:()=>contents.replaceMisspelling(w)})),...(p.isEditable&&p.misspelledWord?[{label:'Learn Spelling',click:()=>contents.session.addWordToSpellCheckerDictionary(p.misspelledWord)},sep]:[]),
  ...(found?[{label:'Look Up “'+(found.length>24?found.slice(0,24)+'…':found)+'”',click:()=>contents.showDefinitionForSelection()},sep]:[]),
  ...(p.isEditable?[{role:'cut',enabled:p.editFlags.canCut}]:[]),{role:'copy',enabled:p.editFlags.canCopy},...(p.isEditable?[{role:'paste',enabled:p.editFlags.canPaste}]:[])];
}
class Mac{
 constructor({electron,dir}){Object.assign(this,{electron,dir,file:path.join(dir,'window-v1.json'),win:null,quitting:false,said:{},opened:new Map(),waiting:[],ready:false,awake:null,working:false});
  const {app}=electron;app.on('open-file',(e,p)=>{e.preventDefault();if(/\.pdf$/i.test(p)){this.waiting.push(p);this.hand();}});
  app.on('activate',()=>this.show());}
 /** Before the window is made. */
 options(){
  const {app,screen,nativeTheme}=this.electron;let saved=null;try{saved=JSON.parse(fss.readFileSync(this.file,'utf8'));}catch{/* the first start */}
  app.setAboutPanelOptions({applicationName:'Notebooks',applicationVersion:app.getVersion(),version:'',copyright:'Society of Mind',website:SITE});
  this.full=saved?.full===true;return {...placed(saved,screen.getAllDisplays().map(d=>d.workArea)),titleBarStyle:'hiddenInset',trafficLightPosition:LIGHTS,backgroundColor:nativeTheme.shouldUseDarkColors?'#131419':'#F1E7DE'};
 }
 attach(win){
  this.win=win;const {ipcMain,Menu,app}=this.electron,contents=win.webContents;
  const full=()=>{void contents.executeJavaScript('document.documentElement.classList.toggle("mac-full",'+win.isFullScreen()+')').catch(()=>{});};
  // Also after a reload, so before anything is seen.
  contents.on('dom-ready',()=>{this.dressed=(async()=>{await contents.insertCSS(CSS);await contents.executeJavaScript('('+page+')()');full();})().catch(()=>{});});
  win.on('enter-full-screen',full);win.on('leave-full-screen',full);
  let later=null;const keep=()=>{clearTimeout(later);later=setTimeout(()=>{if(!win.isDestroyed())void fs.writeFile(this.file,JSON.stringify({...win.getNormalBounds(),full:win.isFullScreen()}),{mode:0o600}).catch(()=>{});},400);};
  for(const e of ['resize','move','enter-full-screen','leave-full-screen'])win.on(e,keep);
  contents.on('context-menu',(_e,p)=>{const t=textMenu(p,contents);if(t)Menu.buildFromTemplate(t).popup({window:win});});
  ipcMain.on('som:mac-state',(event,s)=>{if(event.sender!==contents||event.senderFrame!==contents.mainFrame||!s||typeof s!=='object')return;this.said=Object.fromEntries(['notebook','dialog','library','busy'].map(k=>[k,s[k]===true]));this.menu();this.power();});
  setInterval(()=>this.power(),5000).unref();
  app.dock?.setMenu(Menu.buildFromTemplate([{label:'New Notebook',click:()=>{this.show();void this.run('new');}}]));this.menu();
 }
 menu(){const s=this.said,key=[s.notebook,s.dialog].join();if(key===this.menuFor)return;this.menuFor=key;const {Menu,app}=this.electron;
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate({name:'Notebooks',s,run:n=>{this.show();void this.run(n);},edit:n=>void this.edit(n),emoji:()=>app.showEmojiPanel(),full:()=>{this.show();this.win.setFullScreen(!this.win.isFullScreen());}})));}
 run(name){return this.win.webContents.executeJavaScript('globalThis.notebooksMac?.run('+JSON.stringify(name)+')',true).catch(()=>null);}
 async edit(name){if(await this.run(name)==='text')this.win.webContents[name]();}
 show(){const w=this.win;if(!w||w.isDestroyed()||!this.ready)return;if(w.isMinimized())w.restore();w.show();w.focus();}
 /** After the page has loaded: full screen again if it was, and the files that opened the app. */
 async begin(){await this.dressed;this.ready=true;this.win.show();if(this.full)this.win.setFullScreen(true);this.hand();}
 /** A Mac keeps Notebooks open without its window. Quit is what ends it. True: the window only went away. */
 hides(){if(this.quitting)return false;const w=this.win;if(w.isFullScreen()){w.once('leave-full-screen',()=>w.hide());w.setFullScreen(false);}else w.hide();return true;}
 /** Asked to quit, with nothing being recorded or written. */
 free(){return this.quitting&&this.said.busy===false;}
 async hand(){
  if(!this.ready||!this.waiting.length)return;const files=[];
  for(const p of this.waiting.splice(0,50))try{const st=await fs.stat(p);if(!st.isFile()||st.size>MAX_PDF)throw Error();const id=crypto.randomUUID();this.opened.set(id,p);files.push({url:'/opened/'+id,name:path.basename(p)});}catch{this.electron.dialog.showErrorBox('This PDF could not be opened',path.basename(p)+' is missing or larger than 200 MB.');}
  if(!files.length)return;this.show();await this.win.webContents.executeJavaScript('globalThis.notebooksMac.open('+JSON.stringify(files)+')',true).catch(()=>{});for(const f of files)this.opened.delete(f.url.slice(8));
 }
 /** The file behind an address made by hand(), once. */
 take(pathname){const id=/^\/opened\/([0-9a-f-]{36})$/.exec(pathname)?.[1],p=id&&this.opened.get(id);if(p)this.opened.delete(id);return p||null;}
 /** The Mac doesn't fall asleep in the middle of a recording, a summary or a download. The screen may go dark. */
 power(){const {powerSaveBlocker}=this.electron,need=this.working||this.said.busy===true||this.models?.jobs.size>0;if(need&&this.awake===null)this.awake=powerSaveBlocker.start('prevent-app-suspension');else if(!need&&this.awake!==null){powerSaveBlocker.stop(this.awake);this.awake=null;}}
 /** A download on the Dock icon, and work that should not be cut short by sleep. */
 progress(e){const part=e?.total>0?e.loaded/e.total:1,done=part>=1;this.working=!done;clearTimeout(this.quiet);if(!done)this.quiet=setTimeout(()=>this.progress(null),90000);if(this.win&&!this.win.isDestroyed())this.win.setProgressBar(done?-1:Math.max(.01,part));this.power();}
 /** macOS asks about the microphone and the camera once. After a no, only System Settings can change it. */
 async media(kind){
  const {systemPreferences,dialog,shell}=this.electron,mic=kind==='audio';if(await systemPreferences.askForMediaAccess(mic?'microphone':'camera'))return true;
  const word=mic?'microphone':'camera';void dialog.showMessageBox(this.win,{type:'info',message:'Notebooks can’t use the '+word,detail:'Turn on Notebooks in System Settings, under Privacy & Security, '+(mic?'Microphone':'Camera')+'.',buttons:['Open System Settings','Not Now'],defaultId:0,cancelId:1}).then(r=>{if(r.response===0)return shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_'+(mic?'Microphone':'Camera'));}).catch(()=>{});return false;
 }
}
module.exports={Mac,CSS,page,placed,menuTemplate,textMenu};
