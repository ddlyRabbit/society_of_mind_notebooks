"""Regenerate the original geometric notebook icon. Requires Pillow."""
from PIL import Image, ImageDraw
from pathlib import Path
root=Path(__file__).resolve().parent.parent
def foreground():
    img=Image.new('RGBA',(1024,1024),(0,0,0,0)); d=ImageDraw.Draw(img)
    ink='#F8F2EA'; light='#D9D1F0'
    d.rounded_rectangle((288,264,728,796),radius=64,fill=light)
    d.rounded_rectangle((250,220,694,750),radius=60,fill=ink)
    d.rounded_rectangle((296,247,315,725),radius=8,fill='#8070BB')
    for y in (340,415,490):
        d.rounded_rectangle((360,y,596,y+12),radius=6,fill='#A19AB0')
    d.line([(365,606),(421,551),(470,608),(556,545),(612,581)],fill='#57449C',width=24,joint='curve')
    return img
fg=foreground()
base=Image.new('RGBA',(1024,1024),'#57449C');base.alpha_composite(fg)
base.convert('RGB').save(root/'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png')
res=root/'android/app/src/main/res'
for density,f in [('mdpi',1),('hdpi',1.5),('xhdpi',2),('xxhdpi',3),('xxxhdpi',4)]:
    directory=res/f'mipmap-{density}'
    s=int(48*f); a=int(108*f)
    base.resize((s,s),Image.Resampling.LANCZOS).convert('RGB').save(directory/'ic_launcher.png')
    round_icon=base.copy();mask=Image.new('L',(1024,1024));ImageDraw.Draw(mask).ellipse((0,0,1023,1023),fill=255);round_icon.putalpha(mask)
    round_icon.resize((s,s),Image.Resampling.LANCZOS).save(directory/'ic_launcher_round.png')
    fg.resize((a,a),Image.Resampling.LANCZOS).save(directory/'ic_launcher_foreground.png')
base.convert('RGB').save(root/'docs/app-icon.png')
