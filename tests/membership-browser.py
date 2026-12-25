"""Synthetic store/identity test through the actual Notebooks entry point.
No external requests, authentic tokens, or native purchase sheet."""
import threading, http.server, functools, os
from pathlib import Path
from playwright.sync_api import sync_playwright
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
fixture="""(()=>{
const id='12fb5d79-f571-4720-865e-17bdaf2bfe58',lock='fa4dc27a-0615-4e76-b3dd-df4ecb8f8b15';
const state=()=>{const premium=localStorage.getItem('synthetic-membership')==='active';return {enabled:true,signedIn:true,accountToken:id,premium,entitlement:premium?'monthly':'none',trialEligible:!premium,purchaseAvailable:!premium,lease:null};};
try{localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}));}catch{}
window.Capacitor={isNativePlatform:()=>true,getPlatform:()=> 'ios',Plugins:{AccountNative:{getSession:async()=>({canonicalId:id,user:{id:1,login:'Fixture'}}),requestMembership:async({path,method,body})=>{
 if(path.endsWith('/status'))return state();
 if(path.endsWith('/begin'))return {accountToken:id,lockId:lock,product:'som.plus.monthly.intro',trialEligible:true};
 if(path.endsWith('/verify')){localStorage.setItem('synthetic-membership','active');return {...state(),verifiedReceipt:{finish:true}}};
 if(path.endsWith('/cancel'))return {ok:true};
 throw Error('Unexpected membership request '+path)
}}}};
window.somIOSMembershipBridge={store:'apple',products:async()=>({store:'apple',products:[{kind:'monthly',id:'som.plus.monthly.intro',price:'₹49',trial:true},{kind:'lifetime',id:'som.plus.lifetime',price:'₹1,499',trial:false}]}),
purchase:async()=>({receipts:[{store:'apple',kind:'monthly',reference:'123456789'}]}),restore:async()=>({receipts:[]}),finish:async()=>({ok:true}),manage:async()=>({ok:true})};
})();"""
with sync_playwright() as p:
    binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
    browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
    for mobile in (False,True):
        context=browser.new_context(viewport={'width':393 if mobile else 1350,'height':852 if mobile else 900},accept_downloads=True)
        context.add_init_script(fixture)
        context.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort())
        page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(base);page.locator('#membershipOpen').wait_for()
        page.locator('#membershipOpen').click()
        page.get_by_text('3 months free, then ₹49/month.',exact=False).wait_for()
        page.get_by_role('button',name='Start free trial',exact=True).click()
        page.get_by_text('Monthly membership active',exact=False).wait_for(timeout=15000)
        page.locator('#dialogClose').click()
        page.locator('#newNotebook').click();page.get_by_label('Name').fill('Synthetic workspace');page.get_by_role('button',name='Create',exact=True).click()
        page.locator('#pageFrame[data-page-ready=true]').wait_for(timeout=15000)
        page.locator('#insertText').click();page.get_by_label('Note text').fill('Preserved private work');page.get_by_role('button',name='Insert',exact=True).click()
        page.wait_for_timeout(700)
        page.evaluate("localStorage.setItem('synthetic-membership','expired')")
        page.reload()
        page.locator('#pageFrame[data-page-ready=true]').wait_for(timeout=15000)
        assert page.locator('#insertText').is_disabled()
        assert page.locator('#penKind').is_disabled()
        page.locator('#exportPDF').click();page.get_by_role('button',name='Prepare PDF',exact=True).click();page.get_by_role('button',name='Save PDF',exact=True).wait_for(timeout=60000)
        with page.expect_download() as dl:page.get_by_role('button',name='Save PDF',exact=True).click()
        assert open(dl.value.path(),'rb').read(5)==b'%PDF-'
        assert not errors,errors
        context.close()
        print('PASS Notebooks synthetic membership native offer, paid editor, expiry read-only and PDF export:',mobile)
    browser.close()
