'use strict';
// Google sign-in for the desktop app: the system browser, a one-time address on
// this computer, and PKCE. Only the limited drive.file permission is requested.
const http=require('node:http'),crypto=require('node:crypto'),fs=require('node:fs/promises'),path=require('node:path');
const ENDPOINTS=Object.freeze({authorize:'https://accounts.google.com/o/oauth2/v2/auth',token:'https://oauth2.googleapis.com/token',revoke:'https://oauth2.googleapis.com/revoke',api:'https://www.googleapis.com',photo:'https://lh3.googleusercontent.com'});
const SCOPE='https://www.googleapis.com/auth/drive.file',MAX_BODY=200*1024*1024;
const url64=b=>Buffer.from(b).toString('base64url');
/** The JSON file Google Cloud offers for a "Desktop app" client. */
function cleanClient(raw){
 const c=(typeof raw==='string'?JSON.parse(raw):raw)?.installed;if(!c)throw Error('This is not a Desktop app client file from Google Cloud.');
 if(typeof c.client_id!=='string'||!/^[\w-]{10,200}\.apps\.googleusercontent\.com$/.test(c.client_id)||typeof c.client_secret!=='string'||!/^[\w-]{10,200}$/.test(c.client_secret))throw Error('This Google client file is incomplete.');
 return {client_id:c.client_id,client_secret:c.client_secret};
}
/** Small values encrypted with the system keyring. Never written in the clear. */
class SecretStore{
 constructor({dir,safeStorage}){this.dir=dir;this.safe=safeStorage;this.memory=new Map();}
 persistent(){try{return this.safe.isEncryptionAvailable()&&this.safe.getSelectedStorageBackend?.()!=='basic_text';}catch{return false;}}
 file(key){if(typeof key!=='string'||!/^[\w.-]{1,100}$/.test(key))throw Error('Invalid secure storage key');return path.join(this.dir,key+'.bin');}
 async get(key){const f=this.file(key);if(this.memory.has(key))return this.memory.get(key);/* Asking the keyring may put a password question on the screen and hold everything up until it is answered. So only when there is something to read. */if(!await fs.access(f).then(()=>true,()=>false)||!this.persistent())return null;try{const v=this.safe.decryptString(await fs.readFile(f));this.memory.set(key,v);return v;}catch{return null;}}
 async set(key,value){const f=this.file(key);if(typeof value!=='string'||value.length>100000)throw Error('Invalid secure value');this.memory.set(key,value);if(!this.persistent())return;await fs.mkdir(this.dir,{recursive:true,mode:0o700});const temp=f+'.'+crypto.randomUUID();await fs.writeFile(temp,this.safe.encryptString(value),{mode:0o600,flag:'wx'});await fs.rename(temp,f);}
 async delete(key){const f=this.file(key);this.memory.delete(key);await fs.rm(f,{force:true});}
}
class GoogleDrive{
 constructor({clientFiles,secrets,openExternal,endpoints=ENDPOINTS,fetcher=fetch,timeout=300000}){Object.assign(this,{clientFiles,secrets,openExternal,endpoints,fetcher,timeout});this.token=null;this.waiting=null;}
 async client(){for(const f of this.clientFiles)try{return cleanClient(await fs.readFile(f,'utf8'));}catch(e){if(e.code!=='ENOENT'&&f===this.clientFiles[0])throw e;}return null;}
 async configured(){return !!await this.client().catch(()=>null);}
 async exchange(params){const r=await this.fetcher(this.endpoints.token,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(params),redirect:'error',signal:AbortSignal.timeout(30000)});const j=await r.json().catch(()=>({}));if(!r.ok||typeof j.access_token!=='string'){const e=Error(j.error==='invalid_grant'?'Google sign-in expired. Sign in again.':'Google sign-in failed.');e.code=j.error;throw e;}return j;}
 accept(j){const scopes=String(j.scope||'').split(/\s+/).filter(Boolean);if(!scopes.includes(SCOPE))throw Error('Google Drive access was not granted.');this.token={value:j.access_token,scopes,expires:Date.now()+Math.max(60,Number(j.expires_in)||3600)*1000-120000};return {accessToken:j.access_token,grantedScopes:scopes};}
 async googleAuthorize(a){
  if(!Array.isArray(a.scopes)||a.scopes.length!==1||a.scopes[0]!==SCOPE)throw Error('Only limited Google Drive access is available.');
  const client=await this.client();if(!client)throw Error('Google sign-in is not set up yet.');
  if(!a.force&&!a.interactive&&this.token?.expires>Date.now())return {accessToken:this.token.value,grantedScopes:this.token.scopes};
  if(!a.interactive){const refresh=await this.secrets.get('google-refresh');if(!refresh)throw Error('Google sign-in expired. Sign in again.');
   try{return this.accept(await this.exchange({...client,grant_type:'refresh_token',refresh_token:refresh}));}catch(e){if(e.code==='invalid_grant')await this.secrets.delete('google-refresh');throw e;}}
  const j=await this.signIn(client),result=this.accept(j);if(typeof j.refresh_token==='string')await this.secrets.set('google-refresh',j.refresh_token);return result;
 }
 /** The person closed the browser, or changed their mind. */
 async googleCancel(){this.waiting?.(Error('Google sign-in was cancelled.'));return {ok:true};}
 async signIn(client){
  this.waiting?.(Error('A newer sign-in was started.'));const verifier=url64(crypto.randomBytes(48)),state=url64(crypto.randomBytes(32)),server=http.createServer();
  await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok);});const redirect='http://127.0.0.1:'+server.address().port;let timer;
  try{
   const code=await new Promise((ok,no)=>{
    this.waiting=no;timer=setTimeout(()=>no(Error('Google sign-in was not completed.')),this.timeout);
    server.on('request',(req,res)=>{const u=new URL(req.url,redirect);if(req.method!=='GET'||u.pathname!=='/'||!u.searchParams.has('state')){res.writeHead(404).end();return;}
     const good=u.searchParams.get('state')===state,code=u.searchParams.get('code');res.writeHead(good&&code?200:400,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'",'Referrer-Policy':'no-referrer',Connection:'close'}).end('<!doctype html><title>Notebooks</title><body style="font:18px system-ui;display:grid;place-items:center;height:90vh"><p>'+(good&&code?'You are signed in. You can close this tab and return to Notebooks.':'Sign-in was not completed. You can close this tab.')+'</p>');
     if(!good)return;if(code)ok(code);else no(Error('Google sign-in was cancelled.'));});
    const q=new URL(this.endpoints.authorize);q.search=new URLSearchParams({client_id:client.client_id,redirect_uri:redirect,response_type:'code',scope:SCOPE,state,code_challenge:url64(crypto.createHash('sha256').update(verifier).digest()),code_challenge_method:'S256',access_type:'offline',prompt:'consent select_account'});
    Promise.resolve(this.openExternal(q.href)).catch(no);
   });
   return await this.exchange({...client,grant_type:'authorization_code',code,redirect_uri:redirect,code_verifier:verifier});
  }finally{clearTimeout(timer);this.waiting=null;server.close();server.closeAllConnections?.();}
 }
 async googleStatus(){return {signedIn:this.token?.expires>Date.now()||!!await this.secrets.get('google-refresh')};}
 async googleDisconnect(){const refresh=await this.secrets.get('google-refresh');this.token=null;await this.secrets.delete('google-refresh');if(refresh)await this.fetcher(this.endpoints.revoke,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token:refresh}),signal:AbortSignal.timeout(10000)}).catch(()=>{});return {ok:true};}
 /** The small photo of the person who is signed in: from Google's picture host only, without any pass, and only a picture. */
 async googlePhoto({url}={}){
  const u=new URL(url);if(u.origin!==this.endpoints.photo||u.username||u.password||u.search||u.hash||!/=s96-c$/.test(u.pathname)||u.href.length>2100)throw Error('Blocked picture address');
  if(!(await this.googleStatus()).signedIn)throw Error('Not signed in');
  const r=await this.fetcher(u,{redirect:'error',signal:AbortSignal.timeout(15000)}),type=/^image\/(?:jpeg|png|webp)(?=;|$)/.exec(r.headers.get('content-type')||'')?.[0];if(!r.ok||!type||Number(r.headers.get('content-length'))>300000)throw Error('No picture');
  const bytes=Buffer.from(await r.arrayBuffer());if(!bytes.length||bytes.length>300000)throw Error('No picture');return {picture:'data:'+type+';base64,'+bytes.toString('base64')};
 }
 /** Network transport for web/src/cloud.js. Google Drive's API host only. */
 async request(a){
  const u=new URL(a.url),api=new URL(this.endpoints.api);if(u.origin!==api.origin||u.username||u.password||!/^\/(?:upload\/)?drive\/v3\//.test(u.pathname)&&!/^\/upload\/drive\/v3/.test(u.pathname))throw Error('Blocked cloud address');
  if(!['GET','POST','PATCH','PUT','DELETE'].includes(a.method))throw Error('Blocked cloud request');const headers={};for(const [k,v] of Object.entries(a.headers||{}))if(/^(?:authorization|content-type|content-range|content-length|accept|range|x-upload-content-(?:type|length))$/i.test(k)&&!/^content-length$/i.test(k))headers[k]=String(v);
  let body;if(a.data!=null){if(typeof a.data!=='string'||a.data.length>MAX_BODY*1.4)throw Error('Invalid cloud data');body=a.dataType==='file'?Buffer.from(a.data,'base64'):a.data;}
  const r=await this.fetcher(u,{method:a.method,headers,body,redirect:'manual',signal:AbortSignal.timeout(180000)});
  const bytes=Buffer.from(await r.arrayBuffer());if(bytes.length>MAX_BODY)throw Error('Cloud file is too large');
  return {status:r.status,headers:Object.fromEntries(r.headers),data:a.responseType==='arraybuffer'&&r.ok?bytes.toString('base64'):bytes.toString('utf8')};
 }
 async importClient(file){const text=await fs.readFile(file,'utf8');if(text.length>20000)throw Error('This is not a Google client file.');let c;try{c=cleanClient(text);}catch(e){throw Error(e instanceof SyntaxError?'This is not a Google client file.':e.message);}
  const to=this.clientFiles[0];await fs.mkdir(path.dirname(to),{recursive:true,mode:0o700});const temp=to+'.'+crypto.randomUUID();await fs.writeFile(temp,JSON.stringify({installed:c}),{mode:0o600,flag:'wx'});await fs.rename(temp,to);return {ok:true};}
 shutdown(){this.waiting?.(Error('Closing'));}
}
module.exports={GoogleDrive,SecretStore,cleanClient,SCOPE};
