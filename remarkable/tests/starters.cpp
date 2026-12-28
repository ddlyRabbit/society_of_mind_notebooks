// The first start on the tablet, and a folder's structure again, through the app's own files.
#include "workspace.h"
#include "wire.h"
#include "pagepaint.h"
#include <QCoreApplication>
#include <QGuiApplication>
#include <QTemporaryDir>
#include <QJsonDocument>
#include <QFile>
#include <QImage>
#include <QPainter>
#include <iostream>
#include <memory>
#include <stdexcept>
static void need(bool ok,const char *what){if(!ok)throw std::runtime_error(what);}
static QStringList titles(const Workspace &w){QStringList out;for(const auto &d:w.documents())out.append(d.toMap()["title"].toString());out.sort();return out;}
static QString folder(const Workspace &w,const QString &name){for(const auto &f:w.folders())if(f.toMap()["name"]==name)return f.toMap()["id"].toString();return {};}
static QString doc(const Workspace &w,const QString &title){for(const auto &d:w.documents())if(d.toMap()["title"]==title)return d.toMap()["id"].toString();return {};}
int main(int argc,char **argv){
 // With a folder to save to it also paints the pages, which needs a screen, if only a made-up one.
 qputenv("QT_QPA_PLATFORM","offscreen");std::unique_ptr<QCoreApplication> app(argc>1?new QGuiApplication(argc,argv):new QCoreApplication(argc,argv));
 try{
  QTemporaryDir t;const auto root=t.path()+"/local";
  {
   Workspace w(root);need(w.isNew()&&w.workspaces().size()==6&&w.welcomeArt().size()>50,"a new tablet offers six workspaces");
   for(const auto &p:w.workspaces())need(p.toMap()["shelf"].toList().size()>=3&&!p.toMap()["art"].toString().isEmpty(),"each with its library and drawing");
   need(w.startWith("student"),"student");need(!w.isNew()&&!w.startWith("founder"),"only once");
   need(titles(w)==QStringList({"Getting started","Quick notes"})&&w.folders().size()==3,"student library");
   w.selectFolder(folder(w,"My first course"));need(titles(w)==QStringList({"Homework","Lecture notes","Revision"}),"course");
   // A page for each day, with boxes to tick and a table from morning to evening.
   w.selectFolder(folder(w,"Day to day"));need(titles(w)==QStringList({"This week","Week plan"}),"day to day");w.open(doc(w,"This week"));need(w.pages().size()==7,"seven days");{int ticks=0,tables=0;const auto day=w.pageObjects(w.pages()[2].toMap()["id"].toString());for(const auto &x:day){const auto m=x.toMap();tables+=m.contains("table")&&m["text"].toString().contains("Afternoon");for(const auto &l:m["lines"].toList())ticks+=l.toMap()["list"]=="todo";}need(day[0].toMap()["text"]=="# Wednesday"&&ticks==5&&tables==1,"a day");}
   w.selectFolder(folder(w,"My first course"));
   w.open(doc(w,"Lecture notes"));auto o=w.pageObjects(w.pages()[0].toMap()["id"].toString());need(o.size()==3&&o[0].toMap()["text"]=="# Topic"&&o[0].toMap()["lines"].toList()[0].toMap()["level"].toInt()==1,"headings");
   need(w.pages()[0].toMap()["template"]=="ruled"&&w.pages().size()==1,"ruled, one page");w.grow(w.pages()[0].toMap()["id"].toString());need(w.pages().size()==2&&w.pages()[1].toMap()["template"]=="ruled"&&w.pageObjects(w.pages()[1].toMap()["id"].toString()).isEmpty(),"later pages keep the paper, not the headings");
   w.selectFolder({});w.open(doc(w,"Getting started"));need(w.pages().size()==6,"five pages and the meeting's own");
   QString all;int marks=0;for(const auto &p:w.pages())for(const auto &x:w.pageObjects(p.toMap()["id"].toString())){all+=x.toMap()["text"].toString();for(const auto &l:x.toMap()["lines"].toList())marks+=l.toMap()["list"]=="todo";}
   need(all.contains("Marker")&&all.contains("phone or computer")&&!all.contains("Ctrl")&&marks>=12,"in the tablet's words");
   need(w.meetingBlocks(w.pages()[3].toMap()["id"].toString()).size()==1,"one empty meeting");
   if(argc>1)for(int i=0;i<5;i++){QImage page(1000,1000,QImage::Format_RGB32);QPainter p(&page);const auto pg=w.pages()[i].toMap();PagePaint::paper(p,page.size(),pg["template"].toString(),pg["paper"].toMap());PagePaint::objects(p,page.size(),w.pageObjects(pg["id"].toString()));p.end();page.save(QString::fromLocal8Bit(argv[1])+"/start-"+QString::number(i+1)+".png");}
  }
  {
   Workspace w(root);need(!w.isNew()&&titles(w)==QStringList({"Getting started","Quick notes"}),"still there after a restart");
   const auto work=folder(w,"Exams");w.selectFolder(work);w.open(doc(w,"Practice"));const auto page=w.pages()[0].toMap()["id"].toString();w.addTyped(page,"Private words");
   need(w.addStroke(page,{{"tool","pen"},{"color","#000000"},{"width",.003},{"points",QVariantList{QVariantMap{{"x",.4},{"y",.5},{"pressure",.6}}}}}),"ink");
   need(w.folderTemplate(work)=="student2/Exams"&&w.duplicateStructure(work),"duplicate");need(w.selectedFolder()!=work&&folder(w,"Exams copy")==w.selectedFolder()&&titles(w)==QStringList({"Dates and deadlines","Practice"}),"the same notebooks");
   w.open(doc(w,"Practice"));const auto copy=w.pages()[0].toMap()["id"].toString();need(w.pageObjects(copy).size()==3&&w.strokes(copy).isEmpty(),"headings, nothing written");
   w.selectFolder(work);need(w.duplicateStructure(work)&&!folder(w,"Exams copy 2").isEmpty(),"twice");need(!w.duplicateStructure("nowhere"),"unknown folder");
   // The original comes back whatever became of the folder; one of their own has none.
   w.selectFolder(work);w.trashDocument(doc(w,"Practice"));w.renameFolder(work,"Autumn");need(w.duplicateStructure(work,true)&&titles(w)==QStringList({"Dates and deadlines","Practice"})&&!folder(w,"Autumn copy").isEmpty(),"original");
   w.createFolder("Own");need(w.folderTemplate(w.selectedFolder()).isEmpty()&&!w.duplicateStructure(w.selectedFolder(),true),"no original");
  }
  {Workspace w(root);const auto gone=folder(w,"Autumn copy");w.selectFolder(gone);const auto own=titles(w);const int before=w.trash().size();need(own.size()==2&&w.folderSize(gone)==2&&w.removeFolder(gone)&&w.selectedFolder().isEmpty()&&!w.removeFolder(gone)&&folder(w,"Autumn copy").isEmpty()&&!titles(w).contains(own[0])&&w.trash().size()==before+2,"a deleted folder takes its notebooks to Trash");
   // From Trash they come back, without the folder that is gone.
   const auto back=w.trash().first().toMap();w.restoreDocument(back["id"].toString());need(w.trash().size()==before+1&&titles(w).contains(back["title"].toString()),"restored");w.trashDocument(back["id"].toString());need(w.trash().size()==before+2,"and thrown away again");}
  {Workspace w(root);need(w.folders().size()==6,"copies are kept");w.selectFolder(folder(w,"Exams copy"));need(titles(w)==QStringList({"Dates and deadlines","Practice"}),"with their notebooks");}
  {
   // A notebook, any notebook, and nobody is welcomed. All thrown away, someone starts over: Trash and folders left empty do not count.
   QTemporaryDir a;{Workspace w(a.path()+"/local");w.create("Mine","ruled");w.trashDocument(w.active());need(w.documents().isEmpty()&&w.trash().size()==1&&w.isNew(),"trashed");w.createFolder("Left over");w.selectFolder({});}{Workspace w(a.path()+"/local");need(w.isNew()&&w.startWith("student")&&!w.isNew()&&!w.startWith("student")&&w.folders().size()==4&&w.trash().size()==1,"starts over beside what was left");for(const auto &d:w.trash())w.restoreDocument(d.toMap()["id"].toString());}{Workspace w(a.path()+"/local");need(!w.isNew()&&titles(w).contains("Mine"),"and from Trash it comes back");}
   QTemporaryDir b;{Workspace w(b.path()+"/local");w.createFolder("Only");need(w.isNew(),"a folder is not a notebook");w.create("Mine","ruled");need(!w.isNew(),"a notebook is");}
   QTemporaryDir c;QDir(c.path()).mkpath("account-x");{Workspace w(c.path()+"/local");need(!w.isNew(),"signed in before");}
   QTemporaryDir d;{Workspace w(d.path()+"/local");need(w.startWith({})&&titles(w)==QStringList{"Getting started"}&&w.folders().isEmpty(),"skipped");w.trashDocument(doc(w,"Getting started"));need(w.isEmpty()&&!w.isNew(),"skipped is an answer");w.leaveAccount(d.path()+"/local");need(w.isNew(),"until someone signs out");need(w.startWith("founder")&&!QFile::exists(d.path()+"/start-over"),"and chosen");}
   // Signed out: with notebooks in that account nobody is asked, with none left it starts from the beginning, also after a restart.
   QTemporaryDir e;QDir(e.path()).mkpath("account-x");QDir(e.path()).mkpath("local");{Workspace w(e.path()+"/account-x");w.create("Kept","ruled");w.leaveAccount(e.path()+"/local");need(!w.isNew(),"their notebooks wait in the account");w.switchRoot(e.path()+"/account-x");w.trashDocument(doc(w,"Kept"));w.leaveAccount(e.path()+"/local");need(w.isNew(),"nothing left");}{Workspace w(e.path()+"/local");need(w.isNew()&&w.startWith("student"),"after a restart");}
  }
  {
   // Switched off while they were being made: nothing is left, and it starts again.
   QTemporaryDir a;const auto local=a.path()+"/local";{Workspace w(local);need(w.startWith("creative"),"creative");}
   QFile f(local+"/starters.json");need(f.open(QIODevice::ReadOnly),"note");auto kept=QJsonDocument::fromJson(f.readAll()).object();f.close();kept["making"]=true;const auto first=kept["docs"].toObject().keys().first();need(QFile::remove(local+"/notes-"+first+".som")&&f.open(QIODevice::WriteOnly),"cut off");f.write(QJsonDocument(kept).toJson());f.close();
   {Workspace w(local);need(w.documents().isEmpty()&&w.folders().isEmpty()&&w.isNew()&&w.startWith("creative")&&w.folders().size()==3,"cut off halfway");}
   // The same beside a folder that was there before.
   QTemporaryDir c;const auto more=c.path()+"/local";{Workspace w(more);w.createFolder("Before");need(w.startWith("creative")&&w.folders().size()==4,"beside a folder");}QFile g(more+"/starters.json");need(g.open(QIODevice::ReadOnly),"note");auto half=QJsonDocument::fromJson(g.readAll()).object();g.close();half["making"]=true;need(g.open(QIODevice::WriteOnly),"again");g.write(QJsonDocument(half).toJson());g.close();
   {Workspace w(more);need(w.documents().isEmpty()&&w.folders().size()==1&&w.isNew()&&w.startWith("creative")&&w.folders().size()==4,"only what was being made is gone");}
   // A full tablet: nothing half made.
   QTemporaryDir b;const auto full=b.path()+"/local";Workspace w(full);need(w.isNew(),"new");QFile::setPermissions(full,QFileDevice::ReadOwner|QFileDevice::ExeOwner);const bool made=w.startWith("student");QFile::setPermissions(full,QFileDevice::ReadOwner|QFileDevice::WriteOwner|QFileDevice::ExeOwner);
   if(!made){need(w.documents().isEmpty()&&w.folders().isEmpty()&&!w.error().isEmpty(),"told, and nothing half made");w.reload();need(w.isNew()&&w.startWith("student"),"and again");}
  }
  std::cout<<"First start, workspaces, restart, interruption and folder structure passed\n";return 0;
 }catch(const std::exception &e){std::cerr<<"starters: "<<e.what()<<"\n";return 1;}
}
