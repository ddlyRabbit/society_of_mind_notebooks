"""Real Chromium: a long typed note is there to its last line, on the screen and in the exported PDF.

A notebook takes as many more pages as the note needs. A PDF cannot grow, so the note moves up as far as it must, and
where even the whole page is too small that is said. CHROMIUM names the browser, SHOTS a folder for pictures.
"""
import functools, http.server, os, re, tempfile, threading
from pathlib import Path
import fitz
from playwright.sync_api import sync_playwright
from ui_flow import returning,new_notebook,open_library,page_ready,tab
root=Path(__file__).resolve().parent.parent
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
shots=os.getenv('SHOTS');failed=[]
# Every word painted inside its canvas, whichever canvas that is.
SPY="""(()=>{globalThis.painted=new Set();for(const C of [globalThis.CanvasRenderingContext2D,globalThis.OffscreenCanvasRenderingContext2D]){if(!C)continue;const draw=C.prototype.fillText;C.prototype.fillText=function(t,x,y,...r){if(this.getTransform().transformPoint({x,y}).y<this.canvas.height)painted.add(String(t));return draw.call(this,t,x,y,...r);};}})()"""
STORED="""async()=>{const {Library}=await import('./src/library.js'),l=await new Library().open();try{const n=document.querySelector('#docName'),t=(n.value??n.textContent).trim(),d=(await l.list()).find(x=>x.title===t);return {title:d.title,pages:d.pages.map(p=>p.id),objects:d.objects};}finally{l.db.close();}}"""
note=lambda n:[f'Line {i:04d}' for i in range(1,n+1)]
def check(name,ok,why=''):
    print(('PASS ' if ok else 'FAIL ')+name+('' if ok else ': '+str(why)));ok or failed.append(name)
def missing(want,texts):
    seen=set(re.findall(r'Line \d{4}',' '.join(texts)));gone=[l for l in want if l not in seen];return f'{len(gone)} of {len(want)} lines missing, first {gone[0]}, last {gone[-1]}' if gone else ''
def bands(pdf):
    """How many lines of dark print the pages show. The paper's own rules are pale."""
    total=0
    for p in fitz.open(pdf):
        pix=p.get_pixmap(matrix=fitz.Matrix(2,2),colorspace=fitz.csGRAY,annots=True);inside=False
        for y in range(pix.height):
            dark=min(pix.samples[y*pix.stride:(y+1)*pix.stride])<110;total+=dark and not inside;inside=dark
    return total
with sync_playwright() as p:
    browser=p.chromium.launch(**({'executable_path':os.environ['CHROMIUM']} if os.getenv('CHROMIUM') else {}),args=['--no-sandbox'])
    errors=[];phone=False
    def start(**device):
        global page,box
        context=returning(browser.new_context(**device,accept_downloads=True,service_workers='block'));context.add_init_script(SPY)
        page=context.new_page();page.set_default_timeout(20000);page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(f'http://127.0.0.1:{server.server_address[1]}/');box=page.locator('.text-box .text-lines')
    start(viewport={'width':1280,'height':920})
    def shot(name):
        if shots:page.screenshot(path=os.path.join(shots,name+'.png'))
    def write(lines,at):
        page.evaluate("document.querySelector('#pageArea').scrollTop=0");page.wait_for_timeout(300);page_ready(page);tab(page,'insert')
        if not phone:page.locator('#insertText').click()
        # Low on the page: bring that spot into view first.
        page.evaluate("at=>{const a=document.querySelector('#pageArea'),r=document.querySelector('#inkCanvas').getBoundingClientRect(),b=a.getBoundingClientRect();a.scrollTop+=r.top+at*r.height-(b.top+b.height*.6);}",at);page.wait_for_timeout(500)
        r=page.locator('#inkCanvas').bounding_box();x,y=r['x']+120,r['y']+at*r['height'];page.touchscreen.tap(x,y) if phone else page.mouse.click(x,y);box.wait_for()
        page.evaluate("t=>{const d=new DataTransfer();d.setData('text/plain',t);document.querySelector('.text-box .text-lines').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:d}));}",'\n'.join(lines))
        page.wait_for_timeout(300);page.keyboard.press('Escape');box.wait_for(state='detached',timeout=60000);page.wait_for_timeout(700)
    def reopen(title):
        page.reload();page_ready(page);open_library(page);page.locator('#documents .document',has_text=title).first.click();page.wait_for_function("t=>document.querySelector('#docName')?.value===t",arg=title);page_ready(page);page.wait_for_timeout(600)
    def notebook(title):
        # The name goes to the new notebook only once it is the open one.
        was=page.evaluate("document.querySelector('#docName')?.value||''");open_library(page);page.locator('#newNotebook').click();page.wait_for_function("was=>!was||document.querySelector('#docName')?.value!==was",arg=was);page.wait_for_timeout(500);page_ready(page)
        page.locator('#docName').fill(title);page.locator('#docName').press('Enter');page.locator('#documents .document',has_text=title).first.wait_for(state='attached')
    def screen():
        # Opened afresh, so that every word is painted again.
        reopen(page.evaluate("document.querySelector('#docName').value"));last=-1
        while True:
            page.wait_for_timeout(350);at=page.evaluate("(()=>{const a=document.querySelector('#pageArea'),was=a.scrollTop;a.scrollTop+=a.clientHeight*.5;return was;})()")
            if at==last:break
            last=at
        return page.evaluate('[...painted]')
    def pdf(editable=False):
        # On a phone, pressing the open tab again folds the tools away.
        page.locator('#exportPDF').is_visible() or tab(page,'page')
        page.locator('#exportPDF').click();dialog=page.locator('#dialog');save=page.get_by_role('button',name='Save PDF',exact=True);save.wait_for()
        if editable:page.evaluate("""()=>{for(const s of document.querySelectorAll('#dialog select'))for(const o of s.options)if(o.value==='editable'){s.value=o.value;s.dispatchEvent(new Event('change',{bubbles:true}));return;}const r=document.querySelector('#dialog input[value=editable]');if(!r)throw Error('No editable choice');r.click();}""")
        page.evaluate('painted.clear()')
        with page.expect_download(timeout=180000) as d:save.click()
        out=os.path.join(tempfile.mkdtemp(),'note.pdf');d.value.save_as(out);page.wait_for_timeout(400);return out
    # extra: a notebook's name is printed above its first page.
    def everywhere(name,lines,extra=0):
        why=missing(lines,screen());check(name+': on the screen',not why,why)
        for kind in ('flattened','editable'):
            out=pdf(kind=='editable');n=bands(out);check(f'{name}: {kind} PDF',n==len(lines)+extra,f'{n} lines are visible, not {len(lines)+extra}')
            if shots:
                for i,pg in enumerate(fitz.open(out)):
                    if i<4:pg.get_pixmap(matrix=fitz.Matrix(1.3,1.3),annots=True).save(os.path.join(shots,f"{name.replace(' ','-')}-{kind}-{i+1}.png"))
    words=lambda d:[l for o in sorted((o for o in d['objects'] if o['kind']=='text'),key=lambda o:(d['pages'].index(o['pageId']) if o['pageId'] in d['pages'] else 0,o['y'])) for l in o['text'].split('\n')]
    def a_notebook():
        # A notebook: more than two pages of words.
        new_notebook(page,'Long note');lines=note(200);before=page.evaluate(STORED);write(lines,.3);shot('notebook');now=page.evaluate(STORED)
        check('notebook: every line is kept, in order',words(now)==lines,(len(words(now)),len(now['pages'])))
        page.evaluate("document.querySelector('#pageArea').scrollTop=0");page.wait_for_timeout(700);page_ready(page);tab(page,'insert');page.locator('#insertText').click();page.locator('#undo').click();page.wait_for_timeout(1200);gone=page.evaluate(STORED)
        check('notebook: one Undo takes the note and its new pages back',not gone['objects'] and len(gone['pages'])==len(before['pages']),(len(gone['objects']),len(gone['pages']),len(before['pages'])))
        page.locator('#redo').click();page.wait_for_timeout(1500);again=page.evaluate(STORED);check('notebook: Redo brings all of it',words(again)==lines,len(words(again)));everywhere('notebook of 200 lines',lines,extra=1)
    def more_than_one_holds():
        # More than one note can hold.
        notebook('Very long note');lines=[f'Line {i:04d} with some more words on it' for i in range(1,601)];write(lines,.1);now=page.evaluate(STORED);check('notebook: 21,000 characters are all kept',words(now)==lines,(len(words(now)),len(now['pages'])))
    def a_page_in_use():
        # The page after this one is in use: what is there makes way, and stands right below the end of the note.
        notebook('Page in use')
        page.evaluate("""async()=>{const {Library}=await import('./src/library.js'),{createTextObject}=await import('./src/objects.js'),l=await new Library().open();let d=(await l.list()).find(x=>x.title==='Page in use');if(d.pages.length<2)d=await l.addPage(d.id,'ruled',d.pages[0].id);await l.addObject(d.id,d.pages[1].id,{...createTextObject('Already here'),x:.1,y:.05,w:.5,h:.05});l.db.close();}""");reopen('Page in use')
        lines=note(80);write(lines,.4);now=page.evaluate(STORED);at=lambda t:[now['pages'].index(o['pageId'])+o['y'] for o in now['objects'] if t in o['text']];ends=[now['pages'].index(o['pageId'])+o['y']+o['h'] for o in now['objects'] if 'Line 0' in o['text']];check('a page in use is not written over',[w for w in words(now) if w!='Already here']==lines and len(at('Already here'))==1 and max(ends)-.01<=at('Already here')[0]<max(ends)+.06,(at('Already here'),ends))
    def a_pdf():
        # A PDF page has an end.
        blank=os.path.join(tempfile.mkdtemp(),'Blank.pdf');d=fitz.open();d.new_page(width=595,height=842);d.save(blank)
        page.locator('#pdfInput').set_input_files(blank);page.wait_for_function("document.querySelector('#docSub').textContent.includes('PDF')");page_ready(page);page.wait_for_timeout(800)
        lines=note(90);write(lines,.5);said=page.evaluate("document.querySelector('#toast').textContent");now=page.evaluate(STORED);shot('pdf-too-long')
        check('PDF: a note longer than the page is kept whole',words(now)==lines,len(words(now)));check('PDF: and it says that its end is not shown','longer than the page' in said,said)
        page.locator('#undo').click();page.wait_for_timeout(900);lines=note(20);write(lines,.85);shot('pdf');now=page.evaluate(STORED);check('PDF: every line is kept',words(now)==lines,words(now)[-1:]);everywhere('PDF, 20 lines low on the page',lines)
    def a_phone():
        # The layout of the Android app on a phone, whose lines are larger.
        global phone
        phone=True;start(viewport={'width':393,'height':852},is_mobile=True,has_touch=True,user_agent='Mozilla/5.0 (Linux; Android 16; CPH2653) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36')
        new_notebook(page,'On a phone');lines=note(200);write(lines,.2);shot('phone');now=page.evaluate(STORED);check('phone: every line is kept, in order',words(now)==lines,(len(words(now)),len(now['pages'])));everywhere('phone, 200 lines',lines,extra=1)
    for part in (a_notebook,more_than_one_holds,a_page_in_use,a_pdf,a_phone):
        try:part()
        except Exception as e:check(part.__name__.replace('_',' '),False,str(e)[:300])
    check('no page errors',not errors,errors);browser.close()
server.shutdown();raise SystemExit(1 if failed else 0)
