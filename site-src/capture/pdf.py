import fitz
d=fitz.open();F='/home/claude/society_of_mind_notebooks/web/fonts/'
def pg(h,body,fig=None,n=1):
    p=d.new_page(width=595.28,height=841.89);p.insert_font('L',F+'Lora.ttf');p.insert_font('P',F+'Poppins-Bold.ttf');p.insert_font('R',F+'Poppins-Regular.ttf')
    p.insert_text((62,86),h,fontname='P',fontsize=25,color=(.11,.12,.16));y=118
    for t in body:
        for l in t.split('\n'):p.insert_text((62,y),l,fontname='L',fontsize=12.2,color=(.18,.19,.24));y+=19
        y+=9
    if fig:fig(p)
    p.insert_text((62,800),'Riverside Astronomy Club, sample handout',fontname='R',fontsize=8.5,color=(.45,.45,.5));p.insert_text((520,800),str(n),fontname='R',fontsize=8.5,color=(.45,.45,.5))
def moon(p):
    c=fitz.Point(220,440);s=p.new_shape();s.draw_circle(c,150);s.finish(fill=(.87,.86,.83),color=(.5,.5,.52),width=1)
    for x,y,rx,ry in((165,360,52,36),(232,345,40,30),(275,395,34,30),(140,420,40,46)):s.draw_oval(fitz.Rect(x-rx,y-ry,x+rx,y+ry));s.finish(fill=(.72,.71,.70),color=None)
    for x,y,r in((200,459+0,9),(199,553-94+80,13),(222,560,18),(172,470,8),(262,500,8),(300,455,7),(150,500,6),(250,440,5)):s.draw_circle(fitz.Point(x,y),r);s.finish(fill=(.80,.79,.77),color=(.55,.55,.57),width=.8)
    s.commit()
    p.insert_font('R',F+'Poppins-Regular.ttf')
    for t,x,y in(('Sea of Rains',395,345),('Sea of Serenity',395,372),('Copernicus',395,430)):p.insert_text((x,y),t,fontname='R',fontsize=10.5,color=(.2,.2,.28))
    for a,b in(((390,342),(188,352)),((390,369),(250,345)),((390,427),(176,466))):p.draw_line(a,b,color=(.4,.4,.5),width=.7)
    p.insert_text((62,640),'What to look for first',fontname='P' if False else 'R',fontsize=14,color=(.11,.12,.16))
    y=664
    for l in('Start at the shadow line and move slowly toward the bright side.','Count the bright rays around the big crater near the bottom.','Come back an hour later. The shadows will have moved.'):
        p.insert_font('L',F+'Lora.ttf');p.insert_text((62,y),l,fontname='L',fontsize=12.2,color=(.18,.19,.24));y+=22
pg('Observing the Moon',['You do not need a big telescope. Any small one, held steady, will show\nyou craters, mountains and the flat dark plains called seas.','The best place to look is the line between day and night. Down there the\nSun is low, so every hill throws a long shadow and the ground looks deep.','A full Moon is bright but flat. Go a few days before or after it.'],moon,1)
pg('A first evening',['Let your eyes get used to the dark for twenty minutes.','Begin with the lowest power, find the Moon, then change the eyepiece.','Draw what you see. A quick sketch makes you notice far more.'],None,2)
d.save('moon.pdf');d[0].get_pixmap(dpi=80).save('moon.png');print(len(d))
