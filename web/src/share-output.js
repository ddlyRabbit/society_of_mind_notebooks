import {bytesBase64,TRANSFER_CHUNK} from './library.js';
import {MAX_ARCHIVE_BYTES} from './stored-zip.js';
export async function shareOutput(bytes,{name,mime='application/pdf',mode='save',signal=new AbortController().signal,progress=()=>{},authorize=async()=>{}}={}){
 const ext=mime==='application/pdf'?'.pdf':mime==='application/zip'?'.somnb':null;
 if(!ext||!['save','share'].includes(mode))throw Error('Unsupported export type');
 const clean=String(name||'Notebook').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').slice(0,155);name=clean.toLowerCase().endsWith(ext)?clean:clean+ext;
 const blob=bytes instanceof Blob?bytes:new Blob([bytes],{type:mime});if(blob.size<1||blob.size>MAX_ARCHIVE_BYTES)throw Error('Export exceeds 200 MiB');
 const file=new File([blob],name,{type:mime});const check=async()=>{if(signal?.aborted)throw new DOMException('Aborted','AbortError');await authorize();};await check();
 let host=null;try{if(location.origin==='https://learn.societyofmind.co'&&window.parent!==window&&window.parent.location.origin===location.origin&&typeof window.parent.tabletExportFile==='function')host=window.parent;}catch{}
 if(host){await check();return await host.tabletExportFile(file,{share:mode==='share',signal,authorize:check});}
 const native=globalThis.Capacitor?.Plugins?.WorkspaceNative;
 if(native?.shareTransfer&&native?.createTransfer){
  const {token}=await native.createTransfer({name,size:file.size});if(!token)throw Error('Native transfer could not be created');
  try{for(let offset=0;offset<file.size;offset+=TRANSFER_CHUNK){await check();const part=new Uint8Array(await file.slice(offset,offset+TRANSFER_CHUNK).arrayBuffer());await native.writeChunk({token,offset,base64:bytesBase64(part)});progress(Math.min(file.size,offset+part.length),file.size);}await check();return await native.shareTransfer({token,name,mimeType:mime,mode});}
  finally{await native.releaseTransfer?.({token}).catch(()=>{});}
 }
 if(mode==='share'&&navigator.canShare?.({files:[file]})){try{await navigator.share({files:[file],title:name});return {presented:true};}catch(e){if(e.name==='AbortError')return {cancelled:true};throw e;}}
 if(mode==='share')return {unavailable:true};
 await check();const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=name;a.rel='noopener';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);return {downloadStarted:true};
}
export const exportResultMessage=r=>r?.cancelled?'Export cancelled.':r?.unavailable?'Sharing is unavailable here. Choose Save to download the file.':r?.saved?'File saved. Original unchanged.':r?.presented?'Share options opened. Original unchanged.':r?.downloadStarted?'Download started. Original unchanged.':'Export completed. Original unchanged.';
