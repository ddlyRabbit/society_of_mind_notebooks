import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFile} from 'node:fs/promises';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
import {makePkce,verifyCallback,physicalName,parsePhysicalName,sha256,configureCloudForTests,connect,disconnect,listConnections,listPrivate,uploadPrivate,readPrivate,listFiles,download,removePrivate,newsSince} from '../web/src/cloud.js';
const json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{'Content-Type':'application/json'}});
const bytes=Uint8Array.from([9,6,255,13,10,0]);
test('PKCE and exact callback state validation',async()=>{let x=await makePkce();assert.equal(x.verifier.length,43);assert.equal(x.challenge.length,43);const uri='co.societyofmind.notebooks://oauth';assert.equal(verifyCallback(uri+'?code=abc&state='+x.state,uri,x.state),'abc');for(let v of [uri+'?code=abc&state=wrong',uri+'?state='+x.state+'&state='+x.state+'&code=1',uri+'?code=abc&state='+x.state+'#token','evil://oauth?code=abc&state='+x.state])assert.throws(()=>verifyCallback(v,uri,x.state));});
test('immutable physical names roundtrip and reject traversal',async()=>{const hash=await sha256(bytes);const name=physicalName('docs/α/page-001/ink',hash);assert.deepEqual(parsePhysicalName(name),{path:'docs/α/page-001/ink',hash});assert.equal(parsePhysicalName(name+'='),null);for(let p of ['','../a','a/../b','/a','a//b','a\\b','a'.repeat(136)])assert.throws(()=>physicalName(p,hash));});
test('Google native limited grant; private folder, immutable writes and account binding',async()=>{
 configureCloudForTests({});let store=new Map(),rows=new Map(),n=0,shared=false,account='account-1',calls=[],folders=[];
 globalThis.Capacitor={Plugins:{WorkspaceNative:{
  getSecret:async({key})=>({value:store.get(key)??null}),setSecret:async({key,value})=>store.set(key,value),deleteSecret:async({key})=>store.delete(key),
  googleAuthorize:async({scopes,interactive})=>{assert.equal(interactive,true);assert.deepEqual(scopes,['https://www.googleapis.com/auth/drive.file']);return{accessToken:'g-token',grantedScopes:scopes}}
 }}};
 globalThis.fetch=async(url,init)=>{const u=new URL(url);calls.push(u.href);assert.equal(init.headers.Authorization,'Bearer g-token');assert.equal(init.redirect,'error');const method=init.method||'GET';
 if(u.pathname==='/drive/v3/about')return json({user:{permissionId:account,displayName:'Test'}});
 if(u.pathname==='/drive/v3/files'&&method==='GET'){const q=u.searchParams.get('q');if(q.includes('soMWorkspacePrivateV1'))return json({files:[{id:'folder',name:'Private',ownedByMe:true,shared}]});if(q.includes("key='somFolder'"))return json({files:folders});return json({files:[...rows.values()].map(({body,...x})=>x)});}
 if(u.pathname==='/drive/v3/files'&&method==='POST'){const f=JSON.parse(init.body);assert.equal(f.mimeType,'application/vnd.google-apps.folder');assert.deepEqual(f.parents,['folder']);folders.push({...f,id:'in-'+f.name,ownedByMe:true,shared:false});return json({id:'in-'+f.name,name:f.name});}
 if(u.pathname==='/upload/drive/v3/files'){const boundary=init.headers['Content-Type'].split('boundary=')[1],data=new Uint8Array(await init.body.arrayBuffer());const s=Buffer.from(data).toString('latin1');const match=/\r\n\r\n(\{.*?\})\r\n--/s.exec(s);const info=JSON.parse(match[1]);assert.deepEqual(info.parents,['in-Annotations'],'everything but notebooks and PDFs goes to Annotations');const head=s.indexOf('Content-Type: application/octet-stream\r\n\r\n')+'Content-Type: application/octet-stream\r\n\r\n'.length,end=s.lastIndexOf('\r\n--'+boundary+'--');const body=data.subarray(head,end);let id=String(++n);rows.set(id,{id,name:info.name,size:String(body.length),ownedByMe:true,shared:false,body});return json({id},200);}
 let id=u.pathname.split('/').at(-1);let row=rows.get(id);if(row){if(u.searchParams.get('alt')==='media')return new Response(row.body);return json({id,name:row.name,size:row.size,mimeType:'application/octet-stream',trashed:false,parents:['folder'],ownedByMe:true,shared:false});}
 throw Error('Unexpected '+url); };
 let conn=await connect('google');assert.equal(conn.accountId,'account-1');assert.deepEqual(await listConnections(),[conn]);
 let path='docs/a/p1/ink';await uploadPrivate('google',path,bytes,{accountId:conn.accountId});assert.equal(n,1);
 assert.deepEqual(await readPrivate('google',path),bytes);assert.equal((await listPrivate('google','docs/a/')).length,1);
 await uploadPrivate('google',path,bytes);assert.equal(n,1);
 // Drive filenames are not unique. Concurrent exact logical course PDF
 // copies must resolve the same stable original and never delete anything.
 const hash=await sha256(bytes),pdfPath='p/pdf-'+'1'.repeat(40)+'/'+hash+'.pdf',name=physicalName(pdfPath,hash);
 const mk=(id,body)=>({id,name,size:String(body.length),ownedByMe:true,shared:false,body});
 rows.set('z-copy',mk('z-copy',bytes));rows.set('a-copy',mk('a-copy',bytes));
 let duplicate=(await listPrivate('google',pdfPath))[0];assert.equal(duplicate.id,'a-copy');assert.deepEqual(duplicate.alternateIds,['z-copy']);assert.deepEqual(await readPrivate('google',pdfPath),bytes);
 // Reverse provider listing order; canonical choice remains stable. A corrupt
 // same-sized copy cannot be rendered; the next exact verified copy is used.
 rows.delete('a-copy');rows.set('a-copy',mk('a-copy',new Uint8Array(bytes.length)));
 duplicate=(await listPrivate('google',pdfPath))[0];assert.equal(duplicate.id,'a-copy');assert.deepEqual(await readPrivate('google',pdfPath,{entry:duplicate}),bytes);
 const reused=await uploadPrivate('google',pdfPath,bytes);assert.equal(reused.id,'z-copy');assert.equal(n,1);assert.ok(rows.has('a-copy')&&rows.has('z-copy'));
 rows.delete('a-copy');rows.delete('z-copy');
 await assert.rejects(()=>uploadPrivate('google',path,new Uint8Array([1])),/different bytes/);
 let before=calls.length;await assert.rejects(()=>listPrivate('google','',{accountId:'wrong'}),/account mismatch/);assert.equal(calls.length,before);
 shared=true;await assert.rejects(()=>uploadPrivate('google','docs/a/p2/ink',bytes),/shared/);assert.equal(n,1);
 await disconnect('google');assert.deepEqual(await listConnections(),[]);
});
test('OneDrive real REST shape, PKCE public client, account isolation, upload session & preauthenticated download',async()=>{
 configureCloudForTests({microsoftClientId:'public-app-id'});let store=new Map(),rows=new Map(),pending=null,n=0;let expectedVerifierHash;
 globalThis.Capacitor={Plugins:{WorkspaceNative:{
  getSecret:async({key})=>({value:store.get(key)??null}),setSecret:async({key,value})=>store.set(key,value),deleteSecret:async({key})=>store.delete(key),
  authorize:async({url,redirectUri})=>{const u=new URL(url);assert.equal(u.searchParams.get('code_challenge_method'),'S256');assert.equal(u.searchParams.get('scope'),'offline_access Files.ReadWrite.AppFolder');expectedVerifierHash=u.searchParams.get('code_challenge');assert.equal(u.searchParams.get('redirect_uri'),redirectUri);return{url:redirectUri+'?code=abc&state='+u.searchParams.get('state')}}
 }}};
 globalThis.fetch=async(url,init)=>{const u=new URL(url),method=init.method||'GET';
 if(u.hostname==='login.microsoftonline.com'){let form=new URLSearchParams(init.body);assert.equal(form.get('client_id'),'public-app-id');assert.equal(form.get('grant_type'),'authorization_code');assert.equal(form.get('client_secret'),null);assert.equal(Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(form.get('code_verifier')))).toString('base64url'),expectedVerifierHash);return json({access_token:'m-token',refresh_token:'private-refresh',expires_in:3600,scope:'Files.ReadWrite.AppFolder offline_access'});}
 if(u.hostname==='cdn.example.test'){assert.equal(init.headers?.Authorization,undefined);let row=rows.get(u.pathname.slice(1));return new Response(row.body);}
 if(u.hostname==='upload.example.test'){assert.equal(init.headers?.Authorization,undefined);assert.equal(init.headers['Content-Range'],'bytes 0-5/6');assert.equal(pending.conflict,'fail');let i=String(++n);rows.set(i,{id:i,name:pending.name,size:init.body.length,file:{mimeType:'application/octet-stream'},body:init.body.slice()});return json({id:i},201);}
 assert.equal(init.headers.Authorization,'Bearer m-token');assert.equal(init.redirect,'error');
 if(u.pathname.endsWith('/special/approot'))return json({id:'approot',parentReference:{driveId:'drive-1'}});
 if(u.pathname.endsWith('/children'))return json({value:[...rows.values()].map(({body,...x})=>x)});
 if(u.pathname.endsWith('/createUploadSession')){let item=JSON.parse(init.body).item;pending={name:item.name,conflict:item['@microsoft.graph.conflictBehavior']};return json({uploadUrl:'https://upload.example.test/private-session'});}
 const id=u.pathname.split('/').at(-1);const row=rows.get(id);if(row)return json({id,size:row.size,file:row.file,parentReference:{id:'approot'},'@microsoft.graph.downloadUrl':'https://cdn.example.test/'+id});
 throw Error('Unexpected '+method+' '+url);};
 const conn=await connect('microsoft');assert.equal(conn.accountId,'drive-1');let path='docs/b/page-1';await uploadPrivate('onedrive',path,bytes,{accountId:conn.accountId});assert.equal(n,1);assert.deepEqual(await readPrivate('microsoft',path),bytes);await uploadPrivate('microsoft',path,bytes);assert.equal(n,1);await assert.rejects(()=>readPrivate('microsoft',path,{accountId:'other'}),/account mismatch/);
 assert.deepEqual((await listFiles('microsoft')).map(x=>x.size),[6]);await disconnect('microsoft');assert.equal(store.size,0);
});
test('installed app uses explicit native HTTP with redirects disabled and binary decoding',async()=>{
 configureCloudForTests({});let c={provider:'google',mode:'selected',accountId:'g',folderId:'folder',accessToken:'token',expiresAt:Date.now()+10000};let calls=[];
 globalThis.Capacitor={Plugins:{WorkspaceNative:{getSecret:async()=>({value:JSON.stringify(c)}),setSecret:async()=>{},deleteSecret:async()=>{}},CapacitorHttp:{request:async request=>{
  calls.push(request);assert.equal(request.disableRedirects,true);assert.equal(request.headers.Authorization,'Bearer token');const u=new URL(request.url);
  if(u.searchParams.get('alt')==='media')return {status:200,headers:{'Content-Type':'application/octet-stream'},data:Buffer.from(bytes).toString('base64')};
  return {status:200,headers:{'Content-Type':'application/json'},data:{id:'a',size:'6',mimeType:'application/pdf'}};
 }}}};
 globalThis.fetch=async()=>{throw Error('Web fetch must not be used in native app')};
 assert.deepEqual(await download('google','a'),bytes);assert.equal(calls.at(-1).responseType,'arraybuffer');
});
test('large Drive files use aligned resumable chunks; fresh inventory avoids repeated listings',async()=>{
 configureCloudForTests({});let c={provider:'google',mode:'selected',accountId:'g',folderId:'folder',accessToken:'token',expiresAt:Date.now()+10000};let calls=[],name,n=0,stored=0;
 globalThis.Capacitor={Plugins:{WorkspaceNative:{getSecret:async()=>({value:JSON.stringify(c)}),setSecret:async()=>{},deleteSecret:async()=>{}}}};
 const large=new Uint8Array(5*1024*1024+15);large[0]=255;large[large.length-1]=9;
 globalThis.fetch=async(url,init)=>{const u=new URL(url),method=init.method||'GET';calls.push(u.href);
  if(u.pathname==='/drive/v3/files'&&method==='GET')return json({files:u.searchParams.get('q').includes("key='somFolder'")?[{id:'marks',name:'Annotations',parents:['folder'],ownedByMe:true,shared:false,appProperties:{somFolder:'1',somKey:'annotations'}}]:[{id:'folder',ownedByMe:true,shared:false}]});
  if(u.searchParams.get('uploadType')==='resumable'&&method==='POST'){name=JSON.parse(init.body).name;assert.equal(init.headers['X-Upload-Content-Length'],String(large.length));return new Response('',{status:200,headers:{location:'https://www.googleapis.com/upload/drive/v3/files?upload_id=session'}});}
  if(u.searchParams.get('upload_id')==='session'&&method==='PUT'){const m=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(init.headers['Content-Range']);const start=+m[1],end=+m[2];assert.equal(start,stored);assert.deepEqual(init.body,large.subarray(start,end+1));stored=end+1;n++;if(stored<large.length){assert.equal(init.body.length%(256*1024),0);return new Response('',{status:308,headers:{range:'bytes=0-'+end}});}return json({id:'new',name,size:String(large.length),ownedByMe:true,shared:false});}
  throw Error('Unexpected request '+url);
 };
 const saved=await uploadPrivate('google','p/doc/large.pdf',large,{accountId:'g',knownAbsent:true});assert.equal(saved.path,'p/doc/large.pdf');assert.equal(saved.size,large.length);assert.equal(stored,large.length);assert.equal(n,2);assert.equal(calls.length,5);
});

test('early Google 401 requests one forced token refresh and local-only disconnect',async()=>{
 configureCloudForTests({});const store=new Map(),calls=[];let token='first-token',fail=true,localDisconnect=0;
 globalThis.Capacitor={Plugins:{WorkspaceNative:{
  getSecret:async({key})=>({value:store.get(key)||null}),setSecret:async({key,value})=>store.set(key,value),deleteSecret:async({key})=>store.delete(key),
  googleAuthorize:async({scopes,interactive,force})=>{calls.push({interactive,force});if(force)token='renewed-token';return{accessToken:token,grantedScopes:scopes};},
  googleDisconnect:async()=>{localDisconnect++;}
 }}};
 globalThis.fetch=async(url,init)=>{
  const u=new URL(url);assert.equal(init.headers.Authorization,'Bearer '+token);assert.equal(init.redirect,'error');
  if(u.pathname==='/drive/v3/about')return json({user:{permissionId:'account',displayName:'Test'}});
  if(u.pathname==='/drive/v3/files'){
   const q=u.searchParams.get('q');
   if(q.includes('soMWorkspacePrivateV1'))return json({files:[{id:'folder',name:'Private',ownedByMe:true,shared:false}]});
   if(fail){fail=false;return json({error:'revoked'},401);}
   return json({files:[]});
  }
  throw Error('Unexpected '+url);
 };
 await connect('google');
 assert.equal((await listPrivate('google')).length,0);
 assert.deepEqual(calls,[{interactive:true,force:false},{interactive:false,force:true}]);
 await disconnect('google');assert.equal(localDisconnect,1);assert.deepEqual(await listConnections(),[]);assert.equal(store.size,0);
 const config=JSON.parse(await readFile(new URL('../capacitor.config.json',import.meta.url),'utf8'));
 // Capacitor debug logs include whole plugin methodData, including tokens.
 assert.equal(config.loggingBehavior,'none');
 const java=await readFile(new URL('../android/app/src/main/java/co/societyofmind/notebooks/WorkspaceNative.java',import.meta.url),'utf8');
 const swift=await readFile(new URL('../ios/App/App/WorkspaceNative.swift',import.meta.url),'utf8');
 assert.match(java,/googleDisconnect\(PluginCall call\)/);assert.match(java,/clearToken\(ClearTokenRequest/);assert.doesNotMatch(java,/\.revokeAccess\s*\(/);
 const iosDisconnect=swift.split('@objc func googleDisconnect')[1].split('private func key')[0];
 assert.match(iosDisconnect,/\.signOut\(\)/);assert.doesNotMatch(iosDisconnect,/\.disconnect\s*\(/);
});

test('pending disconnect and late secure storage results cannot offer or resurrect an old account',async()=>{
 configureCloudForTests({});
 const key='workspace.cloud.v1.google';
 const old={provider:'google',mode:'selected',accountId:'A',displayName:'A',folderId:'folder-A',accessToken:'token-A',expiresAt:Date.now()+30000};
 const store=new Map([[key,JSON.stringify(old)]]);let account='A',releaseOldRead,readStarted,releaseDisconnect,disconnectStarted,holdRead=true;
 const firstRead=new Promise(r=>readStarted=r),firstDisconnect=new Promise(r=>disconnectStarted=r);
 globalThis.Capacitor={Plugins:{WorkspaceNative:{
  getSecret:async({key:k})=>{const value=store.get(k)??null;if(k===key&&holdRead){holdRead=false;readStarted();await new Promise(r=>releaseOldRead=r);}return{value};},
  setSecret:async({key,value})=>store.set(key,value),deleteSecret:async({key})=>store.delete(key),
  googleDisconnect:async()=>{disconnectStarted();await new Promise(r=>releaseDisconnect=r);},
  googleAuthorize:async({scopes})=>({accessToken:'token-'+account,grantedScopes:scopes})
 }}};
 let calls=[];
 globalThis.fetch=async(url,init)=>{const u=new URL(url);calls.push(u.href);assert.equal(init.headers.Authorization,'Bearer token-'+account);if(u.pathname==='/drive/v3/about')return json({user:{permissionId:account,displayName:account}});if(u.pathname==='/drive/v3/files'&&u.searchParams.get('q')?.includes('appProperties'))return json({files:[{id:'folder-'+account,name:'Private',ownedByMe:true,shared:false}]});throw Error('Unexpected '+url);};
 // Old A still exists in secure storage throughout the native disconnect.
 const late=listConnections();await firstRead;
 const disconnecting=disconnect('google');await firstDisconnect;assert.ok(store.has(key));assert.deepEqual(await listConnections(),[]);
 releaseDisconnect();await disconnecting;account='B';
 const b=await connect('google','selected',{allowCreate:false});assert.equal(b.accountId,'B');
 releaseOldRead();assert.deepEqual(await late,[]);assert.deepEqual(await listConnections(),[b]);
 let before=calls.length;await assert.rejects(()=>listFiles('google',null,{accountId:'A'}),/account mismatch/);
 await assert.rejects(()=>download('google','source-pdf',{accountId:'A'}),/account mismatch/);assert.equal(calls.length,before);
});
test('small records go only after Drive confirms the notebook file that holds them, and only notebook records',async()=>{
 configureCloudForTests({});const hash=await sha256(bytes),path='n/doc-1/'+hash.slice(0,32)+'.bin',keep={path,hash,id:'new'},small=[{path:'m/doc-1/e1.json',id:'s1'},{path:'i/doc-1/page/'+'a'.repeat(32)+'.bin',id:'s2'},{path:'f/v1/folder/e.json',id:'s3'}],replaced=[{path:'n/doc-1/'+'b'.repeat(32)+'.bin',id:'old'}];
 const c={provider:'google',mode:'selected',accountId:'g',folderId:'folder',accessToken:'token',expiresAt:Date.now()+10000};let calls=[],file={};
 globalThis.Capacitor={Plugins:{WorkspaceNative:{getSecret:async()=>({value:JSON.stringify(c)}),setSecret:async()=>({}),deleteSecret:async()=>({})}}};
 globalThis.fetch=async(url,init={})=>{const u=new URL(url),method=init.method||'GET';if(method!=='GET')calls.push([method,u.pathname.split('/').pop(),init.body||'']);const json=(x,s=200)=>new Response(s===204?null:JSON.stringify(x),{status:s});
  if(u.pathname==='/drive/v3/files')return json({files:[{id:'folder',name:'Private',ownedByMe:true,shared:false}]});
  if(u.pathname.endsWith('/files/new'))return u.searchParams.get('alt')==='media'?new Response(bytes):json({id:'new',name:physicalName(path,hash),size:String(bytes.length),mimeType:'application/octet-stream',trashed:false,parents:['folder'],ownedByMe:true,shared:false,sha256Checksum:hash,...file});
  if(method==='DELETE')return json(null,204);if(method==='PATCH')return u.pathname.endsWith('s2')?json({error:{code:404}},404):json({id:'x'});return json({},500);};
 const go=x=>removePrivate('google',{keep,replaced,small,...x},{accountId:'g'});
 await go();assert.deepEqual(calls.map(([m,id])=>m+' '+id).sort(),['DELETE old','PATCH s1','PATCH s2','PATCH s3']);assert(calls.filter(x=>x[0]==='PATCH').every(x=>x[2]==='{"trashed":true}'));
 for(const wrong of [{sha256Checksum:'0'.repeat(64)},{trashed:true},{shared:true},{name:'other'}]){file=wrong;calls=[];await assert.rejects(go(),/Nothing was removed/);assert.deepEqual(calls,[]);}file={};
 for(const x of [{small:[{path:'p/doc-1/'+hash+'.pdf',id:'pdf'}]},{small:[{path:'r/scope/id/0001.bin',id:'audio'}]},{small:[{path:'a/doc-1/'+hash,id:'picture'}]},{replaced:[{path:'m/doc-1/e.json',id:'m'}]},{replaced:[{path,id:'new'}]},{keep:{path:'m/doc-1/e.json',hash,id:'x'}}]){calls=[];await assert.rejects(go(x),/Refused/);assert.deepEqual(calls,[]);}
 await assert.rejects(removePrivate('google',{keep,small},{accountId:'someone-else'}),/account/i);
});
test('one small question says whether anything changed in Drive, and only for the account that is meant',async()=>{
 configureCloudForTests({});const store=new Map(),asked=[];let at=7,answer=null;
 globalThis.Capacitor={Plugins:{WorkspaceNative:{getSecret:async({key})=>({value:store.get(key)??null}),setSecret:async({key,value})=>store.set(key,value),deleteSecret:async({key})=>store.delete(key),googleAuthorize:async({scopes})=>({accessToken:'g-token',grantedScopes:scopes})}}};
 globalThis.fetch=async url=>{const u=new URL(url);if(u.pathname==='/drive/v3/about')return json({user:{permissionId:'account-1',displayName:'Test'}});if(u.pathname==='/drive/v3/files')return json({files:[{id:'folder',name:'Private',ownedByMe:true,shared:false}]});
  asked.push(u.pathname+u.search);if(u.pathname==='/drive/v3/changes/startPageToken')return json({startPageToken:String(at)});if(u.pathname==='/drive/v3/changes')return json(answer??{changes:at>Number(u.searchParams.get('pageToken'))?[{fileId:'x'}]:[],newStartPageToken:String(at)});throw Error('Unexpected '+url);};
 await connect('google');assert.deepEqual(await newsSince('google',null,{accountId:'account-1'}),{news:true,mark:'7'});assert.deepEqual(await newsSince('google','7'),{news:false,mark:'7'});at=9;assert.deepEqual(await newsSince('google','7'),{news:true,mark:'9'});
 const q=new URL('https://x'+asked.at(-1)).searchParams;assert.equal(q.get('pageSize'),'1');assert.equal(q.get('spaces'),'drive');assert.ok(!/name/.test(q.get('fields')),'asks for no names');
 // More pages are news too. Nonsense is an error, and the caller looks properly.
 answer={changes:[],nextPageToken:'8'};assert.deepEqual(await newsSince('google','7'),{news:true,mark:'7'});answer={};await assert.rejects(newsSince('google','7'),/did not say/);
 const n=asked.length;await assert.rejects(newsSince('google','7',{accountId:'somebody-else'}),/mismatch/);assert.equal(asked.length,n);assert.deepEqual(await newsSince('microsoft','7'),{news:true,mark:null});
});
