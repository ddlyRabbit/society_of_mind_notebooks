'use strict';
// Where the window was and how large, for the next start.
const fss=require('node:fs'),path=require('node:path');
/** The window where it was left, if that place is still on a screen. */
function placed(saved,areas){
 const ok=saved&&['x','y','width','height'].every(k=>Number.isSafeInteger(saved[k]))&&saved.width>=320&&saved.height>=480;if(!ok)return null;
 const seen=areas.some(a=>saved.x+saved.width>a.x+80&&saved.x<a.x+a.width-80&&saved.y>=a.y-4&&saved.y<a.y+a.height-60);return seen?{x:saved.x,y:saved.y,width:saved.width,height:saved.height}:null;
}
/** For Ubuntu and Windows. The Mac's own file does the same beside its other things. */
class WindowPlace{
 constructor({screen,dir}){Object.assign(this,{screen,file:path.join(dir,'window-v1.json'),max:false});}
 options(){
  let saved=null;try{saved=JSON.parse(fss.readFileSync(this.file,'utf8'));}catch{/* the first start */}
  this.max=saved?.max===true;return placed(saved,this.screen.getAllDisplays().map(d=>d.workArea))||{};
 }
 attach(win){
  // Not before it is shown: maximizing would show it while it is still empty.
  if(this.max)win.once('show',()=>win.maximize());let later=null;
  const keep=()=>{clearTimeout(later);if(win.isDestroyed()||win.isMinimized())return;try{fss.writeFileSync(this.file,JSON.stringify({...win.getNormalBounds(),max:win.isMaximized()}),{mode:0o600});}catch{/* the usual size next time */}},soon=()=>{clearTimeout(later);later=setTimeout(keep,400);};
  for(const e of ['resize','move','maximize','unmaximize'])win.on(e,soon);win.on('close',keep);
 }
}
module.exports={placed,WindowPlace};
