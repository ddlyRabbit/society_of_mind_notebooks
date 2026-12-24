import os,threading,http.server,functools,json,time
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent.parent
assets=Path(os.environ['SOM_OCR_ASSET_DIR'])
model=assets/'inference.onnx' if (assets/'inference.onnx').is_file() else assets/'pleias/onnx/rec_hw_latin.onnx'
wasm=assets/'ort-wasm-simd-threaded.wasm' if (assets/'ort-wasm-simd-threaded.wasm').is_file() else assets/'ort/package/dist/ort-wasm-simd-threaded.wasm'
assert model.is_file() and wasm.is_file(),'Supply independently downloaded public pinned model fixtures'
glyph=json.loads(r'''{"h":[[[0,0.02],[0,1]],[[0,0.65],[0.25,0.46],[0.53,0.52],[0.59,1]]],"e":[[[0.57,0.7],[0.02,0.7],[0.11,0.48],[0.38,0.45],[0.56,0.63],[0.48,0.85],[0.26,1],[0.04,0.85],[0.04,0.68]]],"l":[[[0.18,0],[0.14,0.58],[0.16,0.95],[0.42,1]]],"o":[[[0.53,0.49],[0.24,0.47],[0.02,0.66],[0.06,0.9],[0.28,1],[0.55,0.84],[0.57,0.6],[0.53,0.49]]],"w":[[[0,0.49],[0.13,1],[0.32,0.59],[0.5,1],[0.68,0.49]]],"r":[[[0.08,1],[0.04,0.49]],[[0.06,0.65],[0.22,0.47],[0.48,0.54]]],"d":[[[0.54,0.03],[0.54,0.99]],[[0.54,0.56],[0.31,0.46],[0.05,0.56],[0.02,0.85],[0.21,1],[0.54,0.88]]],"b":[[[0.04,0.02],[0.04,1]],[[0.05,0.57],[0.36,0.46],[0.56,0.58],[0.59,0.84],[0.32,1],[0.05,0.93]]],"t":[[[0.22,0.1],[0.2,0.77],[0.27,0.96],[0.46,0.92]],[[0,0.48],[0.54,0.45]]],"n":[[[0.04,1],[0.03,0.48]],[[0.05,0.66],[0.27,0.49],[0.55,0.53],[0.6,0.99]]],"s":[[[0.53,0.55],[0.32,0.45],[0.08,0.51],[0.04,0.63],[0.34,0.75],[0.56,0.85],[0.49,0.95],[0.18,1],[0.02,0.93]]],"c":[[[0.55,0.52],[0.34,0.46],[0.06,0.55],[0.03,0.82],[0.25,0.98],[0.56,0.89]]],"p":[[[0.04,0.5],[0.05,1.38]],[[0.05,0.59],[0.29,0.46],[0.55,0.54],[0.59,0.76],[0.38,0.96],[0.08,0.9]]],".":[[[0.12,0.95]]],"!":[[[0.16,0.03],[0.16,0.68]],[[0.17,0.96]]],",":[[[0.17,0.95],[0.09,1.17]]]}''')
# The same physical glyph geometry as Learn's 600x792 PDF fixture, transferred
# to A4 coordinates with widths normalized by page width, preserving aspect.
ratio=(792/600)/(841.89/595.28)
def vector(text,label,scale,y):
    x=.05;out=[]
    for ch in text:
        if ch==' ':x+=.045;continue
        for points in glyph[ch]:
            out.append(dict(row=label,tool='pen',width=.0045*scale,color='#222222',
                points=[dict(x=(x+a*.045)*scale,y=(y+b*.04*scale)*ratio,pressure=.5) for a,b in points]))
        x+=.045
    return out
expected={'phrase':'robot notes','punctuation':'robot notes.','larger':'robot notes'}
strokes=vector('robot notes','phrase',1,.15)+vector('robot notes.','punctuation',.9,.33)+vector('robot notes','larger',1.1,.51)+vector('hello world','uncertain',1,.69)
strokes += [dict(row='diagram',tool='pen',width=.004,color='#222222',points=[dict(x=.1,y=.83,pressure=.5),dict(x=.7,y=.83,pressure=.5)]),
            dict(row='highlight',tool='highlighter',width=.009,color='#ffaa00',points=[dict(x=.1,y=.88,pressure=.5),dict(x=.6,y=.89,pressure=.5)]),
            dict(row='shape',tool='pen',nonHandwriting=True,width=.004,color='#222222',points=[dict(x=.1,y=.92,pressure=.5),dict(x=.2,y=.95,pressure=.5),dict(x=.1,y=.95,pressure=.5)])]
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(root/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
    binary=os.getenv('CHROMIUM') or ('/tmp/chromium' if os.path.isfile('/tmp/chromium') else None)
    b=p.chromium.launch(**({'executable_path':binary} if binary else {}),args=['--no-sandbox'])
    page=b.new_page(viewport={'width':1440,'height':980});fetched=[];errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    def asset_response(route):
        request=route.request;assert request.method=='GET' and request.post_data is None
        headers=request.headers
        assert not headers.get('authorization') and not headers.get('cookie') and not headers.get('referer')
        url=request.url;fetched.append(url)
        if url=='https://huggingface.co/PleIAs/Pleias-OCR/resolve/62cdc1b3e666d80e03c27183315808670ab22a9c/onnx/rec_hw_latin.onnx':path=model
        elif url=='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort-wasm-simd-threaded.wasm':path=wasm
        else:raise AssertionError('Unexpected external request '+url)
        route.fulfill(path=path,headers={'access-control-allow-origin':'*'})
    page.route('https://**/*',asset_response)
    # Simulate the actual Android engine with no installed model; auto English must
    # choose local specialist directly, without a second native model download.
    page.add_init_script("""window.__nativeModelReady=false;window.__nativeInstallCalls=0;window.__nativeRecognizeCalls=0;window.Capacitor={Plugins:{HandwritingNative:{status:async()=>({available:true,ready:window.__nativeModelReady,requiresDownload:!window.__nativeModelReady,engine:'android-digital-ink'}),installModel:async()=>{window.__nativeInstallCalls++;throw Error('Unexpected native English model download')},recognizeInk:async()=>{window.__nativeRecognizeCalls++;throw Error('Unexpected unscored native English automatic recognition')}}}};const original=window.fetch.bind(window);window.CapacitorWebFetch=async(resource,options)=>original(resource,options);window.fetch=(resource,options)=>{if(String(resource).includes('Pleias-OCR')||String(resource).includes('onnxruntime-web@1.22.0'))throw Error('Native proxy must not fetch model assets');return original(resource,options);};""")
    page.goto(f'http://127.0.0.1:{server.server_address[1]}/')
    page.get_by_role('button',name='New notebook').click();page.get_by_label('Name').fill('Real local OCR fixture');page.get_by_role('button',name='Create',exact=True).click()
    page.locator('#inkCanvas').wait_for()
    labels=page.evaluate("""async strokes=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),lib=await new Library().open(),ink=await InkStore.open(),doc=(await lib.list()).find(d=>d.title==='Real local OCR fixture');const labels={};for(const s of strokes)labels[(await ink.addStroke(doc.id,doc.pages[0].id,s)).id]=s.row;return labels;}""",strokes)
    ids=sorted(labels)
    page.reload();page.locator('#inkCanvas').wait_for();page.wait_for_timeout(300)
    assert not fetched
    page.locator('#cleanInk').click();page.get_by_role('heading',name='Install private handwriting recognition').wait_for()
    page.get_by_role('button',name='Cancel').click();assert not fetched
    page.locator('#cleanInk').click();page.get_by_role('heading',name='Install private handwriting recognition').wait_for()
    assert not fetched,'Model download occurred before user consent'
    t=time.monotonic();page.get_by_role('button',name='Download and clean').click()
    page.wait_for_function("""()=>/Cleaned \d+ line|No confidently recognized|Original handwriting unchanged/.test(document.querySelector('#toast').textContent)""",timeout=120000)
    elapsed=time.monotonic()-t
    def state():
        return page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),{projectPageCleanup}=await import('/src/page-cleanup.js'),lib=await new Library().open(),ink=await InkStore.open(),doc=(await lib.list()).find(d=>d.title==='Real local OCR fixture'),raw=await ink.getPage(doc.id,doc.pages[0].id);return{ids:raw.map(s=>s.id).sort(),visible:projectPageCleanup(doc.objects,raw).visible.map(s=>s.id),objects:doc.objects};}""")
    def verify(current):
        assert current['ids']==ids and len(current['objects'])==1,current
        found={}
        for line in current['objects'][0]['cleanup']['lines']:
            rows={labels[i] for i in line['ids']};assert len(rows)==1,rows
            row=next(iter(rows));assert row in expected and line['text']==expected[row],(row,line)
            found[row]=line['text']
        assert 'punctuation' in found and len(found)>=2,found
        assert all(i in current['visible'] for i in ids if labels[i] in ['uncertain','diagram','highlight','shape'])
        return found
    current=state();found=verify(current)
    assert len(fetched)==2,fetched
    page.locator('#docActions').click();page.get_by_role('button',name='Restore original handwriting').click();page.get_by_text('Original handwriting restored.',exact=True).wait_for()
    assert state()['objects']==[] and state()['ids']==ids
    page.evaluate('window.__nativeModelReady=true')
    page.locator('#cleanInk').click();page.wait_for_function("""()=>/Cleaned \d+ line/.test(document.querySelector('#toast').textContent)""",timeout=120000)
    assert len(fetched)==2,'Cached model downloaded again'
    assert page.evaluate('window.__nativeInstallCalls===0&&window.__nativeRecognizeCalls===0')
    assert verify(state())==found
    # Imported PDF page uses its real 600x792 viewport. The cached model must
    # annotate ink only, preserving original PDF bytes and searchable text.
    pdf_bytes=page.evaluate("""async()=>{const {PDFDocument}=await import('/vendor/pdf-lib.mjs'),pdf=await PDFDocument.create();pdf.addPage([600,792]).drawText('Original PDF content one');pdf.addPage([600,792]).drawText('Original PDF content two');return Array.from(await pdf.save());}""")
    page.locator('#pdfInput').set_input_files({'name':'Imported OCR fixture.pdf','mimeType':'application/pdf','buffer':bytes(pdf_bytes)})
    page.get_by_text('PDF · original unchanged',exact=False).wait_for()
    page.wait_for_function("document.querySelector('#docName')?.textContent==='Imported OCR fixture'")
    # Same physical synthetic phrase, this time on its original letter ratio.
    pdf_marks=vector('robot notes','phrase',1,.22)
    for mark in pdf_marks:
        for point in mark['points']:point['y']/=ratio
    pdf_marks.append(dict(row='diagram',tool='pen',width=.004,color='#222222',points=[dict(x=.1,y=.5,pressure=.5),dict(x=.7,y=.5,pressure=.5)]))
    pdf_labels=page.evaluate("""async marks=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),{inkDocumentId}=await import('/src/sync.js'),lib=await new Library().open(),ink=await InkStore.open(),doc=(await lib.list()).find(d=>d.title==='Imported OCR fixture');const labels={};for(const s of marks)labels[(await ink.addStroke(inkDocumentId(doc),doc.pages[0].id,s)).id]=s.row;await ink.addStroke(inkDocumentId(doc),doc.pages[1].id,{tool:'pen',width:.003,color:'#112233',points:[{x:.15,y:.2,pressure:.5},{x:.3,y:.4,pressure:.5}]});return labels;}""",pdf_marks)
    page.reload();page.locator('#inkCanvas').wait_for();page.wait_for_function("document.querySelector('#docName')?.textContent==='Imported OCR fixture'");page.wait_for_timeout(500)
    def pdf_state():
        return page.evaluate("""async()=>{const {Library,sha256}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),{inkDocumentId}=await import('/src/sync.js'),{projectPageCleanup}=await import('/src/page-cleanup.js'),lib=await new Library().open(),ink=await InkStore.open(),doc=(await lib.list()).find(d=>d.title==='Imported OCR fixture'),raw=await ink.getPage(inkDocumentId(doc),doc.pages[0].id);return{original:await sha256(await lib.bytes(doc.id)),contentHash:doc.contentHash,ids:raw.map(s=>s.id).sort(),visible:projectPageCleanup(doc.objects.filter(o=>o.pageId===doc.pages[0].id),raw).visible.map(s=>s.id),second:(await ink.getPage(inkDocumentId(doc),doc.pages[1].id)).map(s=>s.id),objects:doc.objects};}""")
    original_pdf=pdf_state();assert original_pdf['original']==original_pdf['contentHash'] and len(original_pdf['second'])==1
    page.locator('#cleanInk').click();page.wait_for_function("""()=>/Cleaned 1 line/.test(document.querySelector('#toast').textContent)""",timeout=120000)
    cleaned_pdf=pdf_state();assert len(cleaned_pdf['objects'])==1 and cleaned_pdf['objects'][0]['text']=='robot notes',cleaned_pdf
    assert cleaned_pdf['ids']==original_pdf['ids'] and cleaned_pdf['second']==original_pdf['second'] and cleaned_pdf['original']==original_pdf['original']
    assert len(cleaned_pdf['visible'])==1 and pdf_labels[cleaned_pdf['visible'][0]]=='diagram'
    assert len(fetched)==2,'PDF page downloaded a cached model again'
    page.locator('#undo').click();page.wait_for_timeout(300);assert not pdf_state()['objects'] and pdf_state()['ids']==original_pdf['ids']
    page.locator('#redo').click();page.wait_for_timeout(300);assert len(pdf_state()['objects'])==1
    page.locator('#exportPDF').click();page.get_by_role('button',name='Prepare PDF',exact=True).click()
    page.get_by_role('button',name='Save PDF',exact=True).wait_for(timeout=120000)
    with page.expect_download() as download:page.get_by_role('button',name='Save PDF',exact=True).click()
    exported=Path(download.value.path()).read_bytes();assert exported.startswith(b'%PDF-') and exported!=bytes(pdf_bytes)
    exported_text=page.evaluate("""async bytes=>{const {loadPdf}=await import('/src/reader.js'),doc=await loadPdf(new Uint8Array(bytes));const out=[];for(let i=1;i<=doc.numPages;i++){const p=await doc.getPage(i),t=await p.getTextContent();out.push(t.items.map(v=>v.str).join(' '));}await doc.destroy();return out;}""",list(exported))
    assert exported_text==['Original PDF content one','Original PDF content two'],exported_text
    page.reload();page.locator('#inkCanvas').wait_for();page.wait_for_function("document.querySelector('#docName')?.textContent==='Imported OCR fixture'");page.wait_for_timeout(300)
    assert len(pdf_state()['objects'])==1 and pdf_state()['original']==original_pdf['original']
    page.locator('#docActions').click();page.get_by_role('button',name='Restore original handwriting').click();page.get_by_text('Original handwriting restored.',exact=True).wait_for()
    final_pdf=pdf_state();assert not final_pdf['objects'] and final_pdf['ids']==original_pdf['ids'] and len(final_pdf['visible'])==len(original_pdf['ids']) and final_pdf['second']==original_pdf['second'] and final_pdf['original']==original_pdf['original']
    print('PASS imported PDF automatic OCR, same cached model, exact original/searchable pages, undo/redo, export, durable reopen and full raw restoration')
    assert not errors,errors
    print('PASS real local OCR UI, explicit consent/cancel, two credential-less verified public assets, exact text incl punctuation:',found,'first run seconds',round(elapsed,2),'no redownload; uncertain/diagram/highlighter/shape and all original raw ink preserved')
    b.close()
