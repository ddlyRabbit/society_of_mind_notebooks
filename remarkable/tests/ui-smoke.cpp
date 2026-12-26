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
#include <QMouseEvent>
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
 QTimer::singleShot(700,&app,[&]{
  auto button=win->findChild<QObject*>("newNotebook");if(!button){app.exit(5);return;}
  QMetaObject::invokeMethod(button,"clicked");
  if(w.active().isEmpty()||w.pages().size()!=1){app.exit(6);return;}
  QTimer::singleShot(700,&app,[&]{
   // Exercise the real toolbar with window coordinates. The raw digitizer
   // must never start a stroke under a toolbar or the floating restore key.
   auto item=[&](const char *name){return win->findChild<QQuickItem*>(name);};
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
   auto settle=[]{
    QEventLoop loop;
    QTimer::singleShot(100,&loop,&QEventLoop::quit);
    loop.exec();
   };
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
     auto pdfPage=w.pages()[0].toMap()["id"].toString();w.addTyped(pdfPage,"PDF typed overlay");
     auto output=tmp.filePath("annotated-with-overlay.pdf");w.exportPdf(QUrl::fromLocalFile(output));try{PdfDocument exported(output);if(exported.count()!=2){app.exit(13);return;}}catch(...){qWarning()<<"PDF overlay export failed"<<w.error();app.exit(13);return;}
     qInfo()<<"Actual QML opened PDF and notebook; input persisted, meeting notebook and PDF overlay exported.";app.quit();
    });}else app.quit();
   });
  });
 });
 return app.exec();
}
