#include <QGuiApplication>
#include <QQmlApplicationEngine>
#include <QQmlContext>
#include <QQuickWindow>
#include <QStandardPaths>
#include <QTimer>
#include <QDir>
#include "src/workspace.h"
#include "src/inkcanvas.h"
#include "src/drive.h"
#include "src/pagepaint.h"
#include "src/linuxpen.h"
int main(int argc,char **argv){
 QGuiApplication app(argc,argv);
 PagePaint::registerFonts();
 app.setOrganizationName("Society of Mind");app.setApplicationName("Notebooks");
 auto dir=QStandardPaths::writableLocation(QStandardPaths::AppDataLocation)+"/remarkable";
 Workspace workspace(dir+"/local");Drive drive(&workspace,dir);LinuxPen penInput(dir);qmlRegisterType<InkCanvas>("SoM.Ink",1,0,"InkCanvas");
 QQmlApplicationEngine engine;engine.rootContext()->setContextProperty("workspace",&workspace);engine.rootContext()->setContextProperty("drive",&drive);engine.rootContext()->setContextProperty("penInput",&penInput);
 QObject::connect(&engine,&QQmlApplicationEngine::objectCreationFailed,&app,[]{QCoreApplication::exit(1);},Qt::QueuedConnection);
 engine.loadFromModule("SoM.Notebooks","Main");if(QGuiApplication::platformName()=="epaper"&&!engine.rootObjects().isEmpty()){if(auto *window=qobject_cast<QQuickWindow*>(engine.rootObjects().first()))window->showFullScreen();}
 // For the build: does it start with the tablet's own libraries? Ends well at its first picture, with 3 without one.
 if(app.arguments().contains("--check-start")){auto *window=engine.rootObjects().isEmpty()?nullptr:qobject_cast<QQuickWindow*>(engine.rootObjects().first());if(!window)return 3;QObject::connect(window,&QQuickWindow::frameSwapped,&app,[]{qInfo("Notebooks started");QCoreApplication::exit(0);},Qt::QueuedConnection);QTimer::singleShot(120000,&app,[]{QCoreApplication::exit(3);});}
 return app.exec();
}
