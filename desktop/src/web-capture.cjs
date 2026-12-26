'use strict';
// Save a public link as a PDF. A PDF is copied as it is; a web page is opened in
// a throwaway, sandboxed window and printed. Nothing is shared with the app or
// kept afterwards: no cookies, no permissions, no downloads, no pop-ups.
const net=require('node:net'),crypto=require('node:crypto');
const MAX_BYTES=200*1024*1024,LOAD_MS=45000;
function privateAddress(ip){
 const v=String(ip).toLowerCase();if(net.isIPv4(v)){const [a,b]=v.split('.').map(Number);return a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&(b===168||b===0)||a===100&&b>=64&&b<=127||a===198&&(b===18||b===19);}
 if(!net.isIPv6(v))return true;const mapped=/^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/.exec(v);if(mapped)return privateAddress(mapped[1]);
 // The same address can be written in hex: ::ffff:c0a8:101 is 192.168.1.1.
 const hex=/^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(v);if(hex){const n=parseInt(hex[1],16)*65536+parseInt(hex[2],16);return privateAddress([n>>>24,n>>>16&255,n>>>8&255,n&255].join('.'));}
 return v==='::'||v==='::1'||/^f[cd]/.test(v)||/^fe[89ab]/.test(v)||v.startsWith('ff');
}
function publicURL(raw){
 let u;try{u=new URL(String(raw).trim());}catch{throw Error('Enter a web address.');}
 const host=u.hostname.replace(/^\[|\]$/g,'').replace(/\.$/,'').toLowerCase();
 if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.href.length>4096||net.isIP(host)&&privateAddress(host)||!net.isIP(host)&&(!host.includes('.')||/\.(?:local|localhost|internal|lan|home|test|invalid|onion)$/.test(host)))throw Error('Only public web links can be imported.');
 return u;
}
class WebCapture{
 constructor({electron,emit=()=>{}}){this.electron=electron;this.emit=emit;this.jobs=new Map();}
 cancel(a){const j=this.jobs.get(a.requestId);if(!j)return {ok:false};j.controller.abort();return {ok:true};}
 async capture(a){
  const id=a.requestId;if(typeof id!=='string'||!/^[\w-]{16,80}$/.test(id)||this.jobs.size)throw Error('Another import is still running.');
  const url=publicURL(a.url),controller=new AbortController(),{signal}=controller,{session,BrowserWindow}=this.electron,ses=session.fromPartition('capture-'+crypto.randomUUID()),hosts=new Map();let win=null;
  this.jobs.set(id,{controller});const stage=(text,loaded=0,total=0)=>this.emit({requestId:id,stage:text,loaded,total});
  const allowed=async raw=>{let u;try{u=new URL(raw);}catch{return false;}if(['data:','blob:'].includes(u.protocol))return true;if(!['http:','https:','ws:','wss:'].includes(u.protocol))return false;const host=u.hostname.replace(/^\[|\]$/g,'');if(net.isIP(host))return !privateAddress(host);
   if(!hosts.has(host))hosts.set(host,ses.resolveHost(host).then(r=>r.endpoints.length>0&&r.endpoints.every(e=>!privateAddress(e.address)),()=>false));return hosts.get(host);};
  try{
   ses.setUserAgent(ses.getUserAgent().replace(/\s(?:som-notebooks|Notebooks|Electron)\/\S+/gi,''));
   ses.setPermissionRequestHandler((_w,_p,done)=>done(false));ses.setPermissionCheckHandler(()=>false);ses.on('will-download',e=>e.preventDefault());
   ses.webRequest.onBeforeRequest((d,done)=>{void allowed(d.url).then(ok=>done({cancel:!ok||signal.aborted}));});
   if(!await allowed(url.href))throw Error('This address could not be found, or is not public.');
   stage('Opening the link');
   const reply=await ses.fetch(url.href,{signal:AbortSignal.any([signal,AbortSignal.timeout(LOAD_MS)]),headers:{Accept:'text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8'}}).catch(()=>{throw Error(signal.aborted?'Import cancelled.':'The link could not be opened.');});
   if(!reply.ok)throw Error('The site refused this link ('+reply.status+').');
   const type=(reply.headers.get('content-type')||'').toLowerCase(),finalUrl=publicURL(reply.url||url.href).href,name=/filename\*?=(?:UTF-8'')?"?([^";]+)/i.exec(reply.headers.get('content-disposition')||'')?.[1];
   const looksPdf=type.includes('application/pdf')||/octet-stream/.test(type)&&/\.pdf$/i.test(new URL(finalUrl).pathname);
   if(looksPdf){
    const total=Number(reply.headers.get('content-length'))||0;if(total>MAX_BYTES)throw Error('This PDF is larger than 200 MB.');const parts=[];let n=0;for await(const part of reply.body){n+=part.length;if(n>MAX_BYTES)throw Error('This PDF is larger than 200 MB.');parts.push(part);stage('Downloading the PDF',n,total);}
    const bytes=Buffer.concat(parts);if(!bytes.subarray(0,1024).includes('%PDF-'))throw Error('This link does not contain a PDF.');
    let file=name||new URL(finalUrl).pathname.split('/').pop()||'Document.pdf';try{file=decodeURIComponent(file);}catch{}return {kind:'pdf',name:file.slice(0,170),title:null,sourceUrl:finalUrl,bytes:new Uint8Array(bytes)};
   }
   await reply.body?.cancel().catch(()=>{});if(type&&!/html|xml|text\/plain/.test(type))throw Error('This link is not a web page or a PDF.');
   stage('Loading the page');
   win=new BrowserWindow({show:false,width:1100,height:1500,webPreferences:{session:ses,sandbox:true,contextIsolation:true,nodeIntegration:false,webviewTag:false,backgroundThrottling:false}});const wc=win.webContents;
   wc.setAudioMuted(true);wc.setWindowOpenHandler(()=>({action:'deny'}));wc.on('will-prevent-unload',e=>e.preventDefault());signal.addEventListener('abort',()=>{if(win&&!win.isDestroyed())win.destroy();},{once:true});
   const wait=ms=>new Promise(r=>setTimeout(r,ms));let failed=null;
   const loaded=new Promise(r=>{wc.once('did-finish-load',r);}),ready=new Promise(r=>{wc.once('dom-ready',r);});
   void win.loadURL(finalUrl).catch(e=>{if(!/ERR_ABORTED/.test(e.message))failed=e;});
   await Promise.race([loaded,ready.then(()=>wait(12000)),wait(LOAD_MS)]);if(signal.aborted)throw Error('Import cancelled.');if(failed&&!wc.getTitle())throw Error('The page could not be loaded.');
   // Pictures often load only when scrolled to. Walk down once, then return.
   stage('Preparing the page');
   await Promise.race([wc.executeJavaScript(`(async()=>{for(const i of document.images)i.loading='eager';const stop=Date.now()+7000;for(let y=0;y<Math.min(document.documentElement.scrollHeight,60000)&&Date.now()<stop;y+=1200){scrollTo(0,y);await new Promise(r=>setTimeout(r,90));}scrollTo(0,0);await Promise.race([Promise.all([...document.images].filter(i=>!i.complete).map(i=>new Promise(r=>{i.onload=i.onerror=r;}))),new Promise(r=>setTimeout(r,4000))]);return 1})()`,true).catch(()=>0),wait(14000)]);
   if(signal.aborted)throw Error('Import cancelled.');stage('Saving as PDF');
   const title=(wc.getTitle()||new URL(finalUrl).hostname).trim().slice(0,170),pdf=await wc.printToPDF({pageSize:'A4',printBackground:true,margins:{marginType:'custom',top:.45,bottom:.45,left:.4,right:.4}});
   if(signal.aborted)throw Error('Import cancelled.');if(!pdf.length||pdf.length>MAX_BYTES)throw Error('This page is too large to save.');
   return {kind:'html',name:title.replace(/[\\/:*?"<>|\u0000-\u001f]/g,' ').trim()+'.pdf',title,sourceUrl:finalUrl,bytes:new Uint8Array(pdf)};
  }catch(e){if(signal.aborted)throw Error('Import cancelled.');throw e;}
  finally{this.jobs.delete(id);if(win&&!win.isDestroyed())win.destroy();void ses.clearStorageData().catch(()=>{});void ses.clearCache().catch(()=>{});}
 }
 shutdown(){for(const j of this.jobs.values())j.controller.abort();}
}
module.exports={WebCapture,publicURL,privateAddress};
