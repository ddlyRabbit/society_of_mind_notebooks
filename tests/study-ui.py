"""Actual Chromium smoke test for the study-reference workflow."""
import os, threading, http.server, functools
from pathlib import Path
from playwright.sync_api import sync_playwright
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
from ui_flow import returning,new_notebook,page_ready,open_library,tab,save_pdf,INK
with sync_playwright() as p:
    binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
    browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
    context=returning(browser.new_context(viewport={'width':393,'height':852},is_mobile=True,has_touch=True,device_scale_factor=2))
    page=context.new_page();errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(base)
    new_notebook(page,'Robotics notes')
    # Study sources and tags left the toolbar. Notebooks that hold them keep them:
    # they are shown, found by search, and can be removed.
    page.evaluate("document.querySelector('#studyOpen').click()")
    page.get_by_role('button',name='Add a source or excerpt').click()
    page.locator('#dialog').get_by_label('Type').select_option('video')
    page.get_by_label('Source title').fill('Systems and control')
    page.get_by_label('Source link').fill('https://www.youtube.com/watch?v=test')
    page.get_by_label('Video timestamp (optional)').fill('3:15')
    page.get_by_label('Excerpt or note').fill('Transfer functions in context')
    page.get_by_role('button',name='Save source').click()
    page.get_by_text('Systems and control',exact=True).wait_for()
    assert page.get_by_text('Video · Notebook page 1 · 3:15',exact=True).is_visible()
    assert page.get_by_text('Transfer functions in context',exact=True).is_visible()
    page.reload();page_ready(page);page.evaluate("document.querySelector('#studyOpen').click()")
    page.get_by_text('Systems and control',exact=True).wait_for()
    page.get_by_role('button',name='Close dialog').click()
    page.evaluate("document.querySelector('#docActions').click()")
    page.get_by_role('button',name='Organize · folder, tags and pin').click()
    page.get_by_label('Folder',exact=True).fill('Engineering')
    page.get_by_label('Tags',exact=True).fill('Robotics, Controls')
    page.get_by_label('Pin to top of library').check()
    page.get_by_role('button',name='Save',exact=True).click()
    open_library(page)
    found=page.locator('#documents .document')
    page.locator('#search').fill('transfer functions')
    page.wait_for_function("document.querySelectorAll('#documents .document').length===1");assert 'Robotics notes' in found.first.inner_text()
    page.locator('#search').fill('non-existent')
    page.wait_for_function("document.querySelectorAll('#documents .document').length===0")
    page.locator('#search').fill('Controls')
    found.first.wait_for();found.first.click();page_ready(page)
    page.evaluate("document.querySelector('#studyOpen').click()")
    page.get_by_role('button',name='Move to Trash',exact=True).click()
    again=page.get_by_role('button',name='Move to Trash',exact=True)
    if again.count() and again.last.is_visible():again.last.click()
    page.get_by_text('No sources saved yet.',exact=True).wait_for()
    assert not errors,errors
    print('PASS: mobile study-reference add + timestamp, persistence, tagging/pinning, excerpt search and removal; zero page errors')
    browser.close()
