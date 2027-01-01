'use strict';
const {contextBridge,ipcRenderer}=require('electron');
// People read these messages, so Electron's own words around them are taken off.
const plain=e=>Error(String(e?.message||e).replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/,''));
const bridge=(prefix,methods)=>Object.freeze(Object.fromEntries(methods.map(method=>[method,args=>ipcRenderer.invoke('som:'+prefix+':'+method,args||{}).catch(e=>{throw plain(e);})])));
const workspace=bridge('workspace',['pickFolder','listFolder','readFolder','writeFolder','openFolderFile','createTransfer','readChunk','writeChunk','commitFolderFile','releaseTransfer','resolveFolderIdentity','deletePrivateAudioSession','prepareTransferExport','presentTransferExport','discardTransferExport','beginBulkExport','appendBulkExport','finishBulkExport','presentBulkExport','abortBulkExport','openExternalLink','releasePolicyInfo','getSecret','setSecret','deleteSecret','googleAuthorize','googleCancel','googleDisconnect','googleStatus','googlePhoto','addGoogleClient','readClipboard','signupPlaces','siteServer']);
const inference={...bridge('inference',['probe','summaryCapability','modelStatus','summaryStatus','installModel','installSummary','transcribePCM','probeLanguagePCM','selectSummary','generate','readPicture','handwritingStatus','installHandwriting','removeModels','cancel','releaseEngine','releaseSummary']),addListener:async(event,callback)=>{
 if(event!=='modelProgress'||typeof callback!=='function')throw Error('Unsupported model event');const fn=(_event,data)=>callback(data);ipcRenderer.on('som:modelProgress',fn);return {remove:()=>{ipcRenderer.removeListener('som:modelProgress',fn);return Promise.resolve();}};
}};
const capture={...bridge('capture',['capture','cancel']),onProgress:callback=>{const fn=(_e,data)=>callback(data);ipcRenderer.on('som:captureProgress',fn);return ()=>ipcRenderer.removeListener('som:captureProgress',fn);}};
const cloudReady=ipcRenderer.sendSync('som:cloud-ready')===true;
const update=bridge('update',['check','open']);
contextBridge.exposeInMainWorld('Capacitor',Object.freeze({getPlatform:()=>({win32:'windows',darwin:'macos'})[process.platform]||'linux',isNativePlatform:()=>true,Plugins:Object.freeze({WorkspaceNative:workspace,MeetingInferenceNative:Object.freeze(inference),DesktopUpdateNative:update,CapacitorHttp:bridge('cloud',['request'])})}));
contextBridge.exposeInMainWorld('somDesktop',Object.freeze({native:true,cloudConfigured:cloudReady,cloudProviders:['google'],capture:Object.freeze(capture),...(process.platform==='darwin'?{mac:Object.freeze({state:s=>ipcRenderer.send('som:mac-state',s),notes:bridge('notes',['open','note','thing','file','close'])})}:{})}));
