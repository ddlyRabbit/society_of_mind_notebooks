"""Draw the Notebooks icon and write every size of it. Requires Pillow.

It belongs with Learn's app icon: the same deep violet, all white, and the open
book from that icon (its page curves are measured from it), with a pen writing.
"""
import math
from pathlib import Path
from PIL import Image, ImageDraw
ROOT=Path(__file__).resolve().parent.parent
VIOLET='#320286';WHITE='#FFFFFF';N=1024;S=4

def curve(p,q,r,s,n=64):
    return [tuple((1-t)**3*a+3*(1-t)**2*t*b+3*(1-t)*t*t*c+t**3*d for a,b,c,d in zip(p,q,r,s)) for t in (i/n for i in range(n+1))]
def page(cx,top,k,side,gap,deep=43):
    at=lambda x,y:(cx+side*(gap+(62-x)*k),top+y*k)
    return curve(at(0,1.5),at(33,-4),at(60,9),at(62,33))+curve(at(62,16.5+deep),at(50,5.5+deep),at(28,deep-.5),at(0,deep+.5))
def turned(points,angle,tip):
    s,c=math.sin(angle),math.cos(angle);return [(tip[0]+x*c-y*s,tip[1]+x*s+y*c) for x,y in points]
def pen(tip,angle,length,w,grow=0):
    """Outline of the pen standing on its tip. grow widens it to cut a clear edge."""
    g=grow;nib=length*.25;r=w/2+g;cap=[(r*math.cos(a),-length+w/2+r*math.sin(a)) for a in (math.pi+math.pi*i/32 for i in range(33))]
    return turned([(0,g*2.3),(-r,-nib+g*.3)]+cap+[(r,-nib+g*.3)],angle,tip)
def artwork(scale=1.0,background=None):
    im=Image.new('RGBA',(N*S,N*S),background or (0,0,0,0));d=ImageDraw.Draw(im)
    fit=lambda pts:[((512+(x-508)*scale)*S,(512+(y-494)*scale)*S) for x,y in pts]
    k,top=4.7,474
    clear=(0,0,0,0) if background is None else background
    for side in (-1,1):d.polygon(fit(page(505,top,k,side,7)),fill=WHITE)
    tip,angle,length,w=(600,top+35*k),math.radians(25),408,90
    d.polygon(fit(pen(tip,angle,length,w,20)),fill=clear);d.polygon(fit(pen(tip,angle,length,w)),fill=WHITE)
    y=-length*.25-9;d.polygon(fit(turned([(-w/2-2,y-7),(w/2+2,y-7),(w/2+2,y+7),(-w/2-2,y+7)],angle,tip)),fill=clear)
    return im.resize((N,N),Image.Resampling.LANCZOS)
def masked(im,shape,radius=225):
    m=Image.new('L',(N*2,N*2));d=ImageDraw.Draw(m)
    d.ellipse((0,0,N*2-1,N*2-1),fill=255) if shape=='round' else d.rounded_rectangle((0,0,N*2-1,N*2-1),radius=radius*2,fill=255)
    out=im.copy();out.putalpha(m.resize((N,N),Image.Resampling.LANCZOS));return out
def save(im,path,size=N,rgb=True):
    path=ROOT/path;path.parent.mkdir(parents=True,exist_ok=True);im=im if size==N else im.resize((size,size),Image.Resampling.LANCZOS)
    (im.convert('RGB') if rgb else im).save(path,optimize=True)

def main():
    square=artwork(1.12,VIOLET)  # launchers crop to a circle, so it stays inside one
    save(square,'web/notebooks-512.png',512);save(square,'web/notebooks-192.png',192);save(square,'docs/app-icon.png')
    save(square,'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png')
    # Ubuntu shows the file as it is, so its corners are rounded here.
    save(masked(artwork(1.3,VIOLET),'square'),'desktop/src/icon.png',512,rgb=False)
    res='android/app/src/main/res/mipmap-'
    for density,f in (('mdpi',1),('hdpi',1.5),('xhdpi',2),('xxhdpi',3),('xxxhdpi',4)):
        save(square,f'{res}{density}/ic_launcher.png',int(48*f));save(masked(square,'round'),f'{res}{density}/ic_launcher_round.png',int(48*f),rgb=False)
        save(artwork(.8),f'{res}{density}/ic_launcher_foreground.png',int(108*f),rgb=False)
if __name__=='__main__':main()
