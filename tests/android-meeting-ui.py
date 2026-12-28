"""Synthetic notebook, local IndexedDB. No credentials, uploads or microphone."""
from pathlib import Path
import os, threading, http.server, functools
from playwright.sync_api import sync_playwright
from ui_flow import returning, page_ready, tab
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*_): pass
base=Path(__file__).resolve().parents[1]
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(base)))
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/'
seed="""async()=>{
 const {Library}=await import('./src/library.js'),l=await new Library().open(),a={binding:null,lockTokens:[]};
 const {suggestions}=await import('./src/meeting-details.js');
 const d=await l.createNotebook('Field notes','ruled'),doc=await l.createSection(d.id,{title:'Meeting · Sunday',type:'meeting',afterPageId:d.pages[0].id,replacePlaceholder:false},a);
 const sec=doc.sections.find(s=>s.type==='meeting'),id='session1',put=(k,key,v)=>l.putSectionRecord(d.id,sec.id,k,key,v,a);
 await put('blockLayout','position',{pageId:d.pages[0].id,y:0});
 await put('meetingSessions',id,{recordingId:id,state:'stopped',startedAt:1700000000000,elapsedMs:61000,processing:{state:'complete'}});
 const lines=['My name is Mira. We tried two surfaces.','What about gravel?','We will test that on Friday.'].map((text,index)=>({recordingId:id,index,startMs:1000+index*6000,endMs:6500+index*6000,text,speakerLabel:index===1?'Speaker 2':'Speaker 1'}));
 for(const item of lines)await put('meetingText','part'+item.index,item);
 const summary={recordingId:id,schema:3,generatedAt:Date.now(),keyPoints:[{text:'Ramp stability tests.'},{text:'The robot held a steady gait.'}],actions:[{text:'Test on gravel.'}],questions:[{text:'How does the gait change on wet ground?'}]};
 await put('meetingSummary',id,{...summary,suggestions:suggestions(summary,lines)});
 l.db.close();
}"""
read="""async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{return (await l.list())[0].sections.find(s=>s.type==='meeting').records}finally{l.db.close()}}"""
def shot(page,where):
    if os.getenv('SHOTS'):page.screenshot(path=str(Path(os.environ['SHOTS'])/f"{where}.png"))
def exercise(browser,w,h,android=True):
    context=returning(browser.new_context(viewport={'width':w,'height':h},is_mobile=android,has_touch=android,color_scheme='dark',service_workers='block',**({'user_agent':'Mozilla/5.0 (Linux; Android 16) Mobile'} if android else {})))
    page=context.new_page();page.set_default_timeout(8000)
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(url+'web/');page.wait_for_function("!!document.querySelector('#newNotebook').onclick")
    page.evaluate(seed);page.reload();page.locator('#documents .document',has_text='Field notes').first.wait_for(state='attached')
    if android:
        assert page.locator('#library').evaluate("e=>getComputedStyle(e).backgroundColor")=='rgb(28, 30, 38)'
    page_ready(page);g=page.locator('.block-grip').first;g.wait_for();page.wait_for_timeout(450)
    title=page.get_by_label('Title',exact=True).first
    assert title.input_value()=='Ramp stability tests',title.input_value()
    assert page.get_by_label('Participants',exact=True).first.input_value()=='Mira'
    if android:assert page.locator('.bar').evaluate("e=>getComputedStyle(e).backgroundColor")=='rgb(28, 30, 38)'
    print('Header',w,flush=True);shot(page,'header'+str(w))
    page.locator('#pageArea').evaluate('e=>e.scrollTop=0');page.wait_for_timeout(200)
    def drag(cancel=False):
        r=g.bounding_box();x,y=r['x']+12,r['y']+16
        assert 0<y<h,(y,r)
        page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+9,y+90,steps=8);page.wait_for_timeout(100)
        now=g.bounding_box();assert abs(now['y']-r['y']-90)<2 and abs(now['x']-r['x']-9)<2,(now,r)
        assert page.locator('.continuous-preview').count()>=1
        assert page.evaluate(read)['blockLayout']['position']['y']==0
        if cancel:page.keyboard.press('Escape')
        page.mouse.up();page.wait_for_timeout(350)
    drag(True);assert page.evaluate(read)['blockLayout']['position']['y']==0
    drag();assert page.evaluate(read)['blockLayout']['position']['y']>0
    page.locator('#undo').click();page.wait_for_timeout(330);assert page.evaluate(read)['blockLayout']['position']['y']==0
    print('Drag',w,flush=True)
    point=page.locator('.meeting-list li').first
    point.click();page.keyboard.press('End');page.keyboard.type(' Edited')
    page.locator('.meeting-list').nth(1).locator('li').last.click();page.keyboard.press('End');page.keyboard.press('Enter');page.keyboard.type('Compare slopes');page.keyboard.press('Tab');page.wait_for_timeout(700)
    saved=page.evaluate(read)['meetingSummary']['session1'];assert saved['keyPoints'][0]['text']=='Ramp stability tests. Edited' and [p['text'] for p in saved['actions']]==['Test on gravel.','Compare slopes'],saved
    print('Summary',w,flush=True)
    page.locator('.meeting-detail summary span',has_text='Transcript').click()
    page.get_by_role('button',name='Speakers',exact=True).click()
    page.locator('.ask-dialog input').fill('Mira')
    page.locator('.ask-dialog').get_by_text('Save',exact=True).click()
    page.wait_for_function("document.querySelector('.speaker-label').textContent==='Mira'")
    assert page.locator('.speaker-label').all_text_contents()==['Mira','Speaker 2','Mira']
    page.locator('.speaker-label').last.click()
    page.locator('.ask-dialog select').select_option(label='Speaker 2')
    page.locator('.ask-dialog').get_by_text('Apply',exact=True).click()
    page.wait_for_timeout(400);shot(page,'transcript'+str(w))
    assert page.locator('.speaker-label').all_text_contents()==['Mira','Speaker 2','Speaker 2'],page.locator('.speaker-label').all_text_contents()
    print('Speakers',w,flush=True)
    tab(page,'page');page.locator('#paperStyle').click()
    page.get_by_text('Applies to all existing and future pages.').wait_for()
    assert page.locator('.paper-option').all_text_contents()==['Plain','Ruled','Squared','Dotted','Isometric'] and page.get_by_text('Custom paper').count()==0
    page.locator('.paper-option').nth(2).click()
    page.wait_for_timeout(400)
    page.locator('#lineSpacing').focus()
    page.keyboard.press('ArrowRight')
    page.wait_for_timeout(400)
    assert page.evaluate('''async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{
        const pages=(await l.list())[0].pages;
        return pages.length>1&&pages.every(p=>p.template===pages[0].template&&p.template!=='ruled'&&p.paper?.spacing>12.4)
    }finally{l.db.close()}}''')
    page.locator('#paperWarmth').click()
    page.get_by_role('button',name='Ivory',exact=True).click()
    page.get_by_role('button',name='Done',exact=True).click()
    page.reload();page_ready(page);point.wait_for();page.wait_for_timeout(280)
    assert page.locator('#pageArea').evaluate("e=>e.classList.contains('tinted')")
    assert page.locator('.meeting-list li').all_text_contents()==['Ramp stability tests. Edited','The robot held a steady gait.','Test on gravel.','Compare slopes','How does the gait change on wet ground?'],page.locator('.meeting-list li').all_text_contents()
    assert page.locator('.speaker-label').all_text_contents()==['Mira','Speaker 2','Speaker 2']
    assert not errors,errors
    print('PASS',w,'px, drag, cancel, undo, summary, speakers, warmth, restart',flush=True)
    context.close()
def dark_surfaces(browser,w,h):
    context=returning(browser.new_context(viewport={'width':w,'height':h},is_mobile=True,has_touch=True,color_scheme='dark',service_workers='block',user_agent='Mozilla/5.0 (Linux; Android 16) Mobile'))
    page=context.new_page();page.set_default_timeout(8000)
    page.goto(url+'web/');page.wait_for_function("!!document.querySelector('#newNotebook').onclick")
    page.locator('#accountsMenu').click()
    page.locator('.storage-panel').wait_for()
    dark="e=>getComputedStyle(e).backgroundColor==='rgb(28, 30, 38)'"
    assert page.locator('#library').evaluate(dark)
    shot(page,'account'+str(w))
    page.locator('#accountsMenu').click()
    page.evaluate("""async()=>{
      const {PDFDocument}=await import('./vendor/pdf-lib.mjs'),pdf=await PDFDocument.create();
      pdf.addPage().drawText('Contrast check');
      const data=new DataTransfer(),input=document.querySelector('#pdfInput');
      data.items.add(new File([await pdf.save()],'contrast.pdf',{type:'application/pdf'}));
      input.files=data.files;input.dispatchEvent(new Event('change'));
    }""")
    page_ready(page)
    assert page.locator('.bar').evaluate(dark)
    assert page.locator('.papers').is_hidden()
    shot(page,'pdf'+str(w))
    print('PASS dark Accounts and PDF toolbar',w,flush=True)
    context.close()
def hosted(browser):
    page=browser.new_page(viewport={'width':960,'height':800},service_workers='block')
    page.set_default_timeout(6500)
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.route('**/site/app/card-test.html',lambda route:route.fulfill(content_type='text/html',body='<link rel="stylesheet" href="src/meeting-section.css"><main></main>'))
    page.goto(url+'site/app/card-test.html')
    page.evaluate(seed)
    page.evaluate("""async records=>{
      const {mount}=await import('./src/meeting-section.js');
      globalThis.somWeb={plain:String};
      const ctx={embedded:true,signal:new AbortController().signal,allowRecording:false,records,section:{id:'s1',title:'Sunday'},doc:{id:'d1'},
       authorize:async()=>({docId:'d1',sectionId:'s1',binding:null}),canWrite:()=>true,
       putRecord:async(c,id,value)=>{records[c]??={};records[c][id]=structuredClone(value);return value}};
      window.saved=records;
      await mount(document.querySelector('main'),ctx);
    }""",page.evaluate(read))
    point=page.locator('.meeting-list li').first
    point.click();page.keyboard.press('Home');page.keyboard.press('Shift+End');page.keyboard.type('Updated in the browser');page.keyboard.press('Tab')
    page.wait_for_function("saved.meetingSummary.session1.keyPoints[0].text==='Updated in the browser'")
    page.locator('.meeting-detail summary span',has_text='Transcript').click()
    page.get_by_role('button',name='Speakers',exact=True).click()
    page.locator('.ask-dialog input').fill('Tara')
    page.locator('.ask-dialog').get_by_text('Save',exact=True).click()
    page.wait_for_function("document.querySelectorAll('.speaker-label')[2].textContent==='Tara'")
    assert not errors,errors
    page.close()
    print('PASS generated web meeting card',flush=True)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--no-sandbox'])
    for w,h in [(393,852),(1280,800)]:dark_surfaces(browser,w,h)
    hosted(browser)
    for args in [(393,852),(834,1112),(1280,800),(1360,900,False)]:
        exercise(browser,*args)
    browser.close()
server.shutdown()
