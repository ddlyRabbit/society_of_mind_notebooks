"""Draw the Notebooks icon and write every size of it. Requires Pillow.

The same mark as on notebooks.societyofmind.co: a cream notebook with a lavender page
behind it, on violet. docs/app-icon.svg is the same drawing for anything larger.
"""
from pathlib import Path
from PIL import Image, ImageDraw
ROOT=Path(__file__).resolve().parent.parent
VIOLET='#57449C';CREAM='#F8F2EA';LAVENDER='#D9D1F0';SPINE='#8070BB';LINE='#A19AB0';PAGE='#F1E7DE';N=1024;S=4
FRONT,BACK=(250,220,695,751,60),(288,264,729,797,64)          # left, top, right, bottom, corner
BINDING=(296,247,316,726,8);LINES=[(360,y,597,y+13,6) for y in (340,415,490)]
INK=[(365,606),(421,551),(470,608),(556,545),(612,581)];INK_WIDTH=24
MIDDLE=((250+729)/2,(220+797)/2)

def svg():
    r=lambda b,c:f'<rect x="{b[0]}" y="{b[1]}" width="{b[2]-b[0]}" height="{b[3]-b[1]}" rx="{b[4]}" fill="{c}"/>'
    return '\n'.join([f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {N} {N}" role="img" aria-label="Notebooks">',f'<rect width="{N}" height="{N}" fill="{VIOLET}"/>',r(BACK,LAVENDER),r(FRONT,CREAM),r(BINDING,SPINE),*(r(b,LINE) for b in LINES),
        f'<polyline points="{" ".join(f"{x},{y}" for x,y in INK)}" fill="none" stroke="{VIOLET}" stroke-width="{INK_WIDTH}" stroke-linejoin="round"/>','</svg>',''])
def artwork(scale=1.0,background=None,centred=False,plain=False):
    """scale enlarges the notebook around its own middle; plain is the one-colour shape for themed icons."""
    im=Image.new('RGBA',(N*S,N*S),background or (0,0,0,0));d=ImageDraw.Draw(im);to=(N/2,N/2) if centred else MIDDLE
    at=lambda x,y:((to[0]+(x-MIDDLE[0])*scale)*S,(to[1]+(y-MIDDLE[1])*scale)*S)
    def box(b,colour,grow=0):d.rounded_rectangle((*at(b[0]-grow,b[1]-grow),*(v-1 for v in at(b[2]+grow,b[3]+grow))),radius=(b[4]+grow)*scale*S,fill=colour)
    white,clear='#FFFFFF',(0,0,0,0)
    box(BACK,white if plain else LAVENDER)
    if plain:box(FRONT,clear,18)
    box(FRONT,white if plain else CREAM);box(BINDING,clear if plain else SPINE)
    for b in LINES:box(b,clear if plain else LINE,4 if plain else 0)
    d.line([at(*p) for p in INK],fill=clear if plain else VIOLET,width=round(INK_WIDTH*scale*S),joint='curve')
    return im.resize((N,N),Image.Resampling.LANCZOS)
def masked(im,shape,radius=225):
    m=Image.new('L',(N*2,N*2));d=ImageDraw.Draw(m)
    d.ellipse((0,0,N*2-1,N*2-1),fill=255) if shape=='round' else d.rounded_rectangle((0,0,N*2-1,N*2-1),radius=radius*2,fill=255)
    out=im.copy();out.putalpha(m.resize((N,N),Image.Resampling.LANCZOS));return out
def save(im,path,size=N,rgb=True):
    path=ROOT/path;path.parent.mkdir(parents=True,exist_ok=True);im=im if size==N else im.resize((size,size),Image.Resampling.LANCZOS)
    (im.convert('RGB') if rgb else im).save(path,optimize=True)

def main():
    square=artwork(1,VIOLET);(ROOT/'docs/app-icon.svg').write_text(svg())
    save(square,'web/notebooks-512.png',512);save(square,'web/notebooks-192.png',192);save(square,'docs/app-icon.png')
    save(square,'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png')
    # Ubuntu shows the file as it is, so its corners are rounded here.
    rounded=masked(artwork(1.2,VIOLET,True),'square');save(rounded,'desktop/src/icon.png',512,rgb=False)
    # A Mac wants the same shape with room around it.
    mac=Image.new('RGBA',(N,N),(0,0,0,0));small=rounded.resize((824,824),Image.Resampling.LANCZOS);mac.paste(small,(100,100),small);save(mac,'desktop/resources/icon-mac.png',N,rgb=False)
    # The Microsoft Store and the Start menu of a copy from there. Only the shape itself on the taskbar.
    tile='desktop/resources/appx/'
    for name,size in (('StoreLogo',50),('Square44x44Logo',44),('Square150x150Logo',150),('SmallTile',71),('LargeTile',310)):
        for scale in (100,200):save(square,f'{tile}{name}.scale-{scale}.png',size*scale//100)
    for size in (16,24,32,48,256):
        for form in ('unplated','lightunplated'):save(rounded,f'{tile}Square44x44Logo.targetsize-{size}_altform-{form}.png',size,rgb=False)
    for scale in (100,200):
        wide=Image.new('RGB',(310*scale//100,150*scale//100),VIOLET);small=square.resize((wide.height,)*2,Image.Resampling.LANCZOS).convert('RGB');wide.paste(small,((wide.width-wide.height)//2,0));wide.save(ROOT/f'{tile}Wide310x150Logo.scale-{scale}.png',optimize=True)
    res='android/app/src/main/res/'
    for density,f in (('mdpi',1),('hdpi',1.5),('xhdpi',2),('xxhdpi',3),('xxxhdpi',4)):
        to=f'{res}mipmap-{density}/ic_launcher'
        save(square,to+'.png',int(48*f));save(masked(artwork(1,VIOLET,True),'round'),to+'_round.png',int(48*f),rgb=False)
        # A launcher may crop this to the middle two thirds, and to a circle.
        save(artwork(.76,None,True),to+'_foreground.png',int(108*f),rgb=False);save(artwork(.76,None,True,True),to+'_monochrome.png',int(108*f),rgb=False)
    # The start screens: the icon on the app's own background.
    save(rounded,res+'drawable-xxxhdpi/splash_logo.png',384,rgb=False)
    screen=Image.new('RGB',(2732,2732),PAGE);logo=rounded.resize((400,400),Image.Resampling.LANCZOS);screen.paste(logo,(1166,1166),logo)
    for name in ('splash-2732x2732','splash-2732x2732-1','splash-2732x2732-2'):screen.save(ROOT/f'ios/App/App/Assets.xcassets/Splash.imageset/{name}.png',optimize=True)
if __name__=='__main__':main()
