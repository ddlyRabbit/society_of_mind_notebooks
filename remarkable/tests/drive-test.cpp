#include "drive.h"
#include "drivesession.h"
#include "drive-fixture.h"
#include "workspace.h"
#include "wire.h"
#include "notestore.h"
#include <QCoreApplication>
#include <QTemporaryDir>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QElapsedTimer>
#include <QThread>
#include <QUrlQuery>
#include <QMutex>
#include <QRegularExpression>
#include <QMutexLocker>
#include <QDebug>
#include <QDateTime>
#include <atomic>
#include <iostream>
namespace {
QByteArray json(const QJsonObject &o){return QJsonDocument(o).toJson(QJsonDocument::Compact);}
void require(bool b,const char *s){if(!b)throw std::runtime_error(s);}
void write(const QString &p,const QByteArray &b){QFile f(p);require(f.open(QIODevice::WriteOnly)&&f.write(b)==b.size(),"fixture write");}
struct Record {QString id,name;QByteArray bytes;QString shown,parent;QJsonObject tags;};
struct Mock {
 QMutex mutex;QString next="A";QMap<QString,QMap<QString,Record>> records;QMap<QString,QString> folders{{"A","root-A"},{"B","root-B"}};
 QMap<QString,Record> pending;QMap<QString,QString> pendingAccount;
 bool wrongIdentity=false,sharedRoot=false,revoked=false,offline=false,rotate=false;
 int authorizations=0,refreshes=0,deleted=0,trashed=0,moves=0;
 QString expectedGrant="refresh-A";
 std::atomic_int pdfDownloads{0},uploads{0},uploadStarted{0};std::atomic_bool stallNext{false};
 QMap<QString,QMap<QString,QJsonObject>> made;
 /** The real name of an uploaded file: from its tags, or as an earlier version wrote it. */
 static QString real(const QJsonObject &meta){const auto t=meta["appProperties"].toObject();return t["somFile"]=="1"?Wire::physical(t["somPath"].toString(),t["somHash"].toString()):meta["name"].toString();}
 bool known(const QString &acct,const QString &parent){return parent==folders[acct]||made[acct].contains(parent);}
 QStringList shown(const QString &acct){QMutexLocker lock(&mutex);QStringList out;for(const auto &r:records[acct]){QString path=r.shown.isEmpty()?r.name:r.shown,at=r.parent;while(made[acct].contains(at)){path=made[acct][at]["name"].toString()+"/"+path;at=made[acct][at]["parents"].toArray().first().toString();}out.append(path);}out.sort();return out;}
 QJsonObject info(const QString &acct,const Record &r){return {{"id",r.id},{"name",r.shown.isEmpty()?r.name:r.shown},{"appProperties",r.tags},{"size",QString::number(r.bytes.size())},{"parents",QJsonArray{r.parent.isEmpty()?folders[acct]:r.parent}},{"ownedByMe",true},{"shared",false},{"trashed",false},{"sha256Checksum",Wire::hash(r.bytes)}};}
 void add(const QString &acct,const QString &path,const QByteArray &b){auto name=Wire::physical(path,Wire::hash(b));records[acct][name]={Wire::uuid(),name,b};}
 DriveFixtureResponse reply(const QUrl &url,const QByteArray &verb,const QByteArray &data,const QByteArray &token,const QList<QPair<QByteArray,QByteArray>> &headers){
  Q_UNUSED(headers);
  if(url.host()=="oauth2.googleapis.com"){
   QUrlQuery form(QString::fromUtf8(data));if(url.path()=="/device/code"){
    authorizations++;
    auto scopes=form.queryItemValue("scope",QUrl::FullyDecoded);require(scopes.contains("https://www.googleapis.com/auth/drive.file")&&!scopes.split(' ').contains("https://www.googleapis.com/auth/drive"),"scope widened");
    return {200,json({{"device_code","fake-code"},{"user_code","ABCD"},{"verification_url","https://www.google.com/device"},{"interval",5},{"expires_in",1800}}),{},{}};
   }
   if(form.queryItemValue("grant_type")=="refresh_token"){
    refreshes++;
    require(form.queryItemValue("refresh_token")==expectedGrant,"wrong refresh grant");
    if(offline)return {503,json({{"error","temporarily_unavailable"}}),{},{}};
    if(revoked)return {400,json({{"error","invalid_grant"}}),{},{}};
    QJsonObject response{{"access_token","token-A"},{"expires_in",3600}};
    if(rotate){expectedGrant="rotated-A";response["refresh_token"]=expectedGrant;}
    return {200,json(response),{},{}};
   }
   QMutexLocker lock(&mutex);return {200,json({{"access_token","token-"+next},{"refresh_token","refresh-"+next},{"expires_in",3600}}),{},{}};
  }
  auto acct=QString::fromUtf8(token).remove("token-");require(acct=="A"||acct=="B"||acct=="C","wrong auth token");
  QMutexLocker locker(&mutex);
  auto p=url.path();QUrlQuery q(url);
  if(p=="/drive/v3/about")return {200,json({{"user",QJsonObject{{"permissionId",wrongIdentity?(acct=="A"?"B":"A"):acct}}}}),{},{}};
  if(p=="/drive/v3/files"&&verb=="GET"){
   auto select=q.queryItemValue("q",QUrl::FullyDecoded);QJsonArray files;
   if(select.contains("somFolder")){for(const auto &f:made[acct])files.append(f);}
   else if(select.contains("soMWorkspacePrivateV1"))files.append(QJsonObject{{"id",folders[acct]},{"name","Workspace private files"},{"ownedByMe",true},{"shared",sharedRoot}});
   else {auto part=QRegularExpression("name contains '([^']+)'").match(select).captured(1);for(auto r:records[acct])if((r.shown.isEmpty()?r.name:r.shown).startsWith(part)||(select.contains(" or ")&&!r.tags.isEmpty()))files.append(info(acct,r));}
   return {200,json({{"files",files}}),{},{}};
  }
  if(p.startsWith("/drive/v3/files/")&&verb=="GET"){
   auto fid=p.section('/',-1);for(auto r:records[acct])if(r.id==fid){
    if(q.queryItemValue("alt")=="media"){if(Wire::parsePhysical(r.name).first().startsWith("p/"))pdfDownloads++;return {200,r.bytes,{},{}};}
    return {200,json(info(acct,r)),{},{}};
   }
   return {404,json({{"error","missing"}}),{},{}};
  }
  if(p=="/drive/v3/files"&&verb=="POST"){auto f=QJsonDocument::fromJson(data).object();require(f["mimeType"]=="application/vnd.google-apps.folder"&&known(acct,f["parents"].toArray().first().toString()),"folder fixture");const auto fid=Wire::uuid();f["id"]=fid;f["ownedByMe"]=true;made[acct][fid]=f;return {200,json(f),{},{}};}
  if(p.startsWith("/drive/v3/files/")&&verb=="PATCH"&&data!="{\"trashed\":true}"){
   const auto fid=p.section('/',-1),to=q.queryItemValue("addParents");const auto change=QJsonDocument::fromJson(data).object();require(to.isEmpty()||known(acct,to),"moved outside the workspace");moves++;
   if(made[acct].contains(fid)){made[acct][fid]["name"]=change["name"];if(!to.isEmpty())made[acct][fid]["parents"]=QJsonArray{to};return {200,json({{"id",fid}}),{},{}};}
   for(auto &r:records[acct])if(r.id==fid){r.shown=change["name"].toString();if(change.contains("appProperties"))r.tags=change["appProperties"].toObject();if(!to.isEmpty())r.parent=to;return {200,json({{"id",fid}}),{},{}};}
   return {404,json({{"error","missing"}}),{},{}};
  }
  if(p.startsWith("/drive/v3/files/")&&(verb=="DELETE"||verb=="PATCH")){
   auto fid=p.section('/',-1);for(auto it=records[acct].begin();it!=records[acct].end();++it)if(it.value().id==fid){
    const auto path=Wire::parsePhysical(it.value().name)[0];const bool packed=path.startsWith("n/");require(packed?verb=="DELETE":verb=="PATCH"&&data=="{\"trashed\":true}"&&!NoteStore::notebookOf(path).isEmpty(),"removed something that is not a notebook record");
    // Whatever goes must already be in a file that stays.
    const auto book=path.startsWith("f/")?NoteStore::Folders:path.section('/',1,1);QMap<QString,QByteArray> kept;for(auto o:records[acct])if(o.id!=fid&&Wire::parsePhysical(o.name)[0].startsWith("n/"+book+"/"))kept.insert(NoteStore::unpack(o.bytes,book));
    if(packed){auto gone=NoteStore::unpack(it.value().bytes,book);for(auto g=gone.begin();g!=gone.end();++g)require(kept.value(g.key())==g.value(),"a change was removed before it was safe");}else require(kept.value(path)==it.value().bytes,"a small file was removed before it was safe");
    (packed?deleted:trashed)++;records[acct].erase(it);return {packed?204:200,packed?QByteArray():json({{"id",fid}}),{},{}};}
   return {404,json({{"error","missing"}}),{},{}};
  }
  if(p=="/upload/drive/v3/files"&&verb=="POST"){
   require(q.queryItemValue("uploadType")=="multipart"||q.queryItemValue("uploadType")=="resumable","unsupported upload fixture");
   if(q.queryItemValue("uploadType")=="resumable"){
    auto obj=QJsonDocument::fromJson(data).object();require(known(acct,obj["parents"].toArray().first().toString()),"wrong upload folder");
    auto session=Wire::uuid();pending[session]={Wire::uuid(),real(obj),{},obj["name"].toString(),obj["parents"].toArray().first().toString(),obj["appProperties"].toObject()};pendingAccount[session]=acct;
    return {200,{},("https://www.googleapis.com/upload/drive/v3/files?upload_id="+session).toUtf8(),{}};
   }
   auto first=data.indexOf("\r\n\r\n")+4;auto end=data.indexOf("\r\n--",first);require(first>=4&&end>first,"multipart metadata");
   auto meta=QJsonDocument::fromJson(data.mid(first,end-first)).object();require(known(acct,meta["parents"].toArray().first().toString()),"wrong multipart folder");
   auto start=data.indexOf("\r\n\r\n",end)+4;auto stop=data.lastIndexOf("\r\n--");require(start>=4&&stop>=start,"multipart bytes");Record r{Wire::uuid(),real(meta),data.mid(start,stop-start),meta["name"].toString(),meta["parents"].toArray().first().toString(),meta["appProperties"].toObject()};
   auto parsed=Wire::parsePhysical(r.name);require(parsed.size()==2&&Wire::hash(r.bytes)==parsed[1],"wire identity mismatch");
   uploadStarted++;if(stallNext.exchange(false)){locker.unlock();QThread::msleep(450);locker.relock();}
   records[acct][r.name]=r;uploads++;return {200,json(info(acct,r)),{},{}};
  }
  if(p=="/upload/drive/v3/files"&&verb=="PUT"){
   auto session=q.queryItemValue("upload_id");require(pendingAccount.value(session)==acct,"resumable session account mismatch");auto &r=pending[session];r.bytes+=data;
   auto parsed=Wire::parsePhysical(r.name);if(Wire::hash(r.bytes)==parsed[1]){records[acct][r.name]=r;uploads++;return {200,json(info(acct,r)),{},{}};}
   return {308,{},{},"bytes=0-"+QByteArray::number(r.bytes.size()-1)};
  }
  return {400,json({{"error","unsupported fixture action"}}),{},{}};
 }
 int count(const QString &acct,const QString &prefix){QMutexLocker lock(&mutex);int n=0;for(auto record:records[acct])if(Wire::parsePhysical(record.name).first().startsWith(prefix))n++;return n;}
 int small(const QString &acct){return count(acct,"m/")+count(acct,"i/")+count(acct,"f/");}
 QMap<QString,QByteArray> book(const QString &acct,const QString &id){QMutexLocker lock(&mutex);QMap<QString,QByteArray> all;for(auto record:records[acct])if(Wire::parsePhysical(record.name).first().startsWith("n/"+id+"/"))all.insert(NoteStore::unpack(record.bytes,id));return all;}
 bool containsTitle(const QString &acct,const QString &title){QMutexLocker lock(&mutex);for(auto record:records[acct]){const auto path=Wire::parsePhysical(record.name).first();if(path.startsWith("n/")){for(const auto &b:NoteStore::unpack(record.bytes,path.section('/',1,1)))if(b.contains(title.toUtf8()))return true;}else if(record.bytes.contains(title.toUtf8()))return true;}return false;}
};
// The app also syncs by itself a moment after a notebook is closed. When that starts in the last look at the events
// below, it is waited for as well: otherwise the next step would run beside it.
void settle(Drive &d,int timeout=15000){QElapsedTimer t;t.start();do{do{QCoreApplication::processEvents(QEventLoop::AllEvents,100);QThread::msleep(5);require(t.elapsed()<timeout,"Drive fixture timed out");}while(d.busy());QCoreApplication::processEvents();}while(d.busy());}
void remotePdf(Mock &m,const QByteArray &bytes){
 auto hash=Wire::hash(bytes);
 QJsonArray pages{QJsonObject{{"id","pdf-1"},{"template","blank"}},QJsonObject{{"id","pdf-2"},{"template","blank"}}};
 QJsonObject d{{"id","event-remote-pdf"},{"docId","remote-pdf"},{"kind","create"},{"clock",5},{"payload",QJsonObject{{"type","pdf"},{"title","Remote PDF"},{"contentHash",hash},{"size",bytes.size()},{"pages",pages}}}};
 m.add("A","m/remote-pdf/event-remote-pdf.json",json(d));m.add("A","p/remote-pdf/"+hash+".pdf",bytes);
}
}
int main(int argc,char **argv){
 QCoreApplication app(argc,argv);if(argc!=2&&argc!=3)return 2;
 try{
  {QTemporaryDir bare;Workspace w(bare.path()+"/local");Drive drive(&w,bare.path());require(drive.configured()&&!drive.connected(),"built-in sign-in file unused");}
  QTemporaryDir t;const auto base=t.path();write(base+"/device-oauth.json",json({{"client_id","test-client"},{"client_secret","test-secret"}}));
  QFile sample(QString::fromLocal8Bit(argv[1]));require(sample.open(QIODevice::ReadOnly),"sample PDF");auto pdf=sample.readAll();Mock mock;remotePdf(mock,pdf);
  installDriveFixture([&](auto u,auto v,auto b,auto token,auto hdr){return mock.reply(u,v,b,token,hdr);});
  Workspace w(base+"/local");Drive drive(&w,base);
  w.create("Account A local private", "ruled");auto aid=w.active();auto page=w.pages()[0].toMap()["id"].toString();
  require(w.addStroke(page,{{"tool","pen"},{"color","#000000"},{"width",.003},{"points",QVariantList{QVariantMap{{"x",.2},{"y",.4},{"pressure",.7}}}}}),"local ink");
  require(w.addStroke(page,{{"tool","pen"},{"color","#000000"},{"width",.003},{"points",QVariantList{QVariantMap{{"x",.6},{"y",.8},{"pressure",.7}}}}}),"second local stroke");
  w.open("");w.importPdf(QUrl::fromLocalFile(sample.fileName()));require(w.isPdf(),"local import");w.open("");
  drive.connectDrive();settle(drive);require(drive.connected()&&mock.containsTitle("A","Account A local private")&&mock.pdfDownloads==0,"sign-in/adoption/lazy PDF failed");
  require(mock.count("A","n/"+aid+"/")==1&&mock.count("A","n/remote-pdf/")==1&&mock.small("A")==0&&mock.trashed>=1&&mock.deleted==0,"not one file per notebook");
  int uploaded=mock.uploads;drive.sync();settle(drive);if(drive.status()!="Private Drive synced")qWarning()<<"Retry status"<<drive.status()<<w.error();require(mock.uploads==uploaded&&drive.status()=="Private Drive synced","duplicate ink upload/retry failed");
  w.open("remote-pdf");settle(drive);if(!w.isPdf()||w.pages().size()!=2||mock.pdfDownloads!=1)qWarning()<<"Lazy PDF status"<<drive.status()<<w.error()<<w.active()<<w.pages().size()<<mock.pdfDownloads.load();require(w.isPdf()&&w.pages().size()==2&&mock.pdfDownloads==1,"lazy verified PDF fetch failed");w.open("");
  drive.disconnectDrive();settle(drive);require(!drive.connected()&&w.documents().isEmpty(),"account disconnect exposed cache");
  mock.next="B";w.create("Account B local private","ruled");auto bid=w.active();w.open("");
  drive.connectDrive();settle(drive);require(drive.connected()&&mock.containsTitle("B","Account B local private")&&!mock.containsTitle("B","Account A local private"),"account cross-upload");
  require(w.documents().size()==1&&w.documents()[0].toMap()["id"]==bid,"account isolation in list");
  // Fail closed before any transfers if identity changes or root is shared.
  w.open(bid);w.rename("B pending private");w.open("");int count=mock.uploads;
  mock.wrongIdentity=true;drive.sync();settle(drive);require(mock.uploads==count&&drive.status().contains("account changed",Qt::CaseInsensitive),"identity mismatch did not stop");
  mock.wrongIdentity=false;mock.sharedRoot=true;drive.sync();settle(drive);require(mock.uploads==count&&drive.status().contains("shared"),"shared root accepted");
  mock.sharedRoot=false;mock.stallNext=true;int started=mock.uploadStarted;drive.sync();QElapsedTimer wait;wait.start();while(mock.uploadStarted==started&&drive.busy()&&wait.elapsed()<5000){QCoreApplication::processEvents();QThread::msleep(5);}require(mock.uploadStarted>started,"upload did not start");
  drive.disconnectDrive();settle(drive);require(!drive.connected()&&w.documents().isEmpty(),"stale sync callback exposed account");
  mock.next="A";drive.connectDrive();settle(drive);require(drive.connected()&&!mock.containsTitle("A","Account B local private"),"pending upload leaked to another account");
  w.open(aid);require(w.strokes(page).size()==2,"saved ink lost");
  {
   // The web app adds a stroke and saves its own file while this tablet draws as well.
   auto theirs=mock.book("A",aid);const auto sid=Wire::uuid();auto op=QJsonArray{QJsonObject{{"id",sid},{"doc",aid},{"page",page},{"time",5000.},{"kind","add"},{"stroke",QJsonObject{{"id",sid},{"tool","pen"},{"color","#112233"},{"width",.003},{"points",QJsonArray{QJsonObject{{"x",.5},{"y",.5},{"pressure",.5}}}}}}}};auto ink=Wire::encode(op);theirs["i/"+aid+"/"+page+"/"+Wire::hash(ink).left(32)+".bin"]=ink;
   const auto file=NoteStore::pack(theirs);mock.add("A","n/"+aid+"/"+Wire::hash(file).left(32)+".bin",file);require(mock.count("A","n/"+aid+"/")==2,"fixture");
   require(w.addStroke(page,{{"tool","pen"},{"color","#000000"},{"width",.003},{"points",QVariantList{QVariantMap{{"x",.3},{"y",.3},{"pressure",.7}}}}}),"third local stroke");w.open("");
   drive.sync();settle(drive);require(drive.status()=="Private Drive synced","joining failed");w.open(aid);require(w.strokes(page).size()==4&&mock.count("A","n/"+aid+"/")==1,"two devices did not end in one file with everything");
   int inks=0;for(const auto &path:mock.book("A",aid).keys())if(path.startsWith("i/"))inks++;require(inks==4,"Drive misses a stroke");const int writes=mock.uploads;w.open("");drive.sync();settle(drive);require(mock.uploads==writes,"nothing new was sent again");
   // An older app writes one more small file: it is taken in and tidied up.
   const QByteArray rename=json({{"id","older-app"},{"docId",aid},{"kind","patch"},{"clock",double(QDateTime::currentMSecsSinceEpoch()+60000)},{"payload",QJsonObject{{"title","From an older app"}}}});mock.add("A","m/"+aid+"/older-app.json",rename);drive.sync();settle(drive);w.open(aid);if(w.title()!="From an older app"||mock.small("A")||mock.count("A","n/"+aid+"/")!=1)qWarning()<<"Older file"<<drive.status()<<w.error()<<w.active()<<w.title()<<mock.small("A")<<mock.count("A","n/"+aid+"/")<<mock.trashed<<mock.deleted;require(w.title()=="From an older app"&&mock.small("A")==0&&mock.count("A","n/"+aid+"/")==1,"older small file");
   // In Drive people see their own names and folders.
   w.open("");w.createFolder("Work");const auto work=w.selectedFolder();w.selectFolder({});w.moveDocuments({aid},work);drive.sync();settle(drive);auto seen=mock.shown("A");if(!seen.contains("Notebooks/Work/From an older app.som")||!seen.contains("Annotations/Folder names.som"))qWarning()<<"In Drive"<<drive.status()<<w.error()<<seen;
   require(seen.contains("Notebooks/Work/From an older app.som")&&seen.contains("Annotations/Folder names.som")&&seen.contains("Annotations/Remote PDF.som")&&seen.contains("Notebooks/Remote PDF.pdf"),"names and folders in Drive");for(const auto &x:seen)require(!x.contains("wk1-")||x.startsWith("Annotations/"),"an unreadable name outside Annotations");
   const int moved=mock.moves,sent=mock.uploads;drive.sync();settle(drive);require(mock.moves==moved&&mock.uploads==sent,"nothing new was moved again");
   w.selectFolder(work);w.open(aid);w.rename("Renamed");w.open("");drive.sync();settle(drive);require(mock.shown("A").contains("Notebooks/Work/Renamed.som")&&!mock.shown("A").contains("Notebooks/Work/From an older app.som"),"a new title did not reach Drive");w.selectFolder({});
   // Gone from Drive by hand: the tablet still has it and puts it back.
   {QMutexLocker lock(&mock.mutex);for(auto it=mock.records["A"].begin();it!=mock.records["A"].end();)if(Wire::parsePhysical(it.value().name)[0].startsWith("n/"+aid+"/"))it=mock.records["A"].erase(it);else ++it;}
   w.open("");drive.sync();settle(drive);require(mock.count("A","n/"+aid+"/")==1,"the notebook did not come back");
  }
  if(argc==3){
   QFile large(QString::fromLocal8Bit(argv[2]));require(large.open(QIODevice::ReadOnly),"heavy fixture");
   const auto original=large.readAll();require(original.size()>1024*1024,"not a heavy notebook");
   const auto hash=Wire::hash(original),path="n/team/"+hash.left(32)+".bin";
   mock.add("A",path,original);drive.sync();settle(drive);
   w.open("team");require(w.active()=="team"&&w.strokes("p1").size()==1,"heavy companion ink missing");
   for(int i=0;i<2;i++){
    require(w.addStroke("p1",{{"tool","pen"},{"color","#000000"},{"width",.003},
     {"points",QVariantList{QVariantMap{{"x",.3},{"y",.8},{"pressure",.6}}}}}),"heavy tablet ink");
    w.open("");drive.sync();settle(drive);
    require(drive.status()=="Private Drive synced"&&mock.count("A","n/team/")==2,"missing or excess small files");
    require(mock.records["A"].value(Wire::physical(path,hash)).bytes==original,"heavy file was replaced");
    w.open("team");require(w.strokes("p1").size()==i+2,"heavy sync lost a stroke");
   }
   const auto joined=mock.book("A","team");
   int inks=0;for(auto key:joined.keys())if(key.startsWith("i/team/"))inks++;
   require(inks==3,"delta missing tablet ink");w.open("");
   std::cout<<"Large companion file retained, two tablet edits in one small change file passed\n";
  }
  drive.disconnectDrive();settle(drive);
  const auto grantFile=base+"/drive-session.enc";
  require(!QFile::exists(grantFile),"disconnect kept the old grant");
  {
   Workspace app1(base+"/local");Drive session(&app1,base);
   session.connectDrive();settle(session);
   require(session.connected()&&QFile::exists(grantFile),"sign-in did not persist");
   QFile stored(grantFile);
   require(stored.open(QIODevice::ReadOnly),"session read failed");
   auto data=stored.readAll();stored.close();
   require(!data.contains("refresh-A")&&!data.contains("token-A")&&!data.contains("test-secret"),"secret in cleartext");
   require(!(stored.permissions()&(QFileDevice::ReadGroup|QFileDevice::ReadOther)),"session visible to other users");
   require(!DriveSession::load(base,"other-client").valid(),"session reused by another client");
   data[data.size()-1]=char(data.back()^1);write(grantFile,data);
   require(!DriveSession::load(base,"test-client").valid(),"corrupt session accepted");
   data[data.size()-1]=char(data.back()^1);write(grantFile,data);
  }
  const int grants=mock.authorizations;
  mock.offline=true;
  {
   Workspace app2(base+"/local");Drive session(&app2,base);settle(session);
   require(session.connected()&&mock.refreshes==1&&QFile::exists(grantFile),"transient failure lost the login");
   app2.open(aid);require(app2.active()==aid&&app2.strokes(page).size()==4,"wrong offline cache");app2.open("");
   mock.offline=false;mock.rotate=true;session.sync();settle(session);mock.rotate=false;
   require(session.status()=="Private Drive synced"&&DriveSession::load(base,"test-client").refresh=="rotated-A","rotated grant not saved");
  }
  {
   Workspace app3(base+"/local");Drive session(&app3,base);settle(session);
   require(mock.authorizations==grants&&mock.refreshes==3&&session.status()=="Private Drive synced","restart required a second device code");
  }
  mock.revoked=true;
  {
   Workspace app4(base+"/local");Drive session(&app4,base);settle(session);
   require(!session.connected()&&!QFile::exists(grantFile)&&app4.documents().isEmpty(),"revocation failed to isolate cache");
  }
  {
   Workspace app5(base+"/local");Drive session(&app5,base);settle(session);
   require(!session.connected()&&mock.refreshes==4,"revoked grant retried");
  }
  {
   // A new tablet signs in to a Drive with notebooks: what nobody wrote in stays out, with its folder.
   mock.revoked=false;mock.next="A";mock.expectedGrant="refresh-A";QTemporaryDir fresh;write(fresh.path()+"/device-oauth.json",json({{"client_id","test-client"},{"client_secret","test-secret"}}));
   Workspace n(fresh.path()+"/local");Drive session(&n,fresh.path());require(n.isNew()&&n.startWith("student"),"first start");
   QString mine;for(const auto &d:n.documents())if(d.toMap()["title"]=="Quick notes")mine=d.toMap()["id"].toString();n.open(mine);n.addTyped(n.pages()[0].toMap()["id"].toString(),"Mine");
   for(const auto &f:n.folders())if(f.toMap()["name"]=="Semester"){n.selectFolder(f.toMap()["id"].toString());for(const auto &d:n.documents())if(d.toMap()["title"]=="Deadlines"){n.open(d.toMap()["id"].toString());n.rename("Exams in May");}}n.selectFolder({});
   session.connectDrive();settle(session);const auto names=mock.shown("A");QStringList folders;for(const auto &f:n.folders())folders.append(f.toMap()["name"].toString());
   if(!session.connected())qWarning()<<session.status();
   require(session.connected()&&names.contains("Notebooks/Quick notes.som")&&names.contains("Notebooks/Semester/Exams in May.som"),"their own starters did not join");
   require(!mock.containsTitle("A","Getting started")&&!mock.containsTitle("A","Study plan")&&!mock.containsTitle("A","My first course")&&folders.contains("Semester")&&!folders.contains("My first course")&&!n.isNew(),"a second set joined the account");session.disconnectDrive();settle(session);require(!n.isNew(),"welcomed again after signing out");
   // An empty Drive takes all of them.
   mock.next="C";mock.folders["C"]="root-C";QTemporaryDir other;write(other.path()+"/device-oauth.json",json({{"client_id","test-client"},{"client_secret","test-secret"}}));
   Workspace e(other.path()+"/local");Drive empty(&e,other.path());require(e.startWith("founder"),"founder");empty.connectDrive();settle(empty);require(empty.connected()&&mock.containsTitle("C","Getting started")&&mock.shown("C").contains("Notebooks/Product/Roadmap.som")&&e.folders().size()==3,"an empty account did not get the notebooks");
   // Everything thrown away there, then signed out: from the beginning, also after a restart. With one notebook kept, not.
   QStringList all{{}};for(const auto &f:e.folders())all.append(f.toMap()["id"].toString());QString kept;for(const auto &f:all){e.selectFolder(f);for(const auto &d:e.documents()){const auto id=d.toMap()["id"].toString();if(kept.isEmpty())kept=id;else e.trashDocument(id);}}e.selectFolder({});
   empty.disconnectDrive();settle(empty);require(!e.isNew(),"welcomed although a notebook waits in the account");
   empty.connectDrive();settle(empty);require(empty.connected(),"signed in again");e.trashDocument(kept);require(e.isEmpty()&&!e.isNew(),"welcomed while signed in");empty.disconnectDrive();settle(empty);require(e.isNew(),"not welcomed after everything was thrown away");
   {Workspace later(other.path()+"/local");require(later.isNew(),"forgotten after a restart");}
  }
  std::cout<<"Encrypted restart, offline retry, grant rotation, corruption, client mismatch and revocation passed.\n";
  std::cout<<"Simulated Google device flow, scoped account adoption, private lazy PDF download, root/identity mismatch, disconnect cancellation, and retained ink passed. No real account used.\n";return 0;
 }catch(const std::exception &e){std::cerr<<e.what()<<"\n";return 1;}
}
