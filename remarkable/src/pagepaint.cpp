#include "pagepaint.h"
#include <QPainterPath>
#include <QFontDatabase>
#include <QDir>
#include <QMap>
#include <QtMath>
void PagePaint::registerFonts(){
 QDir dir(":/som-fonts");for(auto name:dir.entryList({"*.ttf"},QDir::Files))QFontDatabase::addApplicationFont(dir.filePath(name));
}
void PagePaint::paper(QPainter &p,QSizeF size,const QString &style,const QVariantMap &meta){
 QColor background=meta.value("color",style=="blackboard"?"#27322f":"#fffdf8").toString();if(!background.isValid())background=Qt::white;
 p.fillRect(QRectF(QPointF(0,0),size),background);
 p.setPen(QPen(style=="blackboard"?QColor("#7b8c83"):QColor("#c2c8ce"),qMax(.4,size.width()/1000)));
 // Use the same whole row and column counts as web/src/paper.js. Otherwise
 // the rules drift away from existing handwriting towards the page edges.
 const double w=size.width(),h=size.height();
 if(w<=0||h<=0)return;
 const double scale=w/qMax(1.,meta.value("width",595.28).toDouble());
 const double spacing=meta.value("spacing",595.28/48.).toDouble();
 const double mark=qMax(2.,scale*qMin(16.9,spacing));
 const double row=h/qMax(1,qRound(h/mark)),col=w/qMax(1,qRound(w/mark));
 if(style=="ruled"||style=="grid")for(double y=row/2;y<h;y+=row)p.drawLine(QPointF(0,y),QPointF(w,y));
 if(style=="grid")for(double x=col/2;x<w;x+=col)p.drawLine(QPointF(x,0),QPointF(x,h));
 if(style=="dot")for(double y=row/2;y<h;y+=row)for(double x=col/2;x<w;x+=col)p.drawPoint(QPointF(x,y));
 const double margin=meta.contains("margin")?scale*meta["margin"].toDouble():w/16;
 const double step=qMax(2.,meta.contains("spacing")?scale*spacing:w/24);
 if(style=="cornell"){
  for(double y=margin;y<h-margin;y+=step)p.drawLine(QPointF(margin,y),QPointF(w-margin,y));
  p.drawLine(QPointF(w*.29,margin),QPointF(w*.29,h*.8));
  for(double y:{h*.8,margin*1.8})p.drawLine(QPointF(margin,y),QPointF(w-margin,y));
 }
 if(style=="music")for(double y=margin+step;y<h-margin-2*step;y+=step*3.5)for(int i=0;i<5;i++)p.drawLine(QPointF(margin,y+i*step*.32),QPointF(w-margin,y+i*step*.32));
 if(style=="isometric"){
  p.save();
  p.setClipRect(QRectF(margin,margin,w-2*margin,h-2*margin),Qt::IntersectClip);
  for(double y=margin;y<h+margin;y+=step*qSqrt(3.)/2)p.drawLine(QPointF(margin,y),QPointF(w-margin,y));
  const double offset=(h-2*margin)/qSqrt(3.);
  for(double x=-h;x<w+h;x+=step){
   p.drawLine(QPointF(x,margin),QPointF(x+offset,h-margin));
   p.drawLine(QPointF(x,margin),QPointF(x-offset,h-margin));
  }
  p.restore();
 }
}
// Mirror the shared ink renderer. Keep the upright tip fine. Beyond
// normal writing angles the side of the lead creates a broad, soft band.
// Pressure expands the darker inner layers. Fill each layer only once
// so slow, densely sampled strokes do not turn into a series of dark dots.
double PagePaint::graphiteRadius(double width,const QVariantMap &point,int layer){
 const double p=point.value("pressure").toDouble();
 double t=qBound(0.,(point.value("tilt").toDouble()-30.)/65.,1.);
 t=t*t*(3.-2.*t);
 const double outer=qMax(.5,width*(.45+.8*p+t*(2.8+2.*p)));
 const double factor=layer==0?1.:layer==1?.55+.4*p-.28*t:.12+.70*p-.10*t;
 return outer*factor/2.;
}
void PagePaint::stroke(QPainter &painter,QSizeF size,const QVariantMap &s){
 QPainter *p=&painter;auto width=[&]{return size.width();};auto height=[&]{return size.height();};
 auto pts=s.value("points").toList();if(pts.isEmpty())return;
 auto tool=s.value("tool").toString();auto color=QColor(s.value("color").toString());const double d=qMin(width(),height()),w=s.value("width").toDouble()*d;
 auto pos=[&](QVariant v){auto m=v.toMap();return QPointF(m["x"].toDouble()*width(),m["y"].toDouble()*height());};
 auto pressure=[](QVariant v){return v.toMap()["pressure"].toDouble();};
 p->save();p->setRenderHint(QPainter::Antialiasing);p->setOpacity(tool=="highlighter"?.30:tool=="marker"?.68:tool=="pencil"?.72:1.);
 if(tool=="highlighter"||tool=="marker"){
  QPainterPath path(pos(pts.first()));for(int i=1;i<pts.size();i++)path.lineTo(pos(pts[i]));if(pts.size()==1)path.lineTo(pos(pts.first())+QPointF(.01,0));
  p->setPen(QPen(color,qMax(.5,w),Qt::SolidLine,Qt::RoundCap,Qt::RoundJoin));p->drawPath(path);
 }else{
  const bool graphite=tool=="pencil"&&pts.first().toMap().contains("tilt");
  if(graphite)p->setOpacity(graphiteOpacity);
  for(int layer=0;layer<(graphite?3:1);++layer){
   QPainterPath path;path.setFillRule(Qt::WindingFill);
   QPointF prior;double oldR=0;
   for(int i=0;i<pts.size();++i){
    const auto a=pos(pts[i]);
    const auto v=pressure(pts[i]);
    const double n=tool=="ballpoint"?.85+.3*v:tool=="fountain"?.2+1.75*qPow(v,1.15):tool=="pencil"?.45+.8*v:qMax(.2,1.5*v);
    const double r=graphite?graphiteRadius(w,pts[i].toMap(),layer):qMax(.5,w*n)/2.;
    path.addEllipse(a,r,r);
    const auto delta=a-prior;const double len=std::hypot(delta.x(),delta.y());
    if(i&&len>0){
     const QPointF normal(delta.y()/len,-delta.x()/len);
     path.addPolygon(QPolygonF{prior+normal*oldR,a+normal*r,a-normal*r,prior-normal*oldR});
     path.closeSubpath();
    }
    prior=a;oldR=r;
   }
   p->fillPath(path,color);
  }
 }
 p->restore();
}
// Tables on the companion apps store normalized column widths and use
// tabs between cells. A U+2028 is a line break within one cell.
static void paintTable(QPainter &p,const QRectF &rect,const QString &text,const QVariantList &columns){
 const auto foreground=p.pen();
 const double size=qMax(1,p.font().pixelSize()),padX=size*.35,padY=size*.22;
 const int flags=Qt::AlignTop|Qt::AlignLeft|Qt::TextWrapAnywhere|Qt::TextWordWrap;
 double y=rect.top();
 for(auto row:text.split('\n')){
  if(y>=rect.bottom())break;
  auto cells=row.split('\t');
  double height=size*1.35;
  for(int i=0;i<columns.size()&&i<cells.size();++i){
   cells[i].replace(QChar(0x2028),'\n');
   const double width=qMax(1.,columns[i].toDouble()*rect.width()-2*padX);
   height=qMax(height,p.boundingRect(QRectF(0,0,width,rect.height()),flags,cells[i]).height());
  }
  height+=2*padY;
  double x=rect.x();
  for(int i=0;i<columns.size();++i){
   QRectF cell(x,y,columns[i].toDouble()*rect.width(),height);
   p.setPen(QPen(QColor("#93959c"),qMax(.5,size*.06)));p.drawRect(cell);
   p.setPen(foreground);
   if(i<cells.size())p.drawText(cell.adjusted(padX,padY,-padX,-padY),flags,cells[i]);
   x+=cell.width();
  }
  y+=height;
 }
}
void PagePaint::objects(QPainter &painter,QSizeF size,const QVariantList &items){
 QPainter *p=&painter;auto width=[&]{return size.width();};auto height=[&]{return size.height();};
 for(auto v:items){
  auto o=v.toMap();QRectF rect(o["x"].toDouble()*width(),o["y"].toDouble()*height(),o["w"].toDouble()*width(),o["h"].toDouble()*height());
  auto kind=o["kind"].toString();
  if(kind=="image"){
    auto image=o["image"].value<QImage>();if(!image.isNull())p->drawImage(rect,image);else{p->setPen(QColor("#777777"));p->drawRect(rect);p->drawText(rect,Qt::AlignCenter,"Image not cached");}
  }else if(kind=="text"){
    p->save();p->setClipRect(rect);QFont font=QFont();
    auto face=o["fontFamily"].toString();static QMap<QString,QString> fonts{{"calibri","Carlito"},{"handwriting","Caveat"},{"courierprime","Courier Prime"},{"patrickhand","Patrick Hand"},{"dancing","Dancing Script"},{"nunito","Nunito"},{"poppins","Poppins"},{"oswald","Oswald"},{"lora","Lora"},{"playfair","Playfair Display"},{"robotoslab","Roboto Slab"},{"mono","monospace"},{"serif","serif"},{"sans","sans-serif"}};font.setFamily(fonts.value(face,"sans-serif"));
    font.setPixelSize(qMax(1,int(o["fontSize"].toDouble()*qMin(width(),height()))));font.setBold(o["bold"].toBool());font.setItalic(o["italic"].toBool());p->setFont(font);p->setPen(QColor(o["color"].toString()));
    const auto columns=o["table"].toMap()["widths"].toList();
    if(columns.isEmpty()){
     const auto align=o["align"].toString();
     int flags=Qt::TextWordWrap|Qt::AlignTop|(align=="center"?Qt::AlignHCenter:align=="right"?Qt::AlignRight:Qt::AlignLeft);
     p->drawText(rect.adjusted(2,2,-2,-2),flags,o["text"].toString());
    }else paintTable(*p,rect,o["text"].toString(),columns);
    p->restore();
  }else if(kind=="audio"){p->setPen(QColor("#666666"));p->drawRect(rect);p->drawText(rect,Qt::AlignCenter,"Audio available on companion device");}
  const auto caption=o["caption"].toString();
  if(!caption.isEmpty()){
   p->save();
   QFont font("Carlito");
   const double px=qMax(1.,.0145*qMin(width(),height()));
   font.setPixelSize(qRound(px));p->setFont(font);p->setPen(QColor("#51515a"));
   const auto y=rect.bottom()+px*.45;
   if(y<height())p->drawText(QRectF(rect.x(),y,rect.width(),height()-y),Qt::AlignHCenter|Qt::AlignTop|Qt::TextWordWrap,caption);
   p->restore();
  }
 }
}
