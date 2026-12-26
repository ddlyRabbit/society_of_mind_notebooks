"""Actual public helper entrypoint/worker gate, no model weights or accounts."""
import functools,http.server,threading,os,json
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent.parent/'web'
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox'])
        for mobile in (False,True):
            c=browser.new_context(viewport={'width':393,'height':852} if mobile else {'width':1280,'height':920},is_mobile=mobile,has_touch=mobile)
            external=[]
            def route(r):
                if r.request.url.startswith(base):return r.continue_()
                external.append(r.request.url);r.abort()
            c.route('**/*',route);page=c.new_page()
            page.route(base+'harness',lambda r:r.fulfill(content_type='text/html',body='<!doctype html><title>Speaker helper disabled</title>'))
            page.goto(base+'harness')
            result=page.evaluate("""async()=>{const {BrowserDiarization,probeMeetingDiarization}=await import('/src/meeting-diarization-provider.js');let directDenied=false;try{new BrowserDiarization()}catch(e){directDenied=/unavailable/.test(String(e.message))}const provider=await probeMeetingDiarization(),w=new Worker('/src/meeting-diarization-worker.js',{type:'module'});let out;try{out=await new Promise((res,rej)=>{const timer=setTimeout(()=>rej(Error('disabled worker timeout')),5000);w.onmessage=e=>{clearTimeout(timer);res(e.data);};w.onerror=e=>{clearTimeout(timer);rej(Error(e.message));};w.postMessage({job:1,kind:'install'});});}finally{w.terminate()}const entries=[];for await(const [name] of (await navigator.storage.getDirectory()).entries())entries.push(name);return {directDenied,provider,out,entries};}""")
            assert result['directDenied'] is True and result['provider']['available'] is False and result['provider']['runtimeVerified'] is False,result
            assert result['out']['job']==1 and 'not enabled' in result['out']['error'] and 'progress' not in result['out'],result
            assert 'som-meeting-nemotron-fp32-v1' not in result['entries'] and not external,(result,external)
            print('PASS actual '+('touch mobile' if mobile else 'desktop')+' direct helper constructor+worker install blocked, zero external requests and no model directory',flush=True)
            c.close()
        browser.close()
finally:server.shutdown()
