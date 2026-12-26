#include <QGuiApplication>
#include <QQmlApplicationEngine>
#include <QQmlContext>
#include <QStandardPaths>
#include <QDir>
#include "src/workspace.h"
#include "src/inkcanvas.h"
#include "src/drive.h"
#include "src/pagepaint.h"
int main(int argc,char **argv){
 QGuiApplication app(argc,argv);
 PagePaint::registerFonts();
 app.setOrganizationName("Society of Mind");app.setApplicationName("Notebooks");
 auto dir=QStandardPaths::writableLocation(QStandardPaths::AppDataLocation)+"/remarkable";
 Workspace workspace(dir+"/local");Drive drive(&workspace,dir);qmlRegisterType<InkCanvas>("SoM.Ink",1,0,"InkCanvas");
 QQmlApplicationEngine engine;engine.rootContext()->setContextProperty("workspace",&workspace);engine.rootContext()->setContextProperty("drive",&drive);
 QObject::connect(&engine,&QQmlApplicationEngine::objectCreationFailed,&app,[]{QCoreApplication::exit(1);},Qt::QueuedConnection);
 engine.loadFromModule("SoM.Notebooks","Main");return app.exec();
}
