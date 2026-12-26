#include "drive.h"
#include "drivesession.h"
#include "drive-fixture.h"
#include "workspace.h"
#include "wire.h"
#include <QCoreApplication>
#include <QTemporaryDir>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QElapsedTimer>
#include <QThread>
#include <QUrlQuery>
#include <QMutex>
#include <QMutexLocker>
#include <QDebug>
#include <atomic>
#include <iostream>
namespace {
QByteArray json(const QJsonObject &o){return QJsonDocument(o).toJson(QJsonDocument::Compact);}
void require(bool b,const char *s){if(!b)throw std::runtime_error(s);}
void write(const QString &p,const QByteArray &b){QFile f(p);require(f.open(QIODevice::WriteOnly)&&f.write(b)==b.size(),"fixture write");}
struct Record {QString id,name;QByteArray bytes;};
struct Mock {
 QMutex mutex;QString next="A";QMap<QString,QMap<QString,Record>> records;QMap<QString,QString> folders{{"A","root-A"},{"B","root-B"}};
 QMap<QString,Record> pending;QMap<QString,QString> pendingAccount;
 bool wrongIdentity=false,sharedRoot=false,revoked=false,offline=false,rotate=false;
 int authorizations=0,refreshes=0;
 QString expectedGrant="refresh-A";
 std::atomic_int pdfDownloads{0},uploads{0},uploadStarted{0};std::atomic_bool stallNext{false};
 QJsonObject info(const QString &acct,const Record &r){return {{"id",r.id},{"name",r.name},{"size",QString::number(r.bytes.size())},{"parents",QJsonArray{folders[acct]}},{"ownedByMe",true},{"shared",false},{"trashed",false}};}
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
  auto acct=QString::fromUtf8(token).remove("token-");require(acct=="A"||acct=="B","wrong auth token");
  QMutexLocker locker(&mutex);
  auto p=url.path();QUrlQuery q(url);
  if(p=="/drive/v3/about")return {200,json({{"user",QJsonObject{{"permissionId",wrongIdentity?(acct=="A"?"B":"A"):acct}}}}),{},{}};
  if(p=="/drive/v3/files"&&verb=="GET"){
   auto select=q.queryItemValue("q",QUrl::FullyDecoded);QJsonArray files;
   if(select.contains("appProperties"))files.append(QJsonObject{{"id",folders[acct]},{"name","Workspace private files"},{"ownedByMe",true},{"shared",sharedRoot}});
   else for(auto r:records[acct])files.append(info(acct,r));
   return {200,json({{"files",files}}),{},{}};
  }
  if(p.startsWith("/drive/v3/files/")&&verb=="GET"){
   auto fid=p.section('/',-1);for(auto r:records[acct])if(r.id==fid){
    if(q.queryItemValue("alt")=="media"){if(Wire::parsePhysical(r.name).first().startsWith("p/"))pdfDownloads++;return {200,r.bytes,{},{}};}
    return {200,json(info(acct,r)),{},{}};
   }
   return {404,json({{"error","missing"}}),{},{}};
  }
  if(p=="/upload/drive/v3/files"&&verb=="POST"){
   require(q.queryItemValue("uploadType")=="multipart"||q.queryItemValue("uploadType")=="resumable","unsupported upload fixture");
   if(q.queryItemValue("uploadType")=="resumable"){
    auto obj=QJsonDocument::fromJson(data).object();require(obj["parents"].toArray().contains(folders[acct]),"wrong upload folder");
    auto session=Wire::uuid(),name=obj["name"].toString();pending[session]={Wire::uuid(),name,{}};pendingAccount[session]=acct;
    return {200,{},("https://www.googleapis.com/upload/drive/v3/files?upload_id="+session).toUtf8(),{}};
   }
   auto first=data.indexOf("\r\n\r\n")+4;auto end=data.indexOf("\r\n--",first);require(first>=4&&end>first,"multipart metadata");
   auto meta=QJsonDocument::fromJson(data.mid(first,end-first)).object();require(meta["parents"].toArray().contains(folders[acct]),"wrong multipart folder");
   auto start=data.indexOf("\r\n\r\n",end)+4;auto stop=data.lastIndexOf("\r\n--");require(start>=4&&stop>=start,"multipart bytes");Record r{Wire::uuid(),meta["name"].toString(),data.mid(start,stop-start)};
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
 int inkRecords(const QString &acct){QMutexLocker lock(&mutex);int count=0;for(auto record:records[acct])if(Wire::parsePhysical(record.name).first().startsWith("i/"))count++;return count;}
 bool containsTitle(const QString &acct,const QString &title){QMutexLocker lock(&mutex);for(auto record:records[acct])if(record.bytes.contains(title.toUtf8()))return true;return false;}
};
void settle(Drive &d,int timeout=15000){QElapsedTimer t;t.start();do{QCoreApplication::processEvents(QEventLoop::AllEvents,100);QThread::msleep(5);require(t.elapsed()<timeout,"Drive fixture timed out");}while(d.busy());QCoreApplication::processEvents();}
void remotePdf(Mock &m,const QByteArray &bytes){
 auto hash=Wire::hash(bytes);
 QJsonArray pages{QJsonObject{{"id","pdf-1"},{"template","blank"}},QJsonObject{{"id","pdf-2"},{"template","blank"}}};
 QJsonObject d{{"id","event-remote-pdf"},{"docId","remote-pdf"},{"kind","create"},{"clock",5},{"payload",QJsonObject{{"type","pdf"},{"title","Remote PDF"},{"contentHash",hash},{"size",bytes.size()},{"pages",pages}}}};
 m.add("A","m/remote-pdf/event-remote-pdf.json",json(d));m.add("A","p/remote-pdf/"+hash+".pdf",bytes);
}
}
int main(int argc,char **argv){
 QCoreApplication app(argc,argv);if(argc!=2)return 2;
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
  drive.connectDrive();settle(drive);require(drive.connected()&&mock.containsTitle("A","Account A local private")&&mock.pdfDownloads==0&&mock.inkRecords("A")==1,"sign-in/adoption/lazy PDF/batched ink failed");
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
  w.open(aid);require(w.strokes(page).size()==2,"saved ink lost");w.open("");drive.disconnectDrive();settle(drive);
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
   app2.open(aid);require(app2.active()==aid&&app2.strokes(page).size()==2,"wrong offline cache");app2.open("");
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
  std::cout<<"Encrypted restart, offline retry, grant rotation, corruption, client mismatch and revocation passed.\n";
  std::cout<<"Simulated Google device flow, scoped account adoption, private lazy PDF download, root/identity mismatch, disconnect cancellation, and retained ink passed. No real account used.\n";return 0;
 }catch(const std::exception &e){std::cerr<<e.what()<<"\n";return 1;}
}
