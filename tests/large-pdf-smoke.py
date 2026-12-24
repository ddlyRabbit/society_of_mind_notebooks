"""Synthetic 150 MiB PDF fixture; exercises actual browser import+reader only."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
import functools,http.server,threading,os,time
def generate(path):
 # A valid page and a large unreferenced stream exercises storage/transfer without
 # falsely attributing a complex graphics rendering benchmark.
 size=150*1024*1024
 with open(path,'wb') as f:
  f.write(b'%PDF-1.7\n');offsets=[0]
  for n,body in enumerate([b'<< /Type /Catalog /Pages 2 0 R >>',b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>',b'<< /Length 0 >>\nstream\n\nendstream'],1):
   offsets.append(f.tell());f.write(str(n).encode()+b' 0 obj\n'+body+b'\nendobj\n')
  offsets.append(f.tell());f.write(f'5 0 obj\n<< /Length {size} >>\nstream\n'.encode())
  f.seek(size-1,1);f.write(b'\0\nendstream\nendobj\n')
  xref=f.tell();f.write(b'xref\n0 6\n0000000000 65535 f \n')
  for o in offsets[1:]:f.write(f'{o:010d} 00000 n \n'.encode())
  f.write(f'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode())
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
with TemporaryDirectory() as tmp, sync_playwright() as p:
 path=Path(tmp)/'large.pdf';generate(path)
 binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
 browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1024,'height':900})
 page.on('console',lambda msg:print('CONSOLE',msg.type,msg.text,flush=True));page.on('pageerror',lambda e:print('PAGEERROR',e,flush=True))
 page.goto(f'http://127.0.0.1:{server.server_address[1]}/')
 page.get_by_role('button',name='Import PDF',exact=True).wait_for(timeout=20000)
 start=time.monotonic();page.locator('#pdfInput').set_input_files(str(path));page.wait_for_timeout(5000);print('TOAST',page.locator('#toast').text_content(),flush=True);page.get_by_text('PDF · original unchanged').wait_for(timeout=30000);page.locator('#inkCanvas').wait_for();page.wait_for_timeout(500)
 assert page.get_by_text('1 / 1',exact=True).is_visible()
 print(f'PASS: {path.stat().st_size/1024/1024:.1f} MiB synthetic PDF imported and displayed in {time.monotonic()-start:.2f} s on desktop Chromium; no claim for physical mobile memory / graphics complexity.')
 browser.close()
