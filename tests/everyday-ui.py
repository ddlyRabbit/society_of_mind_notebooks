"""Everyday things on today's screen: folders, a folder password, a 150 MB PDF, the Trash."""
import functools,http.server,os,sys,threading,time
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
sys.path.insert(0,str(Path(__file__).resolve().parent))
from ui_flow import returning,new_notebook,page_ready,open_library,open_account,tab,INK
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*_): pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(Path(__file__).resolve().parents[1]/'web')))
threading.Thread(target=server.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{server.server_address[1]}/'
def big_pdf(path,size=150*1024*1024):
 # One real page and a large unused stream: this is about storing and opening the file.
 with open(path,'wb') as f:
  f.write(b'%PDF-1.7\n');offsets=[]
  for n,body in enumerate([b'<< /Type /Catalog /Pages 2 0 R >>',b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R >>',b'<< /Length 0 >>\nstream\n\nendstream'],1):
   offsets.append(f.tell());f.write(b'%d 0 obj\n'%n+body+b'\nendobj\n')
  offsets.append(f.tell());f.write(b'5 0 obj\n<< /Length %d >>\nstream\n'%size);f.seek(size-1,1);f.write(b'\0\nendstream\nendobj\n')
  xref=f.tell();f.write(b'xref\n0 6\n0000000000 65535 f \n'+b''.join(b'%010d 00000 n \n'%o for o in offsets)+b'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n'%xref)
with TemporaryDirectory() as tmp,sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM') or None,args=['--no-sandbox'])
 for mobile in [False,True]:
  context=returning(browser.new_context(viewport={'width':412,'height':900} if mobile else {'width':1280,'height':900},is_mobile=mobile,has_touch=mobile))
  page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(base)
  name='phone' if mobile else 'computer';note=lambda title:page.locator('#documents .document',has_text=title)
  new_notebook(page,'Family budget');open_library(page)
  # A folder is made with one press, named in place, and a new notebook lands in the open folder.
  page.get_by_role('button',name='+ New folder').click();field=page.get_by_label('Folder name');field.fill('Private');field.press('Enter')
  row=page.locator('#folderColumn .folder-row',has_text='Private');row.wait_for()
  page.locator('#newNotebook').click();page.wait_for_function("document.querySelector('#docName')?.value==='Untitled notebook'");page_ready(page);page.locator('#docName').fill('Diary');page.locator('#docName').press('Enter');open_library(page);note('Diary').wait_for()
  assert note('Family budget').count()==0
  # Its password hides the notebooks, from the list and from the search.
  page.get_by_role('button',name='Protect this folder with a password').click();door=page.locator('#folderDoor')
  door.get_by_label('New password').fill('jupiter');door.get_by_label('Type it again').fill('saturn');door.get_by_role('button',name='Protect').click();door.get_by_text('The two passwords are different.').wait_for()
  # A sync that lands while the password is being typed leaves the form alone.
  door.get_by_label('Type it again').focus();page.evaluate("document.querySelector('[data-sort=name]').onclick()");page.wait_for_timeout(300);assert door.is_visible() and not note('Diary').is_visible() and door.get_by_label('New password').input_value()=='jupiter'
  door.get_by_label('Type it again').fill('jupiter');door.get_by_role('button',name='Protect').click();door.wait_for(state='hidden')
  page.get_by_role('button',name='Lock this folder now').click();door.get_by_text('This folder is locked').wait_for()
  page.locator('#folderColumn .folder-row',has_text='All notes').click();note('Family budget').wait_for();assert note('Diary').count()==0
  page.locator('#search').fill('Diary');page.wait_for_timeout(600);assert note('Diary').count()==0 and 'Diary' not in page.locator('#insideResults').inner_text();page.locator('#search').fill('')
  page.reload();page.wait_for_function("Boolean(document.querySelector('#newNotebook')?.onclick)");page.wait_for_timeout(2500);open_library(page);row.wait_for();assert note('Diary').count()==0
  row.click();door.get_by_label('Password').fill('wrong');door.get_by_role('button',name='Open').click();door.get_by_text('That password is not right.').wait_for()
  door.get_by_label('Password').fill('jupiter');door.get_by_role('button',name='Open').click();note('Diary').wait_for()
  page.locator('#folderColumn .folder-row',has_text='All notes').click()
  # Trash gives a notebook back.
  page.get_by_role('button',name='Move Family budget to Trash').click()
  note('Family budget').wait_for(state='detached');open_account(page);page.locator('#trashOpen').click();page.locator('#dialog').get_by_role('button',name='Restore').first.click();page.locator('#dialog').get_by_text('Trash is empty',exact=False).wait_for();page.locator('#dialogClose').click();open_library(page);note('Family budget').wait_for()
  # A 150 MB PDF opens.
  if not mobile:
   path=Path(tmp)/'Survey maps.pdf';big_pdf(path);at=time.monotonic();page.locator('#pdfInput').set_input_files(str(path))
   page.wait_for_function("document.querySelector('#docName')?.value.startsWith('Survey maps')&&document.querySelector('#pageFrame').dataset.pageReady==='true'",timeout=60000);print(f'PASS a 150 MB PDF opened in {time.monotonic()-at:.1f} s',flush=True)
  assert not errors,errors
  print('PASS '+name+': folder, new notebook in it, password, wrong password, hidden from search and after a restart, Trash and back',flush=True);context.close()
 browser.close()
