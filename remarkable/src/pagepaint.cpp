#include "pagepaint.h"
#include <QPainterPath>
#include <QFontDatabase>
#include <QDir>
#include <QMap>
#include <QtMath>
#include <QRegularExpression>
#include <QFontMetricsF>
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
// Headings, lists, to-dos and bold or underlined words, laid out as in web/src/objects.js.
static void paintLines(QPainter &p,const QRectF &rect,double size,const QVariantMap &o){
 constexpr double head[]={1,1.7,1.35,1.12};
 struct Piece{QString text;QFont font;bool underline;double width;};
 const QFont base=p.font();const QColor ink=p.pen().color();const auto align=o["align"].toString();
 const double pad=qMax(2.,size*.22),inner=qMax(size*.25,rect.width()-pad*2);double top=pad;
 p.save();p.setRenderHint(QPainter::Antialiasing);
 for(const auto &v:o["lines"].toList()){
  const auto line=v.toMap();const int level=qBound(0,line["level"].toInt(),3),depth=line["depth"].toInt();const auto list=line["list"].toString();
  const double em=size*head[level],indent=list.isEmpty()?0:qMin(inner*.6,size*1.55*(depth+1)),room=inner-indent;
  const bool done=line["done"].toBool();QFont font=base;font.setPixelSize(qMax(1,qRound(em)));if(level)font.setBold(true);
  // Words into rows. A word wider than the box is divided.
  QList<QList<Piece>> rows{{}};double used=0;
  auto put=[&](const QString &text,const QFont &f,bool underline){
   const double w=QFontMetricsF(f).horizontalAdvance(text);if(used>0&&used+QFontMetricsF(f).horizontalAdvance(text.trimmed().isEmpty()?QString():QString(text).remove(QRegularExpression("\\s+$")))>room+.01){rows.append(QList<Piece>{});used=0;}
   rows.last().append({text,f,underline,w});used+=w;};
  for(const auto &r:line["runs"].toList()){
   const auto run=r.toMap();QFont f=font;if(run["bold"].toBool())f.setBold(true);const QFontMetricsF fm(f);const bool under=run["underline"].toBool();
   static const QRegularExpression word("\\S*\\s*");auto it=word.globalMatch(run["text"].toString());
   while(it.hasNext()){auto t=it.next().captured();if(t.isEmpty())continue;
    if(fm.horizontalAdvance(t.trimmed())<=room){put(t,f,under);continue;}
    for(const auto &c:t)put(QString(c),f,under);}
  }
  for(int i=0;i<rows.size();i++,top+=em*1.35){
   if(top+em>rect.height()+1)break;
   const QFontMetricsF fm(font);const double baseline=rect.y()+top+em*.17+em*fm.ascent()/qMax(1.,fm.ascent()+fm.descent()),left=rect.x()+pad+indent;
   double wide=0;for(const auto &x:rows[i])wide+=x.width;
   if(!i&&!list.isEmpty()){
    const double y=rect.y()+top;p.setPen(ink);p.setBrush(Qt::NoBrush);
    if(list=="number"){p.setFont(font);const auto mark=line["mark"].toString();p.drawText(QPointF(left-em*.4-fm.horizontalAdvance(mark),baseline),mark);}
    else if(list=="bullet"){p.setPen(QPen(ink,em*.07));if(depth%2==0)p.setBrush(ink);p.drawEllipse(QPointF(left-em*.8,y+em*.68),em*.14,em*.14);}
    else{
     const QRectF box(left-em*1.28,y+em*.2,em*.92,em*.92);const QColor plum("#4d418d");
     p.setPen(QPen(done?plum:ink,qMax(1.,em*.08),Qt::SolidLine,Qt::RoundCap,Qt::RoundJoin));if(done)p.setBrush(plum);p.drawRoundedRect(box,em*.16,em*.16);
     if(done){p.setBrush(Qt::NoBrush);p.setPen(QPen(Qt::white,em*.12,Qt::SolidLine,Qt::RoundCap,Qt::RoundJoin));p.drawPolyline(QPolygonF{box.topLeft()+QPointF(box.width()*.22,box.height()*.52),box.topLeft()+QPointF(box.width()*.43,box.height()*.73),box.topLeft()+QPointF(box.width()*.79,box.height()*.29)});}
    }
   }
   double x=!list.isEmpty()||align=="left"||align.isEmpty()?left:align=="center"?rect.x()+(rect.width()-wide)/2:rect.right()-pad-wide;const double from=x;
   p.setPen(ink);if(done)p.setOpacity(.55);
   for(const auto &part:rows[i]){p.setFont(part.font);p.drawText(QPointF(x,baseline),part.text);if(part.underline)p.fillRect(QRectF(x,rect.y()+top+em*1.1,part.width,qMax(1.,em*.055)),ink);x+=part.width;}
   if(done){p.fillRect(QRectF(from,rect.y()+top+em*.72,wide,qMax(1.,em*.06)),ink);p.setOpacity(1);}
  }
 }
 p.restore();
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
    if(o.contains("lines")&&columns.isEmpty())paintLines(*p,rect,qMax(1.,o["fontSize"].toDouble()*qMin(width(),height())),o);
    else if(columns.isEmpty()){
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
