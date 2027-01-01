'use strict';
// A Google Drive of our own for tests. No test signs in to a real account. It answers the
// requests web/src/cloud.js makes, in the shape Google documents, from a list of files that
// can be saved on one device and opened on another.
const fs=require('node:fs'),SCOPE='https://www.googleapis.com/auth/drive.file';
/** Runs inside the app, so it can use nothing from this file. date: what time it is at Google, where a test needs that. */
function makeDrive(files){
 const make={date:null};
 const FOLDER='application/vnd.google-apps.folder',uploads=new Map(),calls=[],news={log:[],was:null};
 // Files may have been deleted on the first device, so counting them could give an id that is taken.
 let n=Math.max(0,...files.map(f=>+/^file(\d+)$/.exec(f.id)?.[1]||0));
 const text=(status,value,headers={})=>({status,headers:{'content-type':'application/json',...(make.date?{date:new Date(make.date()).toUTCString()}:{}),...headers},data:value===null?'':JSON.stringify(value)}),missing=()=>text(404,{error:{code:404}});
 const shown=f=>({id:f.id,name:f.name,mimeType:f.mimeType,parents:f.parents,size:f.mimeType===FOLDER?undefined:String(atob(f.data).length),ownedByMe:true,shared:f.shared===true,trashed:f.trashed===true,appProperties:f.appProperties||undefined,modifiedTime:f.modifiedTime});
 const add=(meta,bytes)=>{const f={id:'file'+(files.tag||'')+(++n),name:meta.name,mimeType:meta.mimeType||'application/octet-stream',parents:meta.parents?.map(p=>p==='root'?'my-drive':p)||['my-drive'],appProperties:meta.appProperties||null,modifiedTime:new Date().toISOString(),data:btoa(bytes)};files.push(f);return f;};
 // Only the searches the app makes; anything else must fail loudly.
 const matches=q=>{const either=/\((name contains '[^']+') or (appProperties has \{ key='[^']+' and value='[^']+' \})\)/.exec(q);if(either){const rest=q.replace(either[0],'trashed = false');const a=matches(either[1]+' and '+rest),b=matches(either[2]+' and '+rest);return files.filter(f=>a.includes(f)||b.includes(f));}
  let tests=[];for(const part of q.split(' and ').join('\n').replace(/\{ key='([^']+)'\nvalue='([^']+)' \}/g,"{$1=$2}").split('\n').map(s=>s.trim())){let m;
   if(part==='trashed = false')tests.push(f=>!f.trashed);
   else if((m=/^'([^']+)' in parents$/.exec(part))){const id=m[1]==='root'?'my-drive':m[1];tests.push(f=>f.parents.includes(id));}
   else if((m=/^mimeType = '([^']+)'$/.exec(part))){const v=m[1];tests.push(f=>f.mimeType===v);}
   else if((m=/^name contains '([^']+)'$/.exec(part))){const v=m[1];tests.push(f=>f.name.startsWith(v));}
   else if((m=/^appProperties has \{([^=]+)=([^}]+)\}$/.exec(part))){const [,k,v]=m;tests.push(f=>f.appProperties?.[k]===v);}
   else throw Error('The stand-in Drive does not know this search: '+part);}
  return files.filter(f=>tests.every(t=>t(f)));};
 const request=async({url,method='GET',headers={},data,dataType,responseType})=>{
  const u=new URL(url),head=k=>Object.entries(headers).find(([h])=>h.toLowerCase()===k)?.[1],body=data==null?'':dataType==='file'?atob(data):unescape(encodeURIComponent(typeof data==='string'?data:JSON.stringify(data)));
  if(u.origin!=='https://www.googleapis.com'||head('authorization')!=='Bearer stand-in')return text(401,{error:{code:401}});calls.push(method+' '+u.pathname);
  const json=()=>JSON.parse(decodeURIComponent(escape(body))),id=/^\/drive\/v3\/files\/([\w-]+)$/.exec(u.pathname)?.[1];
  if(u.pathname==='/drive/v3/about')return text(200,{user:{permissionId:'person-1',displayName:'Test person'}});
  // What changed since a mark, file by file, as Google tells it: whoever did it, and removed for good or in the bin.
  if(u.pathname.startsWith('/drive/v3/changes')&&method==='GET'){
   const now=new Map(files.map(f=>[f.id,JSON.stringify([f.name,f.parents,f.trashed,f.shared,f.appProperties,f.data?.length])]));if(!news.was)news.was=now;
   for(const id of new Set([...news.was.keys(),...now.keys()]))if(news.was.get(id)!==now.get(id))news.log.push({fileId:id,removed:!now.has(id),...(now.has(id)?{file:{trashed:files.find(f=>f.id===id).trashed===true}}:{})});news.was=now;
   if(u.pathname.endsWith('/startPageToken'))return text(200,{startPageToken:String(news.log.length+1)});return text(200,{changes:news.log.slice(Number(u.searchParams.get('pageToken'))-1),newStartPageToken:String(news.log.length+1)});}
  if(u.pathname==='/drive/v3/files'&&method==='GET')return text(200,{files:matches(u.searchParams.get('q')||'').map(shown)});
  if(u.pathname==='/drive/v3/files'&&method==='POST')return text(200,shown(add(json(),'')));
  if(u.pathname==='/upload/drive/v3/files'&&method==='POST'){
   if(u.searchParams.get('uploadType')==='resumable'){const key='upload'+uploads.size;uploads.set(key,{meta:json(),bytes:''});return text(200,null,{location:'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id='+key});}
   const edge='--'+/boundary=([\w-]+)/.exec(head('content-type'))[1],parts=body.split(edge).slice(1,-1).map(p=>{const i=p.indexOf('\r\n\r\n');return p.slice(i+4,-2);});
   return text(200,shown(add(JSON.parse(decodeURIComponent(escape(parts[0]))),parts[1])));}
  if(u.pathname==='/upload/drive/v3/files'&&method==='PUT'){const up=uploads.get(u.searchParams.get('upload_id')),m=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(head('content-range'));if(!up||+m[1]!==up.bytes.length||body.length!==m[2]-m[1]+1)return text(400,{error:{code:400}});
   up.bytes+=body;return up.bytes.length<+m[3]?text(308,null,{range:'bytes=0-'+(up.bytes.length-1)}):text(200,shown(add(up.meta,up.bytes)));}
  const f=id&&files.find(f=>f.id===id);if(!f)return missing();
  if(method==='DELETE'){files.splice(files.indexOf(f),1);return text(204,null);}
  if(method==='PATCH'){const v=json(),add=u.searchParams.get('addParents'),gone=u.searchParams.get('removeParents');if(Object.keys(v).some(k=>!['trashed','name','appProperties'].includes(k)))throw Error('The stand-in Drive does not know '+body);if(v.trashed)f.trashed=true;if(v.name)f.name=v.name;if(v.appProperties)f.appProperties={...f.appProperties,...v.appProperties};if(gone)f.parents=f.parents.filter(x=>x!==gone);if(add)f.parents.push(add);return text(200,{id:f.id});}
  if(method!=='GET')throw Error('The stand-in Drive does not know '+method);
  if(u.searchParams.get('alt')==='media')return {status:200,headers:{'content-type':'application/octet-stream'},data:responseType==='arraybuffer'?f.data:atob(f.data)};
  return text(200,shown(f));
 };
 make.files=files;make.calls=calls;make.request=request;return make;
}
const read=file=>file&&fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):[];
/** On a phone: takes the place of Google's sign-in and of the app's own requests to Drive. */
async function onPhone(page,file){
 await page.evaluate(({make,files,scope})=>{
  const drive=globalThis.standInDrive=(0,eval)('('+make+')')(files),cap=globalThis.Capacitor,real=cap.Plugins,over=(plugin,methods)=>new Proxy(plugin,{get:(t,k)=>Object.hasOwn(methods,k)?methods[k]:t[k]});
  const mine={CapacitorHttp:over(real.CapacitorHttp||{},{request:a=>drive.request(a)}),WorkspaceNative:over(real.WorkspaceNative,{googleAuthorize:async()=>({accessToken:'stand-in',grantedScopes:[scope]}),googleDisconnect:async()=>({}),googleReady:async()=>({ready:true})})};
  cap.Plugins=new Proxy(real,{get:(t,k)=>Object.hasOwn(mine,k)?mine[k]:t[k]});
 },{make:makeDrive.toString(),files:read(file),scope:SCOPE});
 return async()=>{const files=await page.evaluate(()=>globalThis.standInDrive.files);fs.writeFileSync(file,JSON.stringify(files));return files;};
}
/** On a computer the requests leave from the app's own process, so the stand-in sits there. */
async function onComputer(app,file){
 await app.evaluate((_,{make,files,scope})=>{
  const drive=globalThis.standInDrive=(0,eval)('('+make+')')(files),cache=process.mainModule.require('node:module')._cache,{GoogleDrive}=Object.entries(cache).find(([k])=>/[\\/]google-drive\.cjs$/.test(k))[1].exports;
  GoogleDrive.prototype.request=a=>drive.request(a);GoogleDrive.prototype.googleAuthorize=async()=>({accessToken:'stand-in',grantedScopes:[scope]});GoogleDrive.prototype.googleDisconnect=async()=>({ok:true});GoogleDrive.prototype.googleStatus=async()=>({signedIn:true});
 },{make:makeDrive.toString(),files:read(file),scope:SCOPE});
 return async()=>{const files=await app.evaluate(()=>globalThis.standInDrive.files);fs.writeFileSync(file,JSON.stringify(files));return files;};
}
module.exports={makeDrive,onPhone,onComputer};
