"""Actual app template UI with a synthetic combined capability module. No models or accounts downloaded."""
import os,functools,threading,http.server
from pathlib import Path
from playwright.sync_api import sync_playwright
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(Path(__file__).resolve().parent.parent/'web')));threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
fixture="""window.packCalls={status:0,install:0};window.packReady=false;window.packAvailable=true;window.packRelease=null;const ids=['multilingual-thewhisper-turbo','qwen3.5-2b'];const state=()=>({available:window.packAvailable,ready:window.packReady,requiredModelIds:['thewhisper-turbo','qwen3.5-2b'],modelIds:ids,verifiedModelIds:window.packReady?ids:[],requiredBytes:1600000000,downloadRequired:window.packAvailable&&!window.packReady,reason:window.packAvailable?'Both models required':'Verified Qwen runtime unavailable'});export async function getMeetingAIStatus(){window.packCalls.status++;return state();}export async function installMeetingAI({signal,onProgress}){window.packCalls.install++;onProgress({loaded:800000000,total:1600000000,stage:'Speech complete'});await new Promise((resolve,reject)=>{window.packRelease=()=>{window.packRelease=null;window.packReady=true;resolve();};signal.addEventListener('abort',()=>{window.packRelease=null;reject(new DOMException('cancelled','AbortError'));},{once:true});});return state();}export async function summarizeMeetingAI(){throw Error("Inference not exercised by this UI-only fixture");}"""
snapshot="""async()=>{const {Library}=await import('/src/library.js'),l=await new Library().open(),docs=await l.list();return docs.map(d=>({id:d.id,pages:d.pages.map(p=>p.id),sections:d.sections.map(s=>({id:s.id,type:s.type,title:s.title,placeholder:s.placeholder}))}));}"""
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox'])
  for mobile in [False,True]:
   context=browser.new_context(viewport={'width':393,'height':852} if mobile else {'width':1280,'height':920},is_mobile=mobile,has_touch=mobile,color_scheme='dark' if mobile else 'light');context.route('**/*',lambda r:r.fulfill(content_type='text/javascript',body=fixture) if r.request.url==base+'src/meeting-ai-pack.js' else r.continue_() if r.request.url.startswith(base) else r.abort());page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.add_init_script("localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}))");page.goto(base);page.wait_for_function("Boolean(document.querySelector('#newTemplateNotebook')?.onclick)")
   def ready():page.locator('#pageFrame[data-page-ready=true]').wait_for()
   def button(name):return page.get_by_role('button',name=name,exact=True)
   def library():
    if not page.locator('#folderFilter').is_visible():page.locator('#libraryToggle').click()
   def meeting():button('Meeting').click();button('Download Meeting AI').wait_for()
   library();page.locator('#folderFilter').select_option(value='@unfiled');page.locator('#newNotebook').click();ready();before=page.evaluate(snapshot);first=before[0];assert first['sections'][0]['placeholder']
   page.locator('#addSection').click();meeting();assert button('Use template').is_disabled();assert page.evaluate('packCalls.install')==0;button('Download Meeting AI').click();page.wait_for_function('Boolean(window.packRelease)');assert page.locator('progress').is_visible();button('Cancel').click();page.wait_for_function('window.packRelease===null');assert page.evaluate(snapshot)==before
   page.locator('#addSection').click();meeting();button('Download Meeting AI').click();page.wait_for_function('Boolean(window.packRelease)');page.evaluate('release=window.packRelease;window.dispatchEvent(new Event("som-account-change"));');page.wait_for_function('window.packRelease===null');assert page.evaluate(snapshot)==before;button('Close dialog').click()
   page.locator('#addSection').click();meeting();button('Download Meeting AI').click();page.wait_for_function('Boolean(window.packRelease)');page.evaluate('packRelease()');page.get_by_role('button',name='Start recording').wait_for();after=page.evaluate(snapshot);assert len(after)==1 and after[0]['pages']==first['pages'] and after[0]['sections'][0]['type']=='meeting'
   # Existing meeting remains intact when the capability disappears; can still
   # add ordinary section, and cannot add another recording template.
   page.evaluate('packAvailable=false;packReady=false');page.locator('#addSection').click();meeting();page.wait_for_function("[...document.querySelectorAll('#dialogBody button')].find(b=>b.textContent==='Download Meeting AI'&&b.disabled)");assert button('Use template').is_disabled();button('Task Tracker').click();button('Use template').click();page.get_by_label('Task title',exact=True).wait_for();final=page.evaluate(snapshot);assert len(final[0]['pages'])==2 and final[0]['sections'][0]['type']=='meeting' and final[0]['sections'][1]['type']=='task-tracker';assert not errors,errors
   print('PASS actual '+('touch mobile' if mobile else 'desktop')+' explicit pack prerequisite, cancellation/account switch no mutation, verified completion retains blank page ID, existing meeting and tracker unaffected',flush=True);context.close()
  browser.close()
finally:server.shutdown()
