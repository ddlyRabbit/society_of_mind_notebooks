import {bytesBase64,TRANSFER_CHUNK} from './library.js';
import {MAX_ARCHIVE_BYTES} from './stored-zip.js';
/** The Ubuntu and Mac apps can put a file on the clipboard. No browser lets a page do that. */
export const copiesFiles=()=>Boolean(globalThis.somDesktop?.native&&globalThis.Capacitor?.Plugins?.WorkspaceNative?.presentTransferExport);
export async function shareOutput(bytes,{name,mime='application/pdf',mode='save',signal=new AbortController().signal,progress=()=>{},authorize=async()=>{},maxBytes=MAX_ARCHIVE_BYTES}={}){
 const ext=mime==='application/pdf'?'.pdf':mime==='application/zip'?/\.zip$/i.test(name||'')?'.zip':'.somnb':null;
 if(!ext||!['save','share','copy'].includes(mode)||mode==='copy'&&!copiesFiles())throw Error('Unsupported export type');
 const clean=String(name||'Notebook').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').slice(0,155);name=clean.toLowerCase().endsWith(ext)?clean:clean+ext;
 const blob=bytes instanceof Blob?bytes:new Blob([bytes],{type:mime});if(blob.size<1||blob.size>maxBytes)throw Error('Export exceeds 200 MiB');
 const file=new File([blob],name,{type:mime});const check=async()=>{if(signal?.aborted)throw new DOMException('Aborted','AbortError');await authorize();if(signal?.aborted)throw new DOMException('Aborted','AbortError');};await check();
 let host=null;try{if(location.origin==='https://learn.societyofmind.co'&&window.parent!==window&&window.parent.location.origin===location.origin&&typeof window.parent.tabletExportFile==='function')host=window.parent;}catch{}
 if(host){await check();return await host.tabletExportFile(file,{share:mode==='share',signal,authorize:check});}
 const native=globalThis.Capacitor?.Plugins?.WorkspaceNative;
 if(native?.createTransfer||native?.shareTransfer){
  if(!native.createTransfer||!native.writeChunk||!native.prepareTransferExport||!native.presentTransferExport||!native.discardTransferExport||!native.releaseTransfer)throw Error('Update the app to use native export.');
  const scope=crypto.randomUUID();let token=null,prepared=null;
  try{
   await check();token=(await native.createTransfer({name,size:file.size}))?.token;if(!token)throw Error('Native transfer could not be created');await check();
   for(let offset=0;offset<file.size;offset+=TRANSFER_CHUNK){await check();const part=new Uint8Array(await file.slice(offset,offset+TRANSFER_CHUNK).arrayBuffer());await check();await native.writeChunk({token,offset,base64:bytesBase64(part)});await check();progress(Math.min(file.size,offset+part.length),file.size);}
   await check();prepared=(await native.prepareTransferExport({token,name,mimeType:mime,scope}))?.token;if(!prepared)throw Error('Native export preparation failed');await check();
   return await native.presentTransferExport({token:prepared,mode,scope});
  } finally{
   if(prepared)await native.discardTransferExport({token:prepared,scope}).catch(()=>{});
   if(token)await native.releaseTransfer({token}).catch(()=>{});
  }
 }
 if(mode==='share'&&navigator.canShare?.({files:[file]})){try{await navigator.share({files:[file],title:name});return {presented:true};}catch(e){if(e.name==='AbortError')return {cancelled:true};throw e;}}
 if(mode==='share')return {unavailable:true};
 await check();const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=name;a.rel='noopener';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);return {downloadStarted:true};
}
export const exportResultMessage=r=>r?.cancelled?'Export cancelled.':r?.unavailable?'Sharing is unavailable here. Choose Save to download the file.':r?.copied?'PDF copied. Paste it in Gmail or wherever you like.':r?.saved?'File saved. Original unchanged.':r?.presented?'Share options opened. Original unchanged.':r?.downloadStarted?'Download started. Original unchanged.':'Export completed. Original unchanged.';
