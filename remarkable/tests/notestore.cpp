// One file per notebook on the tablet: nothing is lost when power goes, small files of an older
// version move in, a large library opens quickly, and the web app reads the very same file.
#include "notestore.h"
#include "wire.h"
#include "workspace.h"
#include <QCoreApplication>
#include <QElapsedTimer>
#include <QFile>
#include <QJsonDocument>
#include <QTemporaryDir>
#include <cmath>
#include <iostream>
namespace {
void require(bool ok,const char *why){if(!ok)throw std::runtime_error(why);}
QByteArray json(const QJsonObject &o){return QJsonDocument(o).toJson(QJsonDocument::Compact);}
NoteStore::Record event(const QString &doc,const QString &id,const QString &kind,double clock,const QJsonObject &payload){return {"m/"+doc+"/"+id+".json",json({{"id",id},{"docId",doc},{"kind",kind},{"clock",clock},{"payload",payload}})};}
NoteStore::Record created(const QString &doc,const QString &title){return event(doc,"c-"+doc,"create",1,{{"type","notebook"},{"title",title},{"pages",QJsonArray{QJsonObject{{"id","page-1"},{"template","ruled"}}}}});}
template<class F> bool fails(F f){try{f();return false;}catch(const std::exception &){return true;}}
void damage(const QString &file,qint64 at){QFile f(file);require(f.open(QIODevice::ReadWrite)&&f.seek(at),"fixture");char c;f.read(&c,1);f.seek(at);c=char(c^0x55);f.write(&c,1);}
}
int main(int argc,char **argv){
 QCoreApplication app(argc,argv);if(argc!=3)return 2;
 try{
  Reducer reducer;
  {// A save cut off by a flat battery loses only itself, and the next save goes on from there.
   QTemporaryDir t;QDir d(t.path());NoteStore::append(d,"book",{created("book","One")});NoteStore::append(d,"book",{event("book","e1","patch",2,{{"title","Two"}})});const auto file=t.filePath("notes-book.som");const auto whole=QFileInfo(file).size();
   NoteStore::append(d,"book",{event("book","e2","patch",3,{{"title","Three"}})});const auto longer=QFileInfo(file).size();
   for(qint64 cut=whole+1;cut<longer;cut+=7){QFile::copy(file,t.filePath("notes-cut.tmp"));QFile f(t.filePath("notes-cut.tmp"));require(f.resize(cut),"fixture");QTemporaryDir u;require(QFile::rename(f.fileName(),u.filePath("notes-book.som")),"fixture");
    require(NoteStore::rows(QDir(u.path()),"book").list.size()==2,"a cut-off save hid the rest");NoteStore::append(QDir(u.path()),"book",{event("book","e3","patch",4,{{"title","Four"}})});require(NoteStore::library(QDir(u.path()),reducer).docs["book"]["title"]=="Four"&&NoteStore::rows(QDir(u.path()),"book").list.size()==3,"saving did not go on");}
   // Damage in the middle is noticed and never written over.
   QTemporaryDir u;QFile::copy(file,u.filePath("notes-book.som"));damage(u.filePath("notes-book.som"),1);require(fails([&]{NoteStore::rows(QDir(u.path()),"book");})&&fails([&]{NoteStore::append(QDir(u.path()),"book",{event("book","e4","patch",5,{})});}),"damage went unnoticed");
   QTemporaryDir v;QFile::copy(file,v.filePath("notes-book.som"));damage(v.filePath("notes-book.som"),whole-4);auto l=NoteStore::library(QDir(v.path()),reducer);require(l.broken.contains("book")&&!l.docs.contains("book"),"a changed record was believed");
  }
  {// The small files of an older version move in; one that fails its check stays where it is.
   QTemporaryDir t;auto small=[&](const NoteStore::Record &r){QFile f(t.filePath(Wire::physical(r.first,Wire::hash(r.second))));require(f.open(QIODevice::WriteOnly)&&f.write(r.second)==r.second.size(),"fixture");return f.fileName();};
   small(created("old","Old"));for(int i=0;i<200;i++)small(event("old","e"+QString::number(i),"patch",2+i,{{"title","Old "+QString::number(i)}}));small(created("other","Other"));const auto hurt=small(event("other","x","patch",3,{{"title","X"}}));damage(hurt,5);
   auto l=NoteStore::library(QDir(t.path()),reducer);require(l.docs["old"]["title"]=="Old 199"&&l.broken==QSet<QString>{"other"},"old files were not taken in");require(QDir(t.path()).entryList({"wk1-*"}).size()==1&&QFile::exists(hurt),"small files are left, or a damaged one went");require(NoteStore::rows(QDir(t.path()),"old").list.size()==201,"a change is missing");
  }
  {// A thousand notebooks: only one that changed is opened again.
   QTemporaryDir t;QDir d(t.path());for(int i=0;i<1000;i++){const auto id="book-"+QString::number(i);QList<NoteStore::Record> all{created(id,"Notebook "+QString::number(i))};for(int k=0;k<20;k++)all.append(event(id,id+"-"+QString::number(k),"patch",2+k,{{"title","Notebook "+QString::number(i)+" "+QString::number(k)}}));NoteStore::append(d,id,all);}
   QElapsedTimer clock;clock.start();auto first=NoteStore::library(d,reducer);const auto whole=clock.restart();require(first.docs.size()==1000&&first.opened==1000,"library");auto again=NoteStore::library(d,reducer);const auto quick=clock.restart();require(again.docs==first.docs&&again.opened==0,"unchanged notebooks were opened");
   NoteStore::append(d,"book-7",{event("book-7","new","patch",99,{{"title","Changed"}})});auto one=NoteStore::library(d,reducer);require(one.opened==1&&one.docs["book-7"]["title"]=="Changed","only the changed one");
   std::cout<<"1,000 notebooks with 21,000 changes: first look "<<whole<<" ms, after that "<<quick<<" ms\n";require(quick*4<whole,"the kept list saves nothing");
  }
  {// A page with thousands of strokes keeps saving quickly.
   QTemporaryDir t;Workspace w(t.path());w.create("Long","ruled");const auto page=w.pages()[0].toMap()["id"].toString();QVariantList points;for(int i=0;i<60;i++)points.append(QVariantMap{{"x",i/123.456},{"y",.3},{"pressure",.61}});const QVariantMap stroke{{"tool","pen"},{"color","#000000"},{"width",.003},{"points",points}};
   QElapsedTimer clock;clock.start();for(int i=0;i<400;i++)require(w.addStroke(page,stroke),"stroke");std::cout<<"400 strokes saved in "<<clock.elapsed()<<" ms\n";const auto x=w.strokes(page)[0].toMap()["points"].toList()[1].toMap()["x"].toDouble();require(x*65536==std::round(x*65536),"points are finer than a pen");require(QDir(t.path()).entryList(QDir::Files).size()<=2,"more than one file for a notebook");Workspace again(t.path());again.open(w.active());require(again.strokes(page).size()==400,"strokes lost");
  }
  QFile web(QString::fromLocal8Bit(argv[1]));require(web.open(QIODevice::ReadOnly),"web fixture");const auto bytes=web.readAll();const auto records=NoteStore::unpack(bytes,"shared");require(records.size()==3,"web file");for(auto r=records.begin();r!=records.end();++r)NoteStore::verify(r.key(),Wire::hash(r.value()),r.value());
  for(int at:{0,4,int(bytes.size()/2),int(bytes.size()-3)}){auto b=bytes;b[at]=char(b[at]^1);require(fails([&]{NoteStore::unpack(b,"shared");}),"a damaged file was read");}require(fails([&]{NoteStore::unpack(bytes,"another");}),"another notebook's file was read");
  QFile out(QString::fromLocal8Bit(argv[2]));require(out.open(QIODevice::WriteOnly),"output");out.write(NoteStore::pack(records));
  std::cout<<"One file per notebook: power loss, damage, old files and a large library passed\n";return 0;
 }catch(const std::exception &e){std::cerr<<"notestore: "<<e.what()<<"\n";return 1;}
}
