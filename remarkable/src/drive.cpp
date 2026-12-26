#include "drive.h"
#include "drivesession.h"
#include "wire.h"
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
 void uploadLarge(const QString &token,const QString &folder,const QString &name,QFile &f){
  auto meta=json({{"name",name},{"parents",QJsonArray{folder}},{"mimeType","application/octet-stream"}});
  auto r=send(url("https://www.googleapis.com/upload/drive/v3/files",{{"uploadType","resumable"},{"fields","id,name,size,ownedByMe,shared"}}),"POST",meta,token.toUtf8(),"application/json",2*1024*1024,{{"X-Upload-Content-Length",QByteArray::number(f.size())},{"X-Upload-Content-Type","application/octet-stream"}});
  QUrl session(QString::fromUtf8(r.location));check((r.code==200||r.code==201)&&session.scheme()=="https"&&session.host()=="www.googleapis.com"&&session.path().startsWith("/upload/drive/v3/files")&&session.userInfo().isEmpty(),"Invalid Drive upload session");
  qint64 at=0;int stalled=0;while(at<f.size()){
   check(f.seek(at),"Cannot seek private file");auto chunk=f.read(3*1024*1024);check(!chunk.isEmpty(),"Cannot read private file");auto end=at+chunk.size()-1;
   auto receipt=send(session,"PUT",chunk,token.toUtf8(),"application/octet-stream",2*1024*1024,{{"Content-Range","bytes "+QByteArray::number(at)+"-"+QByteArray::number(end)+"/"+QByteArray::number(f.size())}});
   if(receipt.code==200||receipt.code==201){auto final=object(receipt.body);check(end+1==f.size()&&final["name"].toString()==name&&final["ownedByMe"].toBool()&&final["shared"]==false&&final["size"].toString().toLongLong()==f.size(),"Drive upload receipt mismatch");return;}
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
 check(supported(path)&&Wire::hash(bytes)==digest,"Private record hash mismatch or unsupported path");auto parts=path.split('/');
 if(parts[0]=="m"){check(bytes.size()<=2*1024*1024,"Metadata too large");auto o=object(bytes);check(o["docId"].toString()==parts[1]&&o["id"].toString()+".json"==parts[2],"Metadata identity mismatch");}
 else if(parts[0]=="f"){check(bytes.size()<=4096,"Folder metadata too large");auto o=object(bytes);check(o["folderId"].toString()==parts[2]&&o["id"].toString()+".json"==parts[3],"Folder identity mismatch");}
 else if(parts[0]=="a")check(parts[2]==digest&&bytes.size()<=8*1024*1024,"Invalid image asset");
 else if(parts[0]=="p")check(parts[2]==digest+".pdf"&&bytes.size()<=PdfDocument::maxBytes,"Invalid PDF original");
 else{check(parts[3]==digest.left(32)+".bin","Ink path mismatch");for(auto val:Wire::decode(bytes)){auto o=val.toObject();auto doc=o["doc"].toString();check((doc==parts[1]||QRegularExpression("^"+parts[1]+":[a-f0-9]{64}$").match(doc).hasMatch())&&o["page"].toVariant().toString()==parts[2],"Ink authority mismatch");}}
}
void atomicFile(const QString &path,const QByteArray &bytes){QSaveFile f(path);check(f.open(QIODevice::WriteOnly)&&f.setPermissions(QFileDevice::ReadOwner|QFileDevice::WriteOwner)&&f.write(bytes)==bytes.size()&&f.commit(),"Could not persist private record");}
void adopt(const QString &base,const QString &scope){
 const QString local=base+"/local",prefix="adopt-"+scope+"-",dest=base+"/account-"+scope;
 QDir().mkpath(dest);QFile::setPermissions(dest,QFileDevice::ReadOwner|QFileDevice::WriteOwner|QFileDevice::ExeOwner);
 // Rename into an account-specific staging namespace first. On a crash
 // subsequent sign-in can only recover this batch for the same authority.
 if(QDir(local).exists()&&!QDir(local).entryList(QDir::Files|QDir::NoDotAndDotDot).isEmpty())
   check(QDir().rename(local,base+"/"+prefix+Wire::uuid()),"Cannot safely bind local notebooks");
 QDir().mkpath(local);QFile::setPermissions(local,QFileDevice::ReadOwner|QFileDevice::WriteOwner|QFileDevice::ExeOwner);
 for(const auto &batch:QDir(base).entryList({prefix+"*"},QDir::Dirs|QDir::NoDotAndDotDot)){
  QDirIterator it(base+"/"+batch,QStringList{"wk1-*"},QDir::Files|QDir::NoSymLinks);
  while(it.hasNext()){QFile f(it.next());auto n=QFileInfo(f).fileName();auto fields=Wire::parsePhysical(n);check(fields.size()==2&&supported(fields[0])&&f.open(QIODevice::ReadOnly),"Unexpected local file; original kept");QString path=dest+"/"+n;if(fields[0].startsWith("p/")){PdfDocument::verifiedCopy(f.fileName(),path,fields[1]);continue;}auto data=f.readAll();verifyContent(fields[0],fields[1],data);if(QFile::exists(path)){QFile old(path);check(old.open(QIODevice::ReadOnly)&&old.readAll()==data,"Local notebook collision");}else atomicFile(path,data);}
  // Keep account-specific backups, never adopt them to another account.
  check(QDir().rename(base+"/"+batch,base+"/adopted-"+batch),"Could not finalize local account binding");
 }
}
struct Catalog {QMap<QString,QJsonObject> docs,folders;};
Catalog scanCatalog(const QString &dest,Reducer &reducer){
 QMap<QString,QJsonArray> inputs;QJsonArray folders;Catalog catalog;
 QDirIterator it(dest,QStringList{"wk1-*"},QDir::Files|QDir::NoSymLinks);
 while(it.hasNext()){QFile f(it.next());auto e=Wire::parsePhysical(QFileInfo(f).fileName());if(e.size()!=2||!supported(e[0])||!(e[0].startsWith("m/")||e[0].startsWith("f/v1/")))continue;
  check(f.open(QIODevice::ReadOnly)&&f.size()<=2*1024*1024,"Metadata unavailable");auto b=f.readAll();verifyContent(e[0],e[1],b);auto row=object(b);
  if(e[0].startsWith("m/"))inputs[row["docId"].toString()].append(row);
  else{check(reducer.folderBytes(row)==b,"Folder canonical identity mismatch");folders.append(row);}
 }
 for(auto it=inputs.begin();it!=inputs.end();++it){auto d=reducer.document(it.value());if(!d.isEmpty())catalog.docs[it.key()]=d;}
 for(auto val:reducer.folders(folders)){auto f=val.toObject();catalog.folders[f["id"].toString()]=f;}return catalog;
}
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
void verifyAuthority(const Catalog &catalog,const QString &path,const QByteArray &bytes){
 auto p=path.split('/');if(p[0]!="i")return;auto d=catalog.docs.value(p[1]);const auto id=d["type"]=="pdf"?p[1]+":"+d["contentHash"].toString():p[1];
 for(auto v:Wire::decode(bytes))check(v.toObject()["doc"].toString()==id,"Wrong PDF version or document ink");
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
  workspace_->switchRoot(base_+"/local");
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
   auto files=list(h,token,"trashed = false and '"+queryEscape(folder)+"' in parents and name contains 'wk1-'","id,name,size,ownedByMe,shared");
   for(auto v:files){auto f=v.toObject();auto parsed=Wire::parsePhysical(f["name"].toString());if(parsed.size()!=2||!supported(parsed[0]))continue;check(f["ownedByMe"].toBool()&&f["shared"]==false,"A private workspace file is shared or not owned by you");if(remote.contains(parsed[0]))check(remote[parsed[0]]["name"]==f["name"],"Conflicting immutable Drive records");else remote[parsed[0]]=f;}
   Reducer reducer;
   auto getRecord=[&](const QString &path,const QJsonObject &f,const Catalog *catalog){
    const auto name=f["name"].toString();auto parsed=Wire::parsePhysical(name);QString target=dest+"/"+name;
    const bool pdf=path.startsWith("p/");
    if(QFile::exists(target)){
     if(pdf)check(PdfDocument::digestFile(target)==parsed[1],"Cached PDF failed integrity check");
     else{QFile existing(target);check(existing.open(QIODevice::ReadOnly),"Cached record unavailable");auto bytes=existing.readAll();verifyContent(path,parsed[1],bytes);if(catalog)verifyAuthority(*catalog,path,bytes);}return;
    }
    const auto fid=QString::fromLatin1(QUrl::toPercentEncoding(f["id"].toString()));auto meta=h.get(url("https://www.googleapis.com/drive/v3/files/"+fid,{{"fields","id,name,size,parents,ownedByMe,shared,trashed"}}),token);
    check(meta["name"]==f["name"]&&meta["parents"].toArray().contains(folder)&&meta["ownedByMe"].toBool()&&meta["shared"]==false&&meta["trashed"]==false,"Private Drive file moved or shared");
    auto link=url("https://www.googleapis.com/drive/v3/files/"+fid,{{"alt","media"}});
    if(pdf){auto manifest=catalog?catalog->docs.value(path.split('/')[1]):QJsonObject{};check(path.split('/').last()==parsed[1]+".pdf"&&manifest["contentHash"].toString()==parsed[1]&&qint64(manifest["size"].toDouble())==meta["size"].toString().toLongLong(),"PDF path/hash/size mismatch");h.download(link,token,target,parsed[1],meta["size"].toString().toLongLong());return;}
    const qsizetype cap=path.startsWith("m/")?2*1024*1024:path.startsWith("f/")?4096:path.startsWith("a/")?8*1024*1024:64*1024*1024+6;
    auto r=h.send(link,"GET",{},token.toUtf8(),{},cap);check(r.code==200,"Drive download failed");verifyContent(path,parsed[1],r.body);if(catalog)verifyAuthority(*catalog,path,r.body);atomicFile(target,r.body);
   };
   // Read all metadata and folder policy before loading document content.
   for(auto it=remote.begin();it!=remote.end();++it)if(it.key().startsWith("m/")||it.key().startsWith("f/"))getRecord(it.key(),it.value(),nullptr);
   auto catalog=scanCatalog(dest,reducer);
   for(auto it=remote.begin();it!=remote.end();++it)if(!it.key().startsWith("m/")&&!it.key().startsWith("f/")&&allowed(catalog,it.key(),true,requestedPdf))getRecord(it.key(),it.value(),&catalog);
   if(signIn){
     adopt(base,scope);
     catalog=scanCatalog(dest,reducer);
     post([this,acct,folder,token,refresh,dest,tokenExpires]{account_=acct;rootId_=folder;access_=token;remember(refresh);expiry_=tokenExpires;code_.clear();url_.clear();workspace_->switchRoot(dest);status_="Signed in; uploading private notes…";emit changed();});
   }
   // Assets/originals precede associated metadata. Ink paths follow metadata.
   QList<QStringList> filesToSend;QMap<QString,QList<QStringList>> pendingInk;
   QDirIterator local(dest,QStringList{"wk1-*"},QDir::Files|QDir::NoSymLinks);
   while(local.hasNext()){QString localPath=local.next();auto n=QFileInfo(localPath).fileName();auto parsed=Wire::parsePhysical(n);if(parsed.size()!=2||!supported(parsed[0]))continue;
    if(remote.contains(parsed[0])){check(remote[parsed[0]]["name"].toString()==n,"Conflicting immutable Drive record");continue;}
    if(allowed(catalog,parsed[0],false)){
     QStringList row{localPath,parsed[0],parsed[1],n};
     if(parsed[0].startsWith("i/")){auto p=parsed[0].split('/');pendingInk[p.mid(0,3).join('/')+"/"].append(row);}
     else filesToSend.append(row);
    }
   }
   // The on-device crash-safe journal may contain a file per stroke. Coalesce
   // pending operations into bounded page batches like the existing clients,
   // retaining original journals. Verified remote operation IDs make retries
   // idempotent and prevent another file upload for already-synced strokes.
   for(auto group=pendingInk.begin();group!=pendingInk.end();++group){
    check(!cancelled_.loadAcquire(),"Cancelled");
    const auto prefix=group.key();QMap<QString,QJsonObject> seen;QJsonArray batch;qsizetype estimate=0;
    auto readInk=[&](const QString &file,const QString &path,const QString &digest){
     QFile f(file);check(f.open(QIODevice::ReadOnly)&&f.size()<=64*1024*1024+6,"Cannot read ink journal");auto bytes=f.readAll();verifyContent(path,digest,bytes);verifyAuthority(catalog,path,bytes);return Wire::decode(bytes);
    };
    for(auto ri=remote.lowerBound(prefix);ri!=remote.end()&&ri.key().startsWith(prefix);++ri){
     auto name=ri.value()["name"].toString();auto parsed=Wire::parsePhysical(name);auto file=dest+"/"+name;
     if(!QFile::exists(file))continue;
     for(auto v:readInk(file,parsed[0],parsed[1])){auto o=v.toObject();auto id=o["id"].toString();if(seen.contains(id))check(Wire::sameOperation(seen[id],o),"Conflicting immutable ink ID");else seen[id]=o;}
    }
    auto flush=[&]{
     if(batch.isEmpty())return;
     auto bytes=Wire::encode(batch);auto digest=Wire::hash(bytes);auto path=prefix+digest.left(32)+".bin";auto name=Wire::physical(path,digest),file=dest+"/"+name;
     if(!remote.contains(path)){
      if(QFile::exists(file)){QFile f(file);check(f.open(QIODevice::ReadOnly)&&f.readAll()==bytes,"Conflicting local ink batch");}
      else atomicFile(file,bytes);
      filesToSend.append({file,path,digest,name});
     }else check(remote[path]["name"].toString()==name,"Ink batch hash collision");
     batch=QJsonArray();estimate=0;
    };
    for(auto row:group.value())for(auto v:readInk(row[0],row[1],row[2])){
     auto o=v.toObject();auto id=o["id"].toString();
     if(seen.contains(id)){check(Wire::sameOperation(seen[id],o),"Conflicting immutable ink ID");continue;}seen[id]=o;
     auto pts=o.value("stroke").toObject().value("points").toArray().size();auto size=qsizetype(512)+pts*24+o.value("targets").toArray().size()*300;
     if(!batch.isEmpty()&&(batch.size()>=64||estimate+size>4*1024*1024))flush();
     batch.append(o);estimate+=size;
    }
    flush();
   }
   auto priority=[](const QString &p){return p.startsWith("p/")||p.startsWith("a/")?0:p.startsWith("f/")?1:p.startsWith("m/")?2:3;};
   std::sort(filesToSend.begin(),filesToSend.end(),[&](auto a,auto b){return priority(a[1])!=priority(b[1])?priority(a[1])<priority(b[1]):a[1]<b[1];});
   for(auto row:filesToSend){
    QFile f(row[0]);auto path=row[1],digest=row[2],name=row[3];check(f.open(QIODevice::ReadOnly)&&f.size()>0&&f.size()<=PdfDocument::maxBytes,"Cannot read local journal");
    check(root(h,token,folder)==folder&&account(h,token)==acct,"Account or root changed during sync");
    if(path.startsWith("p/")){check(PdfDocument::digestFile(row[0])==digest,"Local PDF failed integrity check");h.uploadLarge(token,folder,name,f);continue;}
    auto data=f.readAll();verifyContent(path,digest,data);verifyAuthority(catalog,path,data);
    if(data.size()>5*1024*1024){h.uploadLarge(token,folder,name,f);continue;}
    QByteArray boundary="som_"+Wire::uuid().toUtf8();auto header=json({{"name",name},{"parents",QJsonArray{folder}},{"mimeType","application/octet-stream"}});
    QByteArray body="--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+header+"\r\n--"+boundary+"\r\nContent-Type: application/octet-stream\r\n\r\n"+data+"\r\n--"+boundary+"--\r\n";
    auto r=h.send(url("https://www.googleapis.com/upload/drive/v3/files",{{"uploadType","multipart"},{"fields","id,name,size,ownedByMe,shared"}}),"POST",body,token.toUtf8(),"multipart/related; boundary="+boundary);
    check(r.code==200||r.code==201,"Drive upload failed; local copy retained");auto receipt=object(r.body);check(receipt["name"].toString()==name&&receipt["ownedByMe"].toBool()&&receipt["shared"]==false&&receipt["size"].toString().toLongLong()==data.size(),"Drive receipt mismatch");
   }
   post([this,acct,folder,token,refresh,dest,requestedPdf,tokenExpires]{account_=acct;rootId_=folder;access_=token;remember(refresh);expiry_=tokenExpires;code_.clear();url_.clear();status_="Private Drive synced";if(workspace_->rootPath()==dest)workspace_->reload();else workspace_->switchRoot(dest);if(!requestedPdf.isEmpty()){auto d=workspace_->documents();bool opened=false;for(const auto &v:d)if(v.toMap()["id"].toString()==requestedPdf){workspace_->open(requestedPdf);opened=true;break;}if(!opened)status_="PDF unavailable in the current private workspace.";}emit changed();});

  }catch(const std::exception &e){QString msg=QString::fromUtf8(e.what());post([this,msg]{status_=msg;code_.clear();url_.clear();if(connected())workspace_->reload();emit changed();});}
 });
 connect(worker_,&QThread::finished,this,&Drive::finish);worker_->start();emit changed();
}
