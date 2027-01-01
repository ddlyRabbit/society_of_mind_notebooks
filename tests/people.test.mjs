// The list of people who sync, their ten devices, the count of installs and the numbers on the website.
import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {createRequire} from 'node:module';
import {CLIENT_ID,PLACES,TERMS,PRIVACY,DEVICES} from '../site-src/community/settings.js';import {SCHEMA} from '../site-src/community/schema.js';
import {onRequest as people} from '../functions/api/people.js';import {onRequest as installs} from '../functions/api/installs.js';import {onRequest as places,forgetCounts,totals} from '../functions/api/places.js';
import {onRequest as community} from '../functions/api/community/[[path]].js';import {live,offer} from '../functions/_middleware.js';
import {createPeople,countInstall,want,deviceId} from '../web/src/people.js';import {TEXTS} from '../web/src/agreement.js';
const {siteServer}=createRequire(import.meta.url)('../desktop/src/places.cjs');
const U='https://notebooks.societyofmind.co',DRIVE='https://www.googleapis.com/auth/drive.file',agreed={terms:TERMS,privacy:PRIVACY},uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),device=(n,kind='Mac')=>({id:uuid(n),kind});
/** Cloudflare's database is SQLite; this is the part of its interface that the server uses. */
function database(){const d=new DatabaseSync(':memory:'),prepare=sql=>{let a=[];const s={bind:(...x)=>{a=x;return s;},first:async()=>d.prepare(sql).get(...a)??null,all:async()=>({results:d.prepare(sql).all(...a)}),run:async()=>d.prepare(sql).run(...a),now:()=>d.prepare(sql).run(...a)};return s;};
 return {prepare,batch:async l=>{d.exec('BEGIN');try{const r=l.map(s=>s.now());d.exec('COMMIT');return r;}catch(e){d.exec('ROLLBACK');throw e;}},d,n:t=>d.prepare('SELECT COUNT(*) AS n FROM '+t).get().n,rows:t=>d.prepare('SELECT * FROM '+t).all()};}
/** Google, as our server meets it: a pass is "who~project~scope". */
const WHO={asha:{permissionId:'1001',displayName:'Asha Rao',emailAddress:'Asha@Example.test'},bilal:{permissionId:'2002',displayName:'=Bilal "B"',emailAddress:'bilal@example.test'}};
const google=(o={})=>async(url,init)=>{if(o.down)throw Error('down');const pass=new URL(url).hostname==='oauth2.googleapis.com'?decodeURIComponent(init.body.slice('access_token='.length)):init.headers.authorization.slice(7),[who,project='ours',scope='drive']=pass.split('~');
 if(!WHO[who]&&!/^p\d+$/.test(who))return new Response('{}',{status:400});
 if(new URL(url).hostname==='oauth2.googleapis.com')return Response.json({aud:project==='ours'?CLIENT_ID:'999999-x.apps.googleusercontent.com',expires_in:'3000',scope:scope==='drive'?DRIVE:'openid email'});
 return Response.json({user:WHO[who]||{permissionId:who,displayName:who,emailAddress:who+'@example.test'}});};
function server(o={}){forgetCounts();const DB=database(),env={DB,TEST_FETCH:google(o)};return {DB,env,o,
 ask:async(data,type='application/json')=>{const r=await people({request:new Request(U+'/api/people',{method:'POST',headers:{'content-type':type},body:JSON.stringify(data)}),env});return {status:r.status,...await r.json()};},
 stop:(mark,method)=>people({request:new Request(U+'/api/people?stop='+mark,{method}),env}),
 totals:async()=>{forgetCounts();return (await places({request:new Request(U+'/api/places'),env})).json();}};}

test('a person is on the list once, with what Google says, whatever the app claims',async()=>{
 const s=server();let r=await s.ask({pass:'asha~ours',agreed,device:device(1),news:true,name:'Mallory',email:'m@evil.test'});assert.equal(r.ok,true);assert.equal(r.news,true);
 await s.ask({pass:'asha~ours',agreed,device:device(2)});await s.ask({pass:'bilal~ours',agreed,device:device(3)});
 const rows=s.DB.rows('people');assert.equal(rows.length,2);assert.equal(rows[0].name,'Asha Rao');assert.equal(rows[0].email,'asha@example.test');assert.equal(rows[0].news,1);assert.equal(rows[1].news,0);assert.equal(s.DB.n('devices'),3);
 const all=JSON.stringify(rows)+JSON.stringify(s.DB.rows('devices'));for(const no of ['1001','~ours','Mallory',uuid(1)])assert.ok(!all.includes(no),'not kept: '+no);
 assert.deepEqual(await s.totals(),{open:true,signups:2,places:PLACES,installs:0});
});
test('nobody is listed without a yes to a text that says so',async()=>{
 const s=server();for(const a of [undefined,{},{terms:TERMS},{terms:'2026-12-29',privacy:'2026-12-29'},{terms:'2099-01-01',privacy:'2099-01-01'},{terms:1,privacy:{}}]){const r=await s.ask({pass:'asha~ours',agreed:a,device:device(1)});assert.equal(r.known,false);}
 assert.equal(s.DB.n('people'),0);assert.equal(s.DB.n('devices'),0);
});
test('a pass from another app, without Drive, or made up, gets nothing',async()=>{
 const s=server();for(const pass of ['asha~other','asha~ours~email','nobody~ours','',null,'a b',{},'x'.repeat(5000)]){const r=await s.ask({pass,agreed,device:device(1)});assert.equal(r.status,401,String(pass).slice(0,20));assert.ok(!/asha/i.test(JSON.stringify(r)));}
 assert.equal((await s.ask({pass:'asha~ours'},'text/plain')).status,415);assert.equal((await people({request:new Request(U+'/api/people'),env:s.env})).status,405);s.o.down=true;assert.equal((await server({down:true}).ask({pass:'asha~ours',agreed})).status,502);
});
test('ten devices, then one has to make room',async()=>{
 const s=server();for(let i=1;i<=DEVICES;i++)assert.equal((await s.ask({pass:'asha~ours',agreed,device:device(i)})).ok,true);
 let r=await s.ask({pass:'asha~ours',device:device(11,'Browser')});assert.equal(r.ok,false);assert.equal(r.full,true);assert.equal(r.devices.length,10);assert.deepEqual(Object.keys(r.devices[0]).sort(),['id','kind','seen']);
 assert.equal((await s.ask({pass:'asha~ours',device:device(4)})).ok,true,'one of the ten goes on');
 const theirs=r.devices[0].id;assert.equal((await s.ask({pass:'bilal~ours',agreed,device:device(1),remove:theirs})).ok,true);assert.equal(s.DB.n('devices'),11,'nobody can remove a device of somebody else');
 r=await s.ask({pass:'asha~ours',device:device(11,'Browser'),remove:theirs});assert.equal(r.ok,true);assert.equal(s.DB.n('devices'),11);
 // Logging out gives the place back, and so does not being used for 90 days.
 await s.ask({pass:'asha~ours',device:device(11),gone:true});assert.equal((await s.ask({pass:'asha~ours',device:device(12)})).ok,true);assert.equal((await s.ask({pass:'asha~ours',device:device(13)})).full,true);
 s.DB.d.exec('UPDATE devices SET seen = seen - 91*86400000 WHERE id = (SELECT id FROM devices LIMIT 1)');assert.equal((await s.ask({pass:'asha~ours',device:device(13)})).ok,true);
 await Promise.all([20,21,22,23].map(n=>s.ask({pass:'bilal~ours',device:device(n)})));for(let n=24;n<40;n++)await s.ask({pass:'bilal~ours',device:device(n)});assert.equal(s.DB.d.prepare("SELECT MAX(n) AS n FROM (SELECT COUNT(*) AS n FROM devices GROUP BY person)").get().n,10);
});
test('leaving takes everything, and a device elsewhere can’t bring it back',async()=>{
 const s=server();await s.ask({pass:'asha~ours',agreed,device:device(1)});await s.ask({pass:'bilal~ours',agreed,device:device(2)});assert.equal((await s.ask({pass:'asha~ours',leave:true})).ok,true);assert.equal(s.DB.n('people'),1);assert.equal(s.DB.n('devices'),1);
 assert.equal((await s.ask({pass:'asha~ours',device:device(1)})).known,false);assert.equal(s.DB.n('people'),1);assert.equal((await s.totals()).signups,1);
});
test('product news: off at first, on and off in the app, and off from a mail without signing in',async()=>{
 const s=server();await s.ask({pass:'asha~ours',agreed,device:device(1)});assert.equal((await s.ask({pass:'asha~ours',news:true})).news,true);assert.equal((await s.ask({pass:'asha~ours',device:device(1)})).news,true,'a daily visit changes nothing');
 const mark=s.DB.rows('people')[0].stop;let r=await s.stop(mark,'GET');assert.equal(r.status,200);assert.match(await r.text(),/<button/);assert.equal(s.DB.rows('people')[0].news,1,'opening the link alone does nothing');
 await s.stop(mark,'POST');assert.equal(s.DB.rows('people')[0].news,0);assert.equal((await s.stop("x' OR 1=1",'POST')).status,400);assert.equal(s.DB.n('people'),1);
});
test('someone who hasn’t synced for three years goes by themselves',async()=>{
 const s=server();await s.ask({pass:'asha~ours',agreed,device:device(1)});s.DB.d.exec('UPDATE people SET seen = seen - 1100*86400000');await s.ask({pass:'bilal~ours',agreed,device:device(2)});assert.equal(s.DB.n('people'),1);assert.equal(s.DB.n('devices'),1);
});
test('the released apps still get an answer, and no longer move the number',async()=>{
 const s=server(),old=(method)=>places({request:new Request(U+'/api/places',{method,headers:{'content-type':'application/json'},...(method==='POST'?{body:'{}'}:{})}),env:s.env});
 s.DB.d.exec("CREATE TABLE places (day TEXT PRIMARY KEY, n INTEGER NOT NULL);INSERT INTO places VALUES ('2026-12-30',153)");
 assert.equal((await (await old('GET')).json()).open,true);assert.deepEqual(await (await old('POST')).json(),{open:true});assert.equal((await s.totals()).signups,0,'the 153 are not in it');assert.equal(s.DB.d.prepare('SELECT SUM(n) AS n FROM places').get().n,153);
});
test('full at 500 for new people, and nobody who is in is turned away',async()=>{
 const s=server();await s.ask({pass:'asha~ours',agreed,device:device(1)});const add=s.DB.d.prepare("INSERT INTO people (id,name,email,terms,privacy,agreed,joined,seen,stop) VALUES (?,'','','x','x',1,1,?,?)");for(let i=1;i<PLACES;i++)add.run('p'+i,Date.now(),'s'+i);
 assert.equal((await s.totals()).open,false);assert.equal((await s.ask({pass:'asha~ours',device:device(1)})).ok,true);assert.equal((await s.ask({pass:'bilal~ours',agreed,device:device(2)})).ok,true,'who syncs already can still join the list');assert.equal((await s.totals()).signups,PLACES+1);
});
test('an install counts once; one address, a data centre or another site can’t push it up',async()=>{
 const s=server(),kept=new Map(),before=globalThis.caches,one=(kind,{ip,asn,type='application/json'}={})=>{const r=new Request(U+'/api/installs',{method:'POST',headers:{'content-type':type,...(ip?{'cf-connecting-ip':ip}:{})},body:JSON.stringify({kind})});Object.defineProperty(r,'cf',{value:{asn}});return installs({request:r,env:s.env});};
 globalThis.caches={default:{match:async k=>kept.has(k)?new Response(kept.get(k)):undefined,put:async(k,r)=>{kept.set(k,await r.text());}}};
 try{await one('mac',{ip:'203.0.113.1'});await one('android',{ip:'203.0.113.2'});await one('ubuntu',{ip:'203.0.113.3',asn:8075});assert.equal((await one('toaster')).status,400);assert.equal((await one('mac',{type:'text/plain'})).status,415);assert.equal((await s.totals()).installs,2);
  for(let i=0;i<60;i++)await one('mac',{ip:'203.0.113.9'});assert.equal((await s.totals()).installs,22);assert.ok(![...kept.keys()].some(k=>k.includes('203.0')));assert.deepEqual(Object.keys(s.DB.rows('installs')[0]).sort(),['day','kind','n']);
 }finally{globalThis.caches=before;}
});
test('the pages show the numbers, or no line at all',()=>{
 const html='<!--open-->A<!--full B--><!--live--><p><span data-live="signups">0</span> of 500, <span data-live="left">500</span> left</p><!--/live--><!--live--><p>Installs: <span data-live="installs">0</span></p><!--/live-->';
 const out=live(offer(html,true),{signups:7,installs:12});assert.equal(out,'A<p><span data-live="signups">7</span> of 500, <span data-live="left">493</span> left</p><p>Installs: <span data-live="installs">12</span></p>');assert.equal(live(html,null),'<!--open-->A<!--full B-->');assert.match(live(html,{signups:503,installs:0}),/"left">0</);
});
test('without a database, or with a broken one, people get in and nothing is shown',async()=>{
 forgetCounts();assert.equal(await totals({}),null);forgetCounts();const r=await (await places({request:new Request(U+'/api/places'),env:{DB:{prepare(){return {first:async()=>{throw Error('down');}};}}}})).json();assert.deepEqual(r,{open:true});forgetCounts();
});
test('only the owner can open the list',async()=>{
 const s=server();s.DB.d.exec(SCHEMA.join(';'));await s.ask({pass:'asha~ours',agreed,device:device(1),news:true});await s.ask({pass:'bilal~ours',agreed,device:device(2)});
 const hash=async v=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)))].map(b=>b.toString(16).padStart(2,'0')).join(''),boss='a'.repeat(64),guest='b'.repeat(64);for(const [k,o] of [[boss,1],[guest,0]])s.DB.d.prepare('INSERT INTO sessions VALUES (?,?,?,?)').run(await hash(k),'g'+o,o,Date.now()+1e6);
 const get=(path,cookie)=>community({request:new Request(U+'/api/community/'+path,{headers:cookie?{cookie:'__Host-community='+cookie}:{}}),env:s.env});
 for(const c of [null,guest])for(const p of ['people','people?file']){const r=await get(p,c),t=await r.text();assert.equal(r.status,404);assert.ok(!t.includes('example.test'));}
 const r=await (await get('people',boss)).json();assert.equal(r.people.length,2);assert.ok(!JSON.stringify(r).includes('"stop"'));
 const file=await (await get('people?file',boss)).text();assert.match(file,/"Asha Rao","asha@example\.test","yes"/);assert.match(file,/"'=Bilal ""B""","bilal@example\.test","no"/,'no formula in a spreadsheet');assert.match(file,/\/api\/people\?stop=[0-9a-f]{48}"/);
});

// ---- The app's side
const memory=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),m};},versions={terms:TEXTS.terms.version,privacy:TEXTS.privacy.version};
function app({answers=()=>({ok:true,known:true,news:false}),choose=async()=>null,store=memory(),day='2027-01-02'}={}){const sent=[],clock={day},p=createPeople({store,choose,now:()=>new Date(clock.day+'T10:00:00Z'),withPass:fn=>fn('pass'),go:async(path,data)=>{sent.push([path,structuredClone(data)]);const body=await answers(data,sent.length);return {status:body?200:503,body};}});return {p,sent,store,clock};}
test('the apps and the site name the same versions',()=>{assert.deepEqual(versions,{terms:TERMS,privacy:PRIVACY});});
test('the app joins once, then says once a day that the device is in use',async()=>{
 const a=app({answers:d=>({ok:true,known:true,news:d.news===true})});await want('1',true,a.store);assert.equal(await a.p.visit('1',{agreed:versions}),'ok');assert.deepEqual(a.sent[0][1].agreed,versions);assert.equal(a.sent[0][1].news,true);assert.equal(a.sent[0][1].device.id,deviceId(a.store));assert.equal(await a.p.news('1'),true);
 await a.p.visit('1',{agreed:versions});assert.equal(a.sent.length,1);a.clock.day='2027-01-03';await a.p.visit('1',{agreed:versions});assert.equal(a.sent.length,2);assert.equal('agreed' in a.sent[1][1],false);assert.equal('news' in a.sent[1][1],false);assert.ok(!a.store.m.get('som-people').includes('"1"'),'no account number in the browser');
});
test('no answer changes nothing, and the next time it asks again',async()=>{
 let up=false;const a=app({answers:()=>up?{ok:true,known:true,news:true}:null});await want('1',true,a.store);assert.equal(await a.p.visit('1',{agreed:versions}),'later');up=true;assert.equal(await a.p.visit('1',{agreed:versions}),'ok');assert.deepEqual(a.sent[1][1].agreed,versions);assert.equal(a.sent[1][1].news,true);
});
test('taken back elsewhere: the app asks for the yes again instead of bringing the person back',async()=>{
 let gone=false;const a=app({answers:()=>gone?{ok:false,known:false}:{ok:true,known:true,news:false}});await a.p.visit('1',{agreed:versions});gone=true;assert.equal(await a.p.visit('1',{agreed:versions,fresh:true}),'ask');assert.equal('agreed' in a.sent[1][1],false);assert.equal(await a.p.news('1'),null);
});
test('the eleventh device: one tap takes another out, no tap leaves everything as it is',async()=>{
 const full={ok:false,known:true,full:true,news:false,devices:[{id:'d'.repeat(32),kind:'Mac',seen:1}]},a=app({answers:d=>d.remove?{ok:true,known:true,news:false}:full,choose:async l=>l[0].id});assert.equal(await a.p.visit('1',{agreed:versions}),'ok');assert.equal(a.sent[1][1].remove,'d'.repeat(32));
 const b=app({answers:()=>full});assert.equal(await b.p.visit('1',{agreed:versions}),'full');assert.equal(b.sent.length,1);
});
test('withdrawing needs our server’s answer, logging out doesn’t',async()=>{
 const a=app();await a.p.visit('1',{agreed:versions});await a.p.bye('1');assert.equal(a.sent[1][1].gone,true);await a.p.leave('1');assert.equal(a.sent[2][1].leave,true);assert.equal(await a.p.news('1'),null);const b=app({answers:()=>null});await assert.rejects(b.p.leave('1'),/online/);await b.p.bye('1');
});
test('an app counts itself once, and a browser never',async()=>{
 const store=memory(),sent=[];let up=false;const go=async(p,d)=>{sent.push([p,d]);return up?{status:200,body:{ok:true}}:{status:503,body:null};};await countInstall({store,kind:'mac',go});up=true;await countInstall({store,kind:'mac',go});await countInstall({store,kind:'mac',go});assert.deepEqual(sent,[['installs',{kind:'mac'}],['installs',{kind:'mac'}]]);await countInstall({store:memory(),kind:null,go});assert.equal(sent.length,2);
});
test('on a computer only these two addresses can be reached',async()=>{
 const seen=[],go=async(u,o)=>{seen.push([u,o.body]);return new Response('{"ok":true}');};assert.deepEqual(await siteServer({path:'people',data:{pass:'x'}},go),{status:200,body:{ok:true}});assert.deepEqual(seen,[[U+'/api/people','{"pass":"x"}']]);for(const bad of [{path:'../evil',data:{}},{path:'pass',data:{}},{path:'people'},{path:'people',data:{a:'x'.repeat(9000)}}])await assert.rejects(siteServer(bad,go));assert.equal(seen.length,1);
});
