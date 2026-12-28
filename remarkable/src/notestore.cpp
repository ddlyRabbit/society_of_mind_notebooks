#include "notestore.h"
#include "wire.h"
#include <QDirIterator>
#include <QFile>
#include <QFileInfo>
#include <QHash>
#include <QJsonDocument>
#include <QMutex>
#include <QMutexLocker>
#include <QRegularExpression>
#include <QSaveFile>
#include <QtEndian>
#include <algorithm>
#include <cstring>
#include <stdexcept>
#include <unistd.h>
namespace {
constexpr int headerSize=4+4+4+32;constexpr qint64 maxRecord=64*1024*1024+6,maxPacked=160*1024*1024;
const QByteArray mark("NR1\n",4),magic("SOMN\1",5);
constexpr auto privateFile=QFileDevice::ReadOwner|QFileDevice::WriteOwner;
// The drawing screen and a sync write to the same notebooks from two threads.
QMutex &writing(){static QMutex m;return m;}
QHash<QString,qint64> &ends(){static QHash<QString,qint64> known;return known;}
void check(bool ok,const char *why){if(!ok)throw std::runtime_error(why);}
QString fileOf(const QDir &dir,const QString &id){check(Wire::validId(id),"Invalid notebook");return dir.filePath("notes-"+id+".som");}
void put32(QByteArray &b,quint32 v){v=qToLittleEndian(v);b.append(reinterpret_cast<const char*>(&v),4);}
quint32 get32(const char *p){return qFromLittleEndian<quint32>(p);}
QByteArray encoded(const NoteStore::Record &r){
 const auto path=r.first.toUtf8();QByteArray out=mark;put32(out,quint32(path.size()));put32(out,quint32(r.second.size()));
 out+=QByteArray::fromHex(Wire::hash(r.second).toLatin1());return out+path+r.second;
}
NoteStore::Rows scan(const QString &name){
 NoteStore::Rows out;QFile f(name);if(!f.exists())return out;check(f.open(QIODevice::ReadOnly),"Cannot read a notebook");
 QHash<QString,QString> seen;const qint64 total=f.size();qint64 at=0;
 while(at<total){
  check(f.seek(at),"Cannot read a notebook");const auto head=f.read(headerSize);bool whole=head.size()==headerSize&&head.startsWith(mark);qint64 path=0,data=0;
  if(whole){path=get32(head.constData()+4);data=get32(head.constData()+8);whole=path>0&&path<=300&&data>0&&data<=maxRecord&&at+headerSize+path+data<=total;}
  if(!whole){
   // A change that was being saved when the power went is at the very end. Anything readable
   // after it means the file itself is damaged, and then nothing may be written to it.
   check(f.seek(at+1),"Cannot read a notebook");check(!f.readAll().contains(mark),"A notebook on this tablet is damaged");break;
  }
  const auto text=QString::fromUtf8(f.read(path)),digest=QString::fromLatin1(head.mid(12,32).toHex());check(!NoteStore::notebookOf(text).isEmpty(),"A notebook on this tablet is damaged");
  if(seen.contains(text))check(seen[text]==digest,"Two versions of one change");else{seen[text]=digest;out.list.append({text,digest,at+headerSize+path,data});}
  at+=headerSize+path+data;
 }
 out.end=at;return out;
}
QJsonObject object(const QByteArray &bytes){QJsonParseError e;const auto d=QJsonDocument::fromJson(bytes,&e);check(e.error==QJsonParseError::NoError&&d.isObject(),"Invalid metadata JSON");return d.object();}
}
namespace NoteStore {
QString notebookOf(const QString &path){
 static const QRegularExpression note("^(?:m/([-A-Za-z0-9_]{1,80})/[-A-Za-z0-9_]{1,80}\\.json|i/([-A-Za-z0-9_]{1,80})/[-A-Za-z0-9_]{1,80}/[a-f0-9]{32}\\.bin)$"),folder("^f/v1/[-A-Za-z0-9_]{1,80}/[-A-Za-z0-9_]{1,80}\\.json$");
 const auto m=note.match(path);if(m.hasMatch())return m.captured(1).isEmpty()?m.captured(2):m.captured(1);return folder.match(path).hasMatch()?Folders:QString();
}
QStringList notebooks(const QDir &dir){QStringList out;for(const auto &n:dir.entryList({"notes-*.som"},QDir::Files|QDir::NoSymLinks)){const auto id=n.mid(6).chopped(4);if(Wire::validId(id))out.append(id);}return out;}
qint64 size(const QDir &dir,const QString &id){return QFileInfo(fileOf(dir,id)).size();}
Rows rows(const QDir &dir,const QString &id){return scan(fileOf(dir,id));}
QByteArray read(const QDir &dir,const QString &id,const Row &row){
 QFile f(fileOf(dir,id));check(f.open(QIODevice::ReadOnly)&&f.seek(row.at),"Cannot read a notebook");const auto bytes=f.read(row.size);check(bytes.size()==row.size&&Wire::hash(bytes)==row.digest,"A change in a notebook failed its check");return bytes;
}
QList<Row> append(const QDir &dir,const QString &id,const QList<Record> &records){
 if(records.isEmpty())return {};QMutexLocker lock(&writing());const auto name=fileOf(dir,id);QFile f(name);const bool fresh=!f.exists();
 check(f.open(QIODevice::ReadWrite)&&(!fresh||f.setPermissions(privateFile)),"Could not save. Device storage may be full.");
 // The end is known from the last save; after a restart, or a save that was cut off, it is looked up.
 qint64 end=ends().value(name,-1);if(end!=f.size()){end=scan(name).end;if(end<f.size())check(f.resize(end),"Could not save.");}
 QByteArray data;QList<Row> out;for(const auto &r:records){check(notebookOf(r.first)==id&&!r.second.isEmpty()&&r.second.size()<=maxRecord,"Invalid change");const auto e=encoded(r);out.append({r.first,Wire::hash(r.second),end+data.size()+headerSize+r.first.toUtf8().size(),r.second.size()});data+=e;}
 ends().remove(name);const bool saved=f.seek(end)&&f.write(data)==data.size()&&f.flush()&&::fsync(f.handle())==0;
 if(!saved){f.resize(end);throw std::runtime_error("Could not save. Device storage may be full.");}
 ends()[name]=end+data.size();return out;
}
void discard(const QDir &dir,const QString &id){QMutexLocker lock(&writing());const auto name=fileOf(dir,id);ends().remove(name);QFile::remove(name);}
void verify(const QString &path,const QString &digest,const QByteArray &bytes){
 check(!notebookOf(path).isEmpty()&&Wire::hash(bytes)==digest,"Private record hash mismatch or unsupported path");const auto parts=path.split('/');
 if(parts[0]=="m"){check(bytes.size()<=2*1024*1024,"Metadata too large");const auto o=object(bytes);check(o["docId"].toString()==parts[1]&&o["id"].toString()+".json"==parts[2],"Metadata identity mismatch");}
 else if(parts[0]=="f"){check(bytes.size()<=4096,"Folder metadata too large");const auto o=object(bytes);check(o["folderId"].toString()==parts[2]&&o["id"].toString()+".json"==parts[3],"Folder identity mismatch");}
 else{check(parts[3]==digest.left(32)+".bin","Ink path mismatch");const QRegularExpression pdf("^"+parts[1]+":[a-f0-9]{64}$");for(const auto &v:Wire::decode(bytes)){const auto o=v.toObject();const auto doc=o["doc"].toString();check((doc==parts[1]||pdf.match(doc).hasMatch())&&o["page"].toVariant().toString()==parts[2],"Ink authority mismatch");}}
}
QSet<QString> convert(const QDir &dir){
 QMap<QString,QList<QPair<QString,QStringList>>> small;QDirIterator it(dir.absolutePath(),QStringList{"wk1-*"},QDir::Files|QDir::NoSymLinks);
 while(it.hasNext()){const auto file=it.next();const auto e=Wire::parsePhysical(QFileInfo(file).fileName());if(e.size()!=2)continue;const auto id=notebookOf(e[0]);if(!id.isEmpty())small[id].append({file,e});}
 QSet<QString> bad;
 for(auto book=small.begin();book!=small.end();++book)try{
  QHash<QString,QString> there;for(const auto &r:rows(dir,book.key()).list)there[r.path]=r.digest;
  QList<Record> add;QStringList moved;qsizetype weight=0;
  auto store=[&]{append(dir,book.key(),add);add.clear();weight=0;};
  for(const auto &[file,e]:book.value()){
   QFile f(file);QByteArray bytes;if(!f.open(QIODevice::ReadOnly)||f.size()>maxRecord||(bytes=f.readAll(),Wire::hash(bytes)!=e[1])||(there.contains(e[0])&&there[e[0]]!=e[1])){bad.insert(book.key());continue;}
   try{verify(e[0],e[1],bytes);}catch(...){bad.insert(book.key());continue;}
   if(!there.contains(e[0])){there[e[0]]=e[1];add.append({e[0],bytes});weight+=bytes.size();if(weight>8*1024*1024)store();}moved.append(file);
  }
  store();
  // Read back what is now in the one file before any small file goes.
  QHash<QString,QString> kept;for(const auto &r:rows(dir,book.key()).list){read(dir,book.key(),r);kept[r.path]=r.digest;}
  for(const auto &file:moved){const auto e=Wire::parsePhysical(QFileInfo(file).fileName());if(kept.value(e[0])==e[1])QFile::remove(file);}
 }catch(...){bad.insert(book.key());}
 return bad;
}
QByteArray pack(const QMap<QString,QByteArray> &records){
 QByteArray raw;put32(raw,quint32(records.size()));for(auto it=records.begin();it!=records.end();++it){const auto path=it.key().toUtf8();put32(raw,quint32(path.size()));put32(raw,quint32(it.value().size()));raw+=path;raw+=it.value();check(raw.size()<=maxPacked,"This notebook is too large to sync.");}
 return magic+Wire::gzip(raw);
}
QMap<QString,QByteArray> unpack(const QByteArray &bytes,const QString &id){
 check(bytes.size()>23&&bytes.startsWith(magic),"A notebook file in Drive is damaged or from a newer version. Update Notebooks.");
 const auto raw=Wire::gunzip(bytes.mid(5),maxPacked);qsizetype at=4;check(raw.size()>=4,"Damaged notebook file");const auto count=get32(raw.constData());QMap<QString,QByteArray> out;
 for(quint32 i=0;i<count;i++){check(at+8<=raw.size(),"Damaged notebook file");const qsizetype path=get32(raw.constData()+at),data=get32(raw.constData()+at+4);check(at+8+path+data<=raw.size(),"Damaged notebook file");const auto name=QString::fromUtf8(raw.mid(at+8,path));check(notebookOf(name)==id&&!out.contains(name),"Damaged notebook file");out[name]=raw.mid(at+8+path,data);at+=8+path+data;}
 check(at==raw.size(),"Damaged notebook file");return out;
}
QJsonArray events(const QDir &dir,const QString &id){
 QJsonArray out;for(const auto &r:rows(dir,id).list)if(r.path.startsWith("m/")||r.path.startsWith("f/")){const auto bytes=read(dir,id,r);verify(r.path,r.digest,bytes);out.append(object(bytes));}return out;
}
Library library(const QDir &dir,Reducer &reducer){
 Library out;const auto bad=convert(dir);const auto name=dir.filePath("library.json");
 // The way notebooks are put together can change with the app, so its list is kept per build.
 const QString build=QStringLiteral(__DATE__ " " __TIME__);QJsonObject kept;{QFile f(name);if(f.open(QIODevice::ReadOnly)){const auto o=QJsonDocument::fromJson(f.readAll()).object();if(o["build"]==build)kept=o["notebooks"].toObject();}}
 QJsonObject next;bool changed=false;
 for(const auto &id:notebooks(dir)){
  if(id==Folders)continue;if(bad.contains(id)){out.broken.insert(id);continue;}
  const auto length=double(size(dir,id));auto row=kept[id].toObject();
  if(row["size"].toDouble(-1)!=length)try{out.opened++;row=QJsonObject{{"size",length},{"doc",reducer.document(events(dir,id))}};changed=true;}catch(...){out.broken.insert(id);continue;}
  next[id]=row;const auto doc=row["doc"].toObject();if(!doc.isEmpty()){out.docs[id]=doc;out.clock=qMax(out.clock,qint64(doc["updatedAt"].toDouble()));}
 }
 for(const auto &id:bad)if(id!=Folders)out.broken.insert(id);
 if(changed||next.size()!=kept.size()){QSaveFile f(name);const auto bytes=QJsonDocument(QJsonObject{{"build",build},{"notebooks",next}}).toJson(QJsonDocument::Compact);if(f.open(QIODevice::WriteOnly)&&f.setPermissions(privateFile)&&f.write(bytes)==bytes.size())f.commit();}
 try{check(!bad.contains(Folders),"Folder names failed their check");for(const auto &r:rows(dir,Folders).list){const auto bytes=read(dir,Folders,r);verify(r.path,r.digest,bytes);const auto o=object(bytes);check(reducer.folderBytes(o)==bytes,"Folder metadata canonical bytes mismatch");out.folderEvents.append(o);out.clock=qMax(out.clock,qint64(o["clock"].toDouble()));}
  for(const auto &v:reducer.folders(out.folderEvents)){const auto f=v.toObject();out.folders[f["id"].toString()]=f;}
 }catch(...){out.foldersOk=false;out.folders.clear();}
 return out;
}
}
