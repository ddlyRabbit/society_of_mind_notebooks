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
 page=returning(browser.new_context(viewport={'width':1280,'height':900})).new_page();errs=[];page.on('pageerror',lambda e:errs.append(str(e)));page.goto(base)
 data=page.evaluate("""async()=>{const {PDFDocument}=await import('./vendor/pdf-lib.mjs');const d=await PDFDocument.create();d.addPage().drawText('First chapter');d.addPage().drawText('Jacobian is the derivative of kinematics');return Array.from(await d.save())}""")
 page.locator('#pdfInput').set_input_files({'name':'kinematics.pdf','mimeType':'application/pdf','buffer':bytes(data)});page_ready(page)
 # The library's search looks inside documents and opens the page it found.
 open_library(page);page.get_by_label('Search notebooks and inside notes').fill('Jacobian')
 hit=page.locator('#insideResults').get_by_text('Jacobian is the derivative of kinematics',exact=False).first;hit.wait_for();hit.click()
 page.wait_for_function("document.querySelector('#pageLabel').textContent==='2 / 2'")
 # Find does the same inside the open document.
 tab(page,'page');page.locator('#findText').click();page.get_by_label('Find in this notebook').fill('chapter')
 page.wait_for_function("document.querySelector('#findBar output').textContent==='1 of 1'")
 page.wait_for_function("(()=>{const m=document.querySelector('.find-layer .current')?.getBoundingClientRect(),a=document.querySelector('#pageArea').getBoundingClientRect();return m&&m.width>0&&m.top>=a.top&&m.bottom<=a.bottom})()")
 assert not errs,errs
 print('PASS: actual searchable PDF text, result snippets and jump to page, from the library and inside the document')
 browser.close()
