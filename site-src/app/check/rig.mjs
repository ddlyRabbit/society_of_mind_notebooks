// A private copy of the web, for tests only: the built site plus a stand-in for
// Google sign-in and Drive. No real account, no real files. The host names point
// here through the test machine's own hosts file.
import https from 'node:https';import http from 'node:http';import fs from 'node:fs';import {createHash} from 'node:crypto';import {createRequire} from 'node:module';
import {onRequest} from '../../../functions/api/link.js';import {onRequest as onPass} from '../../../functions/api/pass.js';import {onRequest as onPlaces} from '../../../functions/api/places.js';import {onRequest as onPeople} from '../../../functions/api/people.js';import {DatabaseSync} from 'node:sqlite';import {CLIENT_ID} from '../../community/settings.js';
const serve=createRequire(import.meta.url)('../../check/serve.cjs');
export const G={person:'A',people:{A:{permissionId:'1001',displayName:'Asha Test',emailAddress:'asha@example.test'},B:{permissionId:'2002',displayName:'Bilal Test',emailAddress:'bilal@example.test'}},deny:false,life:3600,asked:[],calls:[],odd:[],files:new Map(),n:0,offline:false,models:null};
/** Cloudflare's database is SQLite; this is the part of its interface that our server uses. */
export function database(){const d=new DatabaseSync(':memory:'),prepare=sql=>{let a=[];const s={bind:(...x)=>{a=x;return s;},first:async()=>d.prepare(sql).get(...a)??null,all:async()=>({results:d.prepare(sql).all(...a)}),run:async()=>d.prepare(sql).run(...a),now:()=>d.prepare(sql).run(...a)};return s;};return {prepare,batch:async l=>l.map(s=>s.now()),d,count:t=>{try{return d.prepare('SELECT COUNT(*) AS n FROM '+t).get().n;}catch{return 0;}}};}
G.list=database();
const GSI=`window.google={accounts:{oauth2:{initTokenClient(c){return{requestAccessToken(o){
 const u='https://accounts.google.com/stand-in?'+new URLSearchParams({prompt:o.prompt??'',hint:o.login_hint??'',scope:c.scope,state:c.state,client:c.client_id,origin:location.origin});
 const w=window.open(u,'g','width=480,height=600');if(!w){c.error_callback({type:'popup_failed_to_open'});return;}
 const on=e=>{if(e.origin!=='https://accounts.google.com')return;removeEventListener('message',on);clearInterval(t);e.data.error?c.error_callback({type:e.data.error}):c.callback(e.data);};addEventListener('message',on);
 const t=setInterval(()=>{if(w.closed){clearInterval(t);removeEventListener('message',on);c.error_callback({type:'popup_closed'});}},400);
}};},initCodeClient(c){return{requestCode(){const t=window.google.accounts.oauth2.initTokenClient({...c,callback:v=>c.callback(v.error?v:{code:'c-'+v.access_token,scope:v.scope,state:v.state})});t.requestAccessToken({prompt:'code',login_hint:c.login_hint});}};}}}};`;
// The drawer with the notebooks in it, and the account view that takes their place.
const seen=(p,q)=>p.locator(q).isVisible();
export const drawer=async p=>{if(!await seen(p,'#library'))await p.locator('#libraryToggle').click();if(await seen(p,'#accountClose'))await p.locator('#accountClose').click();if(await seen(p,'#library.in-accounts #accountsMenu'))await p.locator('#accountsMenu').click();await p.waitForTimeout(350);};
export const account=async p=>{if(await seen(p,'#accountView'))return;if(!await seen(p,'#library'))await p.locator('#libraryToggle').click();if(await seen(p,'#library.in-accounts'))return;await p.locator(await seen(p,'#accountsMenu')?'#accountsMenu':'#accountButton').click();await p.waitForTimeout(100);};
// A browser whose pages skip the welcome for new people; welcome.mjs looks at that.
export const quiet=b=>({newContext:async(...o)=>{const c=await b.newContext(...o);await c.addInitScript(()=>{globalThis.notebooksQuiet=true;});return c;}});
// On a phone or tablet the link field is behind Import, and Trash behind a notebook's own menu.
export const linkField=async p=>{await drawer(p);if(!await seen(p,'#linkAddress'))await p.locator('#noteImport').click();return p.locator('#linkAddress');};
export const trashFirst=async p=>{const x=p.locator('#library').getByRole('button',{name:/Trash|Delete/}).filter({hasText:'×'}).first();if(await x.isVisible())return x.click();await p.locator('#documents').getByRole('button',{name:/^Options for/}).first().click();await p.locator('dialog[open]').getByText('Move to Trash',{exact:true}).click();};
export async function start({cert,key}){
 const site=await serve(),inner=new URL(site.url),cors={'access-control-allow-origin':'https://notebooks.societyofmind.co','access-control-allow-headers':'authorization,content-type,x-upload-content-length,x-upload-content-type,content-range','access-control-allow-methods':'GET,POST,PUT,DELETE,PATCH','access-control-expose-headers':'location,range'};
 const s=https.createServer({cert:fs.readFileSync(cert),key:fs.readFileSync(key)},(q,r)=>{const u=new URL(q.url,'https://'+q.headers.host),parts=[];q.on('data',x=>parts.push(x));q.on('end',()=>{const body=Buffer.concat(parts);try{route(u,q,r,body);}catch(e){G.odd.push(e.stack);r.writeHead(500,cors).end();}});});
 const js=(r,v,c=200)=>r.writeHead(c,{...cors,'content-type':'application/json'}).end(JSON.stringify(v));
 function route(u,q,r,body){
  if(G.offline){r.destroy();return;}
  // Our own renewal server, with the secret G.secret, and a stand-in for Google's token address. G.keys: which keys still work.
  if(u.hostname==='notebooks.societyofmind.co'&&u.pathname==='/api/pass'){G.keys??=new Map();G.renewals??=[];const J=(v,status=200)=>Response.json(v,{status});
   const TEST_FETCH=async(x,o={})=>{if(G.noGoogle)throw Error('no internet');const w=new URL(x),f=new URLSearchParams(o.body);if(w.pathname==='/drive/v3/about'){const id=/^Bearer t-(.+)-\d+$/.exec(o.headers.authorization)[1];return J({user:{permissionId:id}});}
    if(f.get('client_secret')!=='right')return J({error:'invalid_client'},401);const give=id=>({access_token:'t-'+id+'-'+(++G.n),token_type:'Bearer',expires_in:G.life,scope:'https://www.googleapis.com/auth/drive.file'});
    if(f.get('grant_type')==='authorization_code'){const id=/^c-t-(.+)-\d+$/.exec(f.get('code'))?.[1];if(!id||f.get('redirect_uri')!=='https://notebooks.societyofmind.co')return J({error:'invalid_grant'},400);const key='k-'+id+'-'+(++G.n);G.keys.set(key,id);return J({...give(id),refresh_token:key});}
    const id=G.keys.get(f.get('refresh_token'));if(!id)return J({error:'invalid_grant'},400);G.renewals.push(id);return J(give(id));};
   void onPass({request:new Request(u.href,{method:q.method,headers:Object.fromEntries(Object.entries(q.headers).filter(([k])=>!k.startsWith(':')&&!/^(host|connection|content-length)$/.test(k))),...(body.length?{body}:{})}),env:{TEST_FETCH,...(G.secret?{GOOGLE_CLIENT_SECRET:G.secret}:{})}}).then(async x=>r.writeHead(x.status,Object.fromEntries(x.headers)).end(Buffer.from(await x.arrayBuffer())));return;}
  // The list of people who sync. G.list is its database. G.noPlaces: the server is down.
  if(u.hostname==='notebooks.societyofmind.co'&&u.pathname==='/api/people'){(G.joined??=[]).push(JSON.parse(body||'{}'));if(G.noPlaces){r.destroy();return;}
   const TEST_FETCH=async(x,o={})=>{const w=new URL(x);if(w.hostname==='oauth2.googleapis.com')return Response.json({aud:CLIENT_ID,expires_in:'3000',scope:'https://www.googleapis.com/auth/drive.file'});const id=/^Bearer t-(.+)-\d+$/.exec(o.headers.authorization)?.[1],who=Object.values(G.people).find(p=>p.permissionId===id);return who?Response.json({user:who}):new Response('{}',{status:401});};
   void onPeople({request:new Request(u.href,{method:q.method,headers:{'content-type':q.headers['content-type']||''},...(body.length?{body}:{})}),env:{DB:G.list,TEST_FETCH}}).then(async x=>r.writeHead(x.status,Object.fromEntries(x.headers)).end(Buffer.from(await x.arrayBuffer())));return;}
  // The count of sign-ups. G.places is its database; without one everybody gets in. G.noPlaces: the server is down.
  if(u.hostname==='notebooks.societyofmind.co'&&u.pathname==='/api/places'){(G.placed??=[]).push(q.method+' '+body);if(G.noPlaces){r.destroy();return;}
   void onPlaces({request:new Request(u.href,{method:q.method,headers:{'content-type':q.headers['content-type']||''},...(body.length?{body}:{})}),env:{DB:G.places||G.list}}).then(async x=>r.writeHead(x.status,Object.fromEntries(x.headers)).end(Buffer.from(await x.arrayBuffer())));return;}
  // Our own link server, on a stand-in internet with one paper in it.
  if(u.hostname==='notebooks.societyofmind.co'&&u.pathname==='/api/link'){const pdf=fs.readFileSync(new URL('../../capture/moon.pdf',import.meta.url));G.links??=[];
   const TEST_FETCH=async(x,o={})=>{const w=new URL(x);if(w.hostname==='oauth2.googleapis.com')return Response.json({aud:CLIENT_ID,expires_in:'3000'});if(w.hostname==='www.googleapis.com'){const id=/^Bearer t-(.+)-\d+$/.exec(o.headers.authorization)?.[1];return id?Response.json({user:{permissionId:id+G.n}}):new Response('',{status:401});}if(w.hostname==='cloudflare-dns.com')return Response.json({Answer:[{type:1,data:'93.184.216.34'}]});G.links.push(x);return w.pathname==='/moon.pdf'?new Response(pdf,{headers:{'content-type':'application/pdf','content-length':String(pdf.length)}}):new Response('<!doctype html><p>A page');};
   void onRequest({request:new Request(u.href,{method:q.method,headers:Object.fromEntries(Object.entries(q.headers).filter(([k])=>!k.startsWith(':')&&!/^(host|connection|content-length)$/.test(k))),body}),env:{TEST_FETCH}}).then(async x=>r.writeHead(x.status,Object.fromEntries(x.headers)).end(Buffer.from(await x.arrayBuffer())));return;}
  if(u.hostname==='notebooks.societyofmind.co'){const p=http.request({host:inner.hostname,port:inner.port,path:q.url,method:q.method,headers:q.headers},x=>{r.writeHead(x.statusCode,x.headers);x.pipe(r);});p.on('error',()=>r.destroy());p.end(body);return;}
  if(G.noGoogle){r.destroy();return;}
  if(u.hostname==='accounts.google.com'){
   if(u.pathname==='/gsi/client'){r.writeHead(200,{'content-type':'text/javascript'}).end(GSI);return;}
   if(u.pathname==='/stand-in'){const a=Object.fromEntries(u.searchParams);G.asked.push(a);const who=G.people[G.person],v=G.deny?{error:'popup_closed'}:{access_token:'t-'+who.permissionId+'-'+(++G.n),scope:a.scope,state:a.state,token_type:'Bearer',expires_in:G.life};
    r.writeHead(200,{'content-type':'text/html'}).end(`<!doctype html><title>Stand-in</title><p>Stand-in sign-in<script>setTimeout(()=>{opener.postMessage(${JSON.stringify(v)},${JSON.stringify(a.origin)});close();},150)</script>`);return;}
  }
  if(u.pathname==='/favicon.ico'){r.writeHead(204).end();return;}
  if(u.hostname==='huggingface.co'&&G.models)return G.models(u,q,r);
  if(u.hostname==='lh3.googleusercontent.com'){(G.photos??=[]).push({path:u.pathname,referrer:q.headers.referer,pass:q.headers.authorization});const pic=G.photo;r.writeHead(pic?200:404,{'access-control-allow-origin':'*','content-type':'image/png'}).end(pic||undefined);return;}
  if(u.hostname!=='www.googleapis.com'){G.odd.push(q.method+' '+u.href);r.writeHead(404,cors).end();return;}
  if(q.method==='OPTIONS'){r.writeHead(204,cors).end();return;}
  const id=/^Bearer t-(.+)-\d+$/.exec(q.headers.authorization||'')?.[1],who=Object.values(G.people).find(x=>x.permissionId===id);if(G.revoked?.has(q.headers.authorization?.slice(7)))return js(r,{},401);if(!who){G.odd.push('no pass '+u.pathname);return js(r,{},401);}
  if(G.broken>0){G.broken--;return js(r,{error:{code:503}},503);}
  G.calls.push({id,m:q.method,p:u.pathname,...(u.searchParams.get('alt')==='media'?{media:true}:{})});const mine=[...G.files.values()].filter(f=>f.owner===id&&!f.trashed),pub=f=>({id:f.id,name:f.name,size:f.body?String(f.body.length):undefined,sha256Checksum:f.body?f.sha??=createHash('sha256').update(f.body).digest('hex'):undefined,mimeType:f.mimeType,ownedByMe:true,shared:false,trashed:f.trashed===true,parents:[f.parent],appProperties:f.app}),add=f=>{f.id='f'+(++G.n)+'x'.repeat(12);f.owner=id;G.files.set(f.id,f);return f;};
  if(u.pathname==='/drive/v3/about')return js(r,{user:who});
  // What changed since a mark, file by file, as Google tells it: whoever did it, and removed for good or in the bin.
  if(u.pathname.startsWith('/drive/v3/changes')&&q.method==='GET'){
   G.news??={};const all=[...G.files.values()].filter(f=>f.owner===id),now=new Map(all.map(f=>[f.id,JSON.stringify([f.name,f.parent,f.trashed,f.app,f.body?.length])])),n=G.news[id]??={log:[],was:now};
   for(const x of new Set([...n.was.keys(),...now.keys()]))if(n.was.get(x)!==now.get(x))n.log.push({fileId:x,removed:!now.has(x),...(now.has(x)?{file:{trashed:G.files.get(x).trashed===true}}:{})});n.was=now;
   if(u.pathname.endsWith('/startPageToken'))return js(r,{startPageToken:String(n.log.length+1)});return js(r,{changes:n.log.slice(Number(u.searchParams.get('pageToken'))-1),newStartPageToken:String(n.log.length+1)});}
  if(u.pathname==='/drive/v3/files'&&q.method==='GET'){const w=u.searchParams.get('q')||'';const tag=[...w.matchAll(/appProperties has \{ key='([^']+)' and value='([^']+)' \}/g)].map(m=>f=>f.app?.[m[1]]===m[2]),named=/name contains '([^']+)'/.exec(w)?.[1];if(tag.length&&!named)return js(r,{files:mine.filter(tag[0]).map(pub)});if(named)return js(r,{files:mine.filter(f=>f.name?.startsWith(named)||w.includes(' or ')&&tag.some(t=>t(f))).map(pub)});const p=/'([^']+)' in parents/.exec(w)?.[1];if(!p||p==='root'){G.odd.push('wide listing '+w);return js(r,{files:[]});}return js(r,{files:mine.filter(f=>f.parent===p).map(pub)});}
  if(u.pathname==='/drive/v3/files'&&q.method==='POST'){const v=JSON.parse(body);return js(r,pub(add({name:v.name,mimeType:v.mimeType,app:v.appProperties,parent:v.parents[0]})));}
  if(u.pathname==='/upload/drive/v3/files'&&q.method==='POST'){
   if(u.searchParams.get('uploadType')==='resumable'){const v=JSON.parse(body),f={name:v.name,parent:v.parents[0],mimeType:v.mimeType,app:v.appProperties,size:Number(q.headers['x-upload-content-length'])};const k='u'+(++G.n);G.up??={};G.up[k]={f,got:Buffer.alloc(0)};r.writeHead(200,{...cors,location:'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id='+k}).end();return;}
   const b=q.headers['content-type'].split('boundary=')[1],t=body.toString('latin1'),v=JSON.parse(/\r\n\r\n(\{.*?\})\r\n--/s.exec(t)[1]),m='Content-Type: application/octet-stream\r\n\r\n',a=t.indexOf(m)+m.length,z=t.lastIndexOf('\r\n--'+b+'--');return js(r,pub(add({name:v.name,parent:v.parents[0],mimeType:v.mimeType,app:v.appProperties,body:body.subarray(a,z)})));}
  if(u.pathname==='/upload/drive/v3/files'&&q.method==='PUT'){const x=G.up[u.searchParams.get('upload_id')];x.got=Buffer.concat([x.got,body]);if(x.got.length<x.f.size){r.writeHead(308,{...cors,range:'bytes=0-'+(x.got.length-1)}).end();return;}x.f.body=x.got;return js(r,pub(add(x.f)));}
  const f=G.files.get(u.pathname.split('/').at(-1));if(f&&f.owner===id){if(q.method==='DELETE'){G.files.delete(f.id);(G.gone??=new Map()).set(f.id,0);r.writeHead(204,cors).end();return;}if(q.method==='PATCH'){const v=JSON.parse(body);if(v.trashed)f.trashed=true;if(v.name)f.name=v.name;if(v.appProperties)f.app={...f.app,...v.appProperties};if(u.searchParams.get('addParents'))f.parent=u.searchParams.get('addParents');return js(r,{id:f.id});}if(u.searchParams.get('alt')==='media'){r.writeHead(200,{...cors,'content-type':'application/octet-stream','content-length':f.body.length}).end(f.body);return;}return js(r,pub(f));}
  // Another window or device may just have replaced a file: to ask once more for it is ordinary, again and again is not.
  const gone=u.pathname.split('/').at(-1);if(G.gone?.has(gone)&&G.gone.get(gone)<1){G.gone.set(gone,1);return js(r,{error:{code:404}},404);}
  G.odd.push(id+' asked for '+q.method+' '+u.pathname);js(r,{},404);
 }
 await new Promise(ok=>s.listen(Number(process.env.TLS_PORT||8443),ok));return ()=>{s.closeAllConnections();s.close();site.close();};
}
