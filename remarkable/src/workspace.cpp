#include "workspace.h"
#include "wire.h"
#include "notestore.h"
#include <QFile>
#include <QGuiApplication>
#include <QSaveFile>
#include <QDateTime>
#include <QJsonDocument>
#include <QDirIterator>
#include <QSet>
#include <QHash>
#include <QRegularExpression>
#include <QPasswordDigestor>
#include <QCryptographicHash>
#include <QImageReader>
#include <QFileInfo>
#include <QBuffer>
#include <QPdfWriter>
#include <QPainter>
#include "pagepaint.h"
#include "notebookpdf.h"
#include <QLocale>
#include <algorithm>
#include <cmath>
namespace {
QString paperStyle(QString t){return QStringList{"blank","ruled","grid","dot","cornell","isometric","music","blackboard"}.contains(t)?t:"blank";}
QByteArray json(const QJsonObject &o){return QJsonDocument(o).toJson(QJsonDocument::Compact);}
int indexOf(const QJsonArray &a,const QString &id){for(int i=0;i<a.size();i++)if(a[i].toObject()["id"].toString()==id)return i;return -1;}
}
Workspace::Workspace(const QString &root,QObject *parent):QObject(parent),root_(root){
 reload();
}
void Workspace::switchRoot(const QString &path){active_.clear();pdf_.reset();selectedFolder_.clear();search_.clear();unlocked_.clear();root_=QDir(path);emit libraryOrderChanged();reload();}
void Workspace::reload(){
 finishStarters();
 auto priorUnlocked=unlocked_;events_.clear();docs_.clear();ink_.clear();inkRows_.clear();inkLru_.clear();history_.clear();renamed_.clear();folderEvents_=QJsonArray();folderMap_.clear();unlocked_.clear();broken_.clear();folderCatalogOk_=true;clock_=0;
 root_.mkpath("."); QFile::setPermissions(root_.absolutePath(),QFileDevice::ReadOwner|QFileDevice::WriteOwner|QFileDevice::ExeOwner);
 // Only notebooks that changed since the last look are read; the rest come from the kept list.
 try{auto l=NoteStore::library(root_,reducer_);docs_=l.docs;folderMap_=l.folders;folderEvents_=l.folderEvents;folderCatalogOk_=l.foldersOk;broken_=l.broken;clock_=l.clock;
  if(!folderCatalogOk_)fail("Folder catalog could not be verified.");else if(!broken_.isEmpty())fail("A private record failed verification; affected content is hidden.");
 }catch(const std::exception &e){folderCatalogOk_=false;fail(QString::fromUtf8(e.what()));}
 for(auto it=priorUnlocked.begin();it!=priorUnlocked.end();++it)if(folderMap_.value(it.key())["lock"].toObject()["hash"].toString()==it.value())unlocked_[it.key()]=it.value();
 if(!folderReadable(selectedFolder_))selectedFolder_.clear();
 if(!readable(docs_.value(active_))){active_.clear();pdf_.reset();}
 const auto half=halfMade_;halfMade_.clear();for(const auto &id:half)if(folderMap_.value(id)["created"].toBool()&&!folderMap_.value(id)["deleted"].toBool())folderEvent("delete",id,{});
 emit changed();
}
QJsonObject Workspace::reduce(const QJsonArray &events){return reducer_.document(events);}
bool Workspace::folderReadable(const QString &id)const{
 if(id.isEmpty())return true;if(!folderCatalogOk_||!folderMap_.contains(id))return false;
 auto f=folderMap_.value(id);if(f["deleted"].toBool())return true;if(!f["created"].toBool())return false;
 auto lock=f["lock"].toObject();return lock.isEmpty()||unlocked_.value(id)==lock["hash"].toString();
}
bool Workspace::readable(const QJsonObject &d)const{
 return !d.isEmpty()&&!d["deleted"].toBool()&&!d["trashed"].toBool()&&!d["locked"].toBool()&&!broken_.contains(d["id"].toString())&&folderReadable(d["folderId"].toString());
}
bool Workspace::isPdf()const{return docs_.value(active_)["type"]=="pdf";}
bool Workspace::isCourse()const{return docs_.value(active_).contains("course");}
bool Workspace::editable()const{const auto d=docs_.value(active_);return readable(d)&&(d["type"]=="notebook"||d["type"]=="pdf"&&pdf_)&&!active_.startsWith("pdf-");}
QVariantList Workspace::documents()const{
 QVariantList out;for(auto d:docs_){
  if(!readable(d))continue;
  auto folder=d["folderId"].toString();if(folderMap_.value(folder)["deleted"].toBool())folder.clear();
  if(search_.trimmed().isEmpty()){if(folder!=selectedFolder_)continue;}else if(!reducer_.matches(d,search_))continue;
  if(d["id"].toString().startsWith("pdf-"))continue; // private Learn course PDF access requires the course registry
  d["readOnly"]=false;out.append(d.toVariantMap());
 }return out;
}
QVariantList Workspace::folders()const{
 QVariantList out;if(!folderCatalogOk_)return out;
 for(auto f:folderMap_)if(f["created"].toBool()&&!f["deleted"].toBool()){
  QVariantMap m{{"id",f["id"].toString()},{"name",f["name"].toString()},{"locked",!folderReadable(f["id"].toString())}};out.append(m);
 }return out;
}
QVariantList Workspace::pages()const{
 auto d=docs_.value(active_);if(!readable(d))return {};
 auto list=d["pages"].toArray().toVariantList();if(isPdf()&&pdf_)try{for(int i=0;i<list.size();i++){auto pg=list[i].toMap();auto size=pdf_->size(i);pg["paper"]=QVariantMap{{"width",size.width()},{"height",size.height()}};list[i]=pg;}}catch(...){return {};}
 return list;
}
// starters.json says which notebooks this tablet made at the first start, and how large each file was then: one that
// is still that size was never written in. Drive (drive.cpp) leaves those out when the account has notebooks already.
namespace {
const QString startersFile=QStringLiteral("starters.json");
bool saveStarters(const QDir &root,const QJsonObject &o){QSaveFile f(root.filePath(startersFile));const auto b=json(o);return f.open(QIODevice::WriteOnly)&&f.setPermissions(QFileDevice::ReadOwner|QFileDevice::WriteOwner)&&f.write(b)==b.size()&&f.commit();}
/** False: other folders were there before, so the ones that were made are deleted like any folder. */
bool takeBack(const QDir &root,const QJsonObject &kept){
 for(const auto &id:kept["docs"].toObject().keys())NoteStore::discard(root,id);
 const auto folders=kept["folders"].toArray();bool own=true;for(const auto &r:NoteStore::rows(root,NoteStore::Folders).list)if(!folders.contains(r.path.section('/',2,2)))own=false;
 if(own)NoteStore::discard(root,NoteStore::Folders);return own;
}
const QString overFile=QStringLiteral("start-over");
}
// No notebook here. What is in Trash, and folders with nothing in them, do not count.
bool Workspace::isEmpty()const{
 if(!broken_.isEmpty()||!folderCatalogOk_)return false;
 for(const auto &d:docs_)if(!d["deleted"].toBool()&&!d["trashed"].toBool())return false;
 return true;
}
bool Workspace::isNew()const{
 if(!isEmpty()||root_.dirName()!="local")return false;
 // Skipped, and Getting started thrown away as well: that is an answer, until the next time someone signs out.
 QFile f(root_.filePath(startersFile));if(f.open(QIODevice::ReadOnly)&&QJsonDocument::fromJson(f.readAll()).object()["folders"].toArray().isEmpty())return false;
 QDir base(root_);base.cdUp();if(QFile::exists(base.filePath("drive-session.enc")))return false;
 return QFile::exists(base.filePath(overFile))||base.entryList({"account-*","adopt*"},QDir::Dirs|QDir::NoDotAndDotDot).isEmpty();
}
void Workspace::leaveAccount(const QString &local){
 const bool nothing=isEmpty();switchRoot(local);QDir base(root_);base.cdUp();const auto over=base.filePath(overFile);
 if(!nothing||!isEmpty()){QFile::remove(over);return;}
 QFile f(over);if(f.open(QIODevice::WriteOnly)){f.setPermissions(QFileDevice::ReadOwner|QFileDevice::WriteOwner);f.close();QFile::remove(root_.filePath(startersFile));}
}
QVariantList Workspace::workspaces()const{return reducer_.workspaces().toVariantList();}
QVariantList Workspace::welcomeArt()const{return reducer_.welcomeArt().toVariantList();}
void Workspace::finishStarters(){
 // The tablet switched off while they were being made: start again with nothing.
 QFile f(root_.filePath(startersFile));if(!f.open(QIODevice::ReadOnly))return;const auto kept=QJsonDocument::fromJson(f.readAll()).object();f.close();
 if(kept["making"].toBool())try{if(!takeBack(root_,kept))for(const auto &id:kept["folders"].toArray())halfMade_.append(id.toString());f.remove();}catch(const std::exception &e){fail(QString::fromUtf8(e.what()));}
}
bool Workspace::startWith(const QString &persona){
 if(!isEmpty())return false;
 try{
  const auto now=qMax(QDateTime::currentMSecsSinceEpoch(),clock_+1);
  if(!make(reducer_.newNotebooks({{"persona",persona.isEmpty()?QJsonValue(QJsonValue::Null):QJsonValue(persona)},{"clock",double(now)}}),true))return false;
  {QDir base(root_);base.cdUp();QFile::remove(base.filePath(overFile));}selectedFolder_.clear();emit changed();return true;
 }catch(const std::exception &e){fail(QString::fromUtf8(e.what()));return false;}
}
QString Workspace::folderTemplate(const QString &id)const{
 // Only where notebooks came from matters here, also for those deleted since.
 QJsonArray docs;for(const auto &d:docs_)if(d["source"].toObject()["home"].toString()==id)docs.append(QJsonObject{{"source",d["source"]}});
 if(id.isEmpty()||docs.isEmpty())return {};try{return reducer_.folderTemplate(id,docs);}catch(...){return {};}
}
bool Workspace::duplicateStructure(const QString &id,bool original){
 const auto folder=folderMap_.value(id);if(id.isEmpty()||!folderReadable(id)||!folder["created"].toBool()||folder["deleted"].toBool())return false;
 QList<QJsonObject> inside;for(const auto &d:docs_)if(d["folderId"].toString()==id&&readable(d)&&!d["id"].toString().startsWith("pdf-"))inside.append(d);
 std::sort(inside.begin(),inside.end(),[](const auto &a,const auto &b){return a["createdAt"].toDouble()>b["createdAt"].toDouble();});QJsonArray docs;for(const auto &d:inside)docs.append(d);
 QSet<QString> names;for(const auto &f:folderMap_)if(f["created"].toBool()&&!f["deleted"].toBool())names.insert(f["name"].toString());
 const auto old=folder["name"].toString();auto name=old.left(74)+" copy";for(int n=2;names.contains(name);n++)name=old.left(72)+" copy "+QString::number(n);
 try{
  const auto now=qMax(QDateTime::currentMSecsSinceEpoch(),clock_+1);const auto from=folderTemplate(id);if(original&&from.isEmpty())return false;
  const auto plan=reducer_.newNotebooks(original?QJsonObject{{"copy",name},{"original",from},{"clock",double(now)}}:QJsonObject{{"copy",name},{"docs",docs},{"template",from},{"clock",double(now)}});
  if(!make(plan,false))return false;selectFolder(plan["folders"].toArray().first().toObject()["folderId"].toString());return true;
 }catch(const std::exception &e){fail(QString::fromUtf8(e.what()));return false;}
}
/** Several notebooks and folders at once. Everything is checked before the first is saved; one failure takes all back. */
bool Workspace::make(const QJsonObject &plan,bool starters){
 auto history=folderEvents_;QList<NoteStore::Record> folders;QJsonArray folderIds;
 for(const auto &v:plan["folders"].toArray()){const auto e=v.toObject();const auto id=e["folderId"].toString();folders.append({"f/v1/"+id+"/"+e["id"].toString()+".json",reducer_.folderBytes(e)});history.append(e);folderIds.append(id);}
 const auto catalog=reducer_.folders(history);
 struct Book{QString id;QJsonArray events;QJsonObject doc;QList<NoteStore::Record> records;};QList<Book> books;
 for(const auto &v:plan["docs"].toArray()){
  Book b;b.id=v.toObject()["id"].toString();b.events=v.toObject()["events"].toArray();b.doc=reduce(b.events);if(!Wire::validId(b.id)||b.doc.isEmpty())throw std::runtime_error("The new notebooks could not be made.");
  for(const auto &x:b.events){const auto e=x.toObject();b.records.append({"m/"+b.id+"/"+e["id"].toString()+".json",json(e)});}books.append(b);
 }
 if(books.isEmpty()&&folders.isEmpty())return false;
 QJsonObject sizes;for(const auto &b:books)sizes[b.id]=0;QJsonObject kept{{"v",1},{"making",true},{"docs",sizes},{"folders",folderIds}};
 try{
  if(starters&&!saveStarters(root_,kept))throw std::runtime_error("Could not save. Device storage may be full.");
  NoteStore::append(root_,NoteStore::Folders,folders);for(const auto &b:books){NoteStore::append(root_,b.id,b.records);sizes[b.id]=double(NoteStore::size(root_,b.id));}
  kept.remove("making");kept["docs"]=sizes;if(starters&&!saveStarters(root_,kept))throw std::runtime_error("Could not save. Device storage may be full.");
 }catch(const std::exception &e){
  const auto why=QString::fromUtf8(e.what());
  try{if(starters){if(!takeBack(root_,kept)){for(const auto &id:folderIds)halfMade_.append(id.toString());reload();}QFile::remove(root_.filePath(startersFile));}
   else{for(const auto &b:books)NoteStore::discard(root_,b.id);QHash<QString,bool> there;for(const auto &r:NoteStore::rows(root_,NoteStore::Folders).list)there[r.path.section('/',2,2)]=true;for(const auto &id:folderIds)if(there.contains(id.toString())){reload();folderEvent("delete",id.toString(),{});}}
  }catch(...){}
  fail(why);return false;
 }
 folderEvents_=history;folderMap_.clear();for(const auto &v:catalog){const auto f=v.toObject();folderMap_[f["id"].toString()]=f;}
 for(const auto &b:books){docs_[b.id]=b.doc;events_[b.id]=b.events;}clock_=qMax(clock_,qint64(plan["clock"].toDouble()));return true;
}
void Workspace::selectFolder(const QString &id){if(!id.isEmpty()&&(!folderReadable(id)||folderMap_.value(id)["deleted"].toBool()))return;active_.clear();pdf_.reset();selectedFolder_=id;search_.clear();emit changed();}
void Workspace::setSearch(const QString &query){auto clean=query.left(200);if(clean==search_)return;search_=clean;emit changed();}
bool Workspace::folderEvent(const QString &kind,const QString &id,const QString &name){
 if(!folderCatalogOk_)return false;auto now=qMax(QDateTime::currentMSecsSinceEpoch(),clock_+1);
 QJsonObject e{{"v",1},{"id",Wire::uuid()},{"folderId",id},{"clock",double(now)},{"op",kind},{"name",name.trimmed()}};
 try{auto bytes=reducer_.folderBytes(e);auto prospective=folderEvents_;prospective.append(e);auto next=reducer_.folders(prospective);
  if(!write("f/v1/"+id+"/"+e["id"].toString()+".json",bytes))return false;
  clock_=now;folderEvents_=prospective;folderMap_.clear();for(auto v:next){auto f=v.toObject();folderMap_[f["id"].toString()]=f;}emit changed();return true;
 }catch(...){fail("Enter a valid folder name.");return false;}
}
void Workspace::createFolder(const QString &name){auto id=Wire::uuid();if(folderEvent("create",id,name))selectFolder(id);}
void Workspace::renameFolder(const QString &id,const QString &name){if(folderReadable(id)&&folderMap_.contains(id)&&!folderMap_[id]["deleted"].toBool())folderEvent("rename",id,name);}
int Workspace::folderSize(const QString &id)const{int n=0;for(const auto &d:docs_)if(d["folderId"].toString()==id&&!d["deleted"].toBool()&&!d["trashed"].toBool()&&!d.contains("course")&&!d["id"].toString().startsWith("pdf-"))n++;return n;}
bool Workspace::removeFolder(const QString &id){
 if(id.isEmpty()||!folderReadable(id)||!folderMap_.contains(id)||folderMap_[id]["deleted"].toBool())return false;
 QStringList inside;for(const auto &d:docs_)if(d["folderId"].toString()==id&&!d["deleted"].toBool()&&!d["trashed"].toBool()&&!d.contains("course")&&!d["id"].toString().startsWith("pdf-"))inside.append(d["id"].toString());
 for(const auto &doc:inside)if(broken_.contains(doc)||!event(doc,"patch",{{"trash",QJsonObject{{"action","trash"},{"scope","document"}}}}))return false;
 if(!folderEvent("delete",id,{}))return false;if(inside.contains(active_)){active_.clear();pdf_.reset();}if(selectedFolder_==id)selectedFolder_.clear();emit changed();return true;
}
QVariantList Workspace::trash()const{
 QList<QJsonObject> found;for(const auto &d:docs_)if(d["trashed"].toBool()&&!d["deleted"].toBool()&&!d["locked"].toBool()&&!broken_.contains(d["id"].toString())&&folderReadable(d["folderId"].toString()))found.append(d);
 std::sort(found.begin(),found.end(),[](const auto &a,const auto &b){return a["updatedAt"].toDouble()>b["updatedAt"].toDouble();});QVariantList out;for(const auto &d:found)out.append(QVariantMap{{"id",d["id"].toString()},{"title",d["title"].toString()},{"tokens",d["trashTokens"].toObject()["document"].toArray().toVariantList()}});return out;
}
QVariantMap Workspace::libraryOrder()const{
 QFile file(root_.filePath("library-order.json"));
 if(!file.open(QIODevice::ReadOnly))return {};
 return QJsonDocument::fromJson(file.readAll()).object().toVariantMap();
}
bool Workspace::saveLibraryOrder(const QVariantMap &order){
 QSaveFile file(root_.filePath("library-order.json"));
 const auto bytes=json(QJsonObject::fromVariantMap(order));
 return file.open(QIODevice::WriteOnly)&&file.setPermissions(QFileDevice::ReadOwner|QFileDevice::WriteOwner)&&file.write(bytes)==bytes.size()&&file.commit();
}
void Workspace::emptyTrash(const QVariantList &observed){
 const auto visible=trash();
 for(const auto &entry:observed){
  const auto row=entry.toMap();
  if(!visible.contains(row)||row.value("tokens").toList().isEmpty())continue;
  if(!event(row.value("id").toString(),"remove",{{"confirmed",true}}))break;
 }
}
void Workspace::restoreDocument(const QString &id){
 const auto d=docs_.value(id);if(!d["trashed"].toBool()||d["deleted"].toBool()||!folderReadable(d["folderId"].toString()))return;
 const auto tokens=d["trashTokens"].toObject()["document"].toArray();if(!tokens.isEmpty())event(id,"patch",{{"trash",QJsonObject{{"action","restore"},{"scope","document"},{"tokens",tokens}}}});
}
bool Workspace::unlockFolder(const QString &id,const QString &password){
 auto lock=folderMap_.value(id)["lock"].toObject();if(lock.isEmpty()||!folderCatalogOk_)return false;
 auto hash=QPasswordDigestor::deriveKeyPbkdf2(QCryptographicHash::Sha256,password.normalized(QString::NormalizationForm_KC).toUtf8(),QByteArray::fromHex(lock["salt"].toString().toLatin1()),lock["rounds"].toInt(),32).toHex();
 if(hash!=lock["hash"].toString().toLatin1()){fail("Incorrect folder password.");return false;}
 unlocked_[id]=lock["hash"].toString();emit changed();return true;
}
void Workspace::moveDocuments(const QStringList &ids,const QString &folder){
 if(!folderReadable(folder)||(!folder.isEmpty()&&folderMap_.value(folder)["deleted"].toBool())||ids.size()>500)return;
 // Validate the whole selection before any event; each move is an immutable event.
 for(const auto &id:ids)if(!readable(docs_.value(id))||docs_.value(id).contains("course"))return;
 for(const auto &id:ids)if(!event(id,"patch",{{"folderV1",QJsonObject{{"v",1},{"id",folder.isEmpty()?QJsonValue(QJsonValue::Null):QJsonValue(folder)}}}}))break;
}
QVariantMap Workspace::shown(const QJsonObject &o)const{
 auto m=o.toVariantMap();
 // Headings, lists, to-dos and marked words are painted as such; plain words need no help.
 static const QRegularExpression marked("(^|\n)(#{1,3} |(  ){0,3}(-|\\d{1,4}\\.) )|\\*\\*|</?u>");
 if(o["kind"]=="text"&&!o.contains("table")&&marked.match(o["text"].toString()).hasMatch())try{m["lines"]=reducer_.textLines(o["text"].toString()).toVariantList();}catch(...){}
 return m;
}
QVariantList Workspace::pageObjects(const QString &page)const{
 QVariantList out;auto d=docs_.value(active_);if(!readable(d)||indexOf(d["pages"].toArray(),page)<0)return out;
 for(auto v:d["objects"].toArray())if(v.toObject()["pageId"].toString()==page){
  auto o=v.toObject();auto m=shown(o);
  if(o["kind"]=="image")try{
    auto digest=o["assetHash"].toString(),logical="a/"+active_+"/"+digest;QFile f(root_.filePath(Wire::physical(logical,digest)));
    if(f.open(QIODevice::ReadOnly)&&f.size()==qint64(o["assetSize"].toDouble())&&f.size()<=8*1024*1024){
      auto bytes=f.readAll();if(Wire::hash(bytes)==digest){QBuffer buffer(&bytes);buffer.open(QIODevice::ReadOnly);QImageReader r(&buffer);r.setDecideFormatFromContent(true);auto n=r.size();if(n.isValid()&&n.width()==o["pixelWidth"].toInt()&&n.height()==o["pixelHeight"].toInt()&&qint64(n.width())*n.height()<=24000000){r.setScaledSize(n.scaled(2048,2048,Qt::KeepAspectRatio));m["image"]=r.read();}}
    }
  }catch(...){}out.append(m);
 }return out;
}
QVariantList Workspace::meetingBlocks(const QString &page)const{
 QVariantList out;auto d=docs_.value(active_);if(!readable(d)||indexOf(d["pages"].toArray(),page)<0)return out;
 for(auto v:d["sections"].toArray()){
  auto s=v.toObject();if(s["type"]!="meeting")continue;auto pg=s["pageIds"].toArray();if(pg.isEmpty())continue;
  auto records=s["records"].toObject();auto position=records["blockLayout"].toObject()["position"].toObject();QString anchor=position["pageId"].toString();
  // Where in the page it stands: from 0, its top, to 1, below it.
  double y=position["y"].toDouble();if(!(y>0&&y<1))y=0;if(anchor=="@end"){anchor=d["pages"].toArray().last().toObject()["id"].toString();y=1;}if(anchor.isEmpty()||indexOf(d["pages"].toArray(),anchor)<0){anchor=pg.first().toString();y=0;}if(anchor!=page)continue;
  QJsonObject display;
  try{
   QJsonObject input;
   for(auto k:{"meetingInfo","meetingSummary","meetingSpeakers","meetingTranscript","meetingText"})
    if(records.contains(k))input[k]=records.value(k);
   display=reducer_.meetingDisplay(input);
  }catch(const std::exception &){
   // Keep the original text readable if an old client saved an invalid suggestion.
   display=records["meetingInfo"].toObject()["header"].toObject();
   QJsonArray lines;for(auto row:records["meetingText"].toObject())lines.append(row);
   display["lines"]=lines;
  }
  auto title=display["title"].toString();if(title.isEmpty())title=s["title"].toString();
  auto participants=display["participants"].toString();
  auto sessions=records["meetingSessions"].toObject();QList<QPair<QString,QJsonObject>> finished;for(auto it=sessions.begin();it!=sessions.end();++it){auto r=it.value().toObject();if(!QStringList{"starting","recording","paused"}.contains(r["state"].toString()))finished.append({it.key(),r});}
  std::sort(finished.begin(),finished.end(),[](auto a,auto b){auto x=a.second["startedAt"].toDouble(),y=b.second["startedAt"].toDouble();return x==y?a.first<b.first:x<y;});
  QJsonObject latest;QStringList transcript; qint64 elapsed=0;auto summaries=records["meetingSummary"].toObject();auto blocks=display["lines"].toArray();
  for(auto session:finished){
   auto summary=summaries[session.first].toObject();if(summary["schema"].toInt()>=2&&(latest.isEmpty()||summary["generatedAt"].toDouble()>latest["generatedAt"].toDouble()))latest=summary;
   QList<QJsonObject> lines;for(auto b:blocks){auto row=b.toObject();if(row["recordingId"].toString()==session.first)lines.append(row);}
   std::sort(lines.begin(),lines.end(),[](auto a,auto b){return a["startMs"].toDouble()<b["startMs"].toDouble();});
   for(auto line:lines){auto ms=elapsed+qint64(line["startMs"].toDouble());transcript.append(QString("%1:%2  %3").arg(ms/60000).arg(ms/1000%60,2,10,QChar('0')).arg(line["text"].toString()));}
   elapsed+=qint64(session.second["elapsedMs"].toDouble());
  }
  QString when;for(const auto &session:finished){const auto started=session.second["startedAt"].toDouble();if(started>0){when=QLocale().toString(QDateTime::fromMSecsSinceEpoch(qint64(started)),"d MMM yyyy, hh:mm");break;}}
  if(elapsed>0){const auto sec=elapsed/1000;const auto two=[](qint64 n){return QString("%1").arg(n,2,10,QChar('0'));};when+=(when.isEmpty()?QString():QString::fromUtf8(" · "))+(sec>=3600?QString::number(sec/3600)+":"+two(sec/60%60):QString::number(sec/60))+":"+two(sec%60);}
  QVariantMap m{{"id",s["id"].toString()},{"title",title},{"participants",participants},{"transcript",transcript},{"partialAudio",latest["partialAudio"].toBool()},{"y",y},{"name",s["title"].toString()},{"when",when}};
  for(auto k:{"keyPoints","actions"}){QStringList list;for(auto row:latest[k].toArray())list.append(row.toObject()["text"].toString());m[k]=list;}
  out.append(m);
 }
 // From the top of the page down.
 std::stable_sort(out.begin(),out.end(),[](const QVariant &a,const QVariant &b){return a.toMap()["y"].toDouble()<b.toMap()["y"].toDouble();});return out;
}
void Workspace::addMeeting(const QString &page){
 if(!editable()||isPdf()||isCourse())return;auto d=docs_.value(active_);auto pages=d["pages"].toArray();if(indexOf(pages,page)<0)return;
 QString after=page,previous;for(auto v:d["sections"].toArray()){auto s=v.toObject();auto ids=s["pageIds"].toArray();if(ids.contains(page)){previous=s["id"].toString();after=ids.last().toString();break;}}
 QString section=Wire::uuid(),pg=Wire::uuid();QJsonObject op{{"v",1},{"op","create"},{"id",section},{"title","Meeting"},{"type","meeting"},{"pageId",pg},{"afterId",previous.isEmpty()?QJsonValue(QJsonValue::Null):QJsonValue(previous)}};
 event(active_,"page-add",{{"page",QJsonObject{{"id",pg},{"template",pages[indexOf(pages,after)].toObject()["template"]}}},{"afterId",after},{"sectionV1",op}});
}
namespace {
QSizeF paperSize(const QJsonObject &page){const auto paper=page["paper"].toObject();return {paper["width"].toDouble(595.28),paper["height"].toDouble(841.89)};}
QJsonObject placeOf(const QJsonObject &section){return section["records"].toObject()["blockLayout"].toObject()["position"].toObject();}
}
QString Workspace::pageWithRoom(QString page,double top,double height,double &y){
 for(;;){
  const auto doc=docs_.value(active_);const auto pages=doc["pages"].toArray();const int at=indexOf(pages,page);if(at<0)return {};
  y=top;for(const auto &v:doc["objects"].toArray()){const auto o=v.toObject();if(o["pageId"]==page&&!o["paperBackground"].toBool())y=qMax(y,o["y"].toDouble()+o["h"].toDouble()+.02);}
  if(y+height<=.98)return page;
  if(at+1==pages.size()){grow(page);if(docs_.value(active_)["pages"].toArray().size()==pages.size()){fail(isPdf()?"The last page of this PDF is full.":"No page could be added.");return {};}}
  page=docs_.value(active_)["pages"].toArray()[at+1].toObject()["id"].toString();
 }
}
// Words are measured with their font, which only an app with a screen has. Without one, a note keeps the height it has.
static bool canMeasure(){return qobject_cast<QGuiApplication*>(QCoreApplication::instance());}
QString Workspace::addTyped(const QString &from,const QString &text){
 if(!editable()||text.trimmed().isEmpty()||indexOf(docs_.value(active_)["pages"].toArray(),from)<0)return {};
 QJsonObject note{{"id",Wire::uuid()},{"kind","text"},{"x",.09},{"y",.09},{"w",.82},{"h",.25},{"text",text},{"color","#000000"},{"fontSize",.0165},{"fontFamily","calibri"},{"bold",false},{"italic",false},{"align","left"}};
 // A short note goes where all of it fits, a long one starts where a quarter of the page is free.
 double y=0,room=.25;if(canMeasure()){const auto pages=docs_.value(active_)["pages"].toArray();room=qBound(.02,PagePaint::fitText(shown(note),paperSize(pages[indexOf(pages,from)].toObject())).height+.004,.25);}
 const auto page=pageWithRoom(from,.09,room,y);if(page.isEmpty())return {};note["pageId"]=page;note["y"]=y;
 return saveText(note,true)?page:QString();
}
QString Workspace::editTyped(const QString &id,const QString &typed,const QString &was,const QString &page){
 if(!editable()||typed==was)return {};
 for(auto v:docs_[active_]["objects"].toArray()){auto o=v.toObject();if(o["id"]!=id||o["kind"]!="text")continue;
  QString said,text=typed;const auto now=o["text"].toString();
  if(now!=was)try{const auto kept=reducer_.keepBoth(was,now,typed,o["table"].toObject()["widths"].toArray().size());text=kept["text"].toString();said=kept["said"].toString();}catch(const std::exception &e){fail(QString::fromUtf8(e.what()));return {};}
  if(text==now)return {};
  bool saved;if(o.contains("table")||o.contains("cleanup"))saved=event(active_,"object-patch",{{"id",id},{"patch",QJsonObject{{"text",text.left(16000)}}}});
  else{o["text"]=text;saved=saveText(o,false);}
  if(saved&&!said.isEmpty())fail(said);
  return {};}
 return addTyped(page,typed);
}
bool Workspace::saveText(QJsonObject note,bool fresh){
 try{
  const auto doc=docs_.value(active_);auto pages=doc["pages"].toArray();QList<QPair<QString,QJsonObject>> list;bool cut=false,lost=false;
  for(;;){
   int at=indexOf(pages,note["pageId"].toString());if(at<0)return false;const auto size=paperSize(pages[at].toObject());const double y=note["y"].toDouble();auto text=note["text"].toString();
   QString rest;QJsonObject next;double need=note["h"].toDouble();
   if(canMeasure()){
    const auto fit=PagePaint::fitText(shown(note),size);need=fit.height+.004;
    if(fit.line>=0){
     const auto split=reducer_.splitText(text,fit.line,fit.at);const auto first=split["first"].toString();
     // The page after it takes the rest: at the head of a note that already goes on there, or on an empty page, which is added if need be.
     if(!isPdf()&&(!first.trimmed().isEmpty()||y>.02)){
      const auto after=pages[at].toObject();const auto there=at+1<pages.size()?pages[at+1].toObject()["id"].toString():QString();bool empty=!there.isEmpty();
      for(const auto &v:doc["sections"].toArray()){const auto s=v.toObject();if(s["type"].toString("handwritten")!="handwritten"&&(s["pageIds"].toArray().contains(there)||placeOf(s)["pageId"].toString()==there))empty=false;}
      if(!there.isEmpty()&&indexOf(doc["pages"].toArray(),there)>=0&&!Wire::materialize(pageOps(there)).isEmpty())empty=false;
      for(const auto &v:doc["objects"].toArray()){const auto o=v.toObject();if(o["pageId"].toString()!=there||o["paperBackground"].toBool())continue;empty=false;
       if(o["kind"]=="text"&&!o.contains("table")&&!o.contains("cleanup")&&std::abs(o["x"].toDouble()-note["x"].toDouble())<.002&&std::abs(o["w"].toDouble()-note["w"].toDouble())<.002&&o["y"].toDouble()<.02)next=o;}
      if(!next.isEmpty()){text=first;rest=split["rest"].toString()+"\n"+next["text"].toString();}
      else{
       auto where=there;if(!empty){const auto page=blankPage(after);where=page["id"].toString();if(!page.isEmpty()){list.append({"page-add",{{"page",page},{"afterId",after["id"]}}});pages.insert(at+1,page);}}
       if(!where.isEmpty()){text=first;rest=split["rest"].toString();next=note;next["id"]=Wire::uuid();next["pageId"]=where;next["y"]=.004;}
      }
      if(!rest.isEmpty()){auto top=note;top["text"]=text;need=PagePaint::fitText(shown(top),size).height+.004;}
     }
     if(rest.isEmpty())cut=true;
    }
   }
   const double h=qMin(1-y,qMax(.02,need));if(text.size()>16000){text=text.left(16000);lost=true;}
   if(!rest.isEmpty()&&text.trimmed().isEmpty()){if(!fresh)list.append({"object-remove",{{"id",note["id"]}}});}
   else if(fresh){note["text"]=text;note["h"]=h;list.append({"object-add",{{"object",note}}});}
   else list.append({"object-patch",{{"id",note["id"]},{"patch",QJsonObject{{"text",text},{"x",note["x"]},{"y",note["y"]},{"w",note["w"]},{"h",h}}}}});
   if(rest.isEmpty())break;
   fresh=indexOf(doc["objects"].toArray(),next["id"].toString())<0;note=next;note["text"]=rest;
  }
  if(!events(active_,list))return false;
  if(lost)fail("A note here can hold 16,000 characters. What came after that was not kept.");
  else if(cut)fail("This note is longer than the page. Its last lines are kept, but there is no room to show them. Make it shorter, or start another note.");
  return true;
 }catch(const std::exception &e){fail(QString::fromUtf8(e.what()));return false;}
}
void Workspace::trashDocument(const QString &id){if(readable(docs_.value(id))&&!docs_.value(id).contains("course")&&event(id,"patch",{{"trash",QJsonObject{{"action","trash"},{"scope","document"}}}})){if(active_==id){active_.clear();pdf_.reset();}emit changed();}}
QString Workspace::title()const{return docs_.value(active_)["title"].toString();}
void Workspace::fail(const QString &e){error_=e;emit errorChanged();}
void Workspace::clearError(){error_.clear();emit errorChanged();}
bool Workspace::write(const QString &path,const QByteArray &bytes){
 try{if(auto book=NoteStore::notebookOf(path);!book.isEmpty()){for(const auto &row:NoteStore::append(root_,book,{{path,bytes}}))if(path.startsWith("i/")&&inkRows_.contains(book))inkRows_[book].append(row);return true;}
  auto filename=Wire::physical(path,Wire::hash(bytes));QSaveFile f(root_.filePath(filename));if(!f.open(QIODevice::WriteOnly)||!f.setPermissions(QFileDevice::ReadOwner|QFileDevice::WriteOwner)||f.write(bytes)!=bytes.size()||!f.commit()){fail("Could not save. Device storage may be full.");return false;}return true;}catch(const std::exception &e){fail(QString::fromUtf8(e.what()));return false;}
}
bool Workspace::event(const QString &doc,const QString &kind,const QJsonObject &payload){return events(doc,{{kind,payload}});}
/** Changes that belong together: all of them are checked before the first is saved, and they are saved in one go. */
bool Workspace::events(const QString &doc,const QList<QPair<QString,QJsonObject>> &list){
 if(list.isEmpty())return true;auto now=qMax(QDateTime::currentMSecsSinceEpoch(),clock_+1);
 try{
  if(!events_.contains(doc))events_[doc]=NoteStore::events(root_,doc);auto next=events_.value(doc);QList<NoteStore::Record> records;
  for(const auto &c:list){const auto id=Wire::uuid();const QJsonObject e{{"id",id},{"docId",doc},{"kind",c.first},{"clock",double(now++)},{"payload",c.second}};next.append(e);records.append({"m/"+doc+"/"+id+".json",json(e)});}
  auto reduced=reduce(next);if(reduced.isEmpty())return false;
  try{NoteStore::append(root_,doc,records);}catch(const std::exception &e){fail(QString::fromUtf8(e.what()));return false;}
  clock_=now-1;events_[doc]=next;docs_[doc]=reduced;emit changed();return true;
 }catch(...){fail("The notebook change could not be validated.");return false;}
}
void Workspace::create(const QString &title,const QString &paper){
 const auto id=Wire::uuid();auto old=active_;active_=id;
 QJsonObject payload{{"type","notebook"},{"title",title.trimmed().left(180).isEmpty()?"Untitled":title.trimmed().left(180)},{"pages",QJsonArray{QJsonObject{{"id",Wire::uuid()},{"template",paperStyle(paper)}},QJsonObject{{"id",Wire::uuid()},{"template",paperStyle(paper)}}}}}; // two pages, as in the other apps
 if(!selectedFolder_.isEmpty()&&folderReadable(selectedFolder_))payload["folderV1"]=QJsonObject{{"v",1},{"id",selectedFolder_}};
 event(id,"create",payload);
 if(!docs_.contains(id)){active_=old;emit changed();}
}
void Workspace::open(const QString &id){
 if(id.isEmpty()){active_.clear();pdf_.reset();emit changed();return;}
 auto d=docs_.value(id);if(!readable(d)||id.startsWith("pdf-"))return;
 if(d["type"]=="pdf"){
  auto path=originalPath(d);
  if(!QFile::exists(path)){emit pdfRequested(id);return;}
  try{
   if(PdfDocument::digestFile(path)!=d["contentHash"].toString()||QFileInfo(path).size()!=qint64(d["size"].toDouble()))throw std::runtime_error("PDF integrity mismatch");
   auto reader=std::make_unique<PdfDocument>(path);
   if(d["pages"].toArray().isEmpty()){QJsonArray p;for(int i=0;i<reader->count();i++)p.append(QJsonObject{{"id","pdf-"+QString::number(i+1)},{"template","blank"}});if(!event(id,"patch",{{"pages",p}}))throw std::runtime_error("Could not persist PDF page IDs");d=docs_.value(id);}
   if(d["pages"].toArray().size()!=reader->count())throw std::runtime_error("PDF page count mismatch");
   pdf_=std::move(reader);
  }catch(const std::exception &e){fail(QString::fromUtf8(e.what()));return;}
 }else pdf_.reset();
 active_=id;emit changed();
}
QString Workspace::originalPath(const QJsonObject &d)const{
 const auto hash=d["contentHash"].toString();return root_.filePath(Wire::physical("p/"+d["id"].toString()+"/"+hash+".pdf",hash));
}
void Workspace::importPdf(const QUrl &path){
 if(!path.isLocalFile())return;auto src=path.toLocalFile();
 try{
  PdfDocument reader(src);auto hash=PdfDocument::digestFile(src),id=Wire::uuid();
  QJsonObject payload{{"type","pdf"},{"title",QFileInfo(src).completeBaseName().left(180)},{"contentHash",hash},{"size",double(QFileInfo(src).size())}};
  QJsonArray pages;for(int i=0;i<reader.count();i++)pages.append(QJsonObject{{"id","pdf-"+QString::number(i+1)},{"template","blank"}});payload["pages"]=pages;
  if(!selectedFolder_.isEmpty()&&folderReadable(selectedFolder_))payload["folderV1"]=QJsonObject{{"v",1},{"id",selectedFolder_}};
  auto original=payload;original["id"]=id;PdfDocument::verifiedCopy(src,originalPath(original),hash);
  if(event(id,"create",payload))open(id);
 }catch(const std::exception &e){fail(QString::fromUtf8(e.what()));}
}
QImage Workspace::pdfImage(const QString &page,int w,int h){
 if(!pdf_||!readable(docs_.value(active_)))return {};
 try{auto index=indexOf(docs_.value(active_)["pages"].toArray(),page);if(index<0)return {};
  if(w<1||h<1)return {};auto scale=qMin(1.,qMin(4096./w,qMin(4096./h,std::sqrt(8000000./(qint64(w)*h)))));
  return pdf_->render(index,qMax(1,int(w*scale)),qMax(1,int(h*scale)));
 }catch(const std::exception &e){fail(QString::fromUtf8(e.what()));return {};}
}
void Workspace::exportPdf(const QUrl &dest){
 auto d=docs_.value(active_);if(!readable(d)||!dest.isLocalFile())return;
 try{
  const auto output=dest.toLocalFile();if(QFile::exists(output))throw std::runtime_error("Choose a new filename; original files are never overwritten");
  auto objectsFor=[&](const QString &page){auto list=pageObjects(page);for(auto v:list){auto o=v.toMap();if(o["kind"]=="image"&&o["image"].value<QImage>().isNull())throw std::runtime_error("An image is not cached or did not pass verification; sync before exporting");}return list;};
  if(isPdf()){
   if(!pdf_)throw std::runtime_error("Open the verified PDF first");
   PdfDocument copy(originalPath(d));const auto pages=d["pages"].toArray();
   if(pages.size()!=copy.count())throw std::runtime_error("PDF page manifest mismatch");
   copy.exportAnnotatedStreaming(output,
    [&](int i){return Wire::materialize(pageOps(pages[i].toObject()["id"].toString()));},
    [&](int i){auto objects=objectsFor(pages[i].toObject()["id"].toString());if(objects.isEmpty())return QImage();
      auto sz=copy.size(i);QSize dim(qMax(1,int(sz.width()*2)),qMax(1,int(sz.height()*2)));if(dim.width()>2048||dim.height()>2048)dim.scale(2048,2048,Qt::KeepAspectRatio);
      QImage overlay(dim,QImage::Format_ARGB32);if(overlay.isNull())throw std::runtime_error("Cannot allocate PDF overlay");overlay.fill(Qt::transparent);QPainter painter(&overlay);PagePaint::objects(painter,dim,objects);painter.end();return overlay;});

  }else{
   auto pages=d["pages"].toArray();if(pages.isEmpty())throw std::runtime_error("Notebook has no visible pages");
   // A meeting below the last page stays below the last page there is. Pages at the end with nothing on them are left out.
   const auto meetingsOn=[&](const QString &id,bool below){QVariantList list;for(const auto &m:meetingBlocks(id))if((m.toMap()["y"].toDouble()>=1)==below)list.append(m);return list;};
   const auto lowest=[&](const QString &id){double y=0;for(const auto &v:d["objects"].toArray()){const auto o=v.toObject();if(o["pageId"].toString()==id&&!o["paperBackground"].toBool())y=qMax(y,o["y"].toDouble()+o["h"].toDouble());}for(const auto &v:Wire::materialize(pageOps(id)))for(const auto &q:v.toObject()["points"].toArray())y=qMax(y,q.toObject()["y"].toDouble());return y;};
   const auto after=meetingsOn(pages.last().toObject()["id"].toString(),true);
   while(pages.size()>1){const auto id=pages.last().toObject()["id"].toString();if(lowest(id)>0||!meetingsOn(id,false).isEmpty())break;pages.removeLast();}
   QSaveFile file(output);if(!file.open(QIODevice::WriteOnly)||!file.setPermissions(QFileDevice::ReadOwner|QFileDevice::WriteOwner))throw std::runtime_error("Cannot create notebook export");
   {
    QPdfWriter writer(&file);writer.setTitle(d["title"].toString());writer.setResolution(72);QList<NotebookPdf::Page> sheets;
    for(const auto &p:pages){const auto pg=p.toObject();const auto id=pg["id"].toString();const auto paper=pg["paper"].toObject();const QSizeF size(paper["width"].toDouble(595.28),paper["height"].toDouble(841.89));const auto style=pg["template"].toString();const auto items=objectsFor(id);const auto strokes=Wire::materialize(pageOps(id));
     sheets.append({size,[=](QPainter &painter){PagePaint::paper(painter,size,style,paper.toVariantMap());PagePaint::objects(painter,size,items);for(const auto &v:strokes)PagePaint::stroke(painter,size,v.toObject().toVariantMap());},meetingsOn(id,false),lowest(id)});}
    sheets.last().meetings+=after;NotebookPdf::write(writer,sheets);
   }
   if(!file.commit())throw std::runtime_error("Notebook export failed");
  }
  fail("Export saved as a separate PDF.");
 }catch(const std::exception &e){fail(QString::fromUtf8(e.what()));}
}
QString Workspace::insertImage(const QString &from,const QUrl &source){
 if(!editable()||!source.isLocalFile()||indexOf(docs_.value(active_)["pages"].toArray(),from)<0)return {};
 try{QFile f(source.toLocalFile());if(!f.open(QIODevice::ReadOnly)||f.size()<1||f.size()>8*1024*1024)throw std::runtime_error("Choose a PNG or JPEG under 8 MB");
 auto b=f.readAll();QBuffer buf(&b);buf.open(QIODevice::ReadOnly);QImageReader r(&buf);r.setDecideFormatFromContent(true);auto format=r.format();auto sz=r.size();
 if((format!="png"&&format!="jpeg")||!sz.isValid()||qint64(sz.width())*sz.height()>24000000)throw std::runtime_error("Image must be a valid PNG or JPEG");
 auto digest=Wire::hash(b);if(!write("a/"+active_+"/"+digest,b))return {};
 const double w=.7,h=qMin(.7,w*sz.height()/sz.width());double y=0;const auto page=pageWithRoom(from,.1,h,y);if(page.isEmpty())return {};
 return event(active_,"object-add",{{"object",QJsonObject{{"id",Wire::uuid()},{"pageId",page},{"kind","image"},{"x",.1},{"y",y},{"w",w},{"h",h},{"assetHash",digest},{"mime",format=="png"?"image/png":"image/jpeg"},{"assetSize",double(b.size())},{"pixelWidth",sz.width()},{"pixelHeight",sz.height()},{"name",QFileInfo(source.toLocalFile()).fileName().left(180)}}}})?page:QString();
 }catch(const std::exception &e){fail(QString::fromUtf8(e.what()));return {};}
}
void Workspace::rename(const QString &title){if(editable()&&!isCourse()&&!title.trimmed().isEmpty())event(active_,"patch",{{"title",title.trimmed().left(180)}});}
void Workspace::grow(const QString &lastId){
 const auto p=docs_.value(active_)["pages"].toArray();if(!p.isEmpty()&&p.last().toObject()["id"].toString()==lastId)addPage(lastId);
}
/** A blank page after that one, with its paper. Empty when there can be none. */
QString Workspace::addPage(const QString &after){
 const auto p=docs_.value(active_)["pages"].toArray();const int at=indexOf(p,after);if(!editable()||isPdf()||at<0||p.size()>=3000)return {};
 const auto page=blankPage(p[at].toObject());return !page.isEmpty()&&event(active_,"page-add",{{"page",page},{"afterId",after}})?page["id"].toString():QString();
}
QJsonObject Workspace::blankPage(const QJsonObject &old)const{
 QJsonObject pg{{"id",Wire::uuid()},{"template",old["template"]}};if(isCourse()){if(!old["context"].isObject())return {};pg["context"]=old["context"];}if(old["paper"].isObject()){auto paper=old["paper"].toObject();paper.remove("backgroundId");pg["paper"]=paper;}
 return pg;
}
void Workspace::changePaper(const QString &page,const QString &style){
 const auto pages=docs_.value(active_)["pages"].toArray();
 const int index=indexOf(pages,page);
 if(!editable()||isPdf()||index<0||paperStyle(style)!=style)return;
 // Match the companion template picker. Keep size, spacing, margins and
 // tint, but detach the old background image when a pattern is selected.
 auto meta=pages[index].toObject()["paper"].toObject();
 meta.remove("backgroundId");
 QJsonObject rule{{"template",style},{"paper",meta.isEmpty()?QJsonValue(QJsonValue::Null):QJsonValue(meta)}};
 event(active_,"patch",{{"notebookPaper",rule}});
}
QString Workspace::inkKey(const QString &page)const{return active_+"/"+page;}
QString Workspace::inkAuthority()const{return isPdf()?active_+":"+docs_.value(active_)["contentHash"].toString():active_;}
void Workspace::InkPage::include(const QJsonObject &op){
 const auto id=op["id"].toString();
 used.insert(id);
 for(auto target:op["targets"].toArray())used.insert(target.toString());
 if(op["kind"]=="add"){
  const double time=op["time"].toDouble();
  if(time>lastTime||(time==lastTime&&id>lastId)){lastTime=time;lastId=id;}
  points+=op["stroke"].toObject()["points"].toArray().size();
 }
 ops.append(op);
}
QJsonArray Workspace::pageOps(const QString &page){return loadInk(page).ops;}
Workspace::InkPage &Workspace::loadInk(const QString &page){
 const auto key=inkKey(page);
 inkLru_.removeAll(key);inkLru_.append(key);
 while(inkLru_.size()>3)ink_.remove(inkLru_.takeFirst());
 auto cached=ink_.find(key);
 if(cached!=ink_.end())return cached.value();
 InkPage loaded;
 const auto prefix="i/"+active_+"/"+page+"/";
 if(!inkRows_.contains(active_)){inkRows_.clear();QList<NoteStore::Row> found;for(const auto &row:NoteStore::rows(root_,active_).list)if(row.path.startsWith("i/"))found.append(row);inkRows_[active_]=found;}
 for(const auto &row:inkRows_.value(active_)){
  if(!row.path.startsWith(prefix))continue;
  auto bytes=NoteStore::read(root_,active_,row);if(row.path!=prefix+row.digest.left(32)+".bin")throw std::runtime_error("Ink hash mismatch");auto batch=Wire::decode(bytes);
  for(auto v:batch){
   const auto op=v.toObject();
   if(op["doc"].toString()!=inkAuthority()||op["page"].toString()!=page)
    throw std::runtime_error("Ink belongs to another page or original");
   loaded.include(op);
   if(loaded.points>300000||loaded.ops.size()>100000)
    throw std::runtime_error("Page ink exceeds tablet memory budget");
  }
 }
 // Verify duplicate IDs across all remote batches once, before caching.
 Wire::materialize(loaded.ops);
 return ink_.insert(key,std::move(loaded)).value();
}

QVariantList Workspace::strokes(const QString &page){try{auto d=docs_.value(active_);if(!readable(d)||indexOf(d["pages"].toArray(),page)<0)return {};return Wire::materialize(pageOps(page)).toVariantList();}catch(const std::exception &e){fail(QString::fromUtf8(e.what()));return {};}}
bool Workspace::commitInk(const QString &page,const QJsonArray &ops){
 auto d=docs_.value(active_);if(ops.isEmpty()||!editable()||indexOf(d["pages"].toArray(),page)<0)return false;
 try{
  auto &state=loadInk(page);
  const auto bytes=Wire::encode(ops); // validates every new operation
  QSet<QString> incoming;
  qint64 points=state.points;
  for(auto v:ops){
   const auto op=v.toObject();
   const auto id=op["id"].toString();
   if(op["doc"]!=inkAuthority()||op["page"]!=page||state.used.contains(id)||incoming.contains(id))
    throw std::runtime_error("Conflicting local ink identity");
   incoming.insert(id);
   points+=op["stroke"].toObject()["points"].toArray().size();
  }
  if(points>300000||state.ops.size()+ops.size()>100000)
   throw std::runtime_error("Page ink exceeds tablet memory budget");
  const auto path="i/"+active_+"/"+page+"/"+Wire::hash(bytes).left(32)+".bin";
  if(!write(path,bytes))return false;
  // Preserve the same time/ID ordering as materialize, including clock skew.
  // Only a durable, single, in-order addition can extend the live canvas.
  const auto op=ops.first().toObject();
  const double time=op["time"].toDouble();
  const bool append=ops.size()==1&&op["kind"]=="add"&&
   (time>state.lastTime||(time==state.lastTime&&op["id"].toString()>state.lastId));
  for(auto v:ops)state.include(v.toObject());
  if(append)emit strokeAppended(page,op["stroke"].toObject().toVariantMap());
  else emit inkChanged(page);
  return true;
 }catch(const std::exception &e){fail(QString::fromUtf8(e.what()));return false;}
}
bool Workspace::addStroke(const QString &page,const QVariantMap &stroke){
 auto s=QJsonObject::fromVariantMap(stroke);auto id=Wire::uuid();s["id"]=id;
 // No finer than the Marker writes, as in web/src/ink.js, so pages of handwriting stay small.
 {QJsonArray fine;for(auto v:s["points"].toArray()){auto p=v.toObject();for(auto k:{"x","y"})p[k]=std::round(p[k].toDouble()*65536)/65536;p["pressure"]=std::round(p["pressure"].toDouble()*1024)/1024;fine.append(p);}s["points"]=fine;}
 QJsonObject op{{"id",id},{"doc",inkAuthority()},{"page",page},{"time",double(QDateTime::currentMSecsSinceEpoch())},{"kind","add"},{"stroke",s}};
 if(!commitInk(page,QJsonArray{op}))return false;auto &h=history_[inkKey(page)];h.append(QJsonArray{op});if(h.size()>50)h.removeFirst();return true;
}
bool Workspace::erase(const QString &page,const QStringList &ids){if(!editable()||ids.isEmpty())return false;QJsonArray targets,restore;QJsonArray live;try{live=Wire::materialize(pageOps(page));}catch(const std::exception &e){fail(QString::fromUtf8(e.what()));return false;}for(auto s:live){auto o=s.toObject();if(ids.contains(o["id"].toString())){targets.append(o["id"]);restore.append(o);}}if(targets.isEmpty())return false;
 QJsonObject op{{"id",Wire::uuid()},{"doc",inkAuthority()},{"page",page},{"time",double(QDateTime::currentMSecsSinceEpoch())},{"kind","erase"},{"targets",targets}};if(!commitInk(page,QJsonArray{op}))return false;auto &h=history_[inkKey(page)];h.append(QJsonArray{QJsonObject{{"kind","restore"},{"strokes",restore}}});if(h.size()>50)h.removeFirst();return true;
}
bool Workspace::undo(const QString &page){if(!editable())return false;auto &h=history_[inkKey(page)];if(h.isEmpty())return false;auto last=h.last()[0].toObject();QJsonArray ops;auto now=double(QDateTime::currentMSecsSinceEpoch());
 if(last["kind"]=="space"){if(!takeBackSpace(last))return false;for(auto &list:history_)for(int i=list.size()-1;i>=0;i--)if(list[i][0].toObject()["id"]==last["id"])list.removeAt(i);return true;}
 if(last["kind"]=="add")ops.append(QJsonObject{{"id",Wire::uuid()},{"doc",inkAuthority()},{"page",page},{"time",now},{"kind","erase"},{"targets",QJsonArray{nowKnownAs(last["id"].toString())}}});
 else for(auto v:last["strokes"].toArray()){auto s=v.toObject();auto id=Wire::uuid();renamed_[s["id"].toString()]=id;s["id"]=id;ops.append(QJsonObject{{"id",id},{"doc",inkAuthority()},{"page",page},{"time",now},{"kind","add"},{"stroke",s}});}
 if(!commitInk(page,ops))return false;h.removeLast();return true;
}
// ---- Extra space. Which things move, and where to, is decided by the code the other apps use.
QJsonObject Workspace::spaceRequest(const QString &page,double y,QStringList &ids,QList<Thing> &things){
 const auto d=docs_.value(active_);const auto pages=d["pages"].toArray();const int first=indexOf(pages,page);if(!editable()||isPdf()||first<0)return {};
 QSet<QString> held;for(const auto &v:d["sections"].toArray()){const auto section=v.toObject();if(section["type"].toString("handwritten")!="handwritten")for(const auto &id:section["pageIds"].toArray())held.insert(id.toString());}
 QJsonArray out;bool found=false;
 for(int i=first;i<pages.size();i++){
  const auto pg=pages[i].toObject();const auto id=pg["id"].toString();const auto size=paperSize(pg);QJsonArray list;bool below=false;
  const auto put=[&](double top,double bottom,double at,const Thing &t,bool fixed=false){QJsonObject o{{"top",top},{"bottom",qMin(1.,bottom)},{"at",at},{"n",things.size()}};if(fixed)o["fixed"]=true;list.append(o);things.append(t);below=below||at>=y;};
  for(const auto &v:d["objects"].toArray()){const auto o=v.toObject();if(o["pageId"].toString()!=id||o["paperBackground"].toBool())continue;
   const double top=o["y"].toDouble();put(top,top+o["h"].toDouble()+(o["caption"].toString().isEmpty()?0:.03),top+.005,{"object",o},o.contains("cleanup"));}
  // A stroke goes with the side its middle is on.
  for(const auto &v:Wire::materialize(pageOps(id))){const auto stroke=v.toObject();double low=1,high=0;for(const auto &p:stroke["points"].toArray()){const double at=p.toObject()["y"].toDouble();low=qMin(low,at);high=qMax(high,at);}put(low,high+stroke["width"].toDouble()/2,(low+high)/2,{"stroke",stroke});}
  for(const auto &v:d["sections"].toArray()){const auto section=v.toObject();const auto own=section["pageIds"].toArray();if(section["type"].toString("handwritten")=="handwritten"||own.isEmpty())continue;
   const auto at=placeOf(section);const auto there=at["pageId"].toString();const bool placed=indexOf(pages,there)>=0;if(there=="@end"||(placed?there:own.first().toString())!=id)continue;
   const double h=placed&&at["y"].toDouble()>0&&at["y"].toDouble()<1?at["y"].toDouble():0;put(h,h,h,{"section",QJsonObject{{"id",section["id"]},{"y",h},{"before",at}}});}
  ids.append(id);out.append(QJsonObject{{"things",list},{"size",QJsonArray{size.width(),size.height()}},{"held",held.contains(id)}});
  if(found)break;found=ids.size()>1?!list.isEmpty():below;
 }
 return {{"pages",out},{"page",pages[first]},{"y",y},{"last",ids.last()==pages.last().toObject()["id"].toString()}};
}
QVariantMap Workspace::spaceAt(const QString &page,double y){
 try{QStringList ids;QList<Thing> things;auto ask=spaceRequest(page,y,ids,things);if(ask.isEmpty())return {};ask["rows"]=0;return reducer_.space(ask).toVariantMap();}
 catch(const std::exception &e){fail(QString::fromUtf8(e.what()));return {};}
}
bool Workspace::space(const QString &page,double y,int rows){
 if(!rows)return false;
 // What was done so far, for Undo, and to take it back when a step fails.
 QJsonObject done{{"kind","space"},{"id",Wire::uuid()}};QSet<QString> touched{page};
 try{
  QStringList ids;QList<Thing> things;auto ask=spaceRequest(page,y,ids,things);if(ask.isEmpty())return false;ask["rows"]=rows;const auto plan=reducer_.space(ask);
  if(plan["fixed"].toBool()){fail("Text made from handwriting by an earlier version can’t be moved.");return false;}
  QJsonArray added;
  for(int i=0;i<plan["news"].toInt();++i){
   const auto page=addPage(i?added.last().toString():ids.value(plan["add"].toInt()));
   if(page.isEmpty()){takeBackSpace(done);fail("No page could be added.");return false;}
   added.append(page);done["added"]=added;touched.insert(page);
  }
  const auto name=[&](const QJsonValue &v){return v.isString()?added.at(v.toString().mid(3).toInt()).toString():ids.value(v.toInt());};
  QList<QPair<QString,QJsonObject>> list;QJsonArray objects,sections,ink;
  for(const auto &v:plan["jobs"].toArray()){
   const auto job=v.toObject();const auto from=name(job["from"]),to=name(job["to"]);const double by=job["by"].toDouble();touched.insert(from);touched.insert(to);
   for(const auto &n:job["things"].toArray()){
    const auto &t=things[n.toInt()];auto o=t.value;
    if(t.kind=="object"){
     const double h=qBound(0.,o["y"].toDouble()+by,qMax(0.,1-o["h"].toDouble()));QJsonObject before{{"id",o["id"]},{"pageId",from},{"y",o["y"]}};
     if(from==to)list.append({"object-patch",{{"id",o["id"]},{"patch",QJsonObject{{"x",o["x"]},{"y",h},{"w",o["w"]},{"h",o["h"]}}}}});
     else{list.append({"object-remove",{{"id",o["id"]}}});o["id"]=Wire::uuid();o["pageId"]=to;o["y"]=h;list.append({"object-add",{{"object",o}}});}
     before["now"]=o["id"];objects.append(before);
    }else if(t.kind=="section"){
     list.append({"patch",{{"sectionV1",QJsonObject{{"v",1},{"op","record"},{"id",o["id"]},{"collection","blockLayout"},{"recordId","position"},{"value",QJsonObject{{"pageId",to},{"y",std::round(qBound(0.,o["y"].toDouble()+by,.999)*1e4)/1e4}}}}}}});sections.append(o);
    }
   }
  }
  QJsonArray removed;for(const auto &index:plan["removes"].toArray()){const auto gone=ids.value(index.toInt());list.append({"patch",{{"trash",QJsonObject{{"scope","page"},{"id",gone},{"action","trash"}}}}});removed.append(gone);}done["removed"]=removed;
  // Writing first: a page is put away only when nothing stands on it any more.
  for(const auto &v:plan["jobs"].toArray()){
   const auto job=v.toObject();const auto from=name(job["from"]),to=name(job["to"]);const double by=job["by"].toDouble();QJsonArray targets,adds,was,now;double time=double(qMax(QDateTime::currentMSecsSinceEpoch(),clock_+1));
   for(const auto &n:job["things"].toArray()){
    const auto &t=things[n.toInt()];if(t.kind!="stroke")continue;auto stroke=t.value;targets.append(stroke["id"]);was.append(stroke);
    const auto id=Wire::uuid();QJsonArray points;for(const auto &p:stroke["points"].toArray()){auto o=p.toObject();o["y"]=qBound(0.,std::round((o["y"].toDouble()+by)*65536)/65536,1.);points.append(o);}
    renamed_[stroke["id"].toString()]=id;stroke["id"]=id;stroke["points"]=points;now.append(id);adds.append(QJsonObject{{"id",id},{"doc",inkAuthority()},{"page",to},{"time",time++},{"kind","add"},{"stroke",stroke}});
   }
   if(targets.isEmpty())continue;const QJsonObject erase{{"id",Wire::uuid()},{"doc",inkAuthority()},{"page",from},{"time",time},{"kind","erase"},{"targets",targets}};
   ink.append(QJsonObject{{"from",from},{"to",to},{"was",was},{"now",now}});done["ink"]=ink;
   if(from==to)adds.prepend(erase);if(!commitInk(to,adds)||from!=to&&!commitInk(from,QJsonArray{erase})){const auto why=error_;takeBackSpace(done);fail(why);return false;}
  }
  done["objects"]=objects;done["sections"]=sections;
  if(!events(active_,list)){const auto why=error_;done.remove("objects");done.remove("sections");done.remove("removed");takeBackSpace(done);fail(why);return false;}
 }catch(const std::exception &e){const auto why=QString::fromUtf8(e.what());takeBackSpace(done);fail(why);return false;}
 for(const auto &id:touched){auto &h=history_[inkKey(id)];h.append(QJsonArray{done});if(h.size()>50)h.removeFirst();}
 return true;
}
/** Everything back where it was. What was changed, erased or deleted since stays as it is now. */
bool Workspace::takeBackSpace(const QJsonObject &done){
 try{
  const auto d=docs_.value(active_);QList<QPair<QString,QJsonObject>> list;
  for(const auto &entry:done["removed"].toArray()){const auto gone=entry.toString();const auto tokens=d["trashTokens"].toObject()["page:"+gone].toArray();if(!tokens.isEmpty())list.append({"patch",{{"trash",QJsonObject{{"scope","page"},{"id",gone},{"action","restore"},{"tokens",tokens}}}}});}
  for(const auto &v:done["objects"].toArray()){
   const auto was=v.toObject();const int at=indexOf(d["objects"].toArray(),was["now"].toString());if(at<0)continue;auto o=d["objects"].toArray()[at].toObject();
   if(o["pageId"]==was["pageId"])list.append({"object-patch",{{"id",o["id"]},{"patch",QJsonObject{{"x",o["x"]},{"y",was["y"]},{"w",o["w"]},{"h",o["h"]}}}}});
   else{list.append({"object-remove",{{"id",o["id"]}}});o["id"]=Wire::uuid();o["pageId"]=was["pageId"];o["y"]=was["y"];list.append({"object-add",{{"object",o}}});}
  }
  for(const auto &v:done["sections"].toArray()){const auto was=v.toObject();const auto before=was["before"].toObject();QJsonObject op{{"v",1},{"op",before.isEmpty()?"delete-record":"record"},{"id",was["id"]},{"collection","blockLayout"},{"recordId","position"}};if(!before.isEmpty())op["value"]=before;list.append({"patch",{{"sectionV1",op}}});}
  if(!events(active_,list))return false;
  for(const auto &v:done["ink"].toArray()){
   const auto job=v.toObject();const auto from=job["from"].toString(),to=job["to"].toString();const auto was=job["was"].toArray(),now=job["now"].toArray();QSet<QString> live;for(const auto &x:Wire::materialize(pageOps(to)))live.insert(x.toObject()["id"].toString());
   QJsonArray targets,adds;double time=double(qMax(QDateTime::currentMSecsSinceEpoch(),clock_+1));
   for(int i=0;i<was.size();i++){const auto here=nowKnownAs(now[i].toString());if(!live.contains(here))continue;targets.append(here);auto stroke=was[i].toObject();const auto id=Wire::uuid();renamed_[here]=id;stroke["id"]=id;adds.append(QJsonObject{{"id",id},{"doc",inkAuthority()},{"page",from},{"time",time++},{"kind","add"},{"stroke",stroke}});}
   if(targets.isEmpty())continue;const QJsonObject erase{{"id",Wire::uuid()},{"doc",inkAuthority()},{"page",to},{"time",time},{"kind","erase"},{"targets",targets}};
   if(from==to)adds.prepend(erase);if(!commitInk(from,adds)||from!=to&&!commitInk(to,QJsonArray{erase}))return false;
  }
  // The page that was added goes again, unless something was put on it since.
  for(const auto &entry:done["added"].toArray()){const auto added=entry.toString();
   const auto after=docs_.value(active_);bool used=indexOf(after["pages"].toArray(),added)<0||after["pages"].toArray().size()<2||!Wire::materialize(pageOps(added)).isEmpty();for(const auto &o:after["objects"].toArray())used=used||o.toObject()["pageId"].toString()==added;
   if(!used&&!event(active_,"patch",{{"trash",QJsonObject{{"scope","page"},{"id",added},{"action","trash"}}}}))return false;
  }
  return true;
 }catch(const std::exception &e){fail(QString::fromUtf8(e.what()));return false;}
}
// ---- Line width, kept beside the notebooks of every account.
int Workspace::lineWidth(const QString &tool)const{
 QDir base(root_);base.cdUp();QFile f(base.filePath("line-width.json"));if(!f.open(QIODevice::ReadOnly)||f.size()>1000)return 3;
 const auto v=QJsonDocument::fromJson(f.readAll()).object()[tool];return v.isDouble()?qBound(0,v.toInt(3),7):3;
}
void Workspace::setLineWidth(const QString &tool,int step){
 if(!QStringList{"pen","pencil","highlighter"}.contains(tool))return;
 QJsonObject all;for(const auto &t:{"pen","pencil","highlighter"})all[t]=lineWidth(t);all[tool]=qBound(0,step,7);
 QDir base(root_);base.cdUp();QSaveFile f(base.filePath("line-width.json"));if(f.open(QIODevice::WriteOnly)){f.setPermissions(QFileDevice::ReadOwner|QFileDevice::WriteOwner);f.write(json(all));f.commit();}
}
