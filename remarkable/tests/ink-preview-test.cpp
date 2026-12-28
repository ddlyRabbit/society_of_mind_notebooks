#include "inkcanvas.h"
#include "pagepaint.h"
#include <QGuiApplication>
#include <QPainter>
#include <QElapsedTimer>
#include <QDebug>
#include <algorithm>
#include <cmath>
namespace {
QImage render(InkCanvas &canvas){
 QImage img(int(canvas.width()),int(canvas.height()),QImage::Format_RGB32);img.fill(Qt::white);
 QPainter p(&img);canvas.paint(&p);p.end();return img;
}
QVariantMap stroke(QString id, double x, double y){
 QVariantList points;for(int i=0;i<24;i++)points.append(QVariantMap{{"x",x+i*.001},{"y",y+std::sin(i*.3)*.005},{"pressure",.65}});
 return {{"id",id},{"tool","pen"},{"color","#000000"},{"width",.0032},{"points",points}};
}
bool almostDark(QRgb px){return qRed(px)<70&&qGreen(px)<70&&qBlue(px)<70;}
}
int main(int argc,char **argv){
 QGuiApplication app(argc,argv);
 // Web paper fits whole rows on each sheet. The last of the 10 rows for
 // this fixture is centred at y=95 rather than y=99.75.
 {
  QImage img(200,100,QImage::Format_RGB32);QPainter painter(&img);
  PagePaint::paper(painter,img.size(),"ruled",{{"width",200},{"spacing",10.5},{"color","#ffffff"}});
  if(qRed(img.pixel(20,95))==255||qRed(img.pixel(20,99))!=255)return 8;
  painter.fillRect(img.rect(),Qt::white);
  QVariantMap table{{"kind","text"},{"text","A\tB"},{"fontSize",.12},{"color","#000000"},
    {"x",.1},{"y",.1},{"w",.8},{"h",.4},{"caption","Caption"},
    {"table",QVariantMap{{"widths",QVariantList{.25,.75}}}}};
  PagePaint::objects(painter,img.size(),{table});painter.end();
  bool caption=false;for(int y=50;y<100;y++)for(int x=0;x<200;x++)caption|=qRed(img.pixel(x,y))<255;
  if(!caption||qRed(img.pixel(60,15))==255)return 9;
 }
 InkCanvas canvas;canvas.setWidth(1404);canvas.setHeight(1872);
 QVariantList original;for(int i=0;i<300;i++)original.append(stroke(QString::number(i),.08+(i%12)*.07,.42+(i/12)*.02));
 canvas.setStrokes(original);const auto initial=render(canvas);QVariantMap completed;QObject::connect(&canvas,&InkCanvas::strokeFinished,&canvas,[&](QVariantMap s){completed=s;auto list=canvas.strokes();s["id"]="new-stroke";list.append(s);canvas.setStrokes(list);});
 // 1,200 pressure samples and 300 paint frames. Full page paints on purpose:
 // this isolates CPU path cost from physical display update scheduling.
 QVector<double> timings;QElapsedTimer total;total.start();canvas.beginStylus({100,200},.2);
 for(int i=1;i<1200;i++){QElapsedTimer timer;timer.start();canvas.moveStylus({100+i*.7,200+39*std::sin(i*.027)},.15+.8*(.5+.5*std::sin(i*.019)));if(i%4==3){auto frame=render(canvas);Q_UNUSED(frame);timings.append(timer.nsecsElapsed()/1e6);}}
 auto active=render(canvas);if(!almostDark(active.pixel(100,200)))return 1;
 canvas.endStylus();const auto settled=render(canvas);
 if(completed.value("points").toList().size()!=1200)return 2;
 // Canonical committed raster must exactly match full re-render with the same
 // immutable vector data, including varied pressure; no geometry loss.
 QImage expected(1404,1872,QImage::Format_RGB32);expected.fill(Qt::white);
 {QPainter p(&expected);p.setRenderHint(QPainter::Antialiasing);PagePaint::paper(p,expected.size(),"ruled",{});for(auto v:canvas.strokes())PagePaint::stroke(p,expected.size(),v.toMap());}
 if(settled!=expected){qWarning()<<"Canonical committed raster mismatch";return 3;}
 // Cancelled pen preview must leave settled ink byte-for-byte unchanged.
 canvas.beginStylus({100,350},.9);canvas.moveStylus({300,360},.7);if(render(canvas)==settled)return 4;canvas.cancelStylus();if(render(canvas)!=settled)return 5;
 // Marker overlaps must remain translucent, with identical committed vector
 // output. Use a line with repeated passes to expose repeated alpha stacking.
 canvas.setProperty("tool","highlighter");canvas.setProperty("color",QColor("#ffcc00"));canvas.beginStylus({100,480},.7);canvas.moveStylus({400,480},.7);canvas.moveStylus({100,480},.7);canvas.moveStylus({400,480},.7);
 auto marker=render(canvas);auto pixel=marker.pixel(250,480);if(qRed(pixel)<230||qBlue(pixel)<125||qBlue(pixel)>220){qWarning()<<"Marker opacity is wrong"<<QColor(pixel);return 6;}
 canvas.endStylus();QImage markerExpected(1404,1872,QImage::Format_RGB32);markerExpected.fill(Qt::white);{QPainter p(&markerExpected);p.setRenderHint(QPainter::Antialiasing);PagePaint::paper(p,markerExpected.size(),"ruled",{});for(auto v:canvas.strokes())PagePaint::stroke(p,markerExpected.size(),v.toMap());}if(render(canvas)!=markerExpected)return 7;
 // Fixed pressure, changing tilt. Fixed tilt, changing pressure.
 InkCanvas lead;lead.setWidth(1404);lead.setHeight(1000);
 lead.setProperty("paper","blank");lead.setProperty("tool","pencil");
 lead.setProperty("paperMeta",QVariantMap{{"color","#ffffff"}});
 QObject::connect(&lead,&InkCanvas::strokeFinished,&lead,[&](QVariantMap stroke){completed=stroke;lead.appendStroke(stroke);});
 auto thickness=[](const QImage &img,int x,int y){
  int count=0;for(int i=y-20;i<=y+20;i++)count+=qRed(img.pixel(x,i))<220;
  return count;
 };
 lead.beginStylus({100,100},.5,0);lead.moveStylus({250,100},.5,0);
 lead.moveStylus({450,100},.5,1);lead.moveStylus({650,100},.5,1);
 auto live=render(lead);lead.endStylus();auto saved=render(lead);
 if(live!=saved)return 18; // nothing changes when the pen is lifted
 for(const auto &frame:{live,saved}){
  if(thickness(frame,180,100)<1||thickness(frame,550,100)<3*thickness(frame,180,100))return 10;
  // Averaged along the line, because the paper has a grain: darkest in the middle, and no step on the way out.
  QVector<double> rows;for(int y=85;y<116;y++){double sum=0;for(int x=480;x<640;x++)sum+=255-qRed(frame.pixel(x,y));rows.append(sum/160);}
  const double most=*std::max_element(rows.begin(),rows.end());if(rows[15]<.9*most||rows[15]<=rows[21])return 11;
  for(int i=1;i<rows.size();i++)if(std::abs(rows[i]-rows[i-1])>.3*most){qWarning()<<"A step in the pencil's shade"<<rows;return 16;}
  double spread=0,mean=0;for(int x=480;x<640;x++)mean+=qRed(frame.pixel(x,100))/160.;for(int x=480;x<640;x++)spread+=std::pow(qRed(frame.pixel(x,100))-mean,2)/160;if(spread<4){qWarning()<<"No grain"<<spread;return 17;}
 }
 if(completed["tool"]!="pencil"||completed["points"].toList().last().toMap()["tilt"].toInt()!=100)return 12;
 lead.beginStylus({100,180},.05,.95);lead.moveStylus({250,180},.05,.95);
 lead.moveStylus({450,180},1,.95);lead.moveStylus({650,180},1,.95);
 lead.endStylus();auto dark=render(lead);
 if(thickness(dark,550,180)<=thickness(dark,180,180))return 13;
 {const auto shade=[&](int x,int y){double sum=0;for(int i=0;i<60;i++)sum+=qRed(dark.pixel(x+i,y));return sum/60;};if(shade(520,184)>=shade(150,184))return 13;}
 lead.beginStylus({100,220},.9,1);lead.moveStylus({700,220},.7,1);
 if(render(lead)==dark)return 14;lead.cancelStylus();if(render(lead)!=dark)return 15;
 QVector<double> shades;
 lead.beginStylus({100,300},.25,0);
 for(int i=1;i<1200;i++){
  QElapsedTimer t;t.start();
  lead.moveStylus({100+i*.8,300+30*std::sin(i*.025)},.5+.45*std::sin(i*.02),i/1200.);
  if(i%4==3){const auto img=render(lead);Q_UNUSED(img);shades.append(t.nsecsElapsed()/1e6);}
 }
 lead.endStylus();render(lead);
 std::sort(shades.begin(),shades.end());
 qInfo()<<"Pencil 300 CPU frames at 1404x1000 p50 ms"<<shades[150]<<"p95 ms"<<shades[285]<<"(host only)";
 qInfo()<<"Pencil live and committed shade, pressure, soft edges and cancellation passed.";
 std::sort(timings.begin(),timings.end());qInfo()<<"Ink frames"<<timings.size()<<"full-page CPU paint p50 ms"<<timings[timings.size()/2]<<"p95 ms"<<timings[int(timings.size()*.95)]<<"test total ms"<<total.elapsed()<<"(host only, no panel timing)";
 qInfo()<<"Pressure, exact final raster, cancellation and translucent marker overlap passed.";return 0;
}
