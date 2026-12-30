"""Actual Notebooks app entry point: folders, a notebook with ink and an older notebook's task list in it, anchored search.
Local IndexedDB and real Chromium; no production cloud account.

Task lists are no longer made in the app, so the one here is stored the way earlier versions stored it. It must still
open, take a new task, be found, be moved and be exported, with the writing beside it untouched."""
import os, functools, threading, http.server
import fitz
from pathlib import Path
from playwright.sync_api import sync_playwright
from ui_flow import returning, open_library, page_ready, save_pdf
root=Path(__file__).resolve().parent.parent/'web'
class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
url='http://127.0.0.1:%s/'%server.server_address[1]
SNAPSHOT="""async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js');const l=await new Library().open(),i=await InkStore.open();try{const id=await l.cacheState('resume:library'),d=await l.get(id);if(!d)return null;return {id,title:d.title,sections:d.sections,pages:d.pages.map(p=>p.id),folderId:d.folderId||null,ink:await Promise.all(d.pages.map(p=>i.operationIds(id,p.id)))};}finally{l.db.close();i.close?.();}}"""
TASKS="""async id=>{const {Library}=await import('/src/library.js'),l=await new Library().open(),a={binding:null,lockTokens:[]};try{const d=await l.get(id),made=await l.createSection(id,{title:'Robotics checklist',type:'task-tracker',afterPageId:d.pages.at(-1).id,replacePlaceholder:false},a),s=made.sections.find(s=>s.type==='task-tracker');await l.putSectionRecord(id,s.id,'blockLayout','position',{pageId:d.pages[0].id,y:0},a);return s.id;}finally{l.db.close();}}"""
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox'])
    for mobile in [False,True]:
        ctx=returning(browser.new_context(viewport={'width':393,'height':852} if mobile else {'width':1280,'height':920},is_mobile=mobile,has_touch=mobile,device_scale_factor=2 if mobile else 1,color_scheme='dark' if mobile else 'light',accept_downloads=True))
        page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_default_timeout(15000)
        page.goto(url);page.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)")
        snapshot=lambda:page.evaluate(SNAPSHOT)
        def until(check,what):
            for _ in range(80):
                now=snapshot()
                if now and check(now):return now
                page.wait_for_timeout(100)
            raise AssertionError((what,now,errors))
        folder=lambda name:page.locator('#folderColumn .folder-row',has_text=name)
        listed=lambda:sorted(t.strip() for t in page.locator('#documents .document strong').all_inner_texts())
        def tracker():return next(s for s in snapshot()['sections'] if s['type']=='task-tracker')
        # One press makes a folder, and its name is typed where it stands.
        open_library(page);page.locator('.folder-new').click();name=page.locator('#folderHead input');name.fill('Research folder');name.press('Enter');folder('Research folder').wait_for()
        # One press makes a notebook in the open folder and asks nothing.
        page.locator('#newNotebook').click();page_ready(page);assert not page.locator('#dialog').is_visible()
        page.locator('#docName').fill('Geometry diary');page.locator('#docName').press('Enter')
        before=until(lambda s:s['folderId'] and s['title']=='Geometry diary','the notebook is in the folder');assert not any(before['ink']),before
        r=page.locator('#inkCanvas').bounding_box();x=r['x']+r['width']*.2;y=r['y']+200;page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+30,y+20,steps=5);page.mouse.up()
        written=until(lambda s:s['ink'][0],'ink is stored')
        # The task list of an older notebook opens on its page and takes a task.
        section=page.evaluate(TASKS,before['id']);page.reload();page_ready(page)
        page.get_by_label('Task title',exact=True).fill('Calibrate sensors');page.get_by_role('button',name='Add task',exact=True).click()
        page.locator('.som-tracker-row').get_by_text('Calibrate sensors',exact=True).wait_for()
        after=until(lambda s:any(x['id']==section and (x.get('records') or {}).get('tasks') for x in s['sections']),'the task is stored')
        assert after['id']==before['id'] and after['pages'][:len(before['pages'])]==before['pages'] and after['ink'][0]==written['ink'][0],after
        # It moves down the page; the task and the writing stay what they were.
        place=lambda s:next(x for x in s['sections'] if x['id']==section)['records']['blockLayout']['position']
        start=place(after);page.locator('.block-grip').first.focus();page.keyboard.press('ArrowDown')
        moved=until(lambda s:place(s)!=start,'the list moved');assert place(moved)['y']>start['y'] or place(moved)['pageId']!=start['pageId'],moved
        assert moved['ink']==after['ink'] and moved['pages']==after['pages'] and tracker()['records']['tasks']==next(s for s in after['sections'] if s['id']==section)['records']['tasks']
        # Search looks inside, and a result opens the place it was found.
        open_library(page);page.locator('#search').fill('Calibrate');hit=page.locator('#insideResults .content-search-result').first
        try:hit.wait_for()
        except Exception:
            print('SEARCH DEBUG',page.locator('#insideResults').inner_text(),snapshot(),errors,flush=True);raise
        hit.click();page.locator('.som-tracker-row').get_by_text('Calibrate sensors',exact=True).wait_for();assert snapshot()['id']==before['id']
        open_library(page);page.locator('#search').fill('')
        page.reload();page_ready(page);page.locator('.som-tracker-row').get_by_text('Calibrate sensors',exact=True).wait_for();assert snapshot()['ink']==after['ink']
        exported=fitz.open(save_pdf(page));text=[q.get_text() for q in exported];assert any('Calibrate sensors' in t for t in text),text;exported.close()
        # A second notebook goes into the same folder.
        open_library(page);folder('Research folder').click();page.locator('#newNotebook').click()
        until(lambda s:s['id']!=before['id'] and s['folderId']==before['folderId'],'the second notebook is in the folder');page_ready(page)
        page.locator('#docName').fill('Second');page.locator('#docName').press('Enter');until(lambda s:s['title']=='Second','named')
        open_library(page);folder('Research folder').click();page.locator('#documents .document',has_text='Second').wait_for();assert listed()==['Geometry diary','Second'],listed()
        # Both are taken out of it, and then deleting the folder deletes nothing else.
        for title in ['Geometry diary','Second']:
            page.locator('#documents .document',has_text=title).click(button='right');page.get_by_role('menuitem',name='No folder').click();page.locator('#documents .document',has_text=title).wait_for(state='detached')
        assert listed()==[]
        page.locator('#folderHead button').last.click();page.get_by_role('menuitem',name='Delete folder').click();ask=page.locator('#dialog[open]');ask.get_by_text('There are no notebooks in it.').wait_for()
        assert folder('Research folder').count()==1,'not without a yes';ask.get_by_role('button',name='Delete',exact=True).click();folder('Research folder').wait_for(state='detached')
        folder('All notes').click();page.locator('#documents .document',has_text='Second').wait_for();assert listed()==['Geometry diary','Second'],listed()
        assert not errors,errors
        print('PASS actual '+('touch mobile' if mobile else 'desktop')+' folder creation/one-press notebook/older task list opens, takes a task and moves/ink preservation/anchored search/reload/export/moved out/folder delete',flush=True)
        ctx.close()
    browser.close()
