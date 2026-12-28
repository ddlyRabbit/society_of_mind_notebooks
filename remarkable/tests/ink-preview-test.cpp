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
 std::sort(timings.begin(),timings.end());qInfo()<<"Ink frames"<<timings.size()<<"full-page CPU paint p50 ms"<<timings[timings.size()/2]<<"p95 ms"<<timings[int(timings.size()*.95)]<<"test total ms"<<total.elapsed()<<"(host only, no panel timing)";
 qInfo()<<"Pressure, exact final raster, cancellation and translucent marker overlap passed.";return 0;
}
