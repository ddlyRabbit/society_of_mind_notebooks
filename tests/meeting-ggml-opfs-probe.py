"""Actual isolated selected GGML product-engine, ordinary nonisolated Chromium,
read-only OPFS File mount; no real user audio and no external model request.
Supply exact public research derivative and Silero paths. Never production gate.
"""
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright
import os,hashlib,json,tempfile,re
root=Path(__file__).resolve().parents[1]
assets={'/fixture-model':(Path(os.environ['SOM_SELECTED_GGML']),574040862,'fee6d43e3197c50f5561dd01fac580cf4636f22da77139cdfdc3abffa27d89d3'),'/fixture-vad':(Path(os.environ['SOM_SELECTED_VAD']),885098,'2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987')}
for path,size,digest in assets.values():
 h=hashlib.sha256()
 with path.open('rb') as f:
  for b in iter(lambda:f.read(8*1024*1024),b''):h.update(b)
 assert path.stat().st_size==size and h.hexdigest()==digest
served=[]
class Server(SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(root),**kw)
 def log_message(self,*_):pass
 def do_GET(self):
  if self.path not in assets:return super().do_GET()
  path,size,_=assets[self.path];start=0;end=size-1;range_header=self.headers.get('Range')
  if range_header:
   m=re.fullmatch(r'bytes=(\d+)-(\d*)',range_header);assert m;start=int(m[1]);end=min(end,int(m[2])) if m[2] else end
  served.append({'path':self.path,'start':start,'end':end});self.send_response(206 if range_header else 200);self.send_header('Content-Type','application/octet-stream');self.send_header('Content-Length',str(end-start+1));self.send_header('Accept-Ranges','bytes')
  if range_header:self.send_header('Content-Range',f'bytes {start}-{end}/{size}')
  self.end_headers()
  try:
   with path.open('rb') as f:
    f.seek(start);remaining=end-start+1
    while remaining:
     b=f.read(min(1024*1024,remaining));self.wfile.write(b);remaining-=len(b)
  except (BrokenPipeError,ConnectionResetError):pass
srv=ThreadingHTTPServer(('127.0.0.1',0),Server);Thread(target=srv.serve_forever,daemon=True).start();origin=f'http://127.0.0.1:{srv.server_port}'
try:
 with tempfile.TemporaryDirectory(prefix='som-ggml-opfs-',dir=str(root.parent)) as profile,sync_playwright() as p:
  ctx=p.chromium.launch_persistent_context(profile,executable_path=os.getenv('CHROMIUM') or '/tmp/chromium',args=['--no-sandbox','--disable-gpu'],ignore_default_args=['--disable-dev-shm-usage']);page=ctx.pages[0];external=[];ctx.on('request',lambda r:external.append(r.url) if r.url.startswith(('http://','https://')) and not r.url.startswith(origin) else None);page.on('console',lambda m:print(m.type,m.text[:250],flush=True));page.goto(origin+'/tests/meeting-ggml-opfs-probe.html');page.wait_for_function('typeof runFixture==="function"');print('CONTEXT',page.evaluate('async()=>({isolated:crossOriginIsolated,quota:await navigator.storage.estimate()})'),flush=True)
  # Increase QA quota on this disposable origin only; real product gets its actual quota.
  cdp=ctx.new_cdp_session(page);cdp.send('Storage.overrideQuotaForOrigin',{'origin':origin,'quotaSize':10*1024**3});page.set_default_timeout(1800000)
  result=page.evaluate('()=>runFixture({kind:"install",cancelAt:64*1024*1024})');print('CANCEL',result,flush=True);assert result['cancelled'] and result['observed']>=64*1024*1024
  result=page.evaluate('()=>runFixture({kind:"install"})');print('INSTALLED',json.dumps(result),served,flush=True);assert result['installed'] and result['verified'] and result['vadVerified'] and result['runtimeVerified'];assert any(r['path']=='/fixture-model' and r['start']>0 for r in served)
  page.reload();page.wait_for_function('typeof runFixture==="function"');ready=page.evaluate('()=>runFixture({kind:"status"})');assert ready['verified'] and not external;print('PASS real exact product native engine, OPFS resume and fresh verification',ready,flush=True);ctx.close()
finally:srv.shutdown()
