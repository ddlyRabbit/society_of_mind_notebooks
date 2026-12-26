"""Draws the picture shown when a page is shared (site/share.jpg) and the small icons."""
import json,os,io,math
from PIL import Image,ImageDraw,ImageFont
from fontTools.ttLib import TTFont
here=os.path.dirname(os.path.abspath(__file__));s=here+'/../site/';K=3;W,H=1200*K,630*K
def font(name,size,wght):
    f=TTFont(s+'fonts/'+name+'.woff2');f.flavor=None;b=io.BytesIO();f.save(b);b.seek(0);o=ImageFont.truetype(b,size*K);o.set_variation_by_axes([wght] if len(o.get_variation_axes())==1 else [wght if a['name'] in(b'Weight','Weight') else a['default'] for a in o.get_variation_axes()]);return o
im=Image.new('RGB',(W,H),'#F1DAC3');d=ImageDraw.Draw(im)
for y in range(42,630,42):d.line((0,y*K,W,y*K),fill='#e3c7ac',width=K)
C=dict(ink='#1C1E2A',soft='#6b6a70',plum='#4D418D',amber='#9a5b00');bx,by,bw=690*K,62*K,500*K
for c,w,p in json.load(open(s+'ink/moon.json')):
    pts=[(bx+p[i]/1e4*bw,by+p[i+1]/1e4*bw) for i in range(0,len(p),2)];r=max(1.0*K,w/1e5*bw*.42)
    for a,b in zip(pts,pts[1:]):d.line((*a,*b),fill=C.get(c,c),width=round(2*r))
    for x,y in pts:d.ellipse((x-r,y-r,x+r,y+r),fill=C.get(c,c))
ic=Image.open(here+'/logo-1024.png').convert('RGBA');i=ic.resize((60*K,60*K),Image.LANCZOS);m=Image.new('L',i.size,0);ImageDraw.Draw(m).rounded_rectangle((0,0,60*K-1,60*K-1),14*K,fill=255);im.paste(i,(64*K,60*K),m)
d.text((140*K,90*K),'Notebooks',font=font('familjen-grotesk',38,650),fill='#1C1E2A',anchor='lm')
f=font('familjen-grotesk',88,680)
for n,l in enumerate(['One long','notebook that','stays yours']):d.text((60*K,(206+n*88)*K),l,font=f,fill='#1C1E2A',anchor='ls' if 0 else 'lt')
d.text((64*K,520*K),'Ink, type, PDFs and meetings, on your own device',font=font('instrument-sans',25,500),fill='#45474F',anchor='lt')
im.resize((1200,630),Image.LANCZOS).save(s+'share.jpg',quality=88,optimize=True)
for n in(64,180,512):ic.resize((n,n),Image.LANCZOS).convert('RGB').save(f'{s}icon-{n}.png',optimize=True)
ic.resize((192,192),Image.LANCZOS).convert('RGB').save(s+'icon.png',optimize=True)
