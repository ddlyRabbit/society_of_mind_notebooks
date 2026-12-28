'use strict';
// What Windows needs around the app. The screens and what they do are Ubuntu's.
const path=require('node:path'),{spawn}=require('node:child_process');
class Windows{
 constructor({electron,binDir,test=false}){
  Object.assign(this,{electron,binDir});const {app}=electron;
  // One name for the window, its button on the taskbar and the shortcut in the Start menu. A copy from the Store has one of its own.
  if(!process.windowsStore)app.setAppUserModelId('co.societyofmind.notebooks');
  // Models are gigabytes. The usual folder is copied between the computers of a company or a school; this one stays here.
  if(!test&&process.env.LOCALAPPDATA)app.setPath('userData',path.join(process.env.LOCALAPPDATA,'Society of Mind','Notebooks'));
 }
 /** Windows has one switch for the microphone of all desktop apps, and one for the camera. With it off nothing would be heard. */
 async media(kind){
  const {systemPreferences,dialog,shell}=this.electron,mic=kind==='audio',word=mic?'microphone':'camera';if(!['denied','restricted'].includes(systemPreferences.getMediaAccessStatus(word)))return true;
  void dialog.showMessageBox(this.win,{type:'info',title:'Notebooks',message:'Windows keeps apps from using the '+word,detail:'Turn on "Let desktop apps access your '+word+'" in Settings.',buttons:['Open Settings','Not now'],defaultId:0,cancelId:1,noLink:true}).then(r=>{if(r.response===0)return shell.openExternal('ms-settings:privacy-'+(mic?'microphone':'webcam'));}).catch(()=>{});return false;
 }
 /** Ends this process from outside if it is still there after that time. See --end in native/cpu-probe.cpp. */
 endLater(seconds){try{spawn(path.join(this.binDir,'som-cpu-probe.exe'),['--end',String(process.pid),String(seconds)],{detached:true,stdio:'ignore',windowsHide:true}).on('error',()=>{}).unref();}catch{/* the app ends by itself nearly always */}}
}
module.exports={Windows};
