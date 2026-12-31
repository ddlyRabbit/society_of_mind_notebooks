# Made-up files for the checks: python3 files.py <folder>
import sys,os,io
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4,landscape
from pypdf import PdfReader,PdfWriter
from PIL import Image,ImageDraw
d=sys.argv[1];os.makedirs(d,exist_ok=True);p=lambda n:os.path.join(d,n)
def pdf(n,pages,size=A4,title=None):
    c=canvas.Canvas(p(n),pagesize=size)
    if title:c.setTitle(title)
    for i in range(1,pages+1):
        c.setFont('Helvetica',22);c.drawString(60,size[1]-80,f'Reading list page {i}');c.setFont('Helvetica',12)
        for k in range(12):c.drawString(60,size[1]-120-k*20,f'Line {k+1} on page {i}: the lantern festival begins at dusk near the harbour.')
        c.showPage()
    c.save()
pdf('reading.pdf',3);pdf('wide.pdf',2,landscape(A4));pdf('long.pdf',300)
def enc(n,user,owner):
    w=PdfWriter();[w.add_page(x) for x in PdfReader(p('reading.pdf')).pages];w.encrypt(user_password=user,owner_password=owner,algorithm='AES-128' if 0 else 'RC4-128');w.write(p(n))
enc('statement.pdf','','owner-secret');enc('locked.pdf','secret','owner-secret')
w=PdfWriter()
for i,x in enumerate(PdfReader(p('reading.pdf')).pages):x.rotate(90*(i+1));w.add_page(x)
w.write(p('turned.pdf'))
open(p('broken.pdf'),'wb').write(open(p('reading.pdf'),'rb').read()[:900]);open(p('empty.pdf'),'wb').write(b'');open(p('notpdf.pdf'),'wb').write(b'hello, this is text')
im=Image.new('RGB',(6000,4000),(200,220,240));g=ImageDraw.Draw(im)
for i in range(0,6000,300):g.line((i,0,6000-i,4000),fill=(30+i//40,80,120),width=12)
im.save(p('large.jpg'),quality=88)
im=Image.new('RGB',(900,600),(240,120,60));g=ImageDraw.Draw(im);g.rectangle((0,0,450,300),fill=(40,60,200));ex=Image.Exif();ex[0x0112]=6;im.save(p('turned.jpg'),exif=ex)
im=Image.new('RGBA',(500,300),(0,0,0,0));ImageDraw.Draw(im).ellipse((50,50,450,250),fill=(200,40,90,200));im.save(p('clear.png'));im.convert('RGB').save(p('pic.webp'));im.convert('RGB').save(p('pic.gif'))
