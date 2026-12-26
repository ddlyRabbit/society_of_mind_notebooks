#include "workspace.h"
#include "wire.h"
#include <QFile>
#include <QSaveFile>
#include <QDateTime>
#include <QJsonDocument>
#include <QDirIterator>
#include <QSet>
#include <algorithm>
namespace {
QString paperStyle(QString t){return QStringList{"blank","ruled","grid","dot","cornell","isometric","music","blackboard"}.contains(t)?t:"blank";}
QByteArray json(const QJsonObject &o){return QJsonDocument(o).toJson(QJsonDocument::Compact);}
int indexOf(const QJsonArray &a,const QString &id){for(int i=0;i<a.size();i++)if(a[i].toObject()["id"].toString()==id)return i;return -1;}
}
Workspace::Workspace(const QString &root,QObject *parent):QObject(parent),root_(root){
 reload();
}
void Workspace::switchRoot(const QString &path){active_.clear();root_=QDir(path);reload();}
void Workspace::reload(){
 events_.clear();docs_.clear();ink_.clear();history_.clear();clock_=0;
 root_.mkpath("."); QFile::setPermissions(root_.absolutePath(),QFileDevice::ReadOwner|QFileDevice::WriteOwner|QFileDevice::ExeOwner);
 QDirIterator it(root_.absolutePath(),QStringList{"wk1-*"},QDir::Files|QDir::NoSymLinks);
 while(it.hasNext()){QFile f(it.next());auto name=Wire::parsePhysical(QFileInfo(f).fileName());if(name.size()!=2||!name[0].startsWith("m/"))continue;auto parts=name[0].split('/');if(parts.size()!=3||!Wire::validId(parts[1])||f.size()>2*1024*1024||!f.open(QIODevice::ReadOnly))continue;
  auto bytes=f.readAll();if(Wire::hash(bytes)!=name[1]){fail("Stored metadata failed integrity check");continue;}auto o=QJsonDocument::fromJson(bytes).object();if(o["docId"].toString()!=parts[1]||o["id"].toString()+".json"!=parts[2]){fail("Metadata identity mismatch");continue;}events_[parts[1]].append(o);clock_=qMax(clock_,qint64(o["clock"].toDouble()));}
 for(auto it=events_.begin();it!=events_.end();++it){auto d=reduce(it.value());if(!d.isEmpty())docs_[it.key()]=d;}
 if(!docs_.contains(active_)||docs_[active_]["hidden"].toBool())active_.clear();emit changed();
}
QJsonObject Workspace::reduce(const QJsonArray &events){
 QList<QJsonObject> sorted;QSet<QString> deleted;for(auto e:events){auto o=e.toObject();sorted.append(o);if(o["kind"]=="page-delete")deleted.insert(o["payload"].toObject()["id"].toString());}
 std::sort(sorted.begin(),sorted.end(),[](auto a,auto b){return a["clock"].toDouble()!=b["clock"].toDouble()?a["clock"].toDouble()<b["clock"].toDouble():a["id"].toString()<b["id"].toString();});
 QJsonObject d;QJsonArray pages;QSet<QString> known;
 auto append=[&](QJsonObject p,int pos){auto id=p["id"].toString();if(!Wire::validId(id)||known.contains(id)||deleted.contains(id))return;known.insert(id);pages.insert(pos,p);};
 for(auto e:sorted){auto p=e["payload"].toObject();auto kind=e["kind"].toString();
  if(kind=="create"&&d.isEmpty()){d=p;d["id"]=e["docId"];for(auto page:p["pages"].toArray())append(page.toObject(),pages.size());}
  if(d.isEmpty())continue;
  if(kind=="remove")d["deleted"]=true;
  if(kind=="patch"){
   if(p.contains("title"))d["title"]=p["title"];
   if(d["type"]=="pdf"&&pages.isEmpty())for(auto pg:p["pages"].toArray())append(pg.toObject(),pages.size());
   auto meta=p["pageMeta"].toObject();int i=indexOf(pages,meta["id"].toString());if(i>=0){auto page=pages[i].toObject();for(auto k:{"paper","template","bookmarked","outlineTitle"})if(meta.contains(k))page[k]=meta[k];pages.replace(i,page);}
   // Fail closed on lock/trash/course/section and object features until their
   // complete reducers are integrated. Such foreign documents cannot be edited.
   if(p.contains("sectionV1")||p.contains("lock")||p.contains("trash"))d["readOnly"]=true;
   // Never preview an unsupported lock or trash policy.
   if(p.contains("lock")||p.contains("trash")||p.contains("organization"))d["hidden"]=true;
  }
  if(kind=="page-add"){auto pg=p["page"].toObject();int at=indexOf(pages,p["afterId"].toString());append(pg,at<0?pages.size():at+1);}
  if(kind=="page-template"){int i=indexOf(pages,p["id"].toString());if(i>=0){auto pg=pages[i].toObject();pg["template"]=paperStyle(p["template"].toString());pages.replace(i,pg);}}
  if(kind=="page-move"){int i=indexOf(pages,p["id"].toString());if(i>=0){auto pg=pages.at(i);pages.removeAt(i);int target=indexOf(pages,p["targetId"].toString());if(target>=0)pages.insert(target+(p["direction"]=="after"?1:0),pg);else pages.insert(qBound(0,p["index"].toInt(i),int(pages.size())),pg);}}
  else if(!QStringList{"create","patch","remove","page-add","page-delete","page-template"}.contains(kind)){d["readOnly"]=true;d["hidden"]=true;}
  if(kind=="patch")for(auto key:p.keys())if(!QStringList{"title","provider","pageMeta"}.contains(key)){d["readOnly"]=true;d["hidden"]=true;}
 }
 if(d.isEmpty())return d;d["pages"]=pages;if(d.contains("course")||d["type"]!="notebook"){d["readOnly"]=true;d["hidden"]=true;}return d;
}
QVariantList Workspace::documents()const{QVariantList out;for(auto d:docs_)if(!d["deleted"].toBool()&&!d["hidden"].toBool())out.append(d.toVariantMap());return out;}
QVariantList Workspace::pages()const{return docs_.value(active_)["pages"].toArray().toVariantList();}
QString Workspace::title()const{return docs_.value(active_)["title"].toString();}
void Workspace::fail(const QString &e){error_=e;emit errorChanged();}
void Workspace::clearError(){error_.clear();emit errorChanged();}
bool Workspace::write(const QString &path,const QByteArray &bytes){
 try{auto filename=Wire::physical(path,Wire::hash(bytes));QSaveFile f(root_.filePath(filename));if(!f.open(QIODevice::WriteOnly)||!f.setPermissions(QFileDevice::ReadOwner|QFileDevice::WriteOwner)||f.write(bytes)!=bytes.size()||!f.commit()){fail("Could not save. Device storage may be full.");return false;}return true;}catch(const std::exception &e){fail(QString::fromUtf8(e.what()));return false;}
}
void Workspace::event(const QString &doc,const QString &kind,const QJsonObject &payload){
 const auto id=Wire::uuid();auto now=qMax(QDateTime::currentMSecsSinceEpoch(),clock_+1);
 QJsonObject e{{"id",id},{"docId",doc},{"kind",kind},{"clock",double(now)},{"payload",payload}};
 if(!write("m/"+doc+"/"+id+".json",json(e)))return;
 clock_=now;events_[doc].append(e);docs_[doc]=reduce(events_[doc]);emit changed();
}
void Workspace::create(const QString &title,const QString &paper){
 const auto id=Wire::uuid();auto old=active_;active_=id;
 event(id,"create",{{"type","notebook"},{"title",title.trimmed().left(180).isEmpty()?"Untitled":title.trimmed().left(180)},{"pages",QJsonArray{QJsonObject{{"id",Wire::uuid()},{"template",paperStyle(paper)}}}}});
 if(!docs_.contains(id)){active_=old;emit changed();}
}
void Workspace::open(const QString &id){if(id.isEmpty()||(docs_.contains(id)&&!docs_[id]["deleted"].toBool()&&!docs_[id]["hidden"].toBool())){active_=id;emit changed();}}
void Workspace::rename(const QString &title){if(!active_.isEmpty()&&!docs_[active_]["readOnly"].toBool()&&!title.trimmed().isEmpty())event(active_,"patch",{{"title",title.trimmed().left(180)}});}
void Workspace::grow(const QString &lastId){
 auto d=docs_.value(active_);auto p=d["pages"].toArray();if(d["readOnly"].toBool()||p.isEmpty()||p.last().toObject()["id"].toString()!=lastId||p.size()>=3000)return;
 auto old=p.last().toObject();QJsonObject pg{{"id",Wire::uuid()},{"template",old["template"]}};if(old["paper"].isObject()){auto paper=old["paper"].toObject();paper.remove("backgroundId");pg["paper"]=paper;}
 event(active_,"page-add",{{"page",pg},{"afterId",lastId}});
}
void Workspace::changePaper(const QString &page,const QString &paper){auto d=docs_.value(active_);if(!d["readOnly"].toBool()&&indexOf(d["pages"].toArray(),page)>=0)event(active_,"page-template",{{"id",page},{"template",paperStyle(paper)}});}
QString Workspace::inkKey(const QString &page)const{return active_+"/"+page;}
QJsonArray Workspace::pageOps(const QString &page){
 auto key=inkKey(page);if(ink_.contains(key))return ink_[key];
 QJsonArray ops;auto prefix="i/"+active_+"/"+page+"/";QDirIterator it(root_.absolutePath(),QStringList{"wk1-*"},QDir::Files|QDir::NoSymLinks);
 while(it.hasNext()){QFile f(it.next());auto entry=Wire::parsePhysical(QFileInfo(f).fileName());if(entry.size()!=2||!entry[0].startsWith(prefix))continue;if(f.size()>64*1024*1024+6||!f.open(QIODevice::ReadOnly)){fail("Unreadable ink file");continue;}auto bytes=f.readAll();try{if(Wire::hash(bytes)!=entry[1]||entry[0]!=prefix+entry[1].left(32)+".bin")throw std::runtime_error("Ink hash mismatch");auto batch=Wire::decode(bytes);for(auto v:batch){auto o=v.toObject();if(o["doc"].toString()!=active_||o["page"].toString()!=page)throw std::runtime_error("Ink belongs to another page");}for(auto v:batch)ops.append(v);}catch(const std::exception &e){fail(QString::fromUtf8(e.what()));}}
 ink_[key]=ops;return ops;
}
QVariantList Workspace::strokes(const QString &page){try{return Wire::materialize(pageOps(page)).toVariantList();}catch(const std::exception &e){fail(QString::fromUtf8(e.what()));return {};}}
bool Workspace::commitInk(const QString &page,const QJsonArray &ops){
 auto d=docs_.value(active_);if(d["readOnly"].toBool()||d["hidden"].toBool()||indexOf(d["pages"].toArray(),page)<0)return false;
 try{auto before=pageOps(page);for(auto v:ops)before.append(v);Wire::materialize(before);auto b=Wire::encode(ops);auto hash=Wire::hash(b);if(!write("i/"+active_+"/"+page+"/"+hash.left(32)+".bin",b))return false;ink_[inkKey(page)]=before;emit inkChanged(page);return true;}catch(const std::exception &e){fail(QString::fromUtf8(e.what()));return false;}
}
bool Workspace::addStroke(const QString &page,const QVariantMap &stroke){
 auto s=QJsonObject::fromVariantMap(stroke);auto id=Wire::uuid();s["id"]=id;
 QJsonObject op{{"id",id},{"doc",active_},{"page",page},{"time",double(QDateTime::currentMSecsSinceEpoch())},{"kind","add"},{"stroke",s}};
 if(!commitInk(page,QJsonArray{op}))return false;history_[inkKey(page)].append(QJsonArray{op});return true;
}
bool Workspace::erase(const QString &page,const QStringList &ids){if(ids.isEmpty())return false;QJsonArray targets,restore;for(auto s:Wire::materialize(pageOps(page))){auto o=s.toObject();if(ids.contains(o["id"].toString())){targets.append(o["id"]);restore.append(o);}}if(targets.isEmpty())return false;
 QJsonObject op{{"id",Wire::uuid()},{"doc",active_},{"page",page},{"time",double(QDateTime::currentMSecsSinceEpoch())},{"kind","erase"},{"targets",targets}};if(!commitInk(page,QJsonArray{op}))return false;history_[inkKey(page)].append(QJsonArray{QJsonObject{{"kind","restore"},{"strokes",restore}}});return true;
}
bool Workspace::undo(const QString &page){auto &h=history_[inkKey(page)];if(h.isEmpty())return false;auto last=h.last()[0].toObject();QJsonArray ops;auto now=double(QDateTime::currentMSecsSinceEpoch());
 if(last["kind"]=="add")ops.append(QJsonObject{{"id",Wire::uuid()},{"doc",active_},{"page",page},{"time",now},{"kind","erase"},{"targets",QJsonArray{last["id"]}}});
 else for(auto v:last["strokes"].toArray()){auto s=v.toObject();auto id=Wire::uuid();s["id"]=id;ops.append(QJsonObject{{"id",id},{"doc",active_},{"page",page},{"time",now},{"kind","add"},{"stroke",s}});}
 if(!commitInk(page,ops))return false;h.removeLast();return true;
}
