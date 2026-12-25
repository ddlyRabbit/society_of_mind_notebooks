"""Actual Notebooks home, templates, meeting/tracker/editor and imported PDF chrome.
Synthetic meeting capability fixture is UI-only; no model or account requests.
Optional SOM_PALETTE_BEFORE exact old commit compares unchanged geometry.
"""
import functools,http.server,threading,os,json,io,subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright
from reportlab.pdfgen import canvas
root=Path(__file__).resolve().parent.parent
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
pack="""export async function getMeetingAIStatus(){return {available:true,ready:true,requiredModelIds:['thewhisper-turbo','qwen3.5-2b'],modelIds:['web-thewhisper-turbo-q5_0','qwen3.5-2b'],verifiedModelIds:['web-thewhisper-turbo-q5_0','qwen3.5-2b'],downloadRequired:false};}export async function installMeetingAI(){throw Error('Unexpected download');}export async function summarizeMeetingAI(){throw Error('UI only');}"""
before=os.getenv('SOM_PALETTE_BEFORE')
old={p:subprocess.check_output(['git','show',before+':web/'+p],cwd=root).decode() for p in ['style.css','src/tracker-section.css']} if before else {}
def rgb(h):return "rgb("+", ".join(str(int(h[i:i+2],16)) for i in (1,3,5))+")"
palette={
 'light':{'bg':'#F1E7DE','panel':'#FFF2E4','ink':'#1C1E2A','ink2':'#45474F','muted':'#58585F','border':'#DFCBB9','accent':'#4D418D','accent2':'#3E3475','btn':'#4E418E','on-color':'#FFF2E4','code':'#EAD0B8','code-ink':'#6A4A3C'},
 'dark':{'bg':'#131419','panel':'#1C1E26','ink':'#E4D9CF','ink2':'#C6BEB8','muted':'#A8A4A2','border':'#34353F','accent':'#B29FC8','accent2':'#C6B7D8','btn':'#514491','on-color':'#F4E7D8','code':'#262833','code-ink':'#DACBBD'}}
try:
 with sync_playwright() as p:
  b=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox'])
  for dark in (False,True):
   for mobile in (False,True):
    theme='dark' if dark else 'light';expected=palette[theme];snapshots={}
    for version in (['before','after'] if before else ['after']):
     ctx=b.new_context(viewport={'width':393,'height':852} if mobile else {'width':1280,'height':920},is_mobile=mobile,has_touch=mobile,color_scheme=theme);external=[]
     def route(r):
      if not r.request.url.startswith(base):external.append(r.request.url);return r.abort()
      path=r.request.url.split(base,1)[1].split('?')[0]
      if path=='src/meeting-ai-pack.js':return r.fulfill(content_type='text/javascript',body=pack)
      if version=='before' and path in old:return r.fulfill(content_type='text/css',body=old[path])
      return r.continue_()
     ctx.route('**/*',route);page=ctx.new_page();page.add_init_script("localStorage.setItem('som-notebooks-tour-v1',JSON.stringify({status:'done',step:0}))");page.goto(base);page.wait_for_function("Boolean(document.querySelector('#newTemplateNotebook')?.onclick)")
     def style(sel):
      box=page.locator(sel).first;box.wait_for(state='visible')
      return box.evaluate("""e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return {color:s.color,bg:s.backgroundColor,rect:[r.x,r.y,r.width,r.height].map(x=>Math.round(x*100)/100)}}""")
     def assert_color(x,text=None,bg=None):
      if version!='after':return
      if text:assert x['color']==rgb(expected[text]),(theme,mobile,text,x)
      if bg:assert x['bg']==rgb(expected[bg]),(theme,mobile,bg,x)
     values={};tokens=page.evaluate("(keys)=>Object.fromEntries(keys.map(k=>[k,getComputedStyle(document.documentElement).getPropertyValue('--'+k).trim().toUpperCase()]))",list(expected))
     if version=='after':assert tokens==expected,(theme,tokens,expected)
     values['top']=style('.top');assert_color(values['top'],'ink','panel')
     values['brand']=style('.brand');assert_color(values['brand'],'ink')
     values['new']=style('#newNotebook');assert_color(values['new'],'on-color','btn')
     page.locator('#folderFilter').select_option(value='@unfiled');page.locator('#newNotebook').click();page.locator('#pageFrame[data-page-ready=true]').wait_for()
     values['editor']=style('.dochead');assert_color(values['editor'],'ink','panel')
     values['paper']=style('#pageFrame');assert values['paper']['bg']=='rgb(255, 255, 255)',values['paper']
     values['paperPixel']=page.locator('#paperCanvas').evaluate("e=>Array.from(e.getContext('2d').getImageData(Math.floor(e.width/2),Math.floor(e.height/2),1,1).data)")
     if page.locator('#docSub').is_visible():
      values['muted']=style('#docSub');assert_color(values['muted'],'muted')
     page.locator('#addSection').click();values['dialog']=style('dialog[open]');assert_color(values['dialog'],'ink','panel')
     page.get_by_role('button',name='Task Tracker',exact=True).click();page.get_by_role('button',name='Use template',exact=True).click();page.locator('.som-tracker').wait_for()
     values['tracker']=style('.som-tracker');assert_color(values['tracker'],'ink','panel')
     values['trackerButton']=style('.som-tracker button.primary');assert_color(values['trackerButton'],'on-color','btn')
     page.locator('#addSection').click();page.get_by_role('button',name='Meeting',exact=True).click();page.get_by_role('button',name='Use template',exact=True).click();page.locator('.meeting-workspace').wait_for()
     values['meeting']=style('.meeting-workspace');assert_color(values['meeting'],'ink','panel')
     if not page.locator('#folderFilter').is_visible():page.locator('#libraryToggle').click()
     f=io.BytesIO();pdf=canvas.Canvas(f);pdf.drawString(70,720,'Synthetic public palette fixture');pdf.save()
     page.locator('#pdfInput').set_input_files({'name':'Palette fixture.pdf','mimeType':'application/pdf','buffer':f.getvalue()});page.get_by_text('PDF · original unchanged').wait_for();page.locator('#pageFrame[data-page-ready=true]').wait_for()
     values['pdfReader']=style('.dochead');assert_color(values['pdfReader'],'ink','panel')
     values['pdfPaper']=style('#pageFrame');assert values['pdfPaper']['bg']=='rgb(255, 255, 255)'
     assert not external,external;snapshots[version]=values;ctx.close()
    if before:
     a=snapshots['before'];z=snapshots['after'];assert a.keys()==z.keys()
     assert a['paperPixel']==z['paperPixel'],(theme,mobile,a['paperPixel'],z['paperPixel'])
     for name in set(a)-{'paperPixel'}:
      assert all(abs(x-y)<=1 for x,y in zip(a[name]['rect'],z[name]['rect'])),(theme,mobile,name,a[name],z[name])
    print('PASS actual',theme,'touch mobile' if mobile else 'desktop','exact shell tokens, home/editor/meeting/tracker/PDF chrome, original paper pixel and geometry',flush=True)
  b.close()
finally:server.shutdown()
