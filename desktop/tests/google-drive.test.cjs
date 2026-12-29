'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {GoogleDrive,SecretStore,cleanClient,SCOPE}=require('../src/google-drive.cjs'),{publicURL,privateAddress}=require('../src/web-capture.cjs');
const CLIENT={installed:{client_id:'1234567890-abcdef.apps.googleusercontent.com',client_secret:'test-secret-value'}};
const keyring={isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=>'gnome_libsecret',encryptString:s=>Buffer.from(s).map(b=>b^90),decryptString:b=>Buffer.from(b.map(x=>x^90)).toString()};
async function setup(over={}){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'som-google-')),seen=[],codes=new Map();
 const server=http.createServer(async(req,res)=>{let body='';for await(const c of req)body+=c;seen.push([req.method,req.url,req.headers,body]);const send=(s,j,h={})=>res.writeHead(s,{'Content-Type':'application/json',...h}).end(JSON.stringify(j));
  if(req.url==='/token'){const p=new URLSearchParams(body);if(p.get('client_secret')!=='test-secret-value')return send(401,{error:'invalid_client'});if(p.get('grant_type')==='refresh_token')return p.get('refresh_token')==='refresh-1'?send(200,{access_token:'access-2',expires_in:3600,scope:SCOPE}):send(400,{error:'invalid_grant'});
   const c=codes.get(p.get('code'));if(!c||c.redirect!==p.get('redirect_uri')||crypto.createHash('sha256').update(p.get('code_verifier')).digest('base64url')!==c.challenge)return send(400,{error:'invalid_grant'});return send(200,{access_token:'access-1',refresh_token:'refresh-1',expires_in:3600,scope:over.scope||SCOPE});}
  if(req.url==='/revoke')return send(200,{});if(req.url.startsWith('/drive/v3/move'))return send(302,{},{Location:'http://elsewhere.example/'});return send(200,{ok:true},{Location:'x'});});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port,secrets=new SecretStore({dir:path.join(dir,'s'),safeStorage:over.keyring||keyring}),file=path.join(dir,'google-client.json');
 const browser=over.browser||(async raw=>{const u=new URL(raw),q=u.searchParams;assert.equal(q.get('scope'),SCOPE);assert.equal(q.get('code_challenge_method'),'S256');codes.set('code-1',{challenge:q.get('code_challenge'),redirect:q.get('redirect_uri')});
  assert.match(q.get('redirect_uri'),/^http:\/\/127\.0\.0\.1:\d+$/);assert.equal((await fetch(q.get('redirect_uri')+'/?state=wrong&code=stolen')).status,400);void fetch(q.get('redirect_uri')+'/?code=code-1&state='+q.get('state'));});
 const make=()=>new GoogleDrive({clientFiles:[file],secrets,openExternal:browser,endpoints:{authorize:base+'/auth',token:base+'/token',revoke:base+'/revoke',api:base},timeout:over.timeout||5000});
 return {dir,file,seen,secrets,base,make,done:async()=>{server.closeAllConnections();server.close();await fs.rm(dir,{recursive:true,force:true});}};
}
test('sign in once, stay signed in after a restart, and sign out completely',async()=>{
 const t=await setup();try{let g=t.make();assert.equal(await g.configured(),false);await assert.rejects(g.googleAuthorize({scopes:[SCOPE],interactive:true}),/not set up/);
  await fs.writeFile(path.join(t.dir,'download.json'),JSON.stringify(CLIENT));await g.importClient(path.join(t.dir,'download.json'));assert.equal(await g.configured(),true);
  assert.deepEqual(await g.googleAuthorize({scopes:[SCOPE],interactive:true}),{accessToken:'access-1',grantedScopes:[SCOPE]});
  const stored=await fs.readFile(path.join(t.dir,'s','google-refresh.bin'));assert.ok(!stored.includes('refresh-1'),'the refresh token must be encrypted on disk');
  g=new GoogleDrive({...t.make(),secrets:new SecretStore({dir:path.join(t.dir,'s'),safeStorage:keyring})});assert.equal((await g.googleAuthorize({scopes:[SCOPE],interactive:false})).accessToken,'access-2');
  await g.googleDisconnect();assert.ok(t.seen.some(x=>x[1]==='/revoke'&&x[3].includes('refresh-1')));await assert.rejects(g.googleAuthorize({scopes:[SCOPE],interactive:false}),/Sign in again/);
 }finally{await t.done();}
});
test('only the limited Drive permission is ever requested or accepted',async()=>{const t=await setup({scope:'openid'});try{await fs.writeFile(t.file,JSON.stringify(CLIENT));const g=t.make();await assert.rejects(g.googleAuthorize({scopes:['https://www.googleapis.com/auth/drive'],interactive:true}),/limited/);await assert.rejects(g.googleAuthorize({scopes:[SCOPE],interactive:true}),/not granted/);}finally{await t.done();}});
test('closing the browser does not hang, and no keyring means nothing is written to disk',async()=>{
 const plain={...keyring,getSelectedStorageBackend:()=>'basic_text'},t=await setup({browser:async()=>{},timeout:120,keyring:plain});try{await fs.writeFile(t.file,JSON.stringify(CLIENT));await assert.rejects(t.make().googleAuthorize({scopes:[SCOPE],interactive:true}),/not completed/);await t.secrets.set('a','secret');assert.equal(await t.secrets.get('a'),'secret');await assert.rejects(fs.access(path.join(t.dir,'s','a.bin')));}finally{await t.done();}
});
test('the transport reaches only the Drive API and never follows a redirect',async()=>{const t=await setup();try{const g=t.make();for(const url of ['https://evil.example/drive/v3/files',t.base+'/oauth2/v1/x',t.base+'/drive/v2/files'])await assert.rejects(g.request({url,method:'GET'}),/Blocked/);
 const r=await g.request({url:t.base+'/drive/v3/files?q=1',method:'POST',headers:{Authorization:'Bearer x',Cookie:'a=b','Content-Type':'application/json'},data:Buffer.from('hi').toString('base64'),dataType:'file'});assert.equal(r.status,200);const last=t.seen.at(-1);assert.equal(last[3],'hi');assert.equal(last[2].cookie,undefined);assert.equal((await g.request({url:t.base+'/drive/v3/move',method:'GET'})).status,302);}finally{await t.done();}});
test('the photo comes from the picture host alone, without the pass, and only when signed in',async()=>{const t=await setup();try{
 const g=t.make(),asked=[];let answer=()=>new Response(Buffer.from('jpg'),{headers:{'content-type':'image/jpeg'}});g.endpoints={...g.endpoints,photo:'https://lh3.googleusercontent.com'};g.fetcher=async(u,o)=>{asked.push([String(u),o]);return answer();};const url='https://lh3.googleusercontent.com/a/abc=s96-c';
 await assert.rejects(g.googlePhoto({url}),/Not signed in/);await t.secrets.set('google-refresh','refresh-1');
 assert.deepEqual(await g.googlePhoto({url}),{picture:'data:image/jpeg;base64,'+Buffer.from('jpg').toString('base64')});assert.equal(asked.length,1);assert.equal(asked[0][0],url);assert.equal(asked[0][1].headers,undefined);assert.equal(asked[0][1].redirect,'error');
 for(const bad of ['http://lh3.googleusercontent.com/a/abc=s96-c','https://evil.example/a=s96-c','https://lh3.googleusercontent.com/a/abc','https://lh3.googleusercontent.com/a/abc=s96-c?x=1','https://lh3.googleusercontent.com:8443/a=s96-c','https://u:p@lh3.googleusercontent.com/a=s96-c'])await assert.rejects(g.googlePhoto({url:bad}),/Blocked/,bad);assert.equal(asked.length,1);
 for(const r of [()=>new Response('<html>',{headers:{'content-type':'text/html'}}),()=>new Response('<svg/>',{headers:{'content-type':'image/svg+xml'}}),()=>new Response('no',{status:404,headers:{'content-type':'image/png'}}),()=>new Response(Buffer.alloc(300001),{headers:{'content-type':'image/png'}})]){answer=r;await assert.rejects(g.googlePhoto({url}),/No picture/);}
}finally{await t.done();}});
test('only a desktop client file is accepted',()=>{assert.deepEqual(cleanClient(CLIENT),CLIENT.installed);assert.throws(()=>cleanClient({web:CLIENT.installed}),/Desktop app/);assert.throws(()=>cleanClient({installed:{client_id:'x'}}),/incomplete/);});
test('links to this computer or a private network are refused',()=>{for(const u of ['file:///etc/passwd','http://localhost/x','http://127.0.0.1/','http://10.1.2.3/','http://[::1]/','http://printer.local/','https://u:p@example.com/','javascript:1','http://169.254.169.254/latest','http://[::ffff:192.168.1.1]/'])assert.throws(()=>publicURL(u),undefined,u);assert.equal(publicURL('https://example.com/a').hostname,'example.com');for(const ip of ['172.20.1.1','fd00::1','fe80::1','100.64.0.1','0.0.0.0'])assert.equal(privateAddress(ip),true,ip);assert.equal(privateAddress('93.184.216.34'),false);});
test('the keyring is asked only when something was saved: without one Ubuntu puts a password question on the screen',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'som-keyring-'));let asked=0;const safe={...keyring,isEncryptionAvailable:()=>{asked++;return true;}};try{
  const s=new SecretStore({dir,safeStorage:safe});assert.equal(await s.get('google-refresh'),null);assert.equal(asked,0,'nothing was saved, so nothing is asked');
  await s.set('google-refresh','r');assert.ok(asked>0);const later=new SecretStore({dir,safeStorage:safe});assert.equal(await later.get('google-refresh'),'r');
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
test('a sign-in that someone gives up can be cancelled and started again at once',async()=>{const t=await setup({browser:async()=>{},timeout:60000});try{await fs.writeFile(t.file,JSON.stringify(CLIENT));const g=t.make(),run=g.googleAuthorize({scopes:[SCOPE],interactive:true});while(!g.waiting)await new Promise(r=>setTimeout(r,5));await g.googleCancel();await assert.rejects(run,/was cancelled/);assert.equal(g.waiting,null);assert.deepEqual(await g.googleCancel(),{ok:true},'with nothing to cancel it does nothing');}finally{await t.done();}});
