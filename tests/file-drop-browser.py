"""PDFs dropped from the computer land in the folder under them, or in the open one."""
import functools, http.server, os, threading
from pathlib import Path
from playwright.sync_api import sync_playwright
from ui_flow import returning, open_library


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_): pass


server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(Path(__file__).resolve().parent.parent / 'web')))
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_address[1]}/'
DOCS = """async()=>{const {Library}=await import('/src/library.js'),{reduceFolders}=await import('/src/folder-model.js');const l=await new Library().open(),f=new Map(reduceFolders(await l.folderEvents(null)).map(f=>[f.id,f.name]));
 return (await l.list()).map(d=>[d.title,d.type,d.pages.length,f.get(d.folderId)||'']).sort()}"""
# files: [name, pages] makes a PDF, [name, text] any other file, [name, -1] one past the size limit.
DRAG = """async([where,files,drop])=>{const {PDFDocument}=await import('/vendor/pdf-lib.mjs'),data=new DataTransfer();
 for(const [name,what] of files){let f;if(what===-1){f=new File(['%PDF-1.7'],name,{type:'application/pdf'});}else if(typeof what==='number'){const p=await PDFDocument.create();for(let i=0;i<what;i++)p.addPage([300,400]);f=new File([await p.save()],name,{type:'application/pdf'});}else f=new File([what],name,{type:/pdf$/.test(name)?'application/pdf':'text/plain'});data.items.add(f);}
 if(files.some(f=>f[1]===-1)){const size=Object.getOwnPropertyDescriptor(Blob.prototype,'size').get;Object.defineProperty(File.prototype,'size',{configurable:true,get(){return this.name.startsWith('Huge')?209715201:size.call(this);}});}
 const at=typeof where==='string'?[...document.querySelectorAll('#folderColumn [data-folder]')].find(r=>r.querySelector('span').textContent===where)||document.querySelector(where):document.body,r=at.getBoundingClientRect(),fire=n=>{const e=new DragEvent(n,{bubbles:true,cancelable:true,composed:true,dataTransfer:data,clientX:r.x+r.width/2,clientY:r.y+Math.min(r.height/2,200)});at.dispatchEvent(e);return e.defaultPrevented;};
 const held=[fire('dragenter'),fire('dragover')],out={says:document.querySelector('.drag-ghost')?.textContent??null,rows:[...document.querySelectorAll('.folder-row.drop')].map(x=>x.querySelector('span').textContent)};if(drop)held.push(fire('drop'));else fire('dragleave');
 return {...out,held:held.every(Boolean)};}"""

with sync_playwright() as p:
    engine = os.environ.get('ENGINE', 'chromium')
    options = {'executable_path': os.environ.get('CHROMIUM'), 'args': ['--no-sandbox']} if engine == 'chromium' else {}
    browser = getattr(p, engine).launch(**options)
    for size, viewport in (('computer', {'width': 1280, 'height': 900}), ('narrow', {'width': 420, 'height': 850})):
        context = returning(browser.new_context(viewport=viewport)); page = context.new_page(); page.set_default_timeout(15000); errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(url); page.locator('#newNotebook').wait_for(); page.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)"); page.wait_for_timeout(500)
        row = lambda name: page.locator('#folderColumn .folder-row').filter(has_text=name)

        def drag(where, *files, drop=True): return page.evaluate(DRAG, [where, [list(f) for f in files], drop])

        def done():
            page.wait_for_timeout(250); page.wait_for_function("!document.querySelector('#dialog').open"); page.wait_for_timeout(600)
            assert page.locator('.drag-ghost,.folder-row.drop').count() == 0, 'nothing stays highlighted'
            return page.evaluate(DOCS), page.locator('#toast').text_content()

        def opened(name): page.wait_for_function("n=>document.querySelector('#docName')?.value===n&&document.querySelector('#pageFrame').dataset.pageReady==='true'", arg=name)

        for name in ('Papers', 'Vault'):
            page.locator('.folder-new').click(); page.wait_for_timeout(400); field = page.locator('#folderHead input'); field.fill(name); field.press('Enter'); row(name).wait_for(); page.wait_for_timeout(300)
        row('All notes').click()
        # On a folder that is not the open one. One PDF opens, as from the button.
        seen = drag('Papers', ('Alpha.pdf', 1)); assert seen == {'says': 'Add to “Papers”', 'rows': ['Papers'], 'held': True}, seen
        opened('Alpha'); docs, _ = done(); assert docs == [['Alpha', 'pdf', 1, 'Papers']], docs
        # On the open page, while its name is being typed: into the open folder, and the name is kept.
        open_library(page); row('Vault').click()
        if size == 'narrow': page.locator('#closeLibrary').click(); page.wait_for_timeout(400)
        page.locator('#docName').fill('Alpha renamed'); seen = drag('#pageArea', ('Beta.pdf', 2)); assert seen['says'] == 'Add to “Vault”' and seen['rows'] == ['Vault'], seen
        opened('Beta'); docs, _ = done(); assert docs == [['Alpha renamed', 'pdf', 1, 'Papers'], ['Beta', 'pdf', 2, 'Vault']], docs
        # Several, with a broken one, one that is too large and another kind of file.
        open_library(page); row('Papers').click(); drag('#documents', ('Gamma.pdf', 1), ('Broken.pdf', 'no'), ('Huge.pdf', -1), ('Delta.pdf', 3), ('notes.txt', 'hello'))
        page.wait_for_function("/imported/.test(document.querySelector('#toast').textContent)&&/Broken/.test(document.querySelector('#toast').textContent)"); docs, said = done()
        assert said == '2 PDFs imported. Could not import: Broken.pdf, Huge.pdf. Only PDFs can be added; the rest was left out.', said
        assert docs == [['Alpha renamed', 'pdf', 1, 'Papers'], ['Beta', 'pdf', 2, 'Vault'], ['Delta', 'pdf', 3, 'Papers'], ['Gamma', 'pdf', 1, 'Papers']], docs
        assert page.locator('#docName').input_value() == 'Beta', 'several do not open'; assert page.locator('#documents .document').count() == 3
        # All notes is no folder.
        seen = drag('All notes', ('Epsilon.pdf', 1)); assert seen['says'] == 'Add to All notes' and seen['rows'] == ['All notes']; opened('Epsilon'); docs, _ = done(); assert ['Epsilon', 'pdf', 1, ''] in docs
        # What cannot be added says why and adds nothing.
        open_library(page)
        for files, why in (((('notes.txt', 'hello'),), 'Only PDFs can be added.'), ((('Broken.pdf', 'no'),), None), ((('Huge.pdf', -1),), 'PDF exceeds 200 MiB.')):
            drag('Papers', *files); now, said = done(); assert now == docs and (why is None or said == why), said
        row('Vault').click(); page.locator('#folderHead button[aria-label*="password" i]').first.click()
        for i in page.locator('#folderDoor input').all(): i.fill('tide and moon')
        page.locator('#folderDoor button').first.click(); page.locator('#folderHead button[aria-label^="Lock this"]').click(); page.locator('#folderDoor input').wait_for()
        for where in ('Vault', '#folderDoor'):
            page.evaluate("document.querySelector('#toast').textContent=''"); seen = drag(where, ('Zeta.pdf', 1)); assert seen == {'says': '“Vault” is locked.', 'rows': [], 'held': True}, seen
            now, said = done(); assert now == docs and said == '“Vault” is locked.', said
        # Dragged across and away again, or while a dialog waits: nothing happens, and the page stays.
        row('All notes').click(); seen = drag('Papers', ('Zeta.pdf', 1), drop=False); assert seen['rows'] == ['Papers']; assert done()[0] == docs
        page.evaluate("document.querySelector('#dialog').showModal()"); seen = drag('#dialog', ('Zeta.pdf', 1)); assert seen == {'says': None, 'rows': [], 'held': True}, seen
        # A file field in a dialog still takes its own files.
        assert page.evaluate("()=>{const i=document.createElement('input');i.type='file';document.querySelector('#dialogBody').append(i);const d=new DataTransfer();d.items.add(new File(['x'],'x.png'));return i.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:d}))}"), 'the field is left alone'
        page.evaluate("document.querySelector('#dialog').close()"); assert done()[0] == docs
        # Dragged text is not a file.
        assert page.evaluate("()=>{const d=new DataTransfer();d.setData('text/plain','x');return document.body.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:d}))}")
        # A bare address, which is all GNOME's browser shows of a file, does not open in place of the app; text still takes it.
        assert page.evaluate("()=>{const go=(at,n)=>{const d=new DataTransfer();d.setData('text/uri-list','file:///x.pdf');return document.querySelector(at).dispatchEvent(new DragEvent(n,{bubbles:true,cancelable:true,dataTransfer:d}))};return [go('#documents','dragover'),go('#documents','drop'),go('#linkAddress','dragover'),go('#linkAddress','drop')]}") == [False, False, True, True]
        assert page.url == url and not errors, errors
        print('PASS', engine, size); context.close()
    # Before the app is ready a dropped file is held back too.
    page = browser.new_page(); page.route('**/src/app.js', lambda r: None); page.goto(url, wait_until='commit'); page.wait_for_function("performance.getEntriesByName(new URL('src/file-drop.js',document.baseURI).href).length>0"); page.wait_for_timeout(500)
    assert page.evaluate("()=>{const d=new DataTransfer();d.items.add(new File(['x'],'x.pdf'));return ['dragover','drop'].map(n=>document.body.dispatchEvent(new DragEvent(n,{bubbles:true,cancelable:true,dataTransfer:d})))}") == [False, False]
    print('PASS', engine, 'before the app is ready'); browser.close()
server.shutdown()
