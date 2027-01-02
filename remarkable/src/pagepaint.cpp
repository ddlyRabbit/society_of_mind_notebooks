#include "pagepaint.h"
#include "graphite.h"
#include <QPaintEngine>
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
void PagePaint::stroke(QPainter &painter,QSizeF size,const QVariantMap &s){
 QPainter *p=&painter;auto width=[&]{return size.width();};auto height=[&]{return size.height();};
 auto pts=s.value("points").toList();if(pts.isEmpty())return;
 auto tool=s.value("tool").toString();auto color=QColor(s.value("color").toString());const double d=qMin(width(),height()),w=s.value("width").toDouble()*d;
 auto pos=[&](QVariant v){auto m=v.toMap();return QPointF(m["x"].toDouble()*width(),m["y"].toDouble()*height());};
 auto pressure=[](QVariant v){return v.toMap()["pressure"].toDouble();};
 p->save();p->setRenderHint(QPainter::Antialiasing);p->setOpacity(tool=="highlighter"?.30:tool=="marker"?.68:1.);
 if(tool=="pencil"){
  // On screen dot for dot. A PDF gets the line as a picture, finer than its points.
  const bool pdf=p->paintEngine()&&p->paintEngine()->type()==QPaintEngine::Pdf;const QSize page=pdf?Graphite::pdfPage(size):QSize(qRound(width()),qRound(height()));
  Graphite::Line line(s.value("width").toDouble(),page,color);line.add(pts);
  if(!line.box().isEmpty()){
   const auto box=line.box();if(!pdf)p->drawImage(box.topLeft(),line.image());
   else{p->setRenderHint(QPainter::LosslessImageRendering);const double sx=width()/page.width(),sy=height()/page.height();p->drawImage(QRectF(box.x()*sx,box.y()*sy,box.width()*sx,box.height()*sy),line.image());}
  }
  p->restore();return;
 }
 if(tool=="highlighter"||tool=="marker"){
  QPainterPath path(pos(pts.first()));for(int i=1;i<pts.size();i++)path.lineTo(pos(pts[i]));if(pts.size()==1)path.lineTo(pos(pts.first())+QPointF(.01,0));
  p->setPen(QPen(color,qMax(.5,w),Qt::SolidLine,Qt::RoundCap,Qt::RoundJoin));p->drawPath(path);
 }else{
  QPainterPath path;path.setFillRule(Qt::WindingFill);
  QPointF prior;double oldR=0;
  for(int i=0;i<pts.size();++i){
   const auto a=pos(pts[i]);
   const auto v=pressure(pts[i]);
   const double n=tool=="ballpoint"?.85+.3*v:tool=="fountain"?.2+1.75*qPow(v,1.15):qMax(.2,1.5*v);
   const double r=qMax(.5,w*n)/2.;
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
 p->restore();
}
// Tables on the companion apps store normalized column widths and use
// tabs between cells. A U+2028 is a line break within one cell.
static void paintTable(QPainter &p,const QRectF &rect,double foot,const QString &text,const QVariantList &columns){
 const auto foreground=p.pen();
 const double size=qMax(1,p.font().pixelSize()),padX=size*.35,padY=size*.22;
 const int flags=Qt::AlignTop|Qt::AlignLeft|Qt::TextWrapAnywhere|Qt::TextWordWrap;
 double y=rect.top();
 for(auto row:text.split('\n')){
  if(y>=foot)break;
  auto cells=row.split('\t');
  double height=size*1.35;
  for(int i=0;i<columns.size()&&i<cells.size();++i){
   cells[i].replace(QChar(0x2028),'\n');
   const double width=qMax(1.,columns[i].toDouble()*rect.width()-2*padX);
   height=qMax(height,p.boundingRect(QRectF(0,0,width,foot),flags,cells[i]).height());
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
// Typed text, laid out as in web/src/objects.js. It is measured once, at a size of its own, so that a note breaks into the same
// rows on every screen and in a PDF, and takes the height it was given when it was written.
namespace {
constexpr double MEASURE=100;
struct Piece{QString text;QFont font;bool underline;double x,width;QColor color;};
struct Row{int line,upto,level,depth;QString list,mark;bool done,first;double top,em,indent,wide;QList<Piece> pieces;};
struct Laid{QList<Row> rows;double pad,height,unit;}; // in units of a hundredth of the text size; unit: one of them on this page
QFont faceOf(const QVariantMap &o){
 static const QMap<QString,QString> fonts{{"calibri","Carlito"},{"handwriting","Caveat"},{"courierprime","Courier Prime"},{"patrickhand","Patrick Hand"},{"dancing","Dancing Script"},{"nunito","Nunito"},{"poppins","Poppins"},{"oswald","Oswald"},{"lora","Lora"},{"playfair","Playfair Display"},{"robotoslab","Roboto Slab"},{"mono","monospace"},{"serif","serif"},{"sans","sans-serif"}};
 QFont font;font.setFamily(fonts.value(o["fontFamily"].toString(),"sans-serif"));font.setBold(o["bold"].toBool());font.setItalic(o["italic"].toBool());return font;
}
Laid layText(const QVariantMap &o,QSizeF page){
 constexpr double head[]={1,1.7,1.35,1.12};
 Laid out;out.unit=o["fontSize"].toDouble()*qMin(page.width(),page.height())/MEASURE;out.pad=MEASURE*.22;double top=out.pad;
 const double inner=qMax(MEASURE*.25,o["w"].toDouble()*page.width()/qMax(1e-6,out.unit)-out.pad*2);
 QFont base=faceOf(o);base.setHintingPreference(QFont::PreferNoHinting);
 // Plain words come without lines: each one is then a line as it stands.
 auto lines=o["lines"].toList();if(!o.contains("lines"))for(const auto &text:o["text"].toString().split('\n'))lines.append(QVariantMap{{"runs",QVariantList{QVariantMap{{"text",text}}}}});
 for(int n=0;n<lines.size();n++){
  const auto line=lines[n].toMap();const int level=qBound(0,line["level"].toInt(),3),depth=line["depth"].toInt();const auto list=line["list"].toString();
  const double em=MEASURE*head[level],indent=list.isEmpty()?0:qMin(inner*.6,MEASURE*1.55*(depth+1)),room=inner-indent;
  QFont font=base;font.setPixelSize(qRound(em));if(level)font.setBold(true);
  int said=0;const auto fresh=[&](bool first){return Row{n,said,level,depth,list,line["mark"].toString(),line["done"].toBool(),first,0,em,indent,0,{}};};
  // Words into rows. A word wider than the box is divided.
  QList<Row> rows{fresh(true)};double used=0;
  QColor color;const auto put=[&](const QString &text,const QFont &f,bool underline,double width,double shown){
   if(used>0&&used+shown>room+.01){rows.append(fresh(false));used=0;}
   said+=text.size();auto &row=rows.last();row.em=qMax(row.em,double(f.pixelSize()));row.pieces.append({text,f,underline,used,width,color});row.upto=said;used+=width;if(shown>0)row.wide=used-width+shown;};
  for(const auto &r:line["runs"].toList()){
   const auto run=r.toMap();QFont f=font;color=QColor();
   if(!level){
    color=QColor(run["color"].toString());
    if(run.contains("fontFamily"))f.setFamily(faceOf(run).family());
    if(run.contains("fontSize"))f.setPixelSize(qMax(1,qRound(MEASURE*run["fontSize"].toDouble()/o["fontSize"].toDouble())));
   }
   if(run["bold"].toBool())f.setBold(true);const QFontMetricsF fm(f);const bool under=!level&&run["underline"].toBool();
   static const QRegularExpression word("\\S+|\\s+");auto words=run["text"].toString();for(auto &c:words)if(c=='\t'||c==QChar(0x2028)||c=='\r')c=' ';
   auto it=word.globalMatch(words);
   while(it.hasNext()){const auto t=it.next().captured();const double w=fm.horizontalAdvance(t);
    if(t.front().isSpace()){put(t,f,under,w,0);continue;}
    if(w<=room){put(t,f,under,w,w);continue;}
    for(qsizetype i=0;i<t.size();){const int step=t[i].isHighSurrogate()&&i+1<t.size()?2:1;const auto c=t.mid(i,step);const double cw=fm.horizontalAdvance(c);put(c,f,under,cw,cw);i+=step;}}
  }
  for(auto &row:rows){row.top=top;top+=row.em*1.35;out.rows.append(row);}
 }
 out.height=top+out.pad;return out;
}
// Painted to the foot of the page, also past its box: a note is never cut short while there is paper left.
void paintText(QPainter &p,QSizeF page,const QVariantMap &o){
 const auto laid=layText(o,page);const double u=laid.unit,pad=laid.pad*u,x0=o["x"].toDouble()*page.width(),y0=o["y"].toDouble()*page.height(),width=o["w"].toDouble()*page.width();
 const QColor ink(o["color"].toString());const auto align=o["align"].toString();
 p.save();p.setClipRect(QRectF(x0,y0,width,page.height()-y0),Qt::IntersectClip);p.setRenderHint(QPainter::Antialiasing);
 for(const auto &row:laid.rows){
  const double em=row.em*u,top=y0+row.top*u,left=x0+pad+row.indent*u,wide=row.wide*u;if(top>page.height())break;
  const auto sized=[&](QFont f){f.setHintingPreference(QFont::PreferDefaultHinting);f.setPixelSize(qMax(1,qRound(em)));return f;};
  QFont plain=faceOf(o);if(row.level)plain.setBold(true);plain=sized(plain);
  const QFontMetricsF fm(plain);const double baseline=top+em*.17+em*fm.ascent()/qMax(1.,fm.ascent()+fm.descent());
  if(row.first&&!row.list.isEmpty()){
   p.setPen(ink);p.setBrush(Qt::NoBrush);
   if(row.list=="number"){p.setFont(plain);p.drawText(QPointF(left-em*.4-fm.horizontalAdvance(row.mark),baseline),row.mark);}
   else if(row.list=="bullet"){p.setPen(QPen(ink,em*.07));if(row.depth%2==0)p.setBrush(ink);p.drawEllipse(QPointF(left-em*.8,top+em*.68),em*.14,em*.14);}
   else{
    const QRectF box(left-em*1.28,top+em*.2,em*.92,em*.92);const QColor plum("#4d418d");
    p.setPen(QPen(row.done?plum:ink,qMax(1.,em*.08),Qt::SolidLine,Qt::RoundCap,Qt::RoundJoin));if(row.done)p.setBrush(plum);p.drawRoundedRect(box,em*.16,em*.16);
    if(row.done){p.setBrush(Qt::NoBrush);p.setPen(QPen(Qt::white,em*.12,Qt::SolidLine,Qt::RoundCap,Qt::RoundJoin));p.drawPolyline(QPolygonF{box.topLeft()+QPointF(box.width()*.22,box.height()*.52),box.topLeft()+QPointF(box.width()*.43,box.height()*.73),box.topLeft()+QPointF(box.width()*.79,box.height()*.29)});}
   }
  }
  const double from=!row.list.isEmpty()||align=="left"||align.isEmpty()?left:align=="center"?x0+(width-wide)/2:x0+width-pad-wide;
  p.setPen(ink);if(row.done)p.setOpacity(.55);
  auto parts=row.pieces;
  // Words from right to left are put in order by the painter, so such a row is drawn as a whole.
  bool turned=false;for(const auto &part:parts)for(const auto &c:part.text)turned=turned||c.direction()==QChar::DirR||c.direction()==QChar::DirAL;
  if(turned){QList<Piece> whole;for(const auto &part:parts)if(!whole.isEmpty()&&whole.last().color==part.color&&whole.last().font==part.font&&whole.last().underline==part.underline){whole.last().text+=part.text;whole.last().width+=part.width;}else whole.append(part);parts=whole;}
  for(const auto &part:parts){const double x=from+part.x*u;auto fitted=sized(part.font);fitted.setPixelSize(qMax(1,qRound(part.font.pixelSize()*u)));p.setFont(fitted);p.setPen(part.color.isValid()?part.color:ink);if(!part.text.trimmed().isEmpty())p.drawText(QPointF(x,baseline),part.text);if(part.underline)p.fillRect(QRectF(x,top+em*1.1,part.width*u,qMax(1.,em*.055)),p.pen().color());}
  if(row.done){p.fillRect(QRectF(from,top+em*.72,wide,qMax(1.,em*.06)),ink);p.setOpacity(1);}
 }
 p.restore();
}
}
PagePaint::TextFit PagePaint::fitText(const QVariantMap &o,QSizeF page){
 TextFit fit;const auto laid=layText(o,page);if(laid.unit<=0||page.height()<=0)return fit;
 fit.height=laid.height*laid.unit/page.height();const double limit=(1-o["y"].toDouble())*page.height()/laid.unit-laid.pad;
 // One note holds at most 16000 characters, its marks included.
 int from=0,last=-1,before=0;for(const auto &row:laid.rows){
  if(row.line!=last){before+=from+24;from=0;last=row.line;}
  if(row.top+row.em*1.35>limit||before+row.upto>15000){fit.line=row.line;fit.at=from;break;}
  from=row.upto;
 }
 return fit;
}
void PagePaint::objects(QPainter &painter,QSizeF size,const QVariantList &items){
 QPainter *p=&painter;auto width=[&]{return size.width();};auto height=[&]{return size.height();};
 for(auto v:items){
  auto o=v.toMap();QRectF rect(o["x"].toDouble()*width(),o["y"].toDouble()*height(),o["w"].toDouble()*width(),o["h"].toDouble()*height());
  auto kind=o["kind"].toString();
  if(kind=="image"){
    auto image=o["image"].value<QImage>();if(!image.isNull())p->drawImage(rect,image);else{p->setPen(QColor("#777777"));p->drawRect(rect);p->drawText(rect,Qt::AlignCenter,"Image not cached");}
  }else if(kind=="text"){
    const auto columns=o["table"].toMap()["widths"].toList();
    if(columns.isEmpty()&&!o.contains("cleanup")){paintText(*p,size,o);continue;}
    p->save();if(columns.isEmpty())p->setClipRect(rect,Qt::IntersectClip);else p->setClipRect(QRectF(rect.x(),rect.y(),rect.width()+1,height()-rect.y()),Qt::IntersectClip);
    auto font=faceOf(o);font.setPixelSize(qMax(1,int(o["fontSize"].toDouble()*qMin(width(),height()))));p->setFont(font);p->setPen(QColor(o["color"].toString()));
    if(columns.isEmpty()){
     const auto align=o["align"].toString();
     int flags=Qt::TextWordWrap|Qt::AlignTop|(align=="center"?Qt::AlignHCenter:align=="right"?Qt::AlignRight:Qt::AlignLeft);
     p->drawText(rect.adjusted(2,2,-2,-2),flags,o["text"].toString());
    }else paintTable(*p,rect,height(),o["text"].toString(),columns);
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
