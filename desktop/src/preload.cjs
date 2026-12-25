'use strict';
const {contextBridge,ipcRenderer}=require('electron');
const bridge=(prefix,methods)=>Object.freeze(Object.fromEntries(methods.map(method=>[method,args=>ipcRenderer.invoke('som:'+prefix+':'+method,args||{})])));
const workspace=bridge('workspace',['pickFolder','listFolder','readFolder','writeFolder','openFolderFile','createTransfer','readChunk','writeChunk','commitFolderFile','releaseTransfer','resolveFolderIdentity','deletePrivateAudioSession','prepareTransferExport','presentTransferExport','discardTransferExport','beginBulkExport','appendBulkExport','finishBulkExport','presentBulkExport','abortBulkExport','openExternalLink','releasePolicyInfo']);
const inference={...bridge('inference',['probe','summaryCapability','modelStatus','summaryStatus','installModel','installSummary','transcribePCM','probeLanguagePCM','selectSummary','cancel','releaseEngine','releaseSummary']),addListener:async(event,callback)=>{
 if(event!=='modelProgress'||typeof callback!=='function')throw Error('Unsupported model event');const fn=(_event,data)=>callback(data);ipcRenderer.on('som:modelProgress',fn);return {remove:()=>{ipcRenderer.removeListener('som:modelProgress',fn);return Promise.resolve();}};
}};
const update=bridge('update',['check','download','install']);
contextBridge.exposeInMainWorld('Capacitor',Object.freeze({getPlatform:()=>process.platform==='win32'?'windows':'linux',isNativePlatform:()=>true,Plugins:Object.freeze({WorkspaceNative:workspace,MeetingInferenceNative:Object.freeze(inference),DesktopUpdateNative:update})}));
contextBridge.exposeInMainWorld('somDesktop',Object.freeze({native:true,cloudConfigured:false}));
