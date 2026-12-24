import os, threading, http.server, functools
from pathlib import Path
from playwright.sync_api import sync_playwright
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
with sync_playwright() as p:
 binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
 browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox']);page=browser.new_page();errs=[];page.on('pageerror',lambda e:errs.append(str(e)));page.goto(base)
 data=page.evaluate("""async()=>{const {PDFDocument}=await import('./vendor/pdf-lib.mjs');const d=await PDFDocument.create();d.addPage().drawText('First chapter');d.addPage().drawText('Jacobian is the derivative of kinematics');return Array.from(await d.save())}""")
 page.locator('#pdfInput').set_input_files({'name':'kinematics.pdf','mimeType':'application/pdf','buffer':bytes(data)});page.locator('#findPdf').wait_for();page.locator('#findPdf').click();page.get_by_label('Search term').fill('Jacobian');page.get_by_role('button',name='Search',exact=True).click();page.get_by_role('button',name='Page 2 · Jacobian is the derivative of kinematics').click();page.get_by_text('2 / 2',exact=True).wait_for();assert not errs,errs
 print('PASS: actual searchable PDF text, result snippets and jump to page')
 browser.close()
