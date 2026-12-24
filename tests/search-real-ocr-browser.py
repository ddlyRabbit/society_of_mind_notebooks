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
    page.get_by_role('button',name='New notebook').click();page.get_by_label('Name').fill('Local search OCR fixture');page.get_by_role('button',name='Create',exact=True).click()
    page.locator('#pageFrame[data-page-ready=true]').wait_for()
    labels=page.evaluate("""async strokes=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),lib=await new Library().open(),ink=await InkStore.open(),doc=(await lib.list()).find(d=>d.title==='Local search OCR fixture');const labels={};for(const s of strokes)labels[(await ink.addStroke(doc.id,doc.pages[0].id,s)).id]=s.row;return labels;}""",strokes)
    ids=sorted(labels)
    page.reload();page.locator('#pageFrame[data-page-ready=true]').wait_for()
    page.locator('#searchContent').click();page.get_by_role('heading',name='Search notebook and PDF content').wait_for()
    page.get_by_text('Local index ready',exact=False).wait_for(timeout=30000)
    assert not fetched,'Search automatically downloaded model'
    page.get_by_label('Search term').fill('robot notes')
    page.get_by_text('No matches in the indexed content.',exact=True).wait_for()
    t=time.monotonic();page.get_by_role('button',name='Enable local handwriting search').click()
    r=page.locator('.content-search-result').filter(has_text='robot notes');r.wait_for(timeout=180000)
    page.get_by_text('Local index ready',exact=False).wait_for(timeout=180000)
    assert r.get_by_text('Handwriting').is_visible()
    elapsed=time.monotonic()-t
    r.click();page.locator('.search-hit-layer i').first.wait_for()
    state=page.evaluate("""async()=>{const {Library}=await import('/src/library.js'),{InkStore}=await import('/src/ink.js'),lib=await new Library().open(),ink=await InkStore.open(),doc=(await lib.list()).find(d=>d.title==='Local search OCR fixture');return{ids:(await ink.getPage(doc.id,doc.pages[0].id)).map(s=>s.id).sort(),objects:doc.objects};}""")
    assert state['ids']==ids and state['objects']==[],state
    assert len(fetched)==2 and page.evaluate('window.__nativeInstallCalls===0&&window.__nativeRecognizeCalls===0')
    assert not errors,errors
    page.locator('#searchContent').click();page.get_by_label('Search term').fill('hello world');page.get_by_text('No matches in the indexed content.',exact=True).wait_for(timeout=30000);page.locator('#dialogClose').click()
    print(f'PASS actual pinned on-device OCR search model ({elapsed:.2f}s incl two explicit asset downloads), high-confidence handwriting searchable, uncertain text excluded, original vectors untouched, no OCR uploads')
    b.close()
