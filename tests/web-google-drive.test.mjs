import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {createStandaloneGoogleDrive,validateWebGoogleConfig,checkGrant} from '../web/src/web-google-drive.js';
import {Library} from '../web/src/library.js';
const ORIGIN='https://notebooks.societyofmind.co',SCOPE='https://www.googleapis.com/auth/drive.file',FULL='https://www.googleapis.com/auth/drive';
const config={enabled:true,origin:ORIGIN,clientId:'123456789-test.apps.googleusercontent.com',pickerProjectNumber:'123456789',pickerApiKey:'AIza'+'x'.repeat(35)};
const bytes=new TextEncoder().encode('%PDF-1.4\n%%EOF\n');
let serial=0;
const json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{'Content-Type':'application/json'}});
async function fixture({root=true,wholeDriveEnabled=false,wholeDriveVerified=false}={}){
 delete globalThis.Capacitor;
 const provider=await import('../web/src/cloud.js?webfixture='+ ++serial);
 let account='A',scope=SCOPE,responseState=null,holdAuth=false,authCallback,opts,holdPicker=false,pickerCallback,pickerResult='picked_pdf',fileShared=false,lateStream=false,streamStarted=false,streamController,broadRequests=0,popups=0,created=0;
 let roots=new Set(root?['A','B']:[]),requests=[],rows=new Map(),pickerConfig={},seq=0;
 const windowObj={location:{origin:ORIGIN},google:{accounts:{oauth2:{initTokenClient:c=>{
  opts=c;assert.ok(c.scope===SCOPE||wholeDriveEnabled&&wholeDriveVerified&&c.scope===FULL);assert.equal(c.include_granted_scopes,false);
  return{requestAccessToken(o){assert.equal(o.prompt,c.scope===FULL?'select_account consent':'select_account');assert.equal(o.scope,c.scope);assert.equal(o.include_granted_scopes,false);popups++;
   const callback=()=>c.callback({access_token:'token_'+account,scope,state:responseState??c.state,token_type:'Bearer',expires_in:120});
   if(holdAuth)authCallback=callback;else queueMicrotask(callback);
  }};
 }}}}};
 class View{setMode(){return this;}setMimeTypes(v){assert.equal(v,'application/pdf');return this;}}
 class Builder{
  setDeveloperKey(v){pickerConfig.key=v;return this;}setAppId(v){pickerConfig.project=v;return this;}
  setOAuthToken(v){pickerConfig.token=v;return this;}setOrigin(v){pickerConfig.origin=v;return this;}
  setMaxItems(v){assert.equal(v,1);return this;}addView(){return this;}setCallback(c){pickerCallback=c;return this;}
  build(){return{setVisible(v){if(v&&!holdPicker)queueMicrotask(()=>pickerCallback(pickerResult?{action:'picked',docs:[{id:pickerResult}]}:{action:'cancel'}));}};}
 }
 windowObj.google.picker={PickerBuilder:Builder,DocsView:View,ViewId:{DOCS:'docs'},DocsViewMode:{LIST:'list'},Action:{PICKED:'picked',CANCEL:'cancel'},Response:{DOCUMENTS:'docs'},Document:{ID:'id'}};
 const made=new Map();
 const fetcher=async(url,init)=>{
  const u=new URL(url),auth=init.headers.Authorization;requests.push({url:String(url),method:init.method||'GET',auth});
  assert.equal(u.hostname,'www.googleapis.com');assert.equal(init.redirect,'error');assert.equal(init.credentials,'omit');
  const owner=/^Bearer token_([AB])$/.exec(auth)?.[1];assert.ok(owner);
  const folder='root_'+owner,method=init.method||'GET';
  if(u.pathname==='/drive/v3/about')return json({user:{permissionId:'user_'+owner,displayName:'Fixture '+owner}});
  if(u.pathname==='/drive/v3/files'&&method==='GET'){
   const q=u.searchParams.get('q');
   if(q.includes("key='somFolder'"))return json({files:made.get(owner)||[]});if(q.includes('soMWorkspacePrivateV1'))return json({files:roots.has(owner)?[{id:folder,name:'Private',ownedByMe:true,shared:false}]:[]});
   // Narrow means: inside our own folder, or only files that carry our own name or tag. Never anything else.
   const place=/^trashed = false and '([^']+)' in parents and name contains 'wk1-[\w-]*'$/.exec(q)?.[1];if(place?place!==folder&&place!=='marks-'+owner:!/^trashed = false and (?:name contains 'wk1-[\w-]*'|\(name contains 'wk1-[\w-]*' or appProperties has \{ key='somFile' and value='1' \}\))$/.test(q))broadRequests++;
   return json({files:[...rows.values()].filter(x=>x.owner===owner&&(!place||x.parents.includes(place))).map(({body,owner,...x})=>x)});
  }
  if(u.pathname==='/drive/v3/files'&&method==='POST'){
   const body=JSON.parse(init.body);if(body.appProperties.somFolder){assert.deepEqual(body.appProperties,{somFolder:'1',somKey:'annotations'});assert.deepEqual(body.parents,[folder]);const f={...body,id:'marks-'+owner,ownedByMe:true,shared:false};made.set(owner,[f]);return json(f);}assert.deepEqual(body.appProperties,{soMWorkspacePrivateV1:'1'});assert.deepEqual(body.parents,['root']);
   roots.add(owner);created++;return json({id:folder,name:body.name,ownedByMe:true,shared:false});
  }
  if(u.pathname==='/upload/drive/v3/files'){
   const boundary=init.headers['Content-Type'].split('boundary=')[1],data=new Uint8Array(await init.body.arrayBuffer()),s=Buffer.from(data).toString('latin1');
   const info=JSON.parse(/\r\n\r\n(\{.*?\})\r\n--/s.exec(s)[1]);assert.deepEqual(info.parents,['marks-'+owner]);
   const marker='Content-Type: application/octet-stream\r\n\r\n',head=s.indexOf(marker)+marker.length,end=s.lastIndexOf('\r\n--'+boundary+'--'),body=data.subarray(head,end);
   const id='file_'+ ++seq,row={id,name:info.name,size:String(body.length),ownedByMe:true,shared:false,parents:info.parents,body,owner};rows.set(id,row);return json({id,name:row.name,size:row.size,ownedByMe:true,shared:false});
  }
  if(u.pathname.endsWith('/picked_pdf')){
   if(u.searchParams.get('alt')==='media'){
    if(!lateStream)return new Response(bytes);
    const stream=new ReadableStream({start(c){streamController=c;streamStarted=true;c.enqueue(bytes.slice(0,4));init.signal.addEventListener('abort',()=>{try{c.error(new DOMException('Cancelled','AbortError'));}catch{}},{once:true});}});
    return new Response(stream);
   }
   return json({id:'picked_pdf',name:'Private original.pdf',size:String(bytes.length),mimeType:'application/pdf',ownedByMe:true,shared:fileShared,trashed:false,capabilities:{canDownload:true}});
  }
  const id=u.pathname.split('/').at(-1),row=rows.get(id);
  if(row&&row.owner===owner){
   if(method==='DELETE'){rows.delete(id);return new Response(null,{status:204});}
   if(u.searchParams.get('alt')==='media')return new Response(row.body);
   return json({id,name:row.name,size:row.size,mimeType:'application/octet-stream',trashed:false,parents:row.parents,ownedByMe:true,shared:false});
  }
  throw Error('Unexpected '+u.pathname+' '+u.search);
 };
 globalThis.fetch=fetcher;
 const app=createStandaloneGoogleDrive({provider,config:{...config,wholeDriveEnabled,wholeDriveVerified},windowObj,documentObj:null,fetcher});
 return {app,provider,requests,rows,get requestedScope(){return opts?.scope;},get popups(){return popups;},get created(){return created;},get broad(){return broadRequests;},get pickerConfig(){return pickerConfig;},setAccount:v=>account=v,setScope:v=>scope=v,setState:v=>responseState=v,setHoldAuth:v=>holdAuth=v,respondAuth:()=>authCallback(),setHoldPicker:v=>holdPicker=v,respondPicker:()=>pickerCallback({action:'picked',docs:[{id:'picked_pdf'}]}),setPickerResult:v=>pickerResult=v,setShared:v=>fileShared=v,setLateStream:v=>lateStream=v,streamStarted:()=>streamStarted,finishStream:()=>{streamController.enqueue(bytes.slice(4));streamController.close();}};
}
test('closed configuration, exact origin/project, no implicit authorization',()=>{
 assert.equal(validateWebGoogleConfig({...config,enabled:false},ORIGIN),null);
 assert.equal(validateWebGoogleConfig(config,'https://other.example'),null);
 assert.equal(validateWebGoogleConfig({...config,origin:'http://localhost'},'http://localhost'),null);
 assert.equal(validateWebGoogleConfig({...config,pickerProjectNumber:'999999'},ORIGIN).picker,null);
 assert.equal(createStandaloneGoogleDrive({config:{enabled:false},origin:ORIGIN}).available,false);
 assert.throws(()=>checkGrant({access_token:'test',scope:SCOPE+' https://www.googleapis.com/auth/drive',state:'x',expires_in:3600},'x'),/limited/);
 assert.throws(()=>checkGrant({access_token:'test',scope:SCOPE,state:'wrong',expires_in:3600},'x'),/invalid/);
 assert.throws(()=>checkGrant({access_token:'test',scope:SCOPE,state:'x',expires_in:20},'x'),/expires/);
});
test('real provider reuses exact private folder only after explicit consent/create; immutable files and Picker',async()=>{
 const f=await fixture({root:false});
 assert.deepEqual(await f.app.adapter.listConnections(),[]);assert.equal(f.popups,0);
 await assert.rejects(()=>f.app.connect({allowCreate:true}),/Reconnect/);assert.equal(f.created,0);
 await assert.rejects(()=>f.app.adapter.connect('google','full'),/limited/);assert.equal(f.popups,0);
 await f.app.prepare();assert.equal(f.popups,0);
 await assert.rejects(()=>f.app.connect(),/No private workspace/);assert.equal(f.popups,1);assert.equal(f.created,0);
 const c=await f.app.connect({allowCreate:true});assert.equal(f.popups,1);assert.equal(f.created,1);assert.equal(c.accountId,'user_A');assert.equal(c.folderId,'root_A');assert.equal(c.mode,'selected');
 assert.equal('accessToken' in c,false);assert.deepEqual(await f.app.adapter.listConnections(),[c]);
 const entry=await f.app.adapter.uploadPrivate('google','fixture/record',bytes,{accountId:c.accountId});
 assert.equal(entry.size,bytes.length);assert.deepEqual(await f.app.adapter.readPrivate('google','fixture/record',{accountId:c.accountId}),bytes);
 assert.equal((await f.app.adapter.listPrivate('google','fixture/')).length,1);assert.equal(f.broad,0);
 await assert.rejects(()=>f.app.adapter.listPrivate('google','',{accountId:'user_B'}),/account mismatch/);
 const result=await f.app.choosePdf();assert.deepEqual(result.bytes,bytes);assert.equal(result.accountId,'user_A');assert.equal('accessToken' in result,false);
 assert.equal(f.pickerConfig.origin,ORIGIN);assert.equal(f.pickerConfig.project,config.pickerProjectNumber);assert.equal(f.app.assertSelection(result),true);
 f.setShared(true);await assert.rejects(()=>f.app.choosePdf(),/private, owned PDF/);f.setShared(false);
 f.setPickerResult(null);assert.equal(await f.app.choosePdf(),null);
 await f.app.disconnect();assert.deepEqual(await f.app.adapter.listConnections(),[]);assert.throws(()=>f.app.assertSelection(result),/changed/);
});
test('rejects broader scope; expired background sync cannot prompt; cross-account reconnect rejected',async()=>{
 const realNow=Date.now;let now=realNow();Date.now=()=>now;
 try{
  const f=await fixture();f.setScope(SCOPE+' https://www.googleapis.com/auth/drive');
  await assert.rejects(()=>f.app.connect(),/limited/);assert.deepEqual(await f.app.adapter.listConnections(),[]);
  f.setScope(SCOPE);await f.app.connect();const before=f.popups;now+=61000;
  await assert.rejects(()=>f.app.adapter.listPrivate('google'),/Reconnect/);assert.equal(f.popups,before);
  f.setAccount('B');await assert.rejects(()=>f.app.connect(),/Different Google account/);
  assert.equal((await f.app.adapter.listConnections())[0].accountId,'user_A');assert.equal(f.popups,before+1);
  f.setAccount('A');await f.app.connect();assert.equal((await f.app.adapter.listConnections())[0].accountId,'user_A');
  await f.app.disconnect();f.setAccount('B');await f.app.connect();assert.equal((await f.app.adapter.listConnections())[0].accountId,'user_B');
 }finally{Date.now=realNow;}
});
test('late OAuth and transferred PDF bytes cannot reconnect or cross account boundaries',async()=>{
 const f=await fixture();f.setHoldAuth(true);const connection=f.app.connect();
 await new Promise(r=>setTimeout(r,10));await f.app.disconnect();await assert.rejects(connection,/cancelled/);f.respondAuth();
 assert.deepEqual(await f.app.adapter.listConnections(),[]);assert.equal(f.requests.length,0);
 f.setHoldAuth(false);await f.app.connect();f.setLateStream(true);
 const downloading=f.app.choosePdf();let tries=0;while(!f.streamStarted()&&tries++<100)await new Promise(r=>setTimeout(r,5));
 assert.ok(f.streamStarted());await f.app.disconnect();await assert.rejects(downloading,/Cancelled|changed/);
 assert.deepEqual(await f.app.adapter.listConnections(),[]);
});
test('atomic web PDF commit rolls back source bytes, event and binding when authorization changes',async()=>{
 const lib=new Library();await lib.open();
 const rest={binding:{provider:'google',accountId:'user_A'},source:{provider:'google',id:'picked_pdf'},pageCount:2};
 let calls=0;
 await assert.rejects(()=>lib.importBoundWebPdf('Private',bytes,{...rest,authorize:()=>++calls<5}),/account changed/);
 assert.equal((await lib.list()).length,0);assert.equal((await lib.events()).length,0);
 const doc=await lib.importBoundWebPdf('Private',bytes,{...rest,authorize:()=>true});
 assert.equal(doc.provider,'google');assert.deepEqual(doc.pages.map(x=>x.id),['pdf-1','pdf-2']);
 assert.deepEqual(await lib.cacheState('binding:'+doc.id),rest.binding);assert.deepEqual(await lib.bytes(doc.id),bytes);
 assert.equal((await lib.events(doc.id)).length,1);
});

test('browser scoped recording deletion is account-bound and cannot touch other originals',async()=>{
 const f=await fixture();await f.app.connect();
 const scope='c'.repeat(64),id='6f4d0cb0-8232-4af6-b38c-7fc8c460e937',other='5f4d0cb0-8232-4af6-b38c-7fc8c460e937',a=f.app.adapter,opts={accountId:'user_A'};
 const path=(i)=>'r/'+scope+'/'+i+'/0000.bin';
 const marker='r/'+scope+'/'+id+'/deleted.json';
 const tomb=new TextEncoder().encode(JSON.stringify({schema:1,scope,id,deleted:true}));
 await a.uploadPrivate('google',path(id),bytes,opts);await a.uploadPrivate('google',path(other),bytes,opts);
 await a.uploadPrivate('google','p/ordinary/pdf',bytes,opts);
 await assert.rejects(()=>a.deletePrivateAudioSession('google',{scope,id},opts),/marker/);
 assert.equal(f.requests.filter(r=>r.method==='DELETE').length,0);
 await a.uploadPrivate('google',marker,tomb,opts);
 await assert.rejects(()=>a.deletePrivateAudioSession('google',{scope,id},{accountId:'user_B'}),/account mismatch/);
 assert.equal(f.requests.filter(r=>r.method==='DELETE').length,0);
 assert.deepEqual(await a.deletePrivateAudioSession('google',{scope,id},opts),{confirmed:true});
 assert.equal(await a.readPrivate('google',path(id),opts),null);
 assert.deepEqual(await a.readPrivate('google',path(other),opts),bytes);
 assert.deepEqual(await a.readPrivate('google','p/ordinary/pdf',opts),bytes);
 assert.deepEqual(await a.readPrivate('google',marker,opts),tomb);
 assert.ok(f.requests.filter(r=>r.method==='DELETE').every(r=>r.auth==='Bearer token_A'));
});


test('whole-drive is separately configured and cannot silently upgrade or downgrade an existing connection',async()=>{
 assert.equal(validateWebGoogleConfig({...config,wholeDriveEnabled:true},ORIGIN).fullAccessEnabled,false);
 assert.equal(validateWebGoogleConfig({...config,wholeDriveVerified:true},ORIGIN).fullAccessEnabled,false);
 const disabled=await fixture({wholeDriveEnabled:true});await assert.rejects(()=>disabled.app.adapter.connect('google','full'),/not verified/);assert.equal(disabled.popups,0);
 const f=await fixture({wholeDriveEnabled:true,wholeDriveVerified:true});assert.equal(f.app.fullAccessEnabled,true);await f.app.prepare();assert.equal(f.popups,0);
 await f.app.connect();assert.equal(f.requestedScope,SCOPE);assert.equal((await f.app.adapter.listConnections())[0].mode,'selected');
 await assert.rejects(()=>f.app.adapter.connect('google','full'),/Disconnect/);assert.equal(f.popups,1);assert.equal(f.requestedScope,SCOPE);
 await f.app.disconnect();f.setScope(SCOPE);await assert.rejects(()=>f.app.adapter.connect('google','full'),/exactly the requested whole-drive/);assert.equal(f.requestedScope,FULL);assert.deepEqual(await f.app.adapter.listConnections(),[]);
 f.setScope(FULL+' '+SCOPE);await assert.rejects(()=>f.app.adapter.connect('google','full'),/exactly the requested whole-drive/);assert.deepEqual(await f.app.adapter.listConnections(),[]);
 f.setScope(FULL);const a=await f.app.adapter.connect('google','full');assert.equal(a.mode,'full');assert.equal(a.accountId,'user_A');assert.equal(a.folderId,'root_A');assert.equal('accessToken' in a,false);assert.equal(f.broad,0);
 const before=f.popups;await assert.rejects(()=>f.app.connect(),/Disconnect/);assert.equal(f.popups,before);await f.app.adapter.uploadPrivate('google','fixture/full',bytes,{accountId:a.accountId});assert.deepEqual(await f.app.adapter.readPrivate('google','fixture/full',{accountId:a.accountId}),bytes);assert.equal(f.broad,0);
 const original=await f.app.choosePdf();assert.equal(original.accountId,a.accountId);f.setLateStream(true);const late=f.app.choosePdf();for(let i=0;i<100&&!f.streamStarted();i++)await new Promise(r=>setTimeout(r,5));assert.ok(f.streamStarted());await f.app.disconnect();await assert.rejects(late,/Cancelled|changed/);assert.throws(()=>f.app.assertSelection(original),/changed/);
 f.setLateStream(false);f.setAccount('B');f.setScope(SCOPE);const b=await f.app.connect();assert.equal(b.mode,'selected');assert.equal(b.accountId,'user_B');assert.equal(f.requestedScope,SCOPE);await assert.rejects(()=>f.app.adapter.listPrivate('google','',{accountId:a.accountId}),/account mismatch/);assert.equal(await f.app.adapter.readPrivate('google','fixture/full',{accountId:b.accountId}),null);
});
test('missing private workspace creation receipt binds mode, account and exact prior grant',async()=>{
 const f=await fixture({wholeDriveEnabled:true,wholeDriveVerified:true,root:false});f.setScope(FULL);await assert.rejects(()=>f.app.adapter.connect('google','full'),/No private workspace/);
 await assert.rejects(()=>f.app.connect({allowCreate:true}),/original Google account/);assert.equal(f.created,0);
 const a=await f.app.adapter.connect('google','full',{allowCreate:true});assert.equal(a.mode,'full');assert.equal(f.created,1);assert.equal(f.popups,1);
});
