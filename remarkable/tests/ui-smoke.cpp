#include "screenlock.h"
#include <QGuiApplication>
#include <QQmlApplicationEngine>
#include <QQmlContext>
#include <QQuickWindow>
#include <QTemporaryDir>
#include <QTimer>
#include <QDebug>
#include <QDir>
#include <QFile>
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
#include <QFileInfo>
#include <QFontDatabase>
#include <QThread>
void testScreenLock();
int main(int argc,char **argv){
 QGuiApplication app(argc,argv);
 testScreenLock();
 if(argc<3)return 2;
 const QDir fonts(QFileInfo(QString::fromLocal8Bit(argv[1])).absolutePath()+"/../../web/fonts");for(const auto &name:fonts.entryList({"*.ttf"},QDir::Files))QFontDatabase::addApplicationFont(fonts.filePath(name));
 QTemporaryDir tmp;
 // Show the account controls without making a network request.
 QFile config(tmp.filePath("device-oauth.json"));
 if(!config.open(QIODevice::WriteOnly))return 30;
 config.write(R"({"client_id":"test.apps.googleusercontent.com","client_secret":"fixture"})");
 config.close();
 Workspace w(tmp.filePath("local"));Drive drive(&w,tmp.path());LinuxPen penInput(tmp.path());qmlRegisterType<InkCanvas>("SoM.Ink",1,0,"InkCanvas");
 bool broken=false;ScreenLock screenLock(tmp.path());QQmlApplicationEngine engine;engine.rootContext()->setContextProperty("screenLock",&screenLock);engine.rootContext()->setContextProperty("workspace",&w);engine.rootContext()->setContextProperty("drive",&drive);engine.rootContext()->setContextProperty("penInput",&penInput);
 QObject::connect(&engine,&QQmlApplicationEngine::warnings,&app,[&](const QList<QQmlError> &warnings){for(const auto &e:warnings){qWarning()<<e.toString();if(e.toString().contains("Error")||e.toString().contains("Binding loop"))broken=true;}});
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
   // Repeater delegates can have a visual parent outside the QObject tree.
   std::function<QQuickItem*(QQuickItem*,const QString&)> visual=[&](QQuickItem *root,const QString &name)->QQuickItem*{
    if(root->objectName()==name)return root;
    for(auto *child:root->childItems())if(auto *hit=visual(child,name))return hit;
    return nullptr;
   };
   auto item=[&](const char *name){auto *found=win->findChild<QQuickItem*>(name);return found?found:visual(win->contentItem(),name);};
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
 auto wait=[](int ms){QEventLoop loop;QTimer::singleShot(ms,&loop,&QEventLoop::quit);loop.exec();};
 const auto pictures=QFileInfo(QString::fromLocal8Bit(argv[2])).absolutePath();
 auto picture=[&](const QString &name){settle();win->grabWindow().save(pictures+"/"+name+".png");};
 QTimer::singleShot(700,&app,[&]{
  // A new tablet: the page that is being written, one choice, and the library.
  auto welcome=item("welcome");
  if(!welcome||!welcome->isVisible()||!item("helloSignIn")||!item("helloSignIn")->isVisible()){app.exit(40);return;}
  win->resize(1404,1872);wait(5600);picture("welcome-1");
  if(item("helloDrawing")->property("done").toInt()!=14){qWarning()<<"The first page was not finished"<<item("helloDrawing")->property("done");app.exit(41);return;}
  if(!tap("helloStart")){app.exit(42);return;}picture("welcome-2");
  for(const auto &size:{QSize(954,1696),QSize(1872,1404),QSize(420,740),QSize(1404,1872)}){
   win->resize(size);settle();
   for(const auto &name:{"persona_student","persona_researcher","persona_professional","persona_founder","persona_creative","persona_personal","helloSkip"}){
    auto card=item(name);const auto box=card?card->mapRectToScene(card->boundingRect()):QRectF();
    if(!card||!card->isVisible()||box.left()<0||box.top()<0||box.right()>size.width()+1||box.bottom()>size.height()+1){qWarning()<<name<<"does not fit"<<size<<box;app.exit(43);return;}
   }
   if(size.width()==954||size.width()==1872)picture("welcome-2-"+QString::number(size.width()));
  }
  if(!tap("helloBack")){app.exit(44);return;}settle();if(!tap("helloStart")){app.exit(44);return;}settle();
  if(!tap("persona_student")){app.exit(45);return;}settle();
  if(welcome->isVisible()||w.documents().size()!=2||w.folders().size()!=3||!w.active().isEmpty()){qWarning()<<"No library after the choice"<<w.documents().size()<<w.folders().size()<<w.error();app.exit(46);return;}
  picture("welcome-3");
  for(const auto &d:w.documents())if(d.toMap()["title"]=="Getting started")w.open(d.toMap()["id"].toString());
  if(w.pages().size()!=6){app.exit(47);return;}picture("welcome-4");w.open("");settle();
  // A drag changes the visible order and writes the IDs in that order.
  const auto reorder=[&](const char *from,const char *to,const QString &key){
   auto *a=item(from),*b=item(to);if(!a||!b)return false;
   auto src=a->mapToScene(a->boundingRect().center()),dst=b->mapToScene(b->boundingRect().center());
   auto one=a->property("itemId").toString(),two=b->property("itemId").toString();
   for(auto type:{QEvent::MouseButtonPress,QEvent::MouseMove,QEvent::MouseButtonRelease}){
    const auto pos=type==QEvent::MouseButtonPress?src:dst;
    QMouseEvent e(type,pos,pos,win->mapToGlobal(pos.toPoint()),type==QEvent::MouseMove?Qt::NoButton:Qt::LeftButton,type==QEvent::MouseButtonRelease?Qt::NoButton:Qt::LeftButton,Qt::NoModifier);
    QCoreApplication::sendEvent(win,&e);
   }
   settle();auto ids=w.libraryOrder()[key].toStringList();
   return ids.contains(one)&&ids.contains(two)&&(ids.indexOf(one)<ids.indexOf(two))==(src.y()>dst.y());
  };
  if(!reorder("reorderDoc_Quick notes","reorderDoc_Getting started","documents")||w.libraryOrder()["sort"]!="Manual"||
     !reorder("reorderFolder_My first course","reorderFolder_Exams","folders")){
   qWarning()<<"Drag order failed"<<w.libraryOrder()<<w.folders();app.exit(81);return;
  }
  // Hold a folder, then Duplicate structure.
  auto folder=item("folder_My first course");if(!folder){app.exit(48);return;}
  {const auto pos=folder->mapToScene(folder->boundingRect().center()),global=QPointF(win->mapToGlobal(pos.toPoint()));QMouseEvent press(QEvent::MouseButtonPress,pos,pos,global,Qt::LeftButton,Qt::LeftButton,Qt::NoModifier);QCoreApplication::sendEvent(win,&press);wait(1100);QMouseEvent release(QEvent::MouseButtonRelease,pos,pos,global,Qt::LeftButton,Qt::NoButton,Qt::NoModifier);QCoreApplication::sendEvent(win,&release);}
  picture("folder-menu");{const auto box=item("copyCurrent")->mapRectToScene(item("copyCurrent")->boundingRect());const auto held=folder->mapRectToScene(folder->boundingRect());if(box.width()>win->width()*.45||box.top()<held.top()||box.top()>held.bottom()+300||!item("deleteFolder")->isVisible()){qWarning()<<"The menu is not where the folder was held"<<box<<held;app.exit(51);return;}}if(!item("copyOriginal")||!tap("copyCurrent")){qWarning()<<"Holding a folder did not open its options";app.exit(49);return;}settle();
  if(w.folders().size()!=4||w.documents().size()!=3||win->property("folderNameText").toString()!="My first course copy"){qWarning()<<"Structure"<<w.folders().size()<<w.documents().size()<<win->property("folderNameText");app.exit(50);return;}
  // Delete asks, then takes the notebooks to Trash with the folder.
  folder=item("folder_My first course copy");if(!folder){app.exit(52);return;}
  {const auto pos=folder->mapToScene(folder->boundingRect().center()),global=QPointF(win->mapToGlobal(pos.toPoint()));QMouseEvent press(QEvent::MouseButtonPress,pos,pos,global,Qt::LeftButton,Qt::LeftButton,Qt::NoModifier);QCoreApplication::sendEvent(win,&press);wait(1100);QMouseEvent release(QEvent::MouseButtonRelease,pos,pos,global,Qt::LeftButton,Qt::NoButton,Qt::NoModifier);QCoreApplication::sendEvent(win,&release);}
  settle();if(!tap("deleteFolder")){app.exit(53);return;}picture("folder-delete");if(w.folders().size()!=4||!tap("deleteFolderYes")){qWarning()<<"Deleted without asking";app.exit(54);return;}settle();
  if(w.folders().size()!=3||w.documents().size()!=2||w.trash().size()!=3){qWarning()<<"Delete"<<w.folders().size()<<w.documents().size()<<w.trash().size();app.exit(55);return;}
  // One press on a notebook's cross, and back from Trash.
  if(!tap("trash_Quick notes")||win->property("updateNotice").toString()!="Moved to Trash."||w.documents().size()!=1||w.trash().size()!=4||!w.active().isEmpty()){app.exit(56);return;}settle();
  if(!tap("openTrash")){app.exit(57);return;}picture("trash");if(!tap("restore_Quick notes")||w.documents().size()!=2||w.trash().size()!=3){app.exit(58);return;}settle();if(!tap("closeTrash")){app.exit(59);return;}settle();
  if(!tap("openTrash")||!tap("emptyTrash")||w.trash().size()!=3||!tap("closeTrash")||w.trash().size()!=3){app.exit(82);return;}settle();
  if(!tap("openTrash")||!tap("emptyTrash")||!tap("emptyTrash")||!w.trash().isEmpty()||w.documents().size()!=2){qWarning()<<"Empty Trash failed"<<w.error();app.exit(83);return;}settle();
  // Signed out with everything thrown away: the welcome is back at once, and the choice gives new notebooks.
  {const auto folders=w.folders();for(const auto &d:w.documents())w.trashDocument(d.toMap()["id"].toString());for(const auto &f:folders){w.selectFolder(f.toMap()["id"].toString());for(const auto &d:w.documents())w.trashDocument(d.toMap()["id"].toString());}w.selectFolder("");settle();
   if(welcome->isVisible()||!w.isNew()){qWarning()<<"Nothing left"<<w.documents().size();app.exit(69);return;}win->setProperty("signedIn",true);emit drive.changed();settle();if(!welcome->isVisible()){app.exit(69);return;}if(!tap("helloStart")){app.exit(69);return;}settle();if(!tap("persona_founder")){app.exit(69);return;}settle();if(welcome->isVisible()||w.isNew()||w.isEmpty()){app.exit(69);return;}}
  w.selectFolder("");win->resize(768,1024);settle();
  qInfo()<<"Welcome, six workspaces, first library and Duplicate structure passed.";
  auto signIn=item("driveSignIn");
  auto accounts=win->findChild<QObject*>("accounts");
  for(const auto size:{QSize(420,740),QSize(1024,768),QSize(768,1024)}){
   win->resize(size);settle();
   if(!accounts||!signIn||signIn->isVisible()||!tap("accountsButton")){app.exit(31);return;}
   settle();
   if(!accounts->property("visible").toBool()||!signIn->isVisible()||!tap("closeAccounts")){app.exit(32);return;}
   settle();
   if(signIn->isVisible()||accounts->property("visible").toBool()){app.exit(33);return;}
   if(item("newFolder")->isVisible()!=(size.width()>420)){app.exit(34);return;}
  }
  // Cover a live modal dialog and check the actual pixels, including the edges.
  if(!tap("pinSettings")){app.exit(71);return;}
  settle();
  auto keyPin=[&]{for(int i=1;i<=6;++i)if(!tap(qPrintable("pinKey"+QString::number(i))))return false;return true;};
  if(!keyPin()||!keyPin()||screenLock.stage()!="manage"){app.exit(72);return;}
  screenLock.cancel();settle();
  if(!tap("accountsButton")){app.exit(73);return;}
  settle();
  QKeyEvent sleep(QEvent::KeyPress,Qt::Key_Sleep,Qt::NoModifier);
  QCoreApplication::sendEvent(win,&sleep);
  settle();
  const auto black=win->grabWindow();
  if(black.isNull()||!screenLock.blanking()){app.exit(74);return;}
  for(int y=0;y<black.height();y++)for(int x=0;x<black.width();x++)
   if(black.pixelColor(x,y)!=QColor(Qt::black)){qWarning()<<"Uncovered pixel"<<x<<y;app.exit(75);return;}
  wait(500);picture("locked");
  if(!screenLock.covered()||screenLock.blanking()||!keyPin()||screenLock.covered()){app.exit(76);return;}
  settle();
  if(!tap("closeAccounts")){app.exit(77);return;}
  settle();
  qInfo()<<"Sleep covered all pixels over a dialog. PIN unlocked it.";
  qInfo()<<"Accounts opens and closes, Drive controls stay inside it and the folder sidebar retains its original layout.";
  auto button=win->findChild<QObject*>("newNotebook");if(!button){app.exit(5);return;}
  QMetaObject::invokeMethod(button,"clicked");
  if(w.active().isEmpty()||w.pages().size()!=2){app.exit(6);return;}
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
    if(!tap("palette")){app.exit(33);return;}settle();
    if(!tap("choose_pencil")||win->property("tool").toString()!="pencil"){app.exit(34);return;}settle();
    if(view->height()<win->height()*.94||!tap("erase")||!tap("pen")||
       win->property("tool").toString()!="pencil"||!tap("pen")){app.exit(35);return;}settle();
    if(!tap("choose_pen")||win->property("tool").toString()!="pen"){app.exit(36);return;}settle();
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
   w.open("");w.create("UI smoke","ruled");settle();
   swipe(-230,0);if(w.pages().size()!=2||pageNo()!=2){qWarning()<<"Second page of a new notebook"<<pageNo()<<w.pages().size();app.exit(24);return;}
   swipe(-230,0);
   if(w.pages().size()!=3||pageNo()!=3){qWarning()<<"Last sheet did not grow exactly once"<<pageNo()<<w.pages().size();app.exit(24);return;}
   // Let go while moving, the paper goes on and comes to rest by itself.
   w.open("");w.create("Glide smoke","ruled");for(int i=0;i<4;i++)w.grow(w.pages().last().toMap()["id"].toString());settle();
   {const QPoint start(win->width()/2,win->height()*3/4);auto touches=QTest::touchEvent(win,finger,false);touches.press(0,start,win).commit();for(int i=1;i<=12;i++){touches.move(0,start+QPoint(0,-25*i),win).commit();QThread::msleep(8);}touches.release(0,start+QPoint(0,-300),win).commit();
    const auto left=view->property("contentY").toDouble();wait(500);const auto later=view->property("contentY").toDouble();wait(4000);const auto rest=view->property("contentY").toDouble();
    if(later<left+60||rest<later||view->property("moving").toBool()){qWarning()<<"The page does not glide"<<left<<later<<rest;app.exit(61);return;}qInfo()<<"Glides"<<rest-left<<"after letting go.";}
   // Hold a finger, then drag: room below, closed again, one Undo each. A finger that moves at once only scrolls.
   w.open("");w.create("Space smoke","ruled");settle();
   {const auto sheet=w.pages()[0].toMap()["id"].toString();const auto middle=[&]{const auto p=w.strokes(sheet).value(0).toMap()["points"].toList();return p.isEmpty()?-1.:p[0].toMap()["y"].toDouble();};
    for(double y:{.12,.7})w.addStroke(sheet,{{"tool","pen"},{"color","#000000"},{"width",.004},{"points",QVariantList{QVariantMap{{"x",.2},{"y",y},{"pressure",.6}},QVariantMap{{"x",.7},{"y",y},{"pressure",.6}}}}});settle();
    const auto low=[&]{double most=0;for(const auto &v:w.strokes(sheet))most=qMax(most,v.toMap()["points"].toList()[0].toMap()["y"].toDouble());return most;};
    const auto hold=[&](int dy,const QString &name){const QPoint start(win->width()/2,win->height()/2);auto touches=QTest::touchEvent(win,finger,false);touches.press(0,start,win).commit();QElapsedTimer held;held.start();while(!win->property("spacing").toBool()&&held.elapsed()<6000)wait(20);const bool on=win->property("spacing").toBool();if(!on)qWarning()<<"The hold did not register in"<<held.elapsed()<<"ms, moving"<<view->property("moving").toBool();else if(held.elapsed()<380)qWarning()<<"Too soon"<<held.elapsed();for(int i=1;i<=8;i++){touches.move(0,start+QPoint(0,dy*i/8),win).commit();QThread::msleep(8);}picture(name);touches.release(0,start+QPoint(0,dy),win).commit();settle();return on&&!win->property("spacing").toBool();};
    const auto top=view->property("contentY").toDouble();
    if(!hold(130,"space-open")||low()<.79||middle()<0||w.strokes(sheet).size()!=2){qWarning()<<"Room"<<low()<<w.error();app.exit(62);return;}
    if(!w.undo(sheet)||qAbs(low()-.7)>.001){qWarning()<<"Undo of room"<<low();app.exit(63);return;}
    if(!hold(-150,"space-close")||low()>.62||low()<.5||w.strokes(sheet).size()!=2){qWarning()<<"Closing"<<low()<<w.error();app.exit(64);return;}
    if(!w.undo(sheet)||qAbs(low()-.7)>.001||view->property("contentY").toDouble()!=top){qWarning()<<"Undo of closing"<<low();app.exit(65);return;}
    // Every time, not just the first.
    for(int i=0;i<6;i++){const int by=i%2?-90:90;if(!hold(by,"space-again")||(i%2?low()>.66:low()<.74)||!w.undo(sheet)||qAbs(low()-.7)>.001){qWarning()<<"Round"<<i<<low()<<w.error();app.exit(66);return;}}
    // A quick tap and a finger that moves at once change nothing.
    {const QPoint start(win->width()/2,win->height()/2);auto touches=QTest::touchEvent(win,finger,false);touches.press(0,start,win).commit();wait(60);touches.release(0,start,win).commit();wait(700);}
    swipe(0,-200);if(qAbs(low()-.7)>.001||win->property("spacing").toBool()){app.exit(66);return;}
    qInfo()<<"Hold and drag opens and closes space, with one Undo each.";}
   w.open("");w.create("Ink smoke","ruled");settle();
   qInfo()<<"Horizontal touch paging, short swipe rejection, last sheet and continuous vertical scroll passed.";
   auto canvas=findCanvas(win->contentItem());if(!canvas){win->grabWindow().save(QString::fromLocal8Bit(argv[2]));qWarning()<<"Canvas not found in visible visual tree";app.exit(7);return;}
   win->setProperty("tool","pencil");settle();
   penInput.penPressed({.48,.46},.17,false,.12);
   penInput.penMoved({.55,.48},.96,.88);penInput.penReleased();
   const auto sheet=w.pages()[0].toMap()["id"].toString();
   auto lead=w.strokes(sheet).value(0).toMap();
   auto samples=lead["points"].toList();
   if(lead["tool"]!="pencil"||samples.size()!=2||samples.first().toMap()["tilt"].toInt()!=12||
      samples.last().toMap()["tilt"].toInt()!=88||qAbs(samples.last().toMap()["pressure"].toDouble()-.96)>.5/1024||
      !w.undo(sheet)||!w.strokes(sheet).isEmpty()){qWarning()<<"Raw pencil mismatch"<<lead;app.exit(37);return;}
   win->setProperty("tool","pen");settle();
   // Each tool keeps its own width; what is written stays as it was.
   {const auto stroke=[&]{penInput.penPressed({.3,.5},.5,false);penInput.penMoved({.5,.5},.5);penInput.penReleased();return w.strokes(sheet).last().toMap()["width"].toDouble();};
    const double usual=stroke();if(!tap("palette")){app.exit(67);return;}settle();picture("line-widths");if(!tap("width_7")||win->property("paletteOpen").toBool()){app.exit(67);return;}settle();const double thick=stroke();win->setProperty("tool","highlighter");settle();const double marker=stroke();if(!tap("palette")){app.exit(67);return;}settle();picture("line-widths-marker");if(!tap("width_1")){app.exit(67);return;}settle();const double thin=stroke();picture("line-widths-drawn");
    if(qAbs(thick/usual-4)>.01||qAbs(thin/marker-.5)>.01||w.lineWidth("pen")!=7||w.lineWidth("pencil")!=3){qWarning()<<"Widths"<<usual<<thick<<marker<<thin;app.exit(68);return;}
    while(!w.strokes(sheet).isEmpty())if(!w.undo(sheet)){app.exit(68);return;}w.setLineWidth("pen",3);win->setProperty("tool","pen");settle();}
   qInfo()<<"Pencil palette, evdev signal delivery, saved tilt/pressure and single-step undo passed.";
   canvas->beginStylus(QPointF(100,100),.5);canvas->moveStylus(QPointF(220,220),.8);canvas->endStylus();auto page=w.pages()[0].toMap()["id"].toString();
   if(w.strokes(page).size()!=1||canvas->strokes()!=w.strokes(page)){app.exit(8);return;}
   // Time the part a preview benchmark misses: pen-up through fsync and
   // delivery of the durable stroke to the visible QML canvas.
   if(qEnvironmentVariableIsSet("SOM_MEASURE_TURNS")){
    QVector<double> times;
    for(int i=0;i<200;i++){
     const double y=260+i*3;
     canvas->beginStylus({80,y},.3);
     for(int j=1;j<60;j++)canvas->moveStylus({80.+j*4,y+(j%3)},.3+j*.01);
     QElapsedTimer t;t.start();canvas->endStylus();
     times.append(t.nsecsElapsed()/1e6);
     QThread::msleep(2);
    }
    if(canvas->strokes().size()!=201||canvas->strokes()!=w.strokes(page)){app.exit(35);return;}
    std::sort(times.begin(),times.end());
    qInfo()<<"200 pen lifts, 60 samples each, save + canvas delivery p50 ms"<<times[99]<<"p95 ms"<<times[189]<<"(host only)";
   }
   if(!w.undo(page)||canvas->strokes()!=w.strokes(page)){app.exit(36);return;}
   canvas->beginStylus({100,100},.5);canvas->moveStylus({220,220},.8);canvas->endStylus();
   if(canvas->strokes()!=w.strokes(page)){app.exit(37);return;}
   w.addTyped(page,"UI smoke test");w.addMeeting(page);
   auto notebookExport=tmp.filePath("notebook-export.pdf");w.exportPdf(QUrl::fromLocalFile(notebookExport));try{PdfDocument exported(notebookExport);if(exported.count()<2){app.exit(12);return;}}catch(...){qWarning()<<"Notebook export failed"<<w.error();app.exit(12);return;}
   QTimer::singleShot(650,&app,[&]{
    if(w.pages().size()!=3){app.exit(9);return;}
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
 // Whatever a script or a layout complained about on the way counts too.
 const int code=app.exec();if(!code&&broken)qWarning()<<"The app's own screens reported an error, see above";return code?code:broken?60:0;
}
