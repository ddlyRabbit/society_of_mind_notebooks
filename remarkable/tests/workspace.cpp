#include "workspace.h"
#include "wire.h"
#include <QFile>
#include <QPasswordDigestor>
#include <QCryptographicHash>
#include <QCoreApplication>
#include <QTemporaryDir>
#include <QDateTime>
#include <iostream>
int main(int argc,char **argv){
 QCoreApplication app(argc,argv);
 QTemporaryDir tmp;
 QString doc,page,second;
 {
  Workspace w(tmp.path());
  w.create("Scratch","ruled");doc=w.active();if(doc.isEmpty()||w.pages().size()!=2)return 1;
  page=w.pages()[0].toMap()["id"].toString();
  QVariantMap point{{"x",.4},{"y",.5},{"pressure",.6}};
  QVariantMap stroke{{"tool","pen"},{"color","#202020"},{"width",.003},{"points",QVariantList{point}}};
  if(!w.addStroke(page,stroke)||w.strokes(page).size()!=1)return 2;
  auto id=w.strokes(page)[0].toMap()["id"].toString();
  if(!w.erase(page,{id})||!w.strokes(page).isEmpty())return 3;
  if(!w.undo(page)||w.strokes(page).size()!=1||w.strokes(page)[0].toMap()["id"].toString()==id)return 4;
  w.grow(page);if(w.pages().size()!=2)return 5;
  second=w.pages()[1].toMap()["id"].toString();if(w.pages()[1].toMap()["template"]!="ruled")return 6;
  w.grow(page);if(w.pages().size()!=2)return 7;
  w.changePaper(second,"grid");w.rename("My notebook");
 }
 {Workspace w(tmp.path());if(w.documents().size()!=1)return 8;w.open(doc);if(w.title()!="My notebook"||w.pages().size()!=2||w.strokes(page).size()!=1||w.pages()[1].toMap()["template"]!="grid")return 9;
  QTemporaryDir secondRoot;w.switchRoot(secondRoot.path());if(!w.documents().isEmpty()||!w.active().isEmpty())return 10;
  w.switchRoot(tmp.path());if(w.documents().size()!=1)return 11;
 }
 {
  Workspace w(tmp.path());w.createFolder("Client");auto folder=w.selectedFolder();if(folder.isEmpty())return 12;
  w.create("Folder note","grid");auto privateDoc=w.active();auto p=w.pages()[0].toMap()["id"].toString();
  w.addTyped(p,"Test typed note");if(w.pageObjects(p).size()!=1)return 13;
  // A full page never refuses: the next note goes on to a page after it, which is added.
  {const auto notebook=w.active();w.create("Full","ruled");const auto one=w.pages()[0].toMap()["id"].toString();QStringList went;for(int i=0;i<7;i++)went.append(w.addTyped(one,"Note "+QString::number(i)));
   if(w.pages().size()!=3||went.count(one)!=3||w.pageObjects(w.pages()[1].toMap()["id"].toString()).size()!=3||w.pageObjects(w.pages()[2].toMap()["id"].toString()).size()!=1||!w.error().isEmpty())return 31;
   w.trashDocument(w.active());w.open(notebook);}
  w.addMeeting(p);if(w.pages().size()!=3)return 14;auto mp=w.pages()[2].toMap()["id"].toString();
  if(w.meetingBlocks(mp).size()!=1)return 15;
  // A lock from the shared journal must hide all associated notebooks.
  Reducer r;auto salt=QByteArray::fromHex(QByteArray(32,'a')),password=QByteArray("test-password");
  auto digest=QPasswordDigestor::deriveKeyPbkdf2(QCryptographicHash::Sha256,password,salt,100000,32).toHex();
  QJsonObject lock{{"v",1},{"id","folder-lock-test"},{"folderId",folder},{"clock",double(QDateTime::currentMSecsSinceEpoch()+1000)},{"op","lock"},{"lock",QJsonObject{{"salt",QString::fromLatin1(salt.toHex())},{"hash",QString::fromLatin1(digest)},{"rounds",100000}}}};
  auto bytes=r.folderBytes(lock);QFile f(tmp.filePath(Wire::physical("f/v1/"+folder+"/folder-lock-test.json",Wire::hash(bytes))));if(!f.open(QIODevice::WriteOnly)||f.write(bytes)!=bytes.size())return 16;f.close();
  w.reload();w.setSearch("Meeting");if(!w.documents().isEmpty())return 17;w.open(privateDoc);if(!w.active().isEmpty()||!w.pageObjects(p).isEmpty())return 17;
  if(w.unlockFolder(folder,"bad")||!w.unlockFolder(folder,"test-password"))return 18;w.selectFolder(folder);if(w.documents().size()!=1)return 19;w.setSearch("Meeting");if(w.documents().size()!=1)return 19;w.setSearch("");
  w.open(privateDoc);if(w.pageObjects(p).size()!=1)return 20;
  w.switchRoot(tmp.path());w.open(privateDoc);if(!w.active().isEmpty())return 21;
 }
 if(argc==4){
  QFile input(QString::fromLocal8Bit(argv[2]));if(!input.open(QIODevice::ReadOnly))return 26;
  auto records=NoteStore::unpack(input.readAll(),"team");
  QTemporaryDir root;QDir dir(root.path());QList<NoteStore::Record> batch;
  for(auto it=records.begin();it!=records.end();++it)batch.append({it.key(),it.value()});
  NoteStore::append(dir,"team",batch);
  Workspace w(root.path());w.open("team");
  auto block=w.meetingBlocks("p1").value(0).toMap();
  if(block["title"]!="Design review"||block["participants"]!="Lee, Maya"||
     block["transcript"].toStringList()!=QStringList{"0:01  Maya: Ready"})return 27;
  w.changePaper("p2","grid");w.grow(w.pages().last().toMap()["id"].toString());w.reload();w.open("team");
  if(w.pages().size()!=3)return 28;
  for(auto v:w.pages())if(v.toMap()["template"]!="grid")return 29;
  QMap<QString,QByteArray> saved;
  for(const auto &r:NoteStore::rows(dir,"team").list)saved[r.path]=NoteStore::read(dir,"team",r);
  auto packed=NoteStore::pack(saved);QFile output(QString::fromLocal8Bit(argv[3]));
  if(!output.open(QIODevice::WriteOnly)||output.write(packed)!=packed.size())return 30;
 }
 if(argc>=2){Workspace w(tmp.path());w.importPdf(QUrl::fromLocalFile(QString::fromLocal8Bit(argv[1])));if(!w.isPdf()||w.pages().size()!=2)return 22;auto page=w.pages()[0].toMap()["id"].toString();
  QVariantMap point{{"x",.5},{"y",.5},{"pressure",.7}};QVariantMap stroke{{"tool","pen"},{"color","#000000"},{"width",.014},{"points",QVariantList{point}}};
  if(!w.addStroke(page,stroke)||w.strokes(page).size()!=1||w.pdfImage(page,200,300).isNull())return 23;
  auto id=w.active();w.open("");w.reload();w.open(id);if(w.strokes(page).size()!=1)return 24;
  QTemporaryDir out;w.exportPdf(QUrl::fromLocalFile(out.filePath("copy.pdf")));if(!QFile::exists(out.filePath("copy.pdf")))return 25;
 }
 std::cout<<"Offline workspace, exact reducers, folder lock, typed notes, meeting section and PDF annotation persistence passed\n";return 0;
}
