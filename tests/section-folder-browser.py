"""Actual Notebooks app entry point: flat folders, mixed pages, anchored search.
Local IndexedDB and real Chromium; no production cloud account."""
import os, functools, threading, http.server
import fitz
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent.parent/'web'
class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
url='http://127.0.0.1:%s/'%server.server_address[1]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox'])
    for mobile in [False,True]:
        ctx=browser.new_context(viewport={'width':393,'height':852} if mobile else {'width':1280,'height':920},is_mobile=mobile,has_touch=mobile,device_scale_factor=2 if mobile else 1,color_scheme='dark' if mobile else 'light')
        page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(url)
        page.wait_for_function("Boolean(document.querySelector('#foldersOpen')?.onclick)")
        def ready():page.locator('#pageFrame[data-page-ready=true]').wait_for()
        def library():
            if not page.locator('#folderFilter').is_visible():page.locator('#libraryToggle').click()
        def select_folder(label):page.locator('#folderFilter').select_option(label=label)
        def snapshot():
            return page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js');const l=await new Library().open(),i=await InkStore.open();const id=await l.cacheState('resume:library');const d=await l.get(id);return {id,sections:d.sections,pages:d.pages,folderId:d.folderId,ink:await Promise.all(d.pages.map(p=>i.operationIds(id,p.id)))}}""")
        page.locator('#foldersOpen').click();page.get_by_label('New folder name').fill('Research folder');page.get_by_role('button',name='Create folder',exact=True).click()
        page.get_by_role('heading',name='Folders',exact=True).wait_for();page.locator('#dialogBody').get_by_text('Research folder',exact=True).wait_for();page.get_by_role('button',name='Done',exact=True).click()
        select_folder('Research folder');page.locator('#newNotebook').click()
        ready();assert not page.locator('#dialog').is_visible()
        before=snapshot();assert len(before['pages'])==1 and before['sections'][0]['placeholder'] and before['folderId']
        first_page=before['pages'][0]['id']
        page.locator('#addSection').click();page.get_by_role('button',name='Task Tracker',exact=True).click();page.get_by_label('Section name').fill('Robotics checklist');page.get_by_role('button',name='Use template').click()
        ready();page.get_by_label('Task title',exact=True).wait_for()
        page.get_by_label('Task title',exact=True).fill('Calibrate sensors')
        page.get_by_role('button',name='Add task',exact=True).click()
        page.locator('.som-tracker-row').get_by_text('Calibrate sensors',exact=True).wait_for()
        after=snapshot();assert len(after['pages'])==1 and after['pages'][0]['id']==first_page
        assert after['sections'][0]['records']['tasks']
        page.locator('#addSection').click();page.get_by_role('button',name='Handwritten',exact=True).click();page.get_by_label('Section name').fill('Geometry diary');page.get_by_role('button',name='Use template').click()
        page.wait_for_function("document.querySelector('#pageLabel').textContent==='2 / 2' && document.querySelector('#pageFrame').dataset.pageReady==='true'")
        r=page.locator('#inkCanvas').bounding_box();x=r['x']+r['width']*.2;y=r['y']+r['height']*.3;page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+30,y+20,steps=5);page.mouse.up()
        
        for _ in range(40):
            if snapshot()['ink'][1]:break
            page.wait_for_timeout(50)
        else:raise AssertionError('Ink did not commit')
        before_reorder=snapshot();assert len(before_reorder['sections'])==2 and before_reorder['ink'][1]
        page.locator('#sectionOptions').click();page.get_by_role('button',name='Move earlier').click();page.wait_for_function("document.querySelector('#sectionPicker').options[0]?.textContent.includes('Geometry diary')&&!document.querySelector('#dialog').open");ready()
        reordered=snapshot();assert reordered['sections'][0]['title']=='Geometry diary' and reordered['ink'][0]==before_reorder['ink'][1]
        library();page.locator('#searchContent').click();page.get_by_label('Search term').fill('Robotics checklist');page.get_by_role('button',name='Search',exact=True).click()
        hit=page.locator('.content-search-result').filter(has_text='Robotics checklist').first
        try:hit.wait_for(timeout=10000)
        except Exception:
            print('SEARCH DEBUG',page.locator('#dialogBody').inner_text(),snapshot(),errors,flush=True)
            print('PAGE TEXT',page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),{pageText}=await import('/src/search-content.js'),l=await new Library().open(),d=await l.get(await l.cacheState('resume:library'));return d.pages.map(p=>pageText(d,p,[]))}"""),flush=True);raise
        hit.click();page.get_by_text('Calibrate sensors',exact=True).wait_for()
        assert (snapshot()['pages'][-1]['id'])==first_page
        page.reload();ready();page.get_by_text('Calibrate sensors',exact=True).wait_for()
        page.locator('#exportPDF').click();page.get_by_role('button',name='Prepare PDF',exact=True).click()
        page.get_by_role('button',name='Save PDF',exact=True).wait_for()
        with page.expect_download() as info:page.get_by_role('button',name='Save PDF',exact=True).click()
        exported=fitz.open(info.value.path());assert len(exported)==3 and 'Calibrate sensors' in exported[-1].get_text(),[p.get_text() for p in exported];exported.close()
        library();select_folder('Research folder');page.locator('#newNotebook').click()
        page.wait_for_function("document.querySelector('#pageLabel').textContent==='1 / 1'&&document.querySelector('#pageFrame').dataset.pageReady==='true'")
        for _ in range(40):
            second=snapshot()
            if second['id']!=after['id'] and second['folderId']==after['folderId']:break
            page.wait_for_timeout(50)
        else:raise AssertionError(second)
        library();select_folder('Research folder');page.locator('#folderMove').click()
        for checkbox in page.locator('#dialogBody input[type=checkbox]').all():checkbox.check()
        page.get_by_label('Move to folder').select_option(label='Unfiled');page.get_by_role('button',name='Move selected',exact=True).click()
        page.get_by_text('No documents yet.',exact=True).wait_for()
        page.locator('#foldersOpen').click();page.get_by_role('button',name='Remove folder',exact=True).click();page.get_by_role('button',name='Remove folder',exact=True).click();page.get_by_role('button',name='Done',exact=True).click()
        select_folder('Unfiled');assert page.locator('button.document').count()==2
        assert not errors,errors
        print('PASS actual '+('touch mobile' if mobile else 'desktop')+' folder creation/one-tap notebook/untouched replacement/task record/ink preservation/section reorder/anchored search/reload/bulk move/folder delete',flush=True)
        ctx.close()
    browser.close()
