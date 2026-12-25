"""Actual Chromium File slices on a synthetic one-hour PCM WAV.
No audio files are uploaded. Sink verifies each bounded chunk and discards bytes
rather than consuming hundreds of MiB of disposable test storage."""
import os,struct,tempfile,threading,http.server,functools
from pathlib import Path
from playwright.sync_api import sync_playwright
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(Path(__file__).resolve().parent.parent/'web')));threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
try:
 with tempfile.TemporaryDirectory() as directory:
  path=Path(directory)/'synthetic-hour.wav';rate=8000;frames=rate*3600;size=frames*2
  with open(path,'wb') as out:
   out.write(struct.pack('<4sI4s4sIHHIIHH4sI',b'RIFF',36+size,b'WAVE',b'fmt ',16,1,1,rate,rate*2,2,16,b'data',size));out.truncate(44+size)
  with sync_playwright() as p:
   browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage']);page=browser.new_page()
   page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort())
   page.goto(base+'manifest.webmanifest');page.set_content('<input type=file id=audio>');page.locator('#audio').set_input_files(str(path))
   proof=page.evaluate("""async()=>{const {decodeMeetingImport,storeMeetingImport}=await import('/src/meeting-audio-import.js'),{sha256}=await import('/src/meeting-model.js');const file=document.querySelector('#audio').files[0],slices=[];const counted={size:file.size,slice(a,b){slices.push(b-a);return file.slice(a,b)},arrayBuffer(){throw Error('Whole-file read attempted')}};let calls=0,bytes=0,lastEnd=0,max=0,authorizations=0;const authorize=async()=>{authorizations++};const decoded=await decodeMeetingImport(counted,{authorize});const store={async put(scope,id,rec,chunk){if(rec.index!==calls||Math.abs(rec.startMs-lastEnd)>1||rec.durationMs!==15000||rec.mime!=='audio/wav'||await sha256(chunk)!==rec.sha256||chunk.byteLength!==rec.size)throw Error('Invalid imported chunk');lastEnd=rec.startMs+rec.durationMs;calls++;bytes+=chunk.byteLength;max=Math.max(max,chunk.byteLength)}};await storeMeetingImport(decoded,{id:'local-hour',scope:'a'.repeat(64),store,authorize});if(calls!==240||lastEnd!==3600000||Math.max(...slices)>240010||max>480044)throw Error('Wrong bounded hour proof');let denied=0;const controller=new AbortController();await storeMeetingImport(decoded,{id:'local-abort',scope:'a'.repeat(64),store:{async put(){denied++;controller.abort()}},authorize,signal:controller.signal}).then(()=>{throw Error('Abort was ignored')},e=>{if(e.name!=='AbortError')throw e});if(denied!==1)throw Error('Wrote after abort');return {sourceBytes:file.size,chunks:calls,totalOutputBytes:bytes,maxInputSlice:Math.max(...slices),maxOutputChunk:max,durationMs:lastEnd,authorizations};}""")
   print('PASS actual Chromium one-hour PCM WAV streaming slices and abort',proof,flush=True);browser.close()
finally:server.shutdown()
