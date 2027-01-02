'use strict';
// Ubuntu and Windows do not fall asleep in the middle of a recording, a transcript, a summary or a download, also with the
// window minimised or the screen locked. The screen may go dark. A Mac has the same in mac.cjs.
const EVERY=5000;
class Awake{
 constructor({powerSaveBlocker,jobs=()=>0}){Object.assign(this,{powerSaveBlocker,jobs,held:null,busy:false,loading:false,asking:false});}
 attach(win){const timer=setInterval(()=>void this.look(win),EVERY);timer.unref();win.on('closed',()=>{clearInterval(timer);this.busy=this.loading=false;this.jobs=()=>0;this.power();});}
 /** The page knows whether it works. One that does not answer is asked no second time, and what it said last holds. */
 async look(win){
  if(this.asking||win.isDestroyed())return;this.asking=true;
  try{this.busy=await win.webContents.executeJavaScript('window.notebooksBusy?.()===true')===true;}catch{this.busy=false;}finally{this.asking=false;}
  this.power();
 }
 progress(e){this.loading=e?.total>0&&e.loaded<e.total;clearTimeout(this.quiet);if(this.loading){this.quiet=setTimeout(()=>this.progress(null),90000);this.quiet.unref?.();}this.power();}
 power(){
  const need=this.busy||this.loading||this.jobs()>0;
  if(need&&this.held===null)this.held=this.powerSaveBlocker.start('prevent-app-suspension');else if(!need&&this.held!==null){this.powerSaveBlocker.stop(this.held);this.held=null;}
 }
}
module.exports={Awake};
