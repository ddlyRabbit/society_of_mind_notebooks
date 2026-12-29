'use strict';
// What Windows needs around the app. The screens and what they do are Ubuntu's.
const path=require('node:path'),{spawn}=require('node:child_process');
/** ...\WindowsApps\Name_1.0.7.0_x64__abc\app\Notebooks.exe has its own folder at Packages\Name_abc. */
const storeFolder=exe=>{const m=/\\WindowsApps\\([\w.-]+?)_[\d.]+_\w+?_[^\\_]*_([a-z0-9]{13})\\/i.exec(exe);return m&&['Packages',m[1]+'_'+m[2],'LocalCache'];};
class Windows{
 constructor({electron,binDir,test=false}){
  Object.assign(this,{electron,binDir});const {app}=electron;
  // One name for the window, its button on the taskbar and the shortcut in the Start menu. A copy from the Store has one of its own.
  if(!process.windowsStore)app.setAppUserModelId('co.societyofmind.notebooks');
  // Notes are in the person's own folder, where the copy from the website and the one from the Store find the
  // same ones, and only one of the two is open at a time.
  if(!test)app.setPath('userData',path.join(app.getPath('home'),'.societyofmind','notebooks'));
  // The models are gigabytes and go with the app: Windows deletes a Store copy's own folder, and
  // resources/installer.nsh the other one.
  this.models=test||!process.env.LOCALAPPDATA?null:path.join(process.env.LOCALAPPDATA,...(storeFolder(process.execPath)||['Society of Mind','Notebooks']),'meeting-models-v1');
 }
 /** Windows has one switch for the microphone of all desktop apps, and one for the camera. With it off nothing would be heard. */
 async media(kind){
  const {systemPreferences,dialog,shell}=this.electron,mic=kind==='audio',word=mic?'microphone':'camera';if(!['denied','restricted'].includes(systemPreferences.getMediaAccessStatus(word)))return true;
  void dialog.showMessageBox(this.win,{type:'info',title:'Notebooks',message:'Windows keeps apps from using the '+word,detail:'Turn on "Let desktop apps access your '+word+'" in Settings.',buttons:['Open Settings','Not now'],defaultId:0,cancelId:1,noLink:true}).then(r=>{if(r.response===0)return shell.openExternal('ms-settings:privacy-'+(mic?'microphone':'webcam'));}).catch(()=>{});return false;
 }
 /** Ends this process from outside if it is still there after that time. See --end in native/cpu-probe.cpp. */
 endLater(seconds){try{spawn(path.join(this.binDir,'som-cpu-probe.exe'),['--end',String(process.pid),String(seconds)],{detached:true,stdio:'ignore',windowsHide:true}).on('error',()=>{}).unref();}catch{/* the app ends by itself nearly always */}}
}
module.exports={Windows,storeFolder};
