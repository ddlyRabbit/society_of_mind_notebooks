#include "drive.h"
#include "drivesession.h"
#include "wire.h"
#include "notestore.h"
#include "workspace.h"
#include "reducer.h"
#include "pdf.h"
#include "drive-fixture.h"
#include <QCryptographicHash>
#include <QNetworkAccessManager>
#include <QNetworkReply>
#include <QNetworkRequest>
#include <QEventLoop>
#include <QUrlQuery>
#include <QJsonArray>
#include <QJsonDocument>
#include <QDirIterator>
#include <QTemporaryFile>
#include <QHash>
#include <QSet>
#include <QSaveFile>
#include <QDateTime>
#include <QFile>
#include <QRegularExpression>
#include <QMap>
#include <stdexcept>
#include <functional>
#include <algorithm>
#ifdef SOM_DRIVE_TEST
static DriveFixtureTransport fixtureTransport;
void installDriveFixture(DriveFixtureTransport f){fixtureTransport=std::move(f);}
#endif
namespace {
void check(bool condition,const char *s){if(!condition)throw std::runtime_error(s);}
QByteArray json(const QJsonObject &o){return QJsonDocument(o).toJson(QJsonDocument::Compact);}
QJsonObject object(const QByteArray &b){QJsonParseError e;auto d=QJsonDocument::fromJson(b,&e);check(e.error==QJsonParseError::NoError&&d.isObject(),"Invalid service response");return d.object();}
QString queryEscape(const QString &s){auto t=s;t.replace("\\","\\\\").replace("'","\\'");return t;}
QUrl url(QString path,std::initializer_list<std::pair<QString,QString>> entries={}){QUrl u(path);QUrlQuery q;for(auto entry:entries)q.addQueryItem(entry.first,entry.second);u.setQuery(q);return u;}
struct Http {
 QNetworkAccessManager manager;QAtomicInt &cancel;
 explicit Http(QAtomicInt &c):manager(nullptr),cancel(c){}
 struct Response{int code;QByteArray body;QByteArray location;QByteArray range;};
 Response send(const QUrl &u,const QByteArray &verb,const QByteArray &data={},const QByteArray &token={},const QByteArray &content="application/json",qsizetype cap=2*1024*1024,const QList<QPair<QByteArray,QByteArray>> &headers={}){
  check(!cancel.loadAcquire(),"Cancelled");check(u.scheme()=="https"&&(u.host()=="oauth2.googleapis.com"||u.host()=="www.googleapis.com"),"Untrusted service URL");
  #ifdef SOM_DRIVE_TEST
  if(fixtureTransport){auto result=fixtureTransport(u,verb,data,token,headers);check(!cancel.loadAcquire(),"Cancelled");check(result.body.size()<=cap,"Service response too large");return {result.code,result.body,result.location,result.range};}
#endif
  QNetworkRequest r(u);r.setTransferTimeout(30000);r.setAttribute(QNetworkRequest::RedirectPolicyAttribute,QNetworkRequest::ManualRedirectPolicy);if(!token.isEmpty())r.setRawHeader("Authorization","Bearer "+token);r.setHeader(QNetworkRequest::ContentTypeHeader,content);for(auto pair:headers)r.setRawHeader(pair.first,pair.second);
  auto *reply=manager.sendCustomRequest(r,verb,data);QEventLoop loop;QTimer timer;timer.setInterval(100);QByteArray bytes;bool oversized=false;
  QObject::connect(&timer,&QTimer::timeout,reply,[&]{if(cancel.loadAcquire())reply->abort();});
  QObject::connect(reply,&QNetworkReply::readyRead,reply,[&]{bytes+=reply->readAll();if(bytes.size()>cap){oversized=true;reply->abort();}});
  QObject::connect(reply,&QNetworkReply::finished,&loop,&QEventLoop::quit);timer.start();if(!reply->isFinished())loop.exec();timer.stop();bytes+=reply->readAll();
  int status=reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();auto loc=reply->rawHeader("Location"),range=reply->rawHeader("Range");delete reply;
  check(!cancel.loadAcquire(),"Cancelled");check(!oversized&&bytes.size()<=cap,"Service response too large");check(status>0,"Network or TLS failure; saved strokes retained");return {status,bytes,loc,range};
 }
 void download(const QUrl &u,const QString &token,const QString &target,const QString &digest,qint64 expected){
  check(!cancel.loadAcquire()&&u.scheme()=="https"&&u.host()=="www.googleapis.com"&&expected>0&&expected<=PdfDocument::maxBytes,"Invalid PDF transfer");
  QSaveFile out(target);check(out.open(QIODevice::WriteOnly)&&out.setPermissions(QFileDevice::ReadOwner|QFileDevice::WriteOwner),"Cannot cache private PDF");
  #ifdef SOM_DRIVE_TEST
  if(fixtureTransport){auto r=send(u,"GET",{},token.toUtf8(),{},expected);check(r.code==200&&r.body.size()==expected&&Wire::hash(r.body)==digest&&out.write(r.body)==expected&&!cancel.loadAcquire()&&out.commit(),"Fixture PDF mismatch");return;}
#endif
  QCryptographicHash sha(QCryptographicHash::Sha256);qint64 received=0;bool bad=false;QNetworkRequest request(u);request.setTransferTimeout(30000);request.setAttribute(QNetworkRequest::RedirectPolicyAttribute,QNetworkRequest::ManualRedirectPolicy);request.setRawHeader("Authorization","Bearer "+token.toUtf8());
  auto *reply=manager.get(request);reply->setReadBufferSize(512*1024);QEventLoop loop;QTimer timer;timer.setInterval(100);
  auto drain=[&]{while(reply->bytesAvailable()>0){auto chunk=reply->read(256*1024);if(chunk.isEmpty())break;received+=chunk.size();if(received>expected||out.write(chunk)!=chunk.size()){bad=true;reply->abort();return;}sha.addData(chunk);}};
  QObject::connect(reply,&QNetworkReply::readyRead,reply,drain);QObject::connect(&timer,&QTimer::timeout,reply,[&]{if(cancel.loadAcquire())reply->abort();});QObject::connect(reply,&QNetworkReply::finished,&loop,&QEventLoop::quit);
  timer.start();if(!reply->isFinished())loop.exec();timer.stop();drain();auto code=reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();delete reply;
  check(!cancel.loadAcquire()&&!bad&&code==200&&received==expected&&QString::fromLatin1(sha.result().toHex())==digest&&out.commit(),"PDF transfer incomplete or failed integrity check");
 }
 QString uploadLarge(const QString &token,const QJsonObject &about,QFile &f){
  const auto name=about["name"].toString();const bool tagged=about.contains("appProperties");auto meta=json(about);
  auto r=send(url("https://www.googleapis.com/upload/drive/v3/files",{{"uploadType","resumable"},{"fields","id,name,size,ownedByMe,shared"}}),"POST",meta,token.toUtf8(),"application/json",2*1024*1024,{{"X-Upload-Content-Length",QByteArray::number(f.size())},{"X-Upload-Content-Type","application/octet-stream"}});
  QUrl session(QString::fromUtf8(r.location));check((r.code==200||r.code==201)&&session.scheme()=="https"&&session.host()=="www.googleapis.com"&&session.path().startsWith("/upload/drive/v3/files")&&session.userInfo().isEmpty(),"Invalid Drive upload session");
  qint64 at=0;int stalled=0;while(at<f.size()){
   check(f.seek(at),"Cannot seek private file");auto chunk=f.read(3*1024*1024);check(!chunk.isEmpty(),"Cannot read private file");auto end=at+chunk.size()-1;
   auto receipt=send(session,"PUT",chunk,token.toUtf8(),"application/octet-stream",2*1024*1024,{{"Content-Range","bytes "+QByteArray::number(at)+"-"+QByteArray::number(end)+"/"+QByteArray::number(f.size())}});
   if(receipt.code==200||receipt.code==201){auto final=object(receipt.body);check(end+1==f.size()&&final["name"].toString()==name&&final["ownedByMe"].toBool()&&(tagged||final["shared"]==false)&&final["size"].toString().toLongLong()==f.size(),"Drive upload receipt mismatch");return final["id"].toString();}
   auto m=QRegularExpression("^bytes=0-([0-9]+)$").match(QString::fromLatin1(receipt.range));qint64 next=m.hasMatch()?m.captured(1).toLongLong()+1:0;
   check(receipt.code==308&&next>=at&&next<=end+1&&next<f.size(),"Invalid resumable upload offset");
   if(next==at)check(++stalled<=2,"Drive upload stalled");else stalled=0;at=next;
  }
  throw std::runtime_error("Drive upload incomplete");
 }
 QJsonObject get(const QUrl &u,const QString &token){auto r=send(u,"GET",{},token.toUtf8());check(r.code==200,"Drive request failed; reconnect and retry");return object(r.body);}
 QJsonObject form(const QUrl &u,std::initializer_list<std::pair<QString,QString>> fields){QByteArray form;for(auto f:fields){if(!form.isEmpty())form+="&";form+=QUrl::toPercentEncoding(f.first)+"="+QUrl::toPercentEncoding(f.second);}auto r=send(u,"POST",form,{},"application/x-www-form-urlencoded");return object(r.body);}
};
QJsonArray list(Http &http,QString token,QString q,QString fields){
 QString page;QJsonArray all;for(int i=0;i<200;i++){auto item=http.get(url("https://www.googleapis.com/drive/v3/files",{{"q",q},{"fields","nextPageToken,files("+fields+")"},{"pageSize","1000"},{"pageToken",page},{"spaces","drive"}}),token);
  for(auto f:item["files"].toArray()){all.append(f);check(all.size()<=100000,"Drive inventory exceeds safe limit");}page=item["nextPageToken"].toString();if(page.isEmpty())return all;}
 throw std::runtime_error("Drive inventory exceeds safe limit");
}
QString account(Http &h,const QString &token){auto a=h.get(url("https://www.googleapis.com/drive/v3/about",{{"fields","user(permissionId)"}}),token)["user"].toObject()["permissionId"].toString();check(!a.isEmpty(),"Cannot identify Google account");return a;}
QString root(Http &h,const QString &token,const QString &expected={}){
 auto data=list(h,token,"trashed = false and 'root' in parents and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='soMWorkspacePrivateV1' and value='1' }","id,name,ownedByMe,shared");
 // Fail closed rather than silently create a duplicate folder when an OAuth
 // client in the wrong project cannot see the existing workspace.
 check(data.size()==1,"Exactly one existing private Notebooks workspace is required. Create it in Notebooks on another device first.");
 auto r=data[0].toObject();QString id=r["id"].toString();check(!id.isEmpty()&&r["ownedByMe"].toBool()&&r["shared"]==false&&(expected.isEmpty()||id==expected),"Private Drive workspace changed or is shared");return id;
}
bool supported(const QString &p){
 auto parts=p.split('/');if(parts.size()<3)return false;
 if(parts[0]=="f")return parts.size()==4&&parts[1]=="v1"&&Wire::validId(parts[2])&&parts[3].endsWith(".json")&&Wire::validId(parts[3].chopped(5));
 if(!Wire::validId(parts[1])||QRegularExpression("^pdf-[a-f0-9]{40}$").match(parts[1]).hasMatch())return false;
 return (parts[0]=="m"&&parts.size()==3&&parts[2].endsWith(".json")&&Wire::validId(parts[2].chopped(5)))||
 (parts[0]=="i"&&parts.size()==4&&Wire::validId(parts[2])&&QRegularExpression("^[a-f0-9]{32}\\.bin$").match(parts[3]).hasMatch())||
 (parts[0]=="a"&&parts.size()==3&&QRegularExpression("^[a-f0-9]{64}$").match(parts[2]).hasMatch())||
 (parts[0]=="p"&&parts.size()==3&&QRegularExpression("^[a-f0-9]{64}\\.pdf$").match(parts[2]).hasMatch());
}
void verifyContent(const QString &path,const QString &digest,const QByteArray &bytes){
 if(!NoteStore::notebookOf(path).isEmpty()){check(supported(path),"Unsupported path");NoteStore::verify(path,digest,bytes);return;}
 check(supported(path)&&Wire::hash(bytes)==digest,"Private record hash mismatch or unsupported path");auto parts=path.split('/');
 if(parts[0]=="a")check(parts[2]==digest&&bytes.size()<=8*1024*1024,"Invalid image asset");
 else check(parts[2]==digest+".pdf"&&bytes.size()<=PdfDocument::maxBytes,"Invalid PDF original");
}
void atomicFile(const QString &path,const QByteArray &bytes){QSaveFile f(path);check(f.open(QIODevice::WriteOnly)&&f.setPermissions(QFileDevice::ReadOwner|QFileDevice::WriteOwner)&&f.write(bytes)==bytes.size()&&f.commit(),"Could not persist private record");}
/**
 * The notebooks this tablet made at its first start which nobody has written in since, and the folders that held only
 * those. In a Drive that has notebooks already they would be a second set, so they stay out of it.
 */
struct Untouched{QSet<QString> notebooks,folders;};
Untouched untouched(const QDir &from){
 Untouched out;QFile f(from.filePath("starters.json"));if(!f.open(QIODevice::ReadOnly))return out;const auto kept=QJsonDocument::fromJson(f.readAll()).object();const auto docs=kept["docs"].toObject();
 for(auto d=docs.begin();d!=docs.end();++d)if(NoteStore::size(from,d.key())==qint64(d.value().toDouble()))out.notebooks.insert(d.key());
 Reducer reducer;const auto library=NoteStore::library(from,reducer);if(!library.foldersOk)return {};QSet<QString> used;for(auto d=library.docs.begin();d!=library.docs.end();++d)if(!out.notebooks.contains(d.key())&&!d.value()["deleted"].toBool())used.insert(d.value()["folderId"].toString());
 for(const auto &v:kept["folders"].toArray())if(!used.contains(v.toString()))out.folders.insert(v.toString());
 return out;
}
void adopt(const QString &base,const QString &scope,bool full){
 const QString local=base+"/local",prefix="adopt-"+scope+"-",dest=base+"/account-"+scope;
 QDir().mkpath(dest);QFile::setPermissions(dest,QFileDevice::ReadOwner|QFileDevice::WriteOwner|QFileDevice::ExeOwner);
 // Rename into an account-specific staging namespace first. On a crash
 // subsequent sign-in can only recover this batch for the same authority.
 if(QDir(local).exists()&&!QDir(local).entryList(QDir::Files|QDir::NoDotAndDotDot).isEmpty())
   check(QDir().rename(local,base+"/"+prefix+Wire::uuid()),"Cannot safely bind local notebooks");
 QDir().mkpath(local);QFile::setPermissions(local,QFileDevice::ReadOwner|QFileDevice::WriteOwner|QFileDevice::ExeOwner);
 for(const auto &batch:QDir(base).entryList({prefix+"*"},QDir::Dirs|QDir::NoDotAndDotDot)){
  const QDir from(base+"/"+batch);check(NoteStore::convert(from).isEmpty(),"A local notebook failed its check; original kept");
  const auto left=full?untouched(from):Untouched{};
  for(const auto &id:NoteStore::notebooks(from)){
   if(left.notebooks.contains(id))continue;QHash<QString,QString> there;for(const auto &r:NoteStore::rows(QDir(dest),id).list)there[r.path]=r.digest;QList<NoteStore::Record> add;
   for(const auto &r:NoteStore::rows(from,id).list){if(id==NoteStore::Folders&&left.folders.contains(r.path.section('/',2,2)))continue;if(there.contains(r.path)){check(there[r.path]==r.digest,"Local notebook collision");continue;}add.append({r.path,NoteStore::read(from,id,r)});}
   NoteStore::append(QDir(dest),id,add);
  }
  QDirIterator it(base+"/"+batch,QStringList{"wk1-*"},QDir::Files|QDir::NoSymLinks);
  while(it.hasNext()){QFile f(it.next());auto n=QFileInfo(f).fileName();auto fields=Wire::parsePhysical(n);check(fields.size()==2&&supported(fields[0])&&f.open(QIODevice::ReadOnly),"Unexpected local file; original kept");QString path=dest+"/"+n;if(fields[0].startsWith("p/")){PdfDocument::verifiedCopy(f.fileName(),path,fields[1]);continue;}auto data=f.readAll();verifyContent(fields[0],fields[1],data);if(QFile::exists(path)){QFile old(path);check(old.open(QIODevice::ReadOnly)&&old.readAll()==data,"Local notebook collision");}else atomicFile(path,data);}
  // Keep account-specific backups, never adopt them to another account.
  check(QDir().rename(base+"/"+batch,base+"/adopted-"+batch),"Could not finalize local account binding");
 }
}
// As in web/src/cloud.js: people see Notebooks/<their folders>/<title>; what a file really is stands
// in tags only the app reads, or, for the files people never look for, in its name.
QStringList identity(const QJsonObject &f){
 const auto t=f["appProperties"].toObject();if(t["somFile"]!="1")return Wire::parsePhysical(f["name"].toString());
 try{Wire::physical(t["somPath"].toString(),t["somHash"].toString());return {t["somPath"].toString(),t["somHash"].toString()};}catch(...){return {};}
}
bool ours(const QJsonObject &f){return f["ownedByMe"].toBool()&&(f["shared"]==false||f["appProperties"].toObject()["somFile"]=="1");}
QString shown(const QString &title,const QString &ending){auto t=title;t.replace(QRegularExpression("[\\x00-\\x1f\\s]+")," ");t=t.trimmed().left(150);return (t.isEmpty()?QStringLiteral("Untitled"):t)+ending;}
struct Place {QString name,folder,folderName;};
struct Catalog {QMap<QString,QJsonObject> docs,folders;};
Catalog scanCatalog(const QString &dest,Reducer &reducer){auto l=NoteStore::library(QDir(dest),reducer);check(l.foldersOk,"Folder names on this tablet failed their check");return {l.docs,l.folders};}
bool allowed(const Catalog &catalog,const QString &path,bool download,const QString &pdfRequest={}){
 if(!supported(path))return false;auto p=path.split('/');if(p[0]=="m")return catalog.docs.contains(p[1]);if(p[0]=="f")return catalog.folders.contains(p[2]);
 auto d=catalog.docs.value(p[1]);if(d.isEmpty()||d["deleted"].toBool()||d["trashed"].toBool())return false;
 auto folder=d["folderId"].toString();if(!folder.isEmpty()&&!catalog.folders.contains(folder))return false;
 // Locks are compatible-client access gates, not encryption. Like the
 // production app, hydrate only inside the verified account; Workspace
 // independently enforces notebook and folder locks on every UI read.
 if(p[0]=="p")return d["type"]=="pdf"&&p[2]==d["contentHash"].toString()+".pdf"&&(!download||pdfRequest==p[1]);
 if(p[0]=="i"){for(auto v:d["pages"].toArray())if(v.toObject()["id"].toString()==p[2])return true;return false;}
 if(p[0]=="a"){for(auto v:d["objects"].toArray())if(v.toObject()["kind"]=="image"&&v.toObject()["assetHash"].toString()==p[2])return true;}
 return false;
}

}
Drive::Drive(Workspace *w,const QString &base,QObject *parent):QObject(parent),workspace_(w),base_(base){
 // A file on the tablet wins. Released apps carry their own inside.
 QFile config(base+"/device-oauth.json");if(!config.exists())config.setFileName(":/drive/device-oauth.json");
 if(config.open(QIODevice::ReadOnly)){auto d=QJsonDocument::fromJson(config.readAll()).object();auto c=d["installed"].isObject()?d["installed"].toObject():d;clientId_=c["client_id"].toString();clientSecret_=c["client_secret"].toString();}
 if(configured()){
  const auto saved=DriveSession::load(base_,clientId_);
  if(saved.valid()){
   account_=saved.account;rootId_=saved.root;refresh_=saved.refresh;saved_=true;
   // Reopen only the previously verified local namespace, including offline.
   // Every network transfer still checks both Google identity and root.
   workspace_->switchRoot(base_+"/account-"+Wire::hash((account_+"\n"+rootId_).toUtf8()));
   status_="Restoring Drive…";
   QTimer::singleShot(0,this,&Drive::sync);
  }else if(QFile::exists(base_+"/drive-session.enc")){
   status_="Saved sign-in unavailable. Sign in again.";
  }
 }
 connect(workspace_,&Workspace::pdfRequested,this,&Drive::downloadPdf);connect(workspace_,&Workspace::changed,this,[this]{auto now=workspace_->active();if(!lastActive_.isEmpty()&&now.isEmpty())QTimer::singleShot(1200,this,&Drive::sync);lastActive_=now;});timer_.setInterval(45000);connect(&timer_,&QTimer::timeout,this,&Drive::sync);timer_.start();
}
Drive::~Drive(){cancelled_.storeRelease(1);if(worker_){worker_->wait();delete worker_;}}
void Drive::connectDrive(){if(!configured()||connected()||busy())return;start(true);}
void Drive::downloadPdf(const QString &id){if(!connected()||busy()){status_="Connect the original private Drive to open this PDF.";emit changed();return;}start(false,id);}
void Drive::sync(){if(connected()&&!busy()&&workspace_->active().isEmpty())start(false);}
void Drive::remember(const QString &refresh){
 if(saved_ && refresh_==refresh)return;
 refresh_=refresh;
 saved_=DriveSession{account_,rootId_,refresh_}.save(base_,clientId_);
 if(!saved_)DriveSession::clear(base_);
}
void Drive::cancelSync(){
 if(!busy())return;
 ++generation_;cancelled_.storeRelease(1);code_.clear();url_.clear();
 status_=connected()?"Sync cancelled":"Sign-in cancelled";
 emit changed();
}
void Drive::disconnectDrive(){signOut("Disconnected. Account notebooks remain isolated.");}
void Drive::signOut(const QString &reason){
 ++generation_;cancelled_.storeRelease(1);disconnectPending_=true;
 // Remove the grant synchronously, before any in-flight callback can finish.
 saved_=false;
 signOutReason_=DriveSession::clear(base_)?reason:"Could not delete saved sign-in. Check storage before exiting.";
 if(!busy())finish();
}
void Drive::finish(){
 if(worker_){worker_->deleteLater();worker_=nullptr;}
 if(disconnectPending_){
  account_.clear();rootId_.clear();access_.clear();refresh_.clear();expiry_=0;
  code_.clear();url_.clear();disconnectPending_=false;status_=signOutReason_;
  workspace_->leaveAccount(base_+"/local");
 }else if(connected()&&!saved_){
  status_+=" · Session only. Sign in again after restart.";
 }
 emit changed();
}
void Drive::start(bool signIn,const QString &requestedPdf){
 const auto generation=++generation_;const auto expiryAt=expiry_;cancelled_.storeRelease(0);status_=signIn?"Preparing sign-in…":"Syncing private notebooks…";code_.clear();url_.clear();
 const QString oldAccount=account_,oldRoot=rootId_,oldAccess=access_,oldRefresh=refresh_,id=clientId_,secret=clientSecret_,base=base_;
 worker_=QThread::create([=,this](){
  auto post=[this,generation](std::function<void()> f){QMetaObject::invokeMethod(this,[this,f,generation]{if(generation==generation_&&!cancelled_.loadAcquire())f();},Qt::QueuedConnection);};
  try{
   Http h(cancelled_);QString token=oldAccess,refresh=oldRefresh,acct=oldAccount,folder=oldRoot;auto tokenExpires=expiryAt;
   if(signIn){
    auto code=h.form(QUrl("https://oauth2.googleapis.com/device/code"),{{"client_id",id},{"scope","openid email profile https://www.googleapis.com/auth/drive.file"}});
    QString dc=code["device_code"].toString(),uc=code["user_code"].toString(),vu=code["verification_url"].toString();check(!dc.isEmpty()&&!uc.isEmpty()&&uc.size()<=64&&vu.size()<=512&&QUrl(vu,QUrl::StrictMode).isValid()&&QUrl(vu).userInfo().isEmpty()&&QUrl(vu).port(443)==443&&QUrl(vu).scheme()=="https"&&(QUrl(vu).host()=="www.google.com"||QUrl(vu).host()=="google.com"||QUrl(vu).host()=="accounts.google.com"),"Google device authorization failed");
    post([this,uc,vu]{code_=uc;url_=vu;status_="Enter the code on your phone.";emit changed();});
    int interval=qBound(5,code["interval"].toInt(5),60);auto expiry=QDateTime::currentMSecsSinceEpoch()+qint64(qBound(30,code["expires_in"].toInt(900),1800))*1000;
    while(QDateTime::currentMSecsSinceEpoch()<expiry&&!cancelled_.loadAcquire()){
      #ifdef SOM_DRIVE_TEST
      if(!fixtureTransport)
#endif
      for(int i=0;i<interval*10&&!cancelled_.loadAcquire();i++)QThread::msleep(100);
      auto result=h.form(QUrl("https://oauth2.googleapis.com/token"),{{"client_id",id},{"client_secret",secret},{"device_code",dc},{"grant_type","urn:ietf:params:oauth:grant-type:device_code"}});
      token=result["access_token"].toString();if(!token.isEmpty()){refresh=result["refresh_token"].toString();tokenExpires=QDateTime::currentMSecsSinceEpoch()+qint64(qBound(60,result["expires_in"].toInt(3600),7200))*1000;break;}
      auto error=result["error"].toString();if(error=="slow_down")interval=qMin(60,interval+5);else check(error=="authorization_pending","Sign-in declined or expired");
    }
    check(!token.isEmpty()&&!cancelled_.loadAcquire(),"Sign-in expired");
   }else if(!refresh.isEmpty()&&tokenExpires<QDateTime::currentMSecsSinceEpoch()+60000){
    auto r=h.form(QUrl("https://oauth2.googleapis.com/token"),{{"client_id",id},{"client_secret",secret},{"refresh_token",refresh},{"grant_type","refresh_token"}});
    if(r["error"]=="invalid_grant"){
     post([this]{signOut("Google sign-in expired. Sign in again.");});
     return;
    }
    token=r["access_token"].toString();
    check(!token.isEmpty(),"Could not refresh Drive. Will retry.");
    const auto rotated=r["refresh_token"].toString();
    if(!rotated.isEmpty() && rotated!=refresh){
     refresh=rotated;
     post([this,refresh]{remember(refresh);});
    }
    tokenExpires=QDateTime::currentMSecsSinceEpoch()+qint64(qBound(60,r["expires_in"].toInt(3600),7200))*1000;
   }
   auto actual=account(h,token);check(acct.isEmpty()||actual==acct,"Google account changed; sync stopped");acct=actual;
   folder=root(h,token,folder);
   const QString scope=Wire::hash((acct+"\n"+folder).toUtf8());const QString dest=base+"/account-"+scope;
   // Bind the local namespace once, only following account/root verification.
   // Editor is disabled during first sign-in (library entry only).
   // Adoption happens after successful metadata retrieval.
   check(QDir().mkpath(dest)&&QFile::setPermissions(dest,QFileDevice::ReadOwner|QFileDevice::WriteOwner|QFileDevice::ExeOwner),"Cannot create private account cache");QMap<QString,QJsonObject> remote;
   auto files=list(h,token,"trashed = false and (name contains 'wk1-' or appProperties has { key='somFile' and value='1' })","id,name,size,ownedByMe,shared,parents,appProperties");
   QMap<QString,QJsonObject> standing;
   QMap<QString,QMap<QString,QJsonObject>> packed,loose;static const QRegularExpression packedPath("^n/([-A-Za-z0-9_]{1,80})/([a-f0-9]{32})\\.bin$"),coursePdf("^pdf-[a-f0-9]{40}$");
   for(auto v:files){auto f=v.toObject();const auto parsed=identity(f);if(parsed.size()!=2)continue;f["shown"]=f["name"];f["name"]=Wire::physical(parsed[0],parsed[1]);if(coursePdf.match(parsed[0].section('/',1,1)).hasMatch())continue;standing[f["id"].toString()]=f;
    if(auto m=packedPath.match(parsed[0]);m.hasMatch()){check(ours(f)&&m.captured(2)==parsed[1].left(32),"A private workspace file is shared, damaged or not owned by you");packed[m.captured(1)][f["name"].toString()]=f;continue;}
    if(!supported(parsed[0]))continue;if(auto book=NoteStore::notebookOf(parsed[0]);!book.isEmpty()){check(ours(f),"A private workspace file is shared or not owned by you");loose[book][f["name"].toString()]=f;continue;}check(ours(f),"A private workspace file is shared or not owned by you");if(remote.contains(parsed[0]))check(remote[parsed[0]]["name"]==f["name"],"Conflicting immutable Drive records");else remote[parsed[0]]=f;}
   Reducer reducer;
   auto getRecord=[&](const QString &path,const QJsonObject &f,const Catalog *catalog){
    const auto name=f["name"].toString();auto parsed=Wire::parsePhysical(name);QString target=dest+"/"+name;
    const bool pdf=path.startsWith("p/");
    if(QFile::exists(target)){
     if(pdf)check(PdfDocument::digestFile(target)==parsed[1],"Cached PDF failed integrity check");
     else{QFile existing(target);check(existing.open(QIODevice::ReadOnly),"Cached record unavailable");auto bytes=existing.readAll();verifyContent(path,parsed[1],bytes);}return;
    }
    const auto fid=QString::fromLatin1(QUrl::toPercentEncoding(f["id"].toString()));auto meta=h.get(url("https://www.googleapis.com/drive/v3/files/"+fid,{{"fields","id,name,size,ownedByMe,shared,trashed,appProperties"}}),token);
    check(identity(meta)==parsed&&ours(meta)&&meta["trashed"]==false,"Private Drive file changed or shared");
    auto link=url("https://www.googleapis.com/drive/v3/files/"+fid,{{"alt","media"}});
    if(pdf){auto manifest=catalog?catalog->docs.value(path.split('/')[1]):QJsonObject{};check(path.split('/').last()==parsed[1]+".pdf"&&manifest["contentHash"].toString()==parsed[1]&&qint64(manifest["size"].toDouble())==meta["size"].toString().toLongLong(),"PDF path/hash/size mismatch");h.download(link,token,target,parsed[1],meta["size"].toString().toLongLong());return;}
    const qsizetype cap=path.startsWith("m/")?2*1024*1024:path.startsWith("f/")?4096:path.startsWith("a/")?8*1024*1024:64*1024*1024+6;
    auto r=h.send(link,"GET",{},token.toUtf8(),{},cap);check(r.code==200,"Drive download failed");verifyContent(path,parsed[1],r.body);atomicFile(target,r.body);
   };
   // One file per notebook, with the same rules as web/src/notebook-files.js. What this tablet
   // has read is added to its own notebook first; then its notebook holds all there is.
   const QDir store(dest);NoteStore::convert(store);const auto seenFile=dest+"/drive.json";QJsonObject seen;{QFile f(seenFile);if(f.open(QIODevice::ReadOnly))seen=QJsonDocument::fromJson(f.readAll()).object();}
   auto download=[&](const QJsonObject &f){
    const auto name=f["name"].toString(),digest=Wire::parsePhysical(name)[1],fid=QString::fromLatin1(QUrl::toPercentEncoding(f["id"].toString()));
    auto r=h.send(url("https://www.googleapis.com/drive/v3/files/"+fid,{{"alt","media"}}),"GET",{},token.toUtf8(),{},128*1024*1024);check(r.code==200,"Drive download failed");check(Wire::hash(r.body)==digest,"A notebook file in Drive failed its check");return r.body;
   };
   QMap<QString,QSet<QString>> arrived;QMap<QString,QStringList> mainPaths;
   auto takeIn=[&](const QString &book,const QMap<QString,QByteArray> &records){
    QHash<QString,QString> there;for(const auto &r:NoteStore::rows(store,book).list)there[r.path]=r.digest;QList<NoteStore::Record> add;
    for(auto r=records.begin();r!=records.end();++r){const auto digest=Wire::hash(r.value());if(there.contains(r.key())){check(there[r.key()]==digest,"Conflicting immutable Drive records");continue;}verifyContent(r.key(),digest,r.value());add.append({r.key(),r.value()});arrived[book].insert(r.key());}
    NoteStore::append(store,book,add);
   };
   auto largest=[](const QMap<QString,QJsonObject> &all){QString name;qint64 most=-1;for(auto f=all.begin();f!=all.end();++f){const auto n=f.value()["size"].toString().toLongLong();if(n>most){most=n;name=f.key();}}return name;};
   for(const auto &book:QSet<QString>(packed.keyBegin(),packed.keyEnd())+QSet<QString>(loose.keyBegin(),loose.keyEnd())){
    check(!cancelled_.loadAcquire(),"Cancelled");const auto known=seen[book].toObject();const auto main=largest(packed.value(book));
    for(auto f=packed[book].begin();f!=packed[book].end();++f)if(!known["names"].toArray().contains(f.key())||(f.key()==main&&known["main"].toString()!=main)){const auto records=NoteStore::unpack(download(f.value()),book);takeIn(book,records);if(f.key()==main)mainPaths[book]=records.keys();}
    if(!loose.contains(book))continue;QSet<QString> there;for(const auto &r:NoteStore::rows(store,book).list)there.insert(r.path);
    QMap<QString,QByteArray> records;for(auto f=loose[book].begin();f!=loose[book].end();++f){const auto path=Wire::parsePhysical(f.key())[0];if(!there.contains(path))records[path]=download(f.value());}takeIn(book,records);
   }
   auto catalog=scanCatalog(dest,reducer);
   for(auto it=remote.begin();it!=remote.end();++it)if(allowed(catalog,it.key(),true,requestedPdf))getRecord(it.key(),it.value(),&catalog);
   if(signIn){
     bool full=false;for(const auto &book:packed.keys()+loose.keys())if(book!=NoteStore::Folders)full=true;
     adopt(base,scope,full);
     catalog=scanCatalog(dest,reducer);
     post([this,acct,folder,token,refresh,dest,tokenExpires]{account_=acct;rootId_=folder;access_=token;remember(refresh);expiry_=tokenExpires;code_.clear();url_.clear();workspace_->switchRoot(dest);status_="Signed in; uploading private notes…";emit changed();});
   }
   // Assets/originals precede associated metadata. Ink paths follow metadata.
   QList<QStringList> filesToSend;
   QDirIterator local(dest,QStringList{"wk1-*"},QDir::Files|QDir::NoSymLinks);
   while(local.hasNext()){QString localPath=local.next();auto n=QFileInfo(localPath).fileName();auto parsed=Wire::parsePhysical(n);if(parsed.size()!=2||!supported(parsed[0])||!NoteStore::notebookOf(parsed[0]).isEmpty())continue;
    if(remote.contains(parsed[0])){check(remote[parsed[0]]["name"].toString()==n,"Conflicting immutable Drive record");continue;}
    if(allowed(catalog,parsed[0],false))filesToSend.append({localPath,parsed[0],parsed[1],n});
   }
   auto priority=[](const QString &p){return p.startsWith("p/")?0:1;};
   std::sort(filesToSend.begin(),filesToSend.end(),[&](auto a,auto b){return priority(a[1])!=priority(b[1])?priority(a[1])<priority(b[1]):a[1]<b[1];});
   QMap<QString,QJsonObject> tree;for(auto v:list(h,token,"trashed = false and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='somFolder' and value='1' }","id,name,parents,ownedByMe,appProperties")){const auto f=v.toObject();const auto key=f["appProperties"].toObject()["somKey"].toString();if(!key.isEmpty()&&f["ownedByMe"].toBool()&&(!tree.contains(key)||f["id"].toString()<tree[key]["id"].toString()))tree[key]=f;}
   auto patch=[&](const QString &id,const QJsonObject &what,const QString &from,const QString &to){const auto file="https://www.googleapis.com/drive/v3/files/"+QString::fromLatin1(QUrl::toPercentEncoding(id));const auto link=from==to?url(file,{{"fields","id"}}):url(file,{{"fields","id"},{"addParents",to},{"removeParents",from}});auto r=h.send(link,"PATCH",json(what),token.toUtf8(),"application/json");check(r.code==200||r.code==404,"Could not tidy Drive. Will retry.");};
   std::function<QString(const QString&,const QString&)> driveFolder=[&](const QString &key,const QString &title)->QString{
    const bool top=key=="notebooks"||key=="annotations";const auto parent=top?folder:driveFolder("notebooks",{}),want=key=="notebooks"?QStringLiteral("Notebooks"):key=="annotations"?QStringLiteral("Annotations"):shown(title,{});
    if(tree.contains(key)){auto &f=tree[key];const auto old=f["parents"].toArray().first().toString();if(f["name"]!=want||old!=parent){patch(f["id"].toString(),{{"name",want}},old,parent);f["name"]=want;f["parents"]=QJsonArray{parent};}return f["id"].toString();}
    auto r=h.send(url("https://www.googleapis.com/drive/v3/files",{{"fields","id,name"}}),"POST",json({{"name",want},{"mimeType","application/vnd.google-apps.folder"},{"parents",QJsonArray{parent}},{"appProperties",QJsonObject{{"somFolder","1"},{"somKey",key}}}}),token.toUtf8(),"application/json");
    check(r.code==200||r.code==201,"Drive folder could not be made. Will retry.");auto f=object(r.body);check(!f["id"].toString().isEmpty(),"Drive folder could not be made. Will retry.");f["parents"]=QJsonArray{parent};tree[key]=f;return f["id"].toString();
   };
   auto placeOf=[&](const QString &path,bool latest)->Place{
    const auto kind=path.section('/',0,0),id=path.section('/',1,1),extra=latest?QStringLiteral(" (latest changes)"):QString();if(kind!="n"&&kind!="p")return {};
    if(kind=="n"&&id==NoteStore::Folders)return {"Folder names"+extra+".som","annotations",{}};const auto d=catalog.docs.value(id);if(d.isEmpty())return kind=="n"?Place{"Notebook"+extra+".som","annotations",{}}:Place{};
    const bool gone=d["deleted"].toBool()||d["trashed"].toBool();const auto f=catalog.folders.value(d["folderId"].toString());const bool filed=f["created"].toBool()&&!f["deleted"].toBool();
    const QString home=gone?"annotations":filed?"folder-"+f["id"].toString():"notebooks",homeName=filed?f["name"].toString():QString();auto title=d["title"].toString();
    if(kind=="p"){if(title.endsWith(".pdf",Qt::CaseInsensitive))title.chop(4);return {shown(title,".pdf"),home,homeName};}
    return d["type"]=="pdf"?Place{shown(title,extra+".som"),"annotations",{}}:Place{shown(title,extra+".som"),home,homeName};
   };
   auto about=[&](const QString &path,const QString &digest,bool latest){const auto p=placeOf(path,latest);QJsonObject o{{"name",p.name.isEmpty()?Wire::physical(path,digest):p.name},{"parents",QJsonArray{driveFolder(p.folder.isEmpty()?QStringLiteral("annotations"):p.folder,p.folderName)}},{"mimeType","application/octet-stream"}};if(!p.name.isEmpty())o["appProperties"]=QJsonObject{{"somFile","1"},{"somPath",path},{"somHash",digest}};return o;};
   auto keepTrack=[&](const QString &id,const QString &path,const QString &digest,const QJsonObject &o){auto f=o;f["id"]=id;f["shown"]=o["name"];f["name"]=Wire::physical(path,digest);standing[id]=f;};
   auto sendFile=[&](const QString &path,const QString &digest,const QByteArray &data,bool latest=false){
    const auto o=about(path,digest,latest);const auto name=o["name"].toString();
    if(data.size()>5*1024*1024){QTemporaryFile f(dest+"/sending-XXXXXX");check(f.open()&&f.write(data)==data.size()&&f.flush(),"Cannot prepare upload");const auto id=h.uploadLarge(token,o,f);keepTrack(id,path,digest,o);return id;}
    QByteArray boundary="som_"+Wire::uuid().toUtf8();
    QByteArray body="--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+json(o)+"\r\n--"+boundary+"\r\nContent-Type: application/octet-stream\r\n\r\n"+data+"\r\n--"+boundary+"--\r\n";
    auto r=h.send(url("https://www.googleapis.com/upload/drive/v3/files",{{"uploadType","multipart"},{"fields","id,name,size,ownedByMe,shared"}}),"POST",body,token.toUtf8(),"multipart/related; boundary="+boundary);
    check(r.code==200||r.code==201,"Drive upload failed; local copy retained");auto receipt=object(r.body);check(receipt["name"].toString()==name&&receipt["ownedByMe"].toBool()&&(o.contains("appProperties")||receipt["shared"]==false)&&receipt["size"].toString().toLongLong()==data.size(),"Drive receipt mismatch");
    const auto id=receipt["id"].toString();keepTrack(id,path,digest,o);return id;
   };
   auto sameAccount=[&]{check(root(h,token,folder)==folder&&account(h,token)==acct,"Account or root changed during sync");};
   for(auto row:filesToSend){
    QFile f(row[0]);auto path=row[1],digest=row[2];check(f.open(QIODevice::ReadOnly)&&f.size()>0&&f.size()<=PdfDocument::maxBytes,"Cannot read local file");sameAccount();
    if(path.startsWith("p/")){check(PdfDocument::digestFile(row[0])==digest,"Local PDF failed integrity check");const auto o=about(path,digest,false);keepTrack(h.uploadLarge(token,o,f),path,digest,o);continue;}
    auto data=f.readAll();verifyContent(path,digest,data);sendFile(path,digest,data);
   }
   for(const auto &book:NoteStore::notebooks(store)){
    check(!cancelled_.loadAcquire(),"Cancelled");if(coursePdf.match(book).hasMatch())continue;const auto known=seen[book].toObject();const auto &files=packed[book],&small=loose[book];const auto length=NoteStore::size(store,book);
    const QStringList names=files.keys();const bool sameFiles=known["names"].toArray()==QJsonArray::fromStringList(names);if(sameFiles&&small.isEmpty()&&known["settled"].toDouble(-1)==double(length))continue;
    const auto all=NoteStore::rows(store,book);if(all.list.isEmpty())continue;auto main=largest(files);const auto mainSize=main.isEmpty()?0:files[main]["size"].toString().toLongLong();
    // What the largest file does not hold: known from when it was read or written here.
    qint64 from=0;QSet<QString> outside;
    if(!main.isEmpty()){if(mainPaths.contains(book)){const QSet<QString> held(mainPaths[book].begin(),mainPaths[book].end());for(const auto &r:all.list)if(!held.contains(r.path))outside.insert(r.path);from=all.end;}else{from=qint64(known["from"].toDouble());for(auto v:known["outside"].toArray())outside.insert(v.toString());}}
    qint64 weight=0;bool fresh=false;for(const auto &r:all.list){const bool out=main.isEmpty()||r.at>=from||outside.contains(r.path);if(out){outside.insert(r.path);weight+=r.size;}if(r.at>=qint64(known["settled"].toDouble(0))&&!arrived[book].contains(r.path))fresh=true;}
    if(!sameFiles&&files.isEmpty())fresh=true;
    const bool heavy=mainSize>1024*1024&&weight<mainSize/4&&!outside.isEmpty();
    if(!heavy&&!outside.isEmpty()&&files.size()<2&&!main.isEmpty())fresh=true;
    if(!fresh&&small.isEmpty()&&files.size()<=(heavy?2:1)&&!files.isEmpty()){seen[book]=QJsonObject{{"names",QJsonArray::fromStringList(names)},{"main",main},{"from",double(all.end)},{"outside",QJsonArray::fromStringList(outside.values())},{"settled",double(all.end)}};continue;}
    QMap<QString,QByteArray> records;for(const auto &r:all.list)if(!heavy||outside.contains(r.path)||[&]{for(auto f=small.begin();f!=small.end();++f)if(Wire::parsePhysical(f.key())[0]==r.path)return true;return false;}())records[r.path]=NoteStore::read(store,book,r);
    const auto data=NoteStore::pack(records);const auto digest=Wire::hash(data),path="n/"+book+"/"+digest.left(32)+".bin",name=Wire::physical(path,digest);sameAccount();
    const auto newId=files.contains(name)?files[name]["id"].toString():sendFile(path,digest,data,heavy);
    // Drive itself must confirm the new file before anything it holds goes.
    const auto kept=h.get(url("https://www.googleapis.com/drive/v3/files/"+QString::fromLatin1(QUrl::toPercentEncoding(newId)),{{"fields","id,name,size,ownedByMe,shared,trashed,appProperties,sha256Checksum"}}),token);
    check(identity(kept)==QStringList({path,digest})&&ours(kept)&&kept["trashed"]!=true&&(kept.contains("sha256Checksum")?kept["sha256Checksum"].toString()==digest:Wire::hash(download(QJsonObject{{"id",newId},{"name",name}}))==digest),"The new notebook file could not be confirmed. Nothing was removed.");
    auto drop=[&](const QJsonObject &f,bool trash){const auto link=url("https://www.googleapis.com/drive/v3/files/"+QString::fromLatin1(QUrl::toPercentEncoding(f["id"].toString())),{{"fields","id"}});auto r=trash?h.send(link,"PATCH","{\"trashed\":true}",token.toUtf8(),"application/json"):h.send(link,"DELETE",{},token.toUtf8());check(r.code==200||r.code==204||r.code==404,"Could not tidy Drive. Will retry.");standing.remove(f["id"].toString());};
    for(auto f=files.begin();f!=files.end();++f)if(f.key()!=name&&!(heavy&&f.key()==main))drop(f.value(),false);for(auto f=small.begin();f!=small.end();++f)drop(f.value(),true);
    seen[book]=heavy?QJsonObject{{"names",QJsonArray::fromStringList([&]{QStringList l{main,name};l.sort();return l;}())},{"main",main},{"from",double(all.end)},{"outside",QJsonArray::fromStringList(outside.values())},{"settled",double(all.end)}}:QJsonObject{{"names",QJsonArray{name}},{"main",name},{"from",double(all.end)},{"outside",QJsonArray{}},{"settled",double(all.end)}};
    atomicFile(seenFile,json(seen));
   }
   atomicFile(seenFile,json(seen));
   // Names and folders follow the app, also for files an earlier version left lying flat.
   for(auto it=standing.begin();it!=standing.end();++it){
    const auto f=it.value();const auto id=Wire::parsePhysical(f["name"].toString());bool latest=false;
    if(id[0].startsWith("n/")){const auto book=id[0].section('/',1,1);const auto mainName=seen[book].toObject()["main"].toString();latest=!mainName.isEmpty()&&mainName!=f["name"].toString()&&seen[book].toObject()["names"].toArray().size()>1;}
    const auto o=about(id[0],id[1],latest);const auto from=f["parents"].toArray().first().toString(),to=o["parents"].toArray().first().toString();const bool untagged=o.contains("appProperties")&&f["appProperties"].toObject()["somFile"]!="1";
    if(from==to&&f["shown"]==o["name"]&&!untagged)continue;check(!cancelled_.loadAcquire(),"Cancelled");QJsonObject change{{"name",o["name"]}};if(untagged)change["appProperties"]=o["appProperties"];patch(it.key(),change,from,to);
   }
   post([this,acct,folder,token,refresh,dest,requestedPdf,tokenExpires]{account_=acct;rootId_=folder;access_=token;remember(refresh);expiry_=tokenExpires;code_.clear();url_.clear();status_="Private Drive synced";if(workspace_->rootPath()==dest)workspace_->reload();else workspace_->switchRoot(dest);if(!requestedPdf.isEmpty()){auto d=workspace_->documents();bool opened=false;for(const auto &v:d)if(v.toMap()["id"].toString()==requestedPdf){workspace_->open(requestedPdf);opened=true;break;}if(!opened)status_="PDF unavailable in the current private workspace.";}emit changed();});

  }catch(const std::exception &e){QString msg=QString::fromUtf8(e.what());post([this,msg]{status_=msg;code_.clear();url_.clear();if(connected())workspace_->reload();emit changed();});}
 });
 connect(worker_,&QThread::finished,this,&Drive::finish);worker_->start();emit changed();
}
