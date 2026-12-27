#include <QGuiApplication>
#include <QQmlApplicationEngine>
#include <QQmlContext>
#include <QQuickWindow>
#include <QTemporaryDir>
#include <QTimer>
#include <QDebug>
#include <QDir>
#include "workspace.h"
#include "drive.h"
#include "inkcanvas.h"
#include "linuxpen.h"
#include <QQuickItem>
#include <QEventLoop>
#include <QElapsedTimer>
#include <algorithm>
#include <QMouseEvent>
#include <QtTest/qtesttouch.h>
#include <functional>
int main(int argc,char **argv){
 QGuiApplication app(argc,argv);
 if(argc<3)return 2;
 QTemporaryDir tmp;
 Workspace w(tmp.filePath("local"));Drive drive(&w,tmp.path());LinuxPen penInput(tmp.path());qmlRegisterType<InkCanvas>("SoM.Ink",1,0,"InkCanvas");
 QQmlApplicationEngine engine;engine.rootContext()->setContextProperty("workspace",&w);engine.rootContext()->setContextProperty("drive",&drive);engine.rootContext()->setContextProperty("penInput",&penInput);
 QObject::connect(&engine,&QQmlApplicationEngine::warnings,&app,[&](const QList<QQmlError> &warnings){for(const auto &e:warnings)qWarning()<<e.toString();});
 engine.load(QUrl::fromLocalFile(QString::fromLocal8Bit(argv[1])));if(engine.rootObjects().isEmpty())return 3;
 auto *win=qobject_cast<QQuickWindow*>(engine.rootObjects().first());if(!win)return 4;win->resize(768,1024);win->show();
 std::function<InkCanvas*(QQuickItem*)> findCanvas=[&](QQuickItem *item)->InkCanvas*{if(auto c=qobject_cast<InkCanvas*>(item))return c;for(auto *child:item->childItems())if(auto result=findCanvas(child))return result;return nullptr;};
   auto settle=[]{
    QEventLoop loop;
    QTimer::singleShot(100,&loop,&QEventLoop::quit);
    loop.exec();
   };
   auto *finger=QTest::createTouchDevice();
   auto swipe=[&](int dx,int dy,bool measure=false) -> double {
    const QPoint start(win->width()/2,win->height()/2);
    auto touches=QTest::touchEvent(win,finger,false);
    touches.press(0,start,win).commit();
    for(int i=1;i<=8;i++){
     touches.move(0,start+QPoint(dx*i/8,dy*i/8),win).commit();
     QThread::msleep(8);
    }
    // Measure from finger release to the first submitted host frame.
    // No e-paper panel or physical input device is involved.
    QEventLoop frame;
    QElapsedTimer timer;
    bool swapped=false;
    if(measure)QObject::connect(win,&QQuickWindow::frameSwapped,&frame,[&]{
     if(!swapped){swapped=true;frame.quit();}
    },Qt::QueuedConnection);
    timer.start();
    touches.release(0,start+QPoint(dx,dy),win).commit(false);
    if(!measure){settle();return 0;}
    QTimer::singleShot(1500,&frame,&QEventLoop::quit);
    frame.exec();
    return swapped ? timer.nsecsElapsed()/1e6 : -1;
   };
   auto pageNo=[&](){return win->property("pageNumber").toInt();};
 auto measureTurns=[&](const char *kind){
  if(!qEnvironmentVariableIsSet("SOM_MEASURE_TURNS"))return true;
  QVector<double> times;
  for(int i=0;i<40;++i){
   const double ms=swipe(i%2?240:-240,0,true);
   if(ms<0||pageNo()!=(i%2?1:2))return false;
   times.append(ms);
  }
  std::sort(times.begin(),times.end());
  qInfo()<<kind<<"40 release-to-frame turns at 768x1024, p50 ms"<<(times[19]+times[20])/2
         <<"p95 ms"<<times[37]<<"(host only)";
  return true;
 };
   // Repeater delegates and popup content can have different QObject owners.
   std::function<QQuickItem*(QQuickItem*,const char*)> findItem=[&](QQuickItem *root,const char *name)->QQuickItem*{
    if(root->objectName()==name)return root;
    for(auto *child:root->childItems())if(auto *item=findItem(child,name))return item;
    return nullptr;
   };
   auto item=[&](const char *name){return findItem(win->contentItem(),name);};
   auto tap=[&](const char *name){
    auto key=item(name);
    if(!key||!key->isVisible()||!key->isEnabled())return false;
    const auto pos=key->mapToScene(key->boundingRect().center());
    if(!win->contentItem()->contains(pos))return false;
    const auto global=win->mapToGlobal(pos.toPoint());
    for(auto type:{QEvent::MouseButtonPress,QEvent::MouseButtonRelease}){
     QMouseEvent e(type,pos,pos,global,Qt::LeftButton,type==QEvent::MouseButtonPress?Qt::LeftButton:Qt::NoButton,Qt::NoModifier);
     QCoreApplication::sendEvent(win,&e);
    }
    return true;
   };
 QTimer::singleShot(700,&app,[&]{
  auto popup=[&](const char *name){
   auto obj=win->findChild<QObject*>(name);
   return obj&&obj->property("visible").toBool();
  };
  auto docs=item("documents");
  if(!docs||docs->width()<win->width()*.90||!tap("chooseFolder")){app.exit(30);return;}
  settle();
  if(!popup("folderMenu")||!tap("closeFolders")){app.exit(31);return;}
  settle();
  if(popup("folderMenu")||!tap("accountsButton")){app.exit(32);return;}
  settle();
  if(!popup("accounts")||!tap("closeAccounts")){app.exit(33);return;}
  win->resize(1024,768);settle();
  if(popup("accounts")||item("chooseFolder")->isVisible()||docs->width()>=win->width()*.8||
     !item("newFolder")||!item("newFolder")->isVisible()){app.exit(34);return;}
  win->resize(768,1024);settle();
  qInfo()<<"Portrait folders, landscape sidebar and account sheet passed.";
  auto button=win->findChild<QObject*>("newNotebook");if(!button){app.exit(5);return;}
  QMetaObject::invokeMethod(button,"clicked");
  if(w.active().isEmpty()||w.pages().size()!=1){app.exit(6);return;}
  QTimer::singleShot(700,&app,[&]{
   // Exercise the real toolbar with window coordinates. The raw digitizer
   // must never start a stroke under a toolbar or the floating restore key.
   auto view=item("pages");
   for(const auto size:{QSize(420,740),QSize(768,1024)}){
    win->resize(size);
    settle();
    if(!view||view->width()!=win->width()||view->height()<win->height()*.94){
     qWarning()<<"Toolbar crowded out content"<<size<<view<<win->size();app.exit(14);return;
    }
    penInput.penPressed({.5,.02},.5,false);
    penInput.penReleased();
    if(win->property("penDown").toBool()||!tap("tabInsert")||win->property("tab").toString()!="Insert"){
     qWarning()<<"Insert controls failed"<<size;app.exit(15);return;
    }
    settle();
    if(!tap("hideTools")){app.exit(16);return;}
    settle();
    if(view->height()!=win->height()||!item("showTools")||!item("showTools")->isVisible()){
     qWarning()<<"Focus layout failed"<<size;app.exit(17);return;
    }
    auto key=item("showTools");
    const auto p=key->mapToScene(key->boundingRect().center());
    penInput.penPressed({p.x()/win->width(),p.y()/win->height()},.5,false);
    penInput.penReleased();
    const auto first=w.pages().first().toMap()["id"].toString();
    if(!w.strokes(first).isEmpty()||!tap("showTools")||win->property("focusMode").toBool()){
     qWarning()<<"Unexpected ink or restore failure"<<size;app.exit(18);return;
    }
    settle();
   }
   qInfo()<<"Full-width pages, compact toolbar, focus mode and Marker hit testing passed.";
   w.grow(w.pages().first().toMap()["id"].toString());settle();
   if(!tap("tabPage")){app.exit(35);return;}
   settle();
   if(!tap("paperOptions")){app.exit(36);return;}
   settle();
   auto paper=win->findChild<QObject*>("paperDialog");
   if(!paper||!paper->property("visible").toBool()||!tap("papergrid")){qWarning()<<"Paper controls unavailable"<<paper<<item("papergrid");app.exit(37);return;}
   penInput.penPressed({.5,.5},.5,false);
   penInput.penReleased();
   QMetaObject::invokeMethod(paper,"accept");settle();
   for(auto page:w.pages()){
    auto p=page.toMap();
    if(p["template"]!="grid"||!w.strokes(p["id"].toString()).isEmpty()){app.exit(38);return;}
   }
   if(!measureTurns("Notebook")){app.exit(28);return;}
   swipe(240,0);swipe(-34,0);
   if(pageNo()!=1){qWarning()<<"Boundary or short swipe turned page";app.exit(19);return;}
   swipe(-245,12);
   if(pageNo()!=2){qWarning()<<"Next page failed"<<pageNo()<<view->property("contentY");app.exit(20);return;}
   swipe(220,-5);
   if(pageNo()!=1){qWarning()<<"Previous page failed";app.exit(21);return;}
   auto before=view->property("contentY").toDouble();
   swipe(4,-220);
   auto after=view->property("contentY").toDouble();
   if(after<=before+20){qWarning()<<"Vertical drag blocked"<<before<<after;app.exit(22);return;}
   swipe(0,220);
   if(view->property("contentY").toDouble()>=after){qWarning()<<"Reverse drag blocked";app.exit(23);return;}
   swipe(0,-160);
   if(!tap("jumpEnd")){qWarning()<<"Missing jump to end";app.exit(39);return;}
   settle();
   if(!view->property("atYEnd").toBool()||w.pages().size()!=2||!tap("jumpStart")){app.exit(40);return;}
   settle();
   if(!view->property("atYBeginning").toBool()||pageNo()!=1||!item("jumpEnd")->isVisible()){app.exit(41);return;}
   for(int i=0;i<21;i++)settle();
   if(item("jumpEnd")->isVisible()){app.exit(42);return;}
   qInfo()<<"Notebook-wide paper and temporary scroll controls passed.";
   w.open("");w.create("UI smoke","ruled");settle();
   swipe(-230,0);
   if(w.pages().size()!=2||pageNo()!=2){qWarning()<<"Last sheet did not grow exactly once"<<pageNo()<<w.pages().size();app.exit(24);return;}
   w.open("");w.create("Ink smoke","ruled");settle();
   qInfo()<<"Horizontal touch paging, short swipe rejection, last sheet and continuous vertical scroll passed.";
   auto canvas=findCanvas(win->contentItem());if(!canvas){win->grabWindow().save(QString::fromLocal8Bit(argv[2]));qWarning()<<"Canvas not found in visible visual tree";app.exit(7);return;}
   canvas->beginStylus(QPointF(100,100),.5);canvas->moveStylus(QPointF(220,220),.8);canvas->endStylus();auto page=w.pages()[0].toMap()["id"].toString();
   if(w.strokes(page).size()!=1){app.exit(8);return;}
   w.addTyped(page,"UI smoke test");w.addMeeting(page);
   auto notebookExport=tmp.filePath("notebook-export.pdf");w.exportPdf(QUrl::fromLocalFile(notebookExport));try{PdfDocument exported(notebookExport);if(exported.count()<2){app.exit(12);return;}}catch(...){qWarning()<<"Notebook export failed"<<w.error();app.exit(12);return;}
   QTimer::singleShot(650,&app,[&]{
    if(w.pages().size()!=2){app.exit(9);return;}
    auto image=win->grabWindow();if(image.isNull()||!image.save(QString::fromLocal8Bit(argv[2]))){app.exit(10);return;}
    if(argc>=4){w.open("");w.importPdf(QUrl::fromLocalFile(QString::fromLocal8Bit(argv[3])));QTimer::singleShot(700,&app,[&]{
     auto pdfcanvas=findCanvas(win->contentItem());if(!w.isPdf()||!pdfcanvas||pdfcanvas->backgroundImage().isNull()){app.exit(11);return;}
     if(!measureTurns("PDF")){app.exit(29);return;}
     swipe(-240,5);
     if(pageNo()!=2){qWarning()<<"Failed PDF page turn"<<pageNo();app.exit(25);return;}
     swipe(-240,0);
     if(w.pages().size()!=2||pageNo()!=2){qWarning()<<"PDF boundary failed";app.exit(26);return;}
     swipe(240,0);
     if(pageNo()!=1){qWarning()<<"PDF previous page failed";app.exit(27);return;}
     auto pdfPage=w.pages()[0].toMap()["id"].toString();w.addTyped(pdfPage,"PDF typed overlay");
     auto output=tmp.filePath("annotated-with-overlay.pdf");w.exportPdf(QUrl::fromLocalFile(output));try{PdfDocument exported(output);if(exported.count()!=2){app.exit(13);return;}}catch(...){qWarning()<<"PDF overlay export failed"<<w.error();app.exit(13);return;}
     qInfo()<<"Actual QML opened PDF and notebook; input persisted, meeting notebook and PDF overlay exported.";app.quit();
    });}else app.quit();
   });
  });
 });
 return app.exec();
}
