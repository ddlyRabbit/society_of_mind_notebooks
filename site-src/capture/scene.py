import json,math
from pen import text,messy,line,circle,curve,preview,rng
A=595.28/841.89;R=12.4017/841.89
INK='#1c1e2a';BLUE='#7a4fc4';RED='#ff3b30';GREEN='#34c759';YEL='#ffcc00';PUR='#af52de'
W=.0024;y=lambda k:(k+.5)*R
def T(t,x,k,c=INK,s=.048):return text(t,x,y(k)-.002,s,color=c,width=W)
def obj(t,x,k,w,h,**o):return dict(text=t,x=x,y=y(k),w=w,h=h,opts=o)
def arrow(a,b,c=INK):
    an=math.atan2((b[1]-a[1])/A,b[0]-a[0]);L=.016;o=[line(a,b,color=c,width=W)]
    for d in(2.6,-2.6):o.append(line(b,(b[0]+L*math.cos(an+d),b[1]+L*A*math.sin(an+d)),color=c,width=W))
    return o
def rect(x0,y0,x1,y1,**k):return [line((x0,y0),(x1,y0),**k),line((x1,y0),(x1,y1),**k),line((x1,y1),(x0,y1),**k),line((x0,y1),(x0,y0),**k)]
def hatch(f,n,**k):return [line(*f(i/(n-1)),**k) for i in range(n)]
# ---- Backyard telescope, page 1
s=[]
s+=T('A 150 mm mirror, a cardboard tube, two weekends.',.08,8)
s+=T('Light comes in, bounces off the mirror,',.08,11)
s+=T('and meets at the eyepiece.',.08,13)
# ray diagram
ty0,ty1=y(19),y(27);tx0,tx1=.14,.80
s+=[line((tx0,ty0),(tx1,ty0),color=INK,width=.0034),line((tx0,ty1),(tx1,ty1),color=INK,width=.0034)]
s+=[curve(lambda t:(tx1-.012+.020*math.sin(math.pi*t),ty0+(ty1-ty0)*t),30,color=INK,width=.0044)]
mx,my=.30,(ty0+ty1)/2
s+=[line((mx-.022,my+.017),(mx+.022,my-.017),color=INK,width=.0040)]
ray=dict(color='#e08a00',width=.0026)
for yy in(ty0+.018,ty1-.018):
    s+=[line((.05,yy),(tx1-.002,yy),**ray)]
    s+=[line((tx1-.002,yy),(mx+(.012 if yy<my else -.012),my+(-.008 if yy<my else .008)),**ray)]
    s+=[line((mx+(.012 if yy<my else -.012),my+(-.008 if yy<my else .008)),(mx,ty0-.030),**ray)]
s+=rect(mx-.026,ty0-.030,mx+.026,ty0-.002,color=INK,width=.0030)
s+=T('eyepiece',.36,17,BLUE,.043)+arrow((.355,y(16.6)),(mx+.034,y(17.4)),BLUE)
s+=T('main mirror',.70,30.4,BLUE,.043)+arrow((.79,y(29)),(.80,y(27.6)),BLUE)
s+=T('little flat mirror',.12,30.4,BLUE,.043)+arrow((.26,y(29)),(.29,y(24.4)),BLUE)
s+=T('light',.05,18.2,'#c47700',.043)
s+=T('f/8 = 1200 mm. Long tube, forgiving mirror!',.08,34)
mark=[curve(lambda t:(.075+.225*t,y(33.55)+.0006*math.sin(6*t)),20,color=YEL,width=.026,tool='highlighter')]
p1=dict(strokes=s+mark,objects=[obj('# How it works',.075,3,.6,.045),
 obj('# Parts',.075,37,.5,.045),
 dict(cells=[['Part','Where from','Cost'],['Mirror, 150 mm f/8','Surplus lab sale','₹3,200'],['Cardboard tube, 1.3 m','Carpet shop','Free'],['Eyepiece, 25 mm','Astronomy club','₹900'],['Plywood for the base','Leftovers','Free']],widths=[.42,.36,.22],x=.08,y=y(41),w=.80,h=.14),
 obj('# This weekend',.075,53.5,.6,.045),
 obj('- [x] Sand the tube and paint the inside black\n- [x] Cut the base\n- [ ] Glue the mirror cell, leave overnight\n- [ ] Line up the little mirror with Meera',.08,57.5,.8,.12)])
# ---- page 2: moon
s=[];cx,cy,r=.40,y(23),.255
s+=[circle((cx,cy),r,color=INK,width=.0034)]
def term(t):a=-math.pi/2+math.pi*t;return (cx+.10*math.cos(a)*1.0,cy+r*A*math.sin(a))
s+=[curve(term,40,color=INK,width=.0024)]
for i in range(30):
    a=-math.pi/2+math.pi*(i+.7)/31;yy=cy+r*A*math.sin(a);xa=cx+.10*math.cos(a);xb=cx+r*math.cos(a)
    if xb-xa>.012:s+=[line((xa+.004,yy),(xb-.003,yy-.006),color='#45474F',width=.0021)]
def crater(x,yy,rr):
    o=[circle((x,yy),rr,color=INK,width=.0024)]
    for k in range(4):o.append(curve(lambda t,k=k:(x+(rr-.004-k*.004)*math.cos(1.9+2.3*t),yy+(rr-.004-k*.004)*A*math.sin(1.9+2.3*t)),10,color='#45474F',width=.0018))
    return o
s+=crater(.335,cy+.115,.022)+crater(.375,cy+.142,.030)+crater(.26,cy-.03,.020)+crater(.30,cy+.045,.012)+crater(.43,cy+.07,.014)+crater(.23,cy+.05,.012)
for a in(-2.5,-2.0,-1.4,-.8,2.7,2.2):s+=[line((.335+.028*math.cos(a),cy+.115+.028*A*math.sin(a)),(.335+.085*math.cos(a),cy+.115+.085*A*math.sin(a)),color='#8a8a90',width=.0018)]
for (x,yy,w,h) in((.27,cy-.095,.065,.036),(.37,cy-.105,.05,.028),(.42,cy-.045,.05,.03)):
    s+=[curve(lambda t:(x+w*(.9+.1*math.sin(7*t))*math.cos(6.3*t),yy+h*(.9+.1*math.cos(5*t))*math.sin(6.3*t)),40,color='#45474F',width=.0020)]
    for i in range(7):
        q=-.75+1.5*i/6;hw=w*math.sqrt(1-q*q)*.85;s+=[line((x-hw,yy+h*q),(x+hw,yy+h*q-.003),color='#8a8a90',width=.0017)]
s+=T('Tycho',.72,33.4,BLUE,.046)+arrow((.71,y(32.8)),(.365,cy+.117),BLUE)
s+=T('Clavius',.72,36.8,BLUE,.046)+arrow((.71,y(36.2)),(.415,cy+.146),BLUE)
s+=T('Copernicus',.70,19.4,BLUE,.046)+arrow((.69,y(19)),(.285,cy-.032),BLUE)
s+=T('Best view is along the shadow line,',.08,46)
s+=T('not when it is full.',.08,48)
s+=T('Next: catch Saturn before it sets',.08,52,PUR)
mark=[curve(lambda t:(.078+.50*t,y(45.55)+.0006*math.sin(6*t)),20,color='#34c759',width=.026,tool='highlighter')]
p2=dict(strokes=s+mark,objects=[obj('# First light',.075,3,.6,.045),obj('Saturday, 9:10 PM. Clear, a little wind. 48× with the 25 mm eyepiece.',.08,7,.8,.03)])
# live writing for the recording (page 3)
live=[]
live+=T('It worked. I can see the mountains',.08,8)
live+=T('on the edge of the Moon.',.08,10.4)
live+=[circle((.50,y(21)),.13,color=INK,width=.0030)]
live+=[curve(lambda t:(.50+.055*math.cos(-math.pi/2+math.pi*t),y(21)+.13*A*math.sin(-math.pi/2+math.pi*t)),24,color=INK,width=W)]
for i in range(12):
    a=-math.pi/2+math.pi*(i+.7)/13;yy=y(21)+.13*A*math.sin(a);xa=.50+.055*math.cos(a);xb=.50+.13*math.cos(a)
    if xb-xa>.012:live+=[line((xa+.003,yy),(xb-.003,yy-.005),color='#45474F',width=.002)]
live+=[circle((.43,y(23.4)),.016,color=INK,width=W),circle((.46,y(19)),.012,color=INK,width=W),circle((.41,y(20.4)),.009,color=INK,width=W)]
live+=T('shadows!',.70,17.6,BLUE,.046)+arrow((.695,y(17.4)),(.575,y(19.6)),BLUE)
read=[]
for i,l in enumerate(['Bring a red torch','warm gloves for everyone','the Moon sets after midnight']):read+=messy(l,.08,y(8+i*4),.062,seed=11+i,gap=.15)
# other notebooks
bread=T('Loaf 6: wetter dough, longer rest',.08,8)+T('Crumb much more open. Keep this one!',.08,10.6)
bx,by=.42,y(22);bread+=[curve(lambda t:(bx+.22*math.cos(math.pi+math.pi*t),by-.085*math.sin(math.pi*t)**.8),40,color=INK,width=.0032),curve(lambda t:(bx-.22+.44*t,by+.012*math.sin(math.pi*t)),30,color=INK,width=.0032)]
for i in range(5):bread+=[curve(lambda t,i=i:(bx-.14+.07*i+.03*t,by-.028-.035*t-.01*math.sin(math.pi*i/4)),8,color=INK,width=W)]
bread+=T('28 °C overnight',.70,16,RED,.044)+arrow((.75,y(17)),(.62,y(19)),RED)
star=T('Who has a third telescope?',.08,11.4)+T('Hot chocolate for sixty!',.08,20,PUR)+T('After nine: the Moon, then Saturn',.08,22.4)
scene=dict(notebooks=[
 dict(key='lake',title='Night at the lake',folder='Astronomy',pages=[dict(strokes=[],objects=[])]),
 dict(key='telescope',title='Backyard telescope',folder='Astronomy',pages=[p1,p2,dict(strokes=[],objects=[obj('# Second night',.075,3,.6,.045)])]),
 dict(key='read',title='Things to pack',folder='Astronomy',pages=[dict(strokes=read,objects=[])]),
 dict(key='bread',title='Sourdough trials',folder='Kitchen',pages=[dict(strokes=bread,objects=[obj('# Loaf 6',.075,3,.6,.045),obj('- Flour 500 g, water 380 g, salt 10 g\n- Starter fed at 7 AM\n- Four folds, half an hour apart',.08,28,.8,.09)])]),
 dict(key='star',title='School star party',folder='Astronomy',pages=[dict(strokes=star,objects=[obj('# Plan for the evening',.075,3,.7,.045),obj('Three telescopes, one field, about sixty children. Clouds are the only thing we cannot book.',.08,7,.8,.05)])]),
 dict(key='books',title='Books to read again',folder='Reading',pages=[dict(strokes=[],objects=[obj('# This winter',.075,3,.6,.045),obj('- [x] The one about lighthouses\n- [ ] The long one about whales\n- [ ] Poems, one a night',.08,7,.8,.09)])]),
 dict(key='bike',title='Bike rebuild',folder='Workshop',pages=[dict(strokes=[],objects=[obj('# Gearing',.075,3,.6,.045),obj('1. Measure the old chain\n2. Order a 38 tooth ring\n3. True the back wheel',.08,7,.8,.09)])])],
 live=live)
# annotations for the sample PDF (page 1)
pdf=[curve(lambda t:(.103+.425*t,.1905+.0005*math.sin(6*t)),20,color=YEL,width=.026,tool='highlighter')]
pdf+=text('use this on Saturday!',.62,.292,.044,color=RED,width=W)
pdf+=[circle((.334,.640),.037,color=RED,width=.0030)]
pdf+=text('Tycho. The rays start here',.60,.722,.040,color=BLUE,width=W)+arrow((.595,.713),(.375,.652),BLUE)
scene['pdf']=pdf
scene['paper']=text('try this with our photos',.385,.1615,.044,width=.0024)  # on the pasted paper
json.dump(scene,open('scene.json','w'),separators=(',',':'),ensure_ascii=False)
for n,p in(('p1',p1),('p2',p2)):preview(p['strokes'],n+'.png',700)
preview(live,'live.png',700)
import os;print(os.path.getsize('scene.json'),len(live),len(p1['strokes']))
from PIL import Image
a=[Image.open(f) for f in('p1.png','p2.png','live.png')];m=Image.new('RGB',(2100,a[0].height));[m.paste(i,(700*k,0)) for k,i in enumerate(a)];m.save('m.png')
