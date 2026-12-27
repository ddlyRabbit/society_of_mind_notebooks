"""Actual UI import/destination regression. Only native auth, transfer and provider REST are synthetic."""
import functools
import http.server
import json
import os
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright
from ui_flow import returning, open_library, open_account

class QuietServer(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(QuietServer,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
fixture=r"""
(() => {
 window.authAccount='A';window.secrets={};window.remoteRows=[];window.providerCalls=[];
 window.downloadHeld=false;window.releaseImport=null;window.holdDisconnect=false;
 window.disconnectHeld=false;window.releaseDisconnect=null;window.clickTrace=[];window.offerBrowsePdf=false;
 document.addEventListener('click',e=>clickTrace.push({trusted:e.isTrusted,button:e.target.closest('button')?.textContent,aria:e.target.closest('button')?.getAttribute('aria-label')}),true);
 const originalFetch=window.fetch.bind(window),json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{'Content-Type':'application/json'}});
 async function pdfBytes(){const mod=await import('/vendor/pdf-lib.mjs'),pdf=await mod.PDFDocument.create();
  pdf.addPage([200,200]);const bytes=await pdf.save();window.expectedBase64=btoa(String.fromCharCode(...bytes));return bytes;}
 async function heldPdf(){downloadHeld=true;await new Promise(r=>window.releaseImport=r);return pdfBytes();}
 if(PROFILE!=='web')window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>PROFILE,Plugins:{WorkspaceNative:{
  getSecret:async({key})=>({value:secrets[key]||null}),setSecret:async({key,value})=>{secrets[key]=value},deleteSecret:async({key})=>{delete secrets[key]},
  googleAuthorize:async({scopes})=>({accessToken:'credential-'+authAccount,grantedScopes:scopes}),
  googleDisconnect:async()=>{if(holdDisconnect){disconnectHeld=true;await new Promise(r=>window.releaseDisconnect=r)}},
  downloadPdf:async()=>{const bytes=await heldPdf();return {name:'account-A-note.pdf',base64:btoa(String.fromCharCode(...bytes))}},
  addListener:async()=>({remove:async()=>{}}),takeIncomingShare:async()=>({}),
  updateInfo:async()=>({status:'unconfigured',channel:'appstore'})
 }}};
 window.fetch=async (url,init={})=>{
  const u=new URL(typeof url==='string'?url:url.url||url,location.href);
  if(u.host==='127.0.0.1:'+location.port)return originalFetch(url,init);
  if(u.href==='https://example.com/account-note.pdf'){
   if(PROFILE==='android')throw Error('Android must use the native download bridge');
   if(init.credentials!=='omit'||init.redirect!=='error')throw Error('Unsafe URL request');
   return new Response(await heldPdf(),{headers:{'Content-Type':'application/pdf'}});
  }
  if(u.hostname!=='www.googleapis.com')throw Error('Blocked synthetic external request '+u.hostname);
  const account=String(init.headers?.Authorization||'').replace(/^Bearer credential-/,'');
  if(!['A','B'].includes(account))throw Error('Unexpected mock auth');
  const method=init.method||'GET';providerCalls.push({account,path:u.pathname,method,q:u.searchParams.get('q'),alt:u.searchParams.get('alt')});
  const folder='folder-'+account,rows=remoteRows.filter(x=>x.account===account);
  if(u.pathname==='/drive/v3/about')return json({user:{permissionId:account,displayName:'Account '+account}});
  if(u.pathname==='/drive/v3/files'&&method==='POST'){
   const meta=JSON.parse(init.body);if(meta.parents[0]!==folder)throw Error('Wrong folder owner');
   return json({id:folder+'-'+meta.appProperties.somKey,name:meta.name});
  }
  if(u.pathname==='/drive/v3/files'&&method==='GET'){
   const q=u.searchParams.get('q')||'';
   if(q.includes('somFolder'))return json({files:[]});
   if(q.includes("'root' in parents"))return json({files:[{id:folder,name:'Private '+account,ownedByMe:true,shared:false}]});
   const files=rows.map(({body,...r})=>r);if(offerBrowsePdf&&!q.includes('wk1-'))files.push({id:'source-pdf',name:'Selected.pdf',mimeType:'application/pdf',size:'123',ownedByMe:true,shared:false});
   return json({files});
  }
  if(u.pathname==='/drive/v3/files/source-pdf'){
   if(u.searchParams.get('alt')==='media')return new Response(await heldPdf());
   return json({id:'source-pdf',size:'123',mimeType:'application/pdf',trashed:false,parents:[folder],ownedByMe:true,shared:false});
  }
  if(u.pathname==='/upload/drive/v3/files'&&method==='POST'){
   const boundary=init.headers['Content-Type'].split('boundary=')[1],bytes=new Uint8Array(await init.body.arrayBuffer()),s=Array.from(bytes,b=>String.fromCharCode(b)).join('');
   const info=JSON.parse(/\r\n\r\n(\{.*?\})\r\n--/s.exec(s)[1]);if(!info.parents[0].startsWith(folder+'-'))throw Error('Wrong mock folder');
   const start=s.indexOf('Content-Type: application/octet-stream\r\n\r\n')+'Content-Type: application/octet-stream\r\n\r\n'.length,end=s.lastIndexOf('\r\n--'+boundary+'--');
   const body=bytes.subarray(start,end),r={account,id:String(remoteRows.length+1),name:info.name,parents:info.parents,appProperties:info.appProperties,size:String(body.length),ownedByMe:true,shared:false,body};
   remoteRows.push(r);return json({id:r.id,name:r.name,size:r.size,ownedByMe:true,shared:false});
  }
  const r=rows.find(x=>u.pathname.endsWith('/'+x.id));if(r){if(u.searchParams.get('alt')==='media')return new Response(r.body);return json({id:r.id,size:r.size,mimeType:'application/octet-stream',trashed:false,parents:[folder],ownedByMe:true,shared:false})}
  throw Error('Unexpected mock cloud request '+u.href);
 };
})();
"""
def result(page):
    return page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),{SyncEngine}=await import('/src/sync.js'),{InkStore}=await import('/src/ink.js');const cloud=await import('/src/cloud.js'),l=await new Library().open(),ink=await InkStore.open(),s=new SyncEngine(l,ink,{cloudAdapter:cloud});const docs=[];for(const d of await l.list()){const bytes=await l.bytes(d.id);docs.push({id:d.id,title:d.title,binding:await s.bindingFor(d.id),exactPdf:bytes&&btoa(String.fromCharCode(...bytes))===expectedBase64})}return{docs,exactPdfAccounts:remoteRows.filter(r=>btoa(String.fromCharCode(...r.body))===expectedBase64).map(r=>r.account),eventAccounts:remoteRows.filter(r=>btoa(String.fromCharCode(...r.body))!==expectedBase64).map(r=>r.account),clickTrace,calls:providerCalls};}""")
def assert_local(r):
    assert len(r['docs'])==1,r
    assert r['docs'][0]['binding'] is None and r['docs'][0]['exactPdf'],r
    assert not r['exactPdfAccounts'] and not r['eventAccounts'],r
    assert all(x['trusted'] for x in r['clickTrace']),r

def service_switch(page,reconnect=True):
    # Exercise actual exported connection service functions to test the second
    # independent guard even when the fixed UI now prevents the old race.
    page.evaluate("""async reconnect=>{const c=await import('/src/cloud.js');await c.disconnect('google');if(reconnect){authAccount='B';const b=await c.connect('google','selected',{allowCreate:false});if(b.accountId!=='B')throw Error('wrong identity')}}""",reconnect)

def run(browser,profile,scenario):
    mobile=profile!='web'
    page=returning(browser.new_page(viewport={'width':393,'height':852} if mobile else {'width':1280,'height':920},is_mobile=mobile,has_touch=mobile))
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.add_init_script(f'const PROFILE={json.dumps(profile)};'+fixture)
    page.goto(base)
    page.wait_for_function("Boolean(document.querySelector('#linkForm')?.onsubmit)")
    open_library(page)
    if mobile:
        identity=page.evaluate("""async()=>{const c=await import('/src/cloud.js');return (await c.connect('google','selected',{allowCreate:false})).accountId}""")
        assert identity=='A'
    if scenario=='browse-switch':
        # A file selected in A must not be requested with B's credentials.
        page.evaluate('offerBrowsePdf=true')
        files=page.evaluate("async()=> (await import('/src/cloud.js')).listFiles('google',null,{accountId:'A'})")
        assert any(f['id']=='source-pdf' for f in files)
        service_switch(page)
        error=page.evaluate("""async()=>{const c=await import('/src/cloud.js');try{await c.download('google','source-pdf',{accountId:'A'})}catch(e){return e.message}}""")
        assert 'mismatch' in error and not page.evaluate("providerCalls.some(c=>c.path.endsWith('/source-pdf'))")
        assert not result(page)['docs']
    else:
        if page.locator('#noteImport').is_visible():page.locator('#noteImport').click()
        page.locator('#linkAddress').fill('https://example.com/account-note.pdf')
        page.locator('#linkSave').click()
        page.wait_for_function('downloadHeld')
        assert not result(page)['docs']
        if scenario=='trusted-disconnect':
            # Sign out through Accounts while the download is paused.
            page.evaluate('holdDisconnect=true')
            open_account(page)
            page.get_by_role('button',name='Logout',exact=True).click()
            page.wait_for_function('disconnectHeld')
            assert not page.evaluate("async()=> (await import('/src/cloud.js')).listConnections()")
            page.evaluate('holdDisconnect=false;releaseDisconnect()')
            page.wait_for_function("!secrets['workspace.cloud.v1.google']")
        elif scenario=='changed-account':service_switch(page)
        elif scenario=='disconnected':service_switch(page,False)
        elif scenario=='provider-only':page.evaluate("authAccount='B'")
        page.evaluate('releaseImport()')
        page.wait_for_function("document.querySelector('#linkSave').textContent==='Import'")
        if scenario in ('changed-account','disconnected','trusted-disconnect'):
            assert 'Storage changed' in page.locator('#linkStatus').text_content()
            if scenario!='changed-account':service_switch(page)
            page.evaluate("window.dispatchEvent(new Event('online'))")
            r=result(page)
            assert not r['docs'] and not r['exactPdfAccounts'] and not r['eventAccounts'],r
        elif scenario=='local':
            assert_local(result(page))
        else:
            # The current Drive format contains the original plus a single .som file.
            page.wait_for_function("remoteRows.length>=2",timeout=10000)
            r=result(page)
            assert len(r['docs'])==1 and r['docs'][0]['binding']['accountId']=='A' and r['docs'][0]['exactPdf'],r
            assert r['exactPdfAccounts']==['A'] and r['eventAccounts']==['A'],r
        assert all(x['trusted'] for x in result(page)['clickTrace'])
    assert not errors,errors
    print(f'PASS {profile} {scenario}',flush=True)
    page.close()

try:
 with sync_playwright() as p:
    executable=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
    browser=p.chromium.launch(**({'executable_path':executable} if executable else {}),args=['--no-sandbox','--disable-background-networking'])
    for profile in ['android','ios']:
        for scenario in ['same-account','changed-account','disconnected','provider-only','browse-switch','trusted-disconnect']:
            run(browser,profile,scenario)
    run(browser,'web','local')
    browser.close()
finally:
 server.shutdown()
