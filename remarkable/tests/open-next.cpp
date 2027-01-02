#include "screenlock.h"
// A notebook opened straight after another one starts at its top, space opened there by a finger is saved, and so
// are the words another device put into a typed note that is open here.
// open-next-test <qml/Main.qml>
#include <QElapsedTimer>
#include <QEventLoop>
#include <QGuiApplication>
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
#include "workspace.h"
static void need(bool ok,const QString &what){if(!ok)throw std::runtime_error(what.toStdString());}
static void wait(int ms){QEventLoop loop;QTimer::singleShot(ms,&loop,&QEventLoop::quit);loop.exec();}
/** However slow the machine is. */
static bool until(const std::function<bool()> &done,int ms=15000){QElapsedTimer t;t.start();while(!done()&&t.elapsed()<ms)wait(20);return done();}
int main(int argc,char **argv){
 QGuiApplication app(argc,argv);if(argc<2)return 2;
 try{
  QTemporaryDir tmp;Workspace w(tmp.filePath("local"));Drive drive(&w,tmp.path());LinuxPen pen(tmp.path());qmlRegisterType<InkCanvas>("SoM.Ink",1,0,"InkCanvas");w.create("First","ruled");
  ScreenLock screenLock(tmp.path());QQmlApplicationEngine engine;engine.rootContext()->setContextProperty("screenLock",&screenLock);engine.rootContext()->setContextProperty("workspace",&w);engine.rootContext()->setContextProperty("drive",&drive);engine.rootContext()->setContextProperty("penInput",&pen);
  engine.load(QUrl::fromLocalFile(QString::fromLocal8Bit(argv[1])));auto *win=qobject_cast<QQuickWindow*>(engine.rootObjects().value(0));need(win,"the app's screen loads");win->resize(768,1024);win->show();wait(400);
  auto *view=win->findChild<QQuickItem*>("pages");need(view,"the pages");const auto at=[&]{return view->property("contentY").toDouble();};auto *finger=QTest::createTouchDevice();
  for(int round=0;round<3;round++){
   w.open("");w.create("Scrolled","ruled");for(int i=0;i<4;i++)w.grow(w.pages().last().toMap()["id"].toString());wait(200);
   {const QPoint start(win->width()/2,win->height()*3/4);auto touch=QTest::touchEvent(win,finger,false);touch.press(0,start,win).commit();for(int i=1;i<=12;i++){touch.move(0,start+QPoint(0,-25*i),win).commit();QThread::msleep(8);}touch.release(0,start+QPoint(0,-300),win).commit();}
   need(until([&]{return at()>100;}),"scrolled down");if(round)until([&]{return !view->property("moving").toBool();});
   w.open("");w.create("Next","ruled");wait(300);need(at()==0,"round "+QString::number(round)+": the next notebook starts at its top, not at "+QString::number(at()));
   // Room below the middle of the page: the line at its foot goes down and stays there.
   const auto page=w.pages()[0].toMap()["id"].toString();w.addStroke(page,{{"tool","pen"},{"color","#000000"},{"width",.004},{"points",QVariantList{QVariantMap{{"x",.2},{"y",.7},{"pressure",.6}},QVariantMap{{"x",.7},{"y",.7},{"pressure",.6}}}}});wait(200);
   const auto low=[&]{return w.strokes(page).value(0).toMap()["points"].toList().value(0).toMap()["y"].toDouble();};
   const QPoint hold(win->width()/2,win->height()/2);auto touch=QTest::touchEvent(win,finger,false);touch.press(0,hold,win).commit();need(until([&]{return win->property("spacing").toBool();}),"the hold is noticed");
   for(int i=1;i<=8;i++){touch.move(0,hold+QPoint(0,130*i/8),win).commit();QThread::msleep(8);}wait(150);touch.release(0,hold+QPoint(0,130),win).commit();
   need(until([&]{return !win->property("spacing").toBool();})&&low()>.79&&w.strokes(page).size()==1,"round "+QString::number(round)+": the space is saved, line at "+QString::number(low())+" "+w.error());
   {const auto doc=w.active();w.open("");w.reload();w.open(doc);need(low()>.79,"also after a restart");}
  }
  // A typed note open on the screen while a newer version comes in: Save doesn't put the old words back.
  {const auto page=w.pages()[0].toMap()["id"].toString();w.addTyped(page,"Meet at nine.");const auto note=w.pageObjects(page).last().toMap();auto *dialog=win->findChild<QObject*>("typeDialog");need(dialog,"the typed note sheet");
   const auto words=[&]{return w.pageObjects(page).last().toMap()["text"].toString();};
   QMetaObject::invokeMethod(dialog,"open");QMetaObject::invokeMethod(dialog,"take",Q_ARG(QVariant,note));wait(100);w.editTyped(note["id"].toString(),"Meet at ten.","Meet at nine.");
   QMetaObject::invokeMethod(dialog,"accept");wait(100);need(words()=="Meet at ten.","Save without typing: "+words());
   QMetaObject::invokeMethod(dialog,"open");QMetaObject::invokeMethod(dialog,"take",Q_ARG(QVariant,w.pageObjects(page).last()));wait(100);w.editTyped(note["id"].toString(),"Meet at eleven.","Meet at ten.");dialog->setProperty("words","Meet at ten. Bring ropes.");
   QMetaObject::invokeMethod(dialog,"accept");wait(100);need(words()=="Meet at eleven. Bring ropes.","Save after typing: "+words());}
  std::cout<<"The next notebook starts at its top, space opened there is saved, and Save keeps newer words\n";return 0;
 }catch(const std::exception &e){std::cerr<<"open next: "<<e.what()<<"\n";return 1;}
}
