'use strict';
// Trial only: axe-core on the opened app, as the report's own scan did. WEB names the web folder, AXE the script.
const {chromium}=require(process.env.PLAYWRIGHT),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const J=require('./journey.cjs'),web=path.resolve(process.env.WEB),T={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.wasm':'application/wasm'};
const server=http.createServer((q,r)=>{const f=path.join(web,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/\/$/,'/index.html'));if(!f.startsWith(web)||!fs.existsSync(f)||fs.statSync(f).isDirectory())return r.writeHead(404).end();r.writeHead(200,{'content-type':T[path.extname(f)]||'application/octet-stream'}).end(fs.readFileSync(f));});
function pretend(){const s=new Map();globalThis.somDesktop={native:true};globalThis.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'linux',Plugins:{WorkspaceNative:{getSecret:async({key})=>({value:s.get(key)??null}),setSecret:async({key,value})=>{s.set(key,value);return {ok:true};},deleteSecret:async({key})=>{s.delete(key);return {ok:true};}}}};}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--no-sandbox']}),url='http://127.0.0.1:'+server.address().port+'/',seen=new Map();
 const page=await (await browser.newContext({viewport:{width:1360,height:900},bypassCSP:true})).newPage();page.setDefaultTimeout(20000);await page.addInitScript(pretend);await page.addInitScript(()=>localStorage.setItem('som-notebooks-tour-v2','done'));
 await page.goto(url);await page.waitForSelector('#newNotebook',{state:'attached'});await J.firstStart(page);
 const scan=async where=>{await page.waitForTimeout(700);await page.evaluate(fs.readFileSync(process.env.AXE,'utf8'));const r=await page.evaluate(async()=>{const r=await axe.run(document,{resultTypes:['violations','incomplete']});return r.violations.map(v=>[v.id,v.impact,v.nodes.map(n=>n.target.join(' ')+' | '+n.html.slice(0,110))]);});for(const [id,impact,nodes] of r)for(const n of nodes)seen.set(id+' '+n,[where,impact]);console.log('==',where,r.map(v=>v[0]+'×'+v[2].length).join(', ')||'nothing');};
 await scan('first screen');await J.library(page);await scan('library');await J.notebook(page,'Plain');await scan('a notebook');await J.tab(page,'draw');await scan('drawing');await J.library(page);await scan('library with a notebook');
 for(const [k,[where,impact]] of seen)console.log('  ',impact,k,'['+where+']');
 console.log('drawer:',await page.evaluate(()=>{const e=document.querySelector('#drawerEdge');return e&&[...e.attributes].map(a=>a.name+'='+a.value).join(' ');}));
 const mine=[...seen.keys()].filter(k=>/drawerEdge|folderList|folderColumn|listbox/i.test(k));console.log(mine.length?'FAIL the drawer edge or the folder list: '+mine.length:'PASS nothing about the drawer edge or the folder list');
 await browser.close();server.close();process.exit(0);
})().catch(e=>{console.error('Error:',e.message);process.exit(1);});
