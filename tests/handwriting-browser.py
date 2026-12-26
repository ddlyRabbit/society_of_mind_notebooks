import os, threading, http.server, functools
from pathlib import Path
from playwright.sync_api import sync_playwright
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(Path(__file__).resolve().parent.parent/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_address[1]}/'
with sync_playwright() as p:
 binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None) or ('/usr/bin/chromium' if os.path.isfile('/usr/bin/chromium') else None)
 browser=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
 page=browser.new_page()
 page.goto(base)
 result=page.evaluate("""async()=>{
 const {ensureHandwritingFont,recognizeHandwriting}=await import('/src/handwriting.js');
 const ready=await ensureHandwritingFont();
 const loaded=Array.from(document.fonts).filter(f=>f.family==='Caveat'&&f.status==='loaded').map(f=>f.weight).sort();
 const ctx=document.createElement('canvas').getContext('2d');ctx.font='36px Caveat';const caveat=ctx.measureText('Hello world').width;ctx.font='36px sans-serif';const sans=ctx.measureText('Hello world').width;
 const strokes=[{width:.006,points:[{x:.1,y:.2},{x:.2,y:.3},{x:.4,y:.25}]}];
 let payload;const model={readHandwriting:async(png,language)=>{payload={png,language};return 'Mock transcription';}};
 globalThis.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'ios',Plugins:{}};
 const recognized=await recognizeHandwriting(strokes,{model,pageWidth:600,pageHeight:900});delete globalThis.Capacitor;
 const img=new Image();img.src='data:image/png;base64,'+payload.png;await img.decode();
 const cv=document.createElement('canvas');cv.width=img.width;cv.height=img.height;const c=cv.getContext('2d');c.drawImage(img,0,0);const pixels=c.getImageData(0,0,cv.width,cv.height).data;let white=0,dark=0;for(let i=0;i<pixels.length;i+=4){if(pixels[i]>245)white++;if(pixels[i]<60)dark++;}
 return {ready,loaded,caveat,sans,text:recognized.text,size:[img.width,img.height],keys:Object.keys(payload).sort(),white,dark};
 }""")
 assert result['ready'] and result['loaded']==['400','700'],result
 assert abs(result['caveat']-result['sans'])>1,result
 assert result['size'][0]<=1600 and result['size'][1]<=1600,result
 assert result['keys']==['language','png'],result
 assert result['white']>0 and result['dark']>0,result
 assert result['text']=='Mock transcription',result
 # Local raster pipeline and actual loaded font are tested; OCR result is deliberately mocked.
 print('PASS: actual bundled Caveat regular/bold font loads and bounded ink-only raster to the phone model fixture',result)
 browser.close()
