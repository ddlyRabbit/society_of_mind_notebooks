import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFile} from 'node:fs/promises';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
import {makePkce,verifyCallback,physicalName,parsePhysicalName,sha256,configureCloudForTests,connect,disconnect,listConnections,listPrivate,uploadPrivate,readPrivate,listFiles,download,removePrivate,arrangePrivate,anyNews,lookAfresh,mayHoldNotebooks} from '../web/src/cloud.js';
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
 const serve=globalThis.fetch;let failed=0,lost=0;
 globalThis.fetch=async(url,init)=>{
  if(!init.method&&failed++<1)throw new TypeError('Network not reachable');
  const response=await serve(url,init);
  if(url.includes('/upload/')&&!lost++)throw new TypeError('NetworkError when attempting to fetch resource.');
  return response;
 };
 const second='docs/b/p1/ink';
 await uploadPrivate('google',second,bytes);
 assert.ok(failed>1);assert.equal(lost,1);assert.equal(n,2);
 assert.deepEqual(await readPrivate('google',second),bytes);
 globalThis.fetch=serve;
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
 const reused=await uploadPrivate('google',pdfPath,bytes);assert.equal(reused.id,'z-copy');assert.equal(n,2);assert.ok(rows.has('a-copy')&&rows.has('z-copy'));
 rows.delete('a-copy');rows.delete('z-copy');
 await assert.rejects(()=>uploadPrivate('google',path,new Uint8Array([1])),/different bytes/);
 let before=calls.length;await assert.rejects(()=>listPrivate('google','',{accountId:'wrong'}),/account mismatch/);assert.equal(calls.length,before);
 shared=true;await assert.rejects(()=>uploadPrivate('google','docs/a/p2/ink',bytes),/shared/);assert.equal(n,2);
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

// A Drive two devices write to. Counts what each step asks.
function twoDevices(){
 configureCloudForTests({});const secrets=new Map(),files=new Map(),log=[],asked=[];let n=0,share=false,hidden=null;
 const put=(name,app,body,parent='root-folder')=>{const id='f'+(++n);files.set(id,{id,name,app,body,parent});log.push({fileId:id,removed:false,file:{trashed:false,appProperties:app}});return id;},drop=(id,bin)=>{if(bin)files.get(id).trashed=true;else files.delete(id);log.push({fileId:id,removed:!bin,...(bin?{file:{trashed:true}}:{})});};
 globalThis.Capacitor={Plugins:{WorkspaceNative:{getSecret:async({key})=>({value:secrets.get(key)??null}),setSecret:async({key,value})=>secrets.set(key,value),deleteSecret:async({key})=>secrets.delete(key),googleAuthorize:async({scopes})=>({accessToken:'g-token',grantedScopes:scopes})}}};
 const shown=f=>({id:f.id,name:f.name,sha256Checksum:f.app?.somHash,size:String(f.body?.length||0),mimeType:f.mime||'application/octet-stream',ownedByMe:true,shared:false,trashed:!!f.trashed,parents:[f.parent],appProperties:f.app});
 globalThis.fetch=async(url,init={})=>{const u=new URL(url),m=init.method||'GET',at=u.pathname.replace('/drive/v3','');asked.push(m+' '+at.replace(/f\d+$/,':id'));if(share==='down')return json({error:{code:400}},400);
  if(at==='/about')return json({user:{permissionId:'account-1',displayName:'Test'}});if(at==='/changes/startPageToken')return share==='silent'?json({},500):json({startPageToken:String(log.length+1)});if(at==='/changes')return json({changes:log.slice(Number(u.searchParams.get('pageToken'))-1),newStartPageToken:String(log.length+1)});
  if(at==='/files'&&m==='GET'){const q=u.searchParams.get('q');if(q.includes('soMWorkspacePrivateV1'))return json({files:[{id:'root-folder',name:'Notebooks',ownedByMe:true,shared:share===true}]});const live=[...files.values()].filter(f=>!f.trashed&&f.id!==hidden);return json({files:(q.includes("key='somFolder'")?live.filter(f=>f.app?.somFolder):live.filter(f=>!f.app?.somFolder)).map(shown)});}
  if(at==='/files'&&m==='POST'){const b=JSON.parse(init.body),id=put(b.name,b.appProperties,null,b.parents[0]);files.get(id).mime=b.mimeType;return json(shown(files.get(id)));}
  if(u.pathname==='/upload/drive/v3/files'){const s=Buffer.from(new Uint8Array(await init.body.arrayBuffer())).toString('latin1'),v=JSON.parse(/\r\n\r\n(\{.*?\})\r\n--/s.exec(s)[1]),mark='Content-Type: application/octet-stream\r\n\r\n',a=s.indexOf(mark)+mark.length;return json(shown(files.get(put(v.name,v.appProperties,Buffer.from(s.slice(a,s.lastIndexOf('\r\n--')),'latin1'),v.parents[0]))));}
  if(at==='/files/root-folder')return json({id:'root-folder',name:'Notebooks'});
  const f=files.get(at.split('/').pop());if(!f)return json({error:{code:404}},404);if(m==='DELETE'){drop(f.id);return new Response(null,{status:204});}if(m==='PATCH'){const v=JSON.parse(init.body);if(v.name)f.name=v.name;if(v.appProperties)f.app=v.appProperties;log.push({fileId:f.id,removed:false,file:{trashed:false}});return json({id:f.id});}
  if(u.searchParams.get('alt')==='media')return new Response(f.body);return json(shown(f));};
 const file=async(id,text)=>{const body=new TextEncoder().encode(text),hash=await sha256(body);return {path:'n/'+id+'/'+hash.slice(0,32)+'.bin',hash,body};};
 return {files,log,put,drop,file,share:v=>{share=v;},hide:v=>{hidden=v;},asked:()=>asked.splice(0),other:async(id,text)=>{const f=await file(id,text);return put(id+'.som',{somFile:'1',somPath:f.path,somHash:f.hash},f.body);}};
}
const RECENT={accountId:'account-1',recent:true},lists=a=>a.filter(x=>x==='GET /files').length;
test('writing on: after the first look one question for each round, and never another list',async()=>{
 const d=twoDevices();await connect('google');d.asked();assert.deepEqual(await listPrivate('google','',RECENT),[]);assert.equal(lists(d.asked()),2,'the folder and what is in it');
 let last=null;const at=Date.now;let t=at();Date.now=()=>t;try{for(let i=0;i<5;i++){
  t+=30000;const seen=await listPrivate('google','',RECENT);assert.equal(seen.length,last?1:0);const f=await d.file('book','words '+i),place={name:'Book.som',folder:'notebooks'};
  const up=await uploadPrivate('google',f.path,f.body,{...RECENT,knownAbsent:true,place});if(last)await removePrivate('google',{keep:up,replaced:[last]},RECENT);await arrangePrivate('google',[up],()=>place,RECENT);for(const p of ['f/v1/','n/folders/'])assert.deepEqual(await listPrivate('google',p,RECENT),[]);last=up;
  const a=d.asked();if(i>1){assert.equal(lists(a),0,JSON.stringify(a));assert.equal(a.filter(x=>x==='GET /changes').length,1);assert.ok(a.length<=5,'at most five small requests: '+a.join(', '));}}
 assert.deepEqual((await listPrivate('google','',RECENT)).map(e=>[e.path,e.id]),[[last.path,last.id]]);assert.deepEqual([...d.files.values()].filter(f=>f.app?.somFile).map(f=>f.id),[last.id]);
 // By and by a whole look all the same.
 t+=31*60000;d.asked();await listPrivate('google','',RECENT);assert.equal(lists(d.asked()),2);}finally{Date.now=at;}
});
test('whatever another device does brings a whole look: a new file, one of ours replaced or in the bin, a folder',async()=>{
 const d=twoDevices(),at=Date.now;let t=at();Date.now=()=>t;try{await connect('google');await listPrivate('google','',RECENT);const f=await d.file('mine','mine'),place={name:'Mine.som',folder:'notebooks'},up=await uploadPrivate('google',f.path,f.body,{...RECENT,knownAbsent:true,place});
  const news=async()=>{t+=30000;return anyNews('google',{accountId:'account-1'});},look=async()=>{const e=await listPrivate('google','',RECENT);assert.equal(await news(),false,'known now');return e.map(x=>x.path.split('/')[1]).sort();};
  assert.equal(await news(),false,'our own file is no news');
  // Someone comes back a second after the last question: they want to know what is there now.
  const soon=await d.other('soon','soon');t+=1000;assert.equal(await anyNews('google',{accountId:'account-1'}),true);assert.deepEqual(await look(),['mine','soon']);d.drop(soon);
  const theirs=await d.other('theirs','hello');assert.equal(await news(),true);assert.equal(await news(),true,'until someone looks');assert.deepEqual(await look(),['mine','theirs']);
  d.drop(up.id);assert.equal(await news(),true,'ours was replaced');assert.deepEqual(await look(),['theirs']);d.drop(theirs,true);assert.equal(await news(),true,'in the bin');assert.deepEqual(await look(),[]);
  const g=await d.file('two','two'),u2=await uploadPrivate('google',g.path,g.body,{...RECENT,knownAbsent:true,place});assert.equal(await news(),false);d.files.get(u2.id).trashed=true;d.log.push({fileId:u2.id,removed:false,file:{trashed:true}});assert.equal(await news(),true,'our own file, put in the bin by someone');await look();
  d.log.push({fileId:'root-folder',removed:false,file:{trashed:false}});d.share(true);assert.equal(await news(),true,'the folder itself changed');await assert.rejects(listPrivate('google','',RECENT),/shared or not owned/);
 }finally{Date.now=at;}
});
test('Drive tells of a file before its list has it: the next look is a whole one again',async()=>{
 const d=twoDevices(),at=Date.now;let t=at();Date.now=()=>t;try{await connect('google');await listPrivate('google','',RECENT);const id=await d.other('late','hello');d.hide(id);t+=30000;assert.equal(await anyNews('google',{accountId:'account-1'}),true);assert.deepEqual(await listPrivate('google','',RECENT),[]);
  d.hide(null);t+=30000;assert.equal(await anyNews('google',{accountId:'account-1'}),true,'not taken for the whole picture');assert.equal((await listPrivate('google','',RECENT)).length,1);t+=30000;assert.equal(await anyNews('google',{accountId:'account-1'}),false,'and then it rests');
 }finally{Date.now=at;}
});
test('a file that is gone halfway, a Drive that does not answer, another account: the picture is not trusted',async()=>{
 const d=twoDevices(),at=Date.now;let t=at();Date.now=()=>t;try{await connect('google');const id=await d.other('book','one');const [e]=await listPrivate('google','',RECENT);d.drop(id);await assert.rejects(readPrivate('google',e.path,{...RECENT,entry:e}),x=>x.status===404);d.asked();assert.deepEqual(await listPrivate('google','',RECENT),[]);assert.equal(lists(d.asked()),2);
  lookAfresh('google');d.share('silent');await listPrivate('google','',RECENT);assert.equal(await anyNews('google',{accountId:'account-1'}),true,'without a mark nothing is taken for granted');d.share(false);await listPrivate('google','',RECENT);t+=30000;assert.equal(await anyNews('google',{accountId:'account-1'}),false);
  await assert.rejects(anyNews('google',{accountId:'somebody-else'}),/mismatch/);lookAfresh('google');assert.equal(await anyNews('google',{accountId:'account-1'}),true);assert.equal(await anyNews('microsoft'),true);
  // The question itself fails a second after a good one: the sync that follows must not say that all is well.
  await listPrivate('google','',RECENT);t+=1000;d.share('down');await assert.rejects(anyNews('google',{accountId:'account-1'}));await assert.rejects(listPrivate('google','',RECENT));d.share(false);
  // Only the sync engine asks for the picture; everyone else sees Drive itself.
  await listPrivate('google','',RECENT);d.asked();await listPrivate('google','');assert.equal(lists(d.asked()),2);await disconnect('google');await connect('google');d.asked();await listPrivate('google','',RECENT);assert.equal(lists(d.asked()),2,'signed out in between');
 }finally{Date.now=at;}
});
test('one look at the list says whether an account has notebooks outside its Trash',async()=>{
 const d=twoDevices();await connect('google');const at=Date.now;let t=at();Date.now=()=>t;const may=async o=>{lookAfresh('google');return mayHoldNotebooks('google',{accountId:'account-1',...o});};
 try{
  assert.equal(await may(),false,'nothing at all');d.asked();await may();assert.ok(d.asked().length<=4,'and with few questions');
  for(const [id,folder] of [['one','annotations'],['two','annotations']]){const f=await d.file(id,id);await uploadPrivate('google',f.path,f.body,{...RECENT,knownAbsent:true,place:{name:id+'.som',folder}});}
  assert.equal(await may(),false,'only what is in the Trash');const f=await d.file('three','three');await uploadPrivate('google',f.path,f.body,{...RECENT,knownAbsent:true,place:{name:'Three.som',folder:'notebooks'}});
  assert.equal(await may(),true,'one that is not');assert.equal(await may({gone:['three']}),false,'unless this device threw it away a moment ago');assert.equal(await may({gone:['one']}),true);
  assert.equal(await mayHoldNotebooks('microsoft'),true,'elsewhere the whole sync decides');
 }finally{Date.now=at;}
});
