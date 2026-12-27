"""Real desktop drags (XDND) into a running window. usage: real_drop.py <engine|cdp:port> [url]"""
import os,subprocess,sys,time
from pathlib import Path
from playwright.sync_api import sync_playwright
D=Path(__file__).parent;what=sys.argv[1];url=sys.argv[2] if len(sys.argv)>2 else None;SHOTS=Path(os.environ.get('SHOTS','/tmp/shots'));SHOTS.mkdir(parents=True,exist_ok=True)
def x(*a): return subprocess.run(['xdotool',*map(str,a)],check=True,capture_output=True,text=True).stdout
RET="localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done')"
DOCS="async()=>{const {Library}=await import('/src/library.js'),{reduceFolders}=await import('/src/folder-model.js');const l=await new Library().open(),f=new Map(reduceFolders(await l.folderEvents(null)).map(f=>[f.id,f.name]));return (await l.list()).map(d=>[d.title,d.type,d.pages.length,f.get(d.folderId)||'']).sort()}"
with sync_playwright() as p:
    if what.startswith('cdp:'):
        b=p.chromium.connect_over_cdp('http://127.0.0.1:'+what[4:]);page=b.contexts[0].pages[0];page.evaluate(RET);page.reload()
    else:
        o={}
        if what=='chromium': o=dict(args=['--no-sandbox','--window-position=0,0','--window-size=1300,900'],executable_path=os.environ.get('CHROMIUM'))
        b=getattr(p,what).launch(headless=False,**o);page=b.new_context(no_viewport=True).new_page() if what!='webkit' else b.new_page();page.add_init_script(RET);page.goto(url)
    page.set_default_timeout(20000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    try: x('search','--onlyvisible','--name','Notebooks','windowmove',0,0)
    except Exception as e: print('window not moved')
    page.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)");page.wait_for_timeout(1500);home=page.url
    page.evaluate("()=>{addEventListener('mousemove',e=>window.__m=[e.clientX,e.clientY],true);window.__e=[];for(const n of ['dragenter','dragover','dragleave','drop'])addEventListener(n,e=>__e.push([n,e.isTrusted,[...e.dataTransfer.types].join(),e.dataTransfer.dropEffect,e.defaultPrevented]))}")
    x('mousemove',640,500);time.sleep(.3);x('mousemove',645,505);time.sleep(.4);m=page.evaluate("window.__m");ox,oy=645-m[0],505-m[1];print('page is at',ox,oy)
    def at(sel):
        r=page.locator(sel).first.bounding_box();return ox+r['x']+min(r['width']/2,60),oy+r['y']+min(r['height']/2,300)
    def drag(files,to,name=None,let=True):
        s=subprocess.Popen(['/usr/bin/python3.12',str(D/'drag_source.py'),'1390','20',*[str(D/f) for f in files]],stdout=subprocess.PIPE,text=True);s.stdout.readline();time.sleep(.5)
        tx,ty=to;x('mousemove',1430,50);time.sleep(.1);x('mousedown',1);time.sleep(.1)
        for i in range(1,13): x('mousemove',int(1430+(tx-1430)*i/12),int(50+(ty-50)*i/12));time.sleep(.03)
        x('mousemove',int(tx)+2,int(ty)+1);time.sleep(.5)
        seen=page.evaluate("[document.querySelector('.drag-ghost')?.textContent||null,[...document.querySelectorAll('.drop')].map(e=>e.textContent).join()]")
        if name: subprocess.run(['import','-window','root',str(SHOTS/(name+'.png'))],check=False,capture_output=True) or None
        x('mouseup',1);time.sleep(.4);s.terminate();return seen
    def settle():
        page.wait_for_function("!document.querySelector('#dialog').open");page.wait_for_timeout(700);assert page.url==home,page.url;assert not page.evaluate("!!document.querySelector('.drag-ghost,.drop')"),'highlight left behind';return page.evaluate(DOCS),page.locator('#toast').text_content()
    def lib():
        if not page.locator('#library').evaluate("e=>{const r=e.getBoundingClientRect();return r.right>40&&r.left>=0}"): page.locator('#libraryToggle').click();page.wait_for_timeout(500)
    row=lambda n:f'#folderColumn .folder-row:has-text("{n}")'
    def folder(n):
        page.locator('.folder-new').click();page.wait_for_timeout(300);page.locator('#folderHead input').fill(n);page.locator('#folderHead input').press('Enter');page.locator(row(n)).wait_for();page.wait_for_timeout(300)
    lib();folder('Papers');folder('Vault');page.locator(row('All notes')).click()
    for to in (at(row('Papers')),at('#documents'),(ox+800,oy+500)):
        print(drag(['Alpha.pdf'],to));page.wait_for_timeout(1500);assert page.url==home,page.url
    assert settle()[0]==[]
    ev=page.evaluate("[...new Set(__e.map(String))]") if page.evaluate("!!window.__e") else [];print('events',ev[:6]);assert not errors,errors
    print('PASS real drags',what);b.close()
