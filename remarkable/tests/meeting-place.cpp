#include "screenlock.h"
// A meeting stands on the screen where it was put in the page: the page is cut there and goes on below it. It moves when
// another device moves it, and pen and finger still hit the right place of the page above and below it.
// meeting-place-test <qml/Main.qml> [picture folder]
#include <QDateTime>
#include <QElapsedTimer>
#include <QEventLoop>
#include <QFontDatabase>
#include <QFileInfo>
#include <QGuiApplication>
#include <QJsonDocument>
#include <QQmlApplicationEngine>
#include <QQmlContext>
#include <QQuickItem>
#include <QQuickWindow>
#include <QTemporaryDir>
#include <QThread>
#include <QTimer>
#include <QtTest/qtesttouch.h>
#include <functional>
#include <iostream>
#include <stdexcept>
#include "drive.h"
#include "inkcanvas.h"
#include "linuxpen.h"
#include "notestore.h"
#include "wire.h"
#include "workspace.h"
static void need(bool ok,const QString &what){if(!ok)throw std::runtime_error(what.toStdString());}
static void wait(int ms){QEventLoop loop;QTimer::singleShot(ms,&loop,&QEventLoop::quit);loop.exec();}
static bool until(const std::function<bool()> &done,int ms=15000){QElapsedTimer t;t.start();while(!done()&&t.elapsed()<ms)wait(20);return done();}
static QQuickItem *find(QQuickItem *root,const std::function<bool(QQuickItem*)> &is){if(root->isVisible()&&is(root))return root;for(auto *c:root->childItems())if(auto *hit=find(c,is))return hit;return nullptr;}
int main(int argc,char **argv){
 QGuiApplication app(argc,argv);if(argc<2)return 2;
 const QDir fonts(QFileInfo(QString::fromLocal8Bit(argv[1])).absolutePath()+"/../../web/fonts");for(const auto &name:fonts.entryList({"*.ttf"},QDir::Files))QFontDatabase::addApplicationFont(fonts.filePath(name));
 try{
  QTemporaryDir tmp;const auto root=tmp.filePath("local");Workspace w(root);Drive drive(&w,tmp.path());LinuxPen pen(tmp.path());qmlRegisterType<InkCanvas>("SoM.Ink",1,0,"InkCanvas");
  w.create("Review","ruled");const auto doc=w.active(),page=w.pages()[0].toMap()["id"].toString();w.addMeeting(page);QString section;for(const auto &p:w.pages())for(const auto &m:w.meetingBlocks(p.toMap()["id"].toString()))section=m.toMap()["id"].toString();need(!section.isEmpty(),"a meeting");
  // As it comes in from another device.
  qint64 clock=QDateTime::currentMSecsSinceEpoch()+1000;const auto put=[&](const QString &on,double y){
   const auto id=Wire::uuid();const QJsonObject e{{"id",id},{"docId",doc},{"kind","patch"},{"clock",double(clock+=1000)},{"payload",QJsonObject{{"sectionV1",QJsonObject{{"v",1},{"op","record"},{"id",section},{"collection","blockLayout"},{"recordId","position"},{"value",QJsonObject{{"pageId",on},{"y",y}}}}}}}};
   NoteStore::append(QDir(root),doc,{{"m/"+doc+"/"+id+".json",QJsonDocument(e).toJson(QJsonDocument::Compact)}});w.reload();wait(250);};
  const auto line=[&](double y){need(w.addStroke(page,{{"tool","pen"},{"color","#ff0000"},{"width",.004},{"points",QVariantList{QVariantMap{{"x",.2},{"y",y},{"pressure",.6}},QVariantMap{{"x",.7},{"y",y},{"pressure",.6}}}}}),"a line");};
  line(.3);line(.7);
  ScreenLock screenLock(tmp.path());QQmlApplicationEngine engine;engine.rootContext()->setContextProperty("screenLock",&screenLock);engine.rootContext()->setContextProperty("workspace",&w);engine.rootContext()->setContextProperty("drive",&drive);engine.rootContext()->setContextProperty("penInput",&pen);
  engine.load(QUrl::fromLocalFile(QString::fromLocal8Bit(argv[1])));auto *win=qobject_cast<QQuickWindow*>(engine.rootObjects().value(0));need(win,"the app's screen loads");win->resize(700,1400);win->show();wait(400);
  auto *view=win->findChild<QQuickItem*>("pages");need(view,"the pages");
  const auto canvas=[&]{return qobject_cast<InkCanvas*>(find(view,[](QQuickItem *i){return qobject_cast<InkCanvas*>(i)!=nullptr;}));};
  const auto card=[&]{auto *c=find(view,[](QQuickItem *i){return i->inherits("QQuickFrame");});need(c,"the meeting is on the screen");return c->mapRectToScene(c->boundingRect());};
  // Rows of the window with red ink in them, one number for each line.
  const auto ink=[&]{QList<int> rows;const auto shot=win->grabWindow().convertToFormat(QImage::Format_RGB32);int last=-9;for(int y=0;y<shot.height();y++){bool red=false;for(int x=shot.width()/4;x<shot.width()/2&&!red;x++){const auto c=shot.pixelColor(x,y);red=c.red()>200&&c.green()<90&&c.blue()<90;}if(red){if(y>last+3)rows.append(y);last=y;}}return rows;};
  const auto tell=[&](const QString &what,double y){const auto box=card();const auto rows=ink();return QString("%1: put at %2, it stands from %3 to %4, the lines are at %5 and %6 of %7").arg(what).arg(y).arg(box.top()).arg(box.bottom()).arg(rows.value(0)).arg(rows.value(1)).arg(rows.size());};
  // The page starts under the toolbar; everything is measured from there.
  const double top=view->mapToScene(QPointF(0,0)).y(),tall=view->width()*841.89/595.28;
  const auto stands=[&](const QString &what,double y){
   const auto box=card();const auto rows=ink();const double h=box.height(),low=y<=.3?h:0,high=y<=.7?h:0;need(h>60,"a card with something in it");
   need(qAbs(box.top()-(top+y*tall))<3&&rows.size()==2&&qAbs(rows[0]-(top+.3*tall+low))<5&&qAbs(rows[1]-(top+.7*tall+high))<5,tell(what,y));if(argc>2)win->grabWindow().save(QString::fromLocal8Bit(argv[2])+"/meeting-"+what+".png");};
  put(page,.1);stands("first",.1);put(page,.5);stands("moved",.5);put(page,0);stands("top",0);put(page,.5);
  // The pen writes on the page above and below it, never on the page behind it.
  const auto write=[&](double y){const double x=win->width()*.5;pen.penPressed({x/win->width(),y/win->height()},.5,false);pen.penMoved({(x+60)/win->width(),y/win->height()},.5);pen.penReleased();wait(60);};
  const auto last=[&]{return w.strokes(page).last().toMap()["points"].toList()[0].toMap()["y"].toDouble();};const auto box=card();
  write(top+.2*tall);need(w.strokes(page).size()==3&&qAbs(last()-.2)<.004,"the pen above the meeting: "+QString::number(last()));
  write(top+.6*tall+box.height());need(w.strokes(page).size()==4&&qAbs(last()-.6)<.004,"the pen below the meeting: "+QString::number(last()));
  write(box.center().y()-box.height()/2+8);need(w.strokes(page).size()==4,"the pen on the meeting leaves the page alone");
  // A finger held below the meeting makes room there.
  {const QPoint hold(win->width()/2,int(top+.65*tall+box.height()));auto *finger=QTest::createTouchDevice();auto touch=QTest::touchEvent(win,finger,false);touch.press(0,hold,win).commit();need(until([&]{return win->property("spacing").toBool();}),"the hold is noticed");for(int i=1;i<=8;i++){touch.move(0,hold+QPoint(0,80*i/8),win).commit();QThread::msleep(8);}wait(150);touch.release(0,hold+QPoint(0,80),win).commit();
   const auto low=[&]{double y=0;for(const auto &s:w.strokes(page))y=qMax(y,s.toMap()["points"].toList()[0].toMap()["y"].toDouble());return y;};need(until([&]{return !win->property("spacing").toBool();})&&qAbs(low()-(.7+80/tall))<.02&&w.strokes(page).size()==4,"room below the meeting: "+QString::number(low())+" "+w.error());
   need(w.undo(page)&&qAbs(low()-.7)<.001&&qAbs(card().top()-box.top())<3,"undone, and the meeting stayed");}
  // No picture as tall as a long meeting is kept: only parts of the sheet are painted.
  {const auto parts=[&]{double sum=0;int n=0;for(auto *c:canvas()->childItems())if(auto *part=qobject_cast<QQuickPaintedItem*>(c)){sum+=part->height();n++;}return QPair<int,double>(n,sum);}();need(!(canvas()->flags()&QQuickItem::ItemHasContents)&&parts.first==2&&qAbs(parts.second-tall)<2,"two parts of one sheet: "+QString::number(parts.first)+", "+QString::number(parts.second));}
  // What is unfolded stays so while something else on the page changes.
  auto *fold=find(view,[](QQuickItem *i){return i->property("text").toString()=="Summary"&&i->property("checkable").toBool();});need(fold,"the summary");fold->setProperty("checked",true);wait(150);const double open=card().height();need(open>box.height()+20,"unfolded");
  w.addTyped(page,"Bring ropes.");wait(200);need(qAbs(card().height()-open)<2,"still unfolded after a note was typed");
  std::cout<<"A meeting stands where it was put, moves with it, and pen and finger find the page around it\n";return 0;
 }catch(const std::exception &e){std::cerr<<"meeting place: "<<e.what()<<"\n";return 1;}
}
